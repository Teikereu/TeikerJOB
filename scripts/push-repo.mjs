// Публикация файлов проекта в GitHub через Git Data API (без git).
// Использование: node scripts/push-repo.mjs
import { readFile, stat } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OWNER = 'Teikereu';
const REPO = 'TeikerJOB';
const BRANCH = 'main';

const token = execSync('gh auth token', { encoding: 'utf8' }).trim();
const api = (p, opts = {}) => fetch(`https://api.github.com${p}`, {
  ...opts,
  headers: {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'teikerjob-push',
    ...(opts.headers || {})
  }
});

const EXCLUDE_DIRS = new Set(['node_modules', '.gradle', 'build', 'captures', '.git', 'tmp']);
const EXCLUDE_FILES = new Set(['local.properties', 'keystore.properties', 'teikerjob-release.jks']);
const EXCLUDE_EXT = ['.apk', '.jks', '.keystore', '.log'];

async function walk(dir, rel = '') {
  const out = [];
  const entries = await (await import('node:fs/promises')).readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (EXCLUDE_DIRS.has(e.name)) continue;
      // android/app/build, android/build etc. уже в EXCLUDE_DIRS по имени
      out.push(...await walk(full, r));
    } else if (e.isFile()) {
      if (EXCLUDE_FILES.has(e.name)) continue;
      if (EXCLUDE_EXT.some(x => e.name.endsWith(x))) continue;
      // не пушим сгенерированные файлы сборки
      if (r.startsWith('android/app/src/main/assets/public/')) continue;
      // токен без scope workflow не может писать в .github/workflows — кладём копию в ci/
      if (r.startsWith('.github/workflows/') && process.env.PUSH_WORKFLOWS !== '1') continue;
      out.push(r);
    }
  }
  return out;
}

const files = await walk(ROOT);
console.log(`Файлов к загрузке: ${files.length}`);

// 1) blobs (параллельно, до 6)
async function blobFor(rel) {
  const buf = await readFile(path.join(ROOT, rel));
  const res = await api(`/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' })
  });
  if (!res.ok) throw new Error(`blob ${rel}: ${res.status} ${await res.text()}`);
  const j = await res.json();
  return { path: rel, mode: '100644', type: 'blob', sha: j.sha };
}

const tree = [];
const queue = [...files];
const workers = Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const rel = queue.shift();
    tree.push(await blobFor(rel));
  }
});
await Promise.all(workers);

// 2) текущий head (может отсутствовать в пустом репо — тут он есть)
let headSha = null, baseTree = null;
const refRes = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
if (refRes.ok) {
  headSha = (await refRes.json()).object.sha;
  const c = await api(`/repos/${OWNER}/${REPO}/git/commits/${headSha}`);
  if (c.ok) baseTree = (await c.json()).tree.sha;
}

// 3) дерево
const tRes = await api(`/repos/${OWNER}/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ base_tree: baseTree || undefined, tree })
});
if (!tRes.ok) {
  console.error('TREE ERROR', tRes.status, await tRes.text());
  process.exit(1);
}
const treeSha = (await tRes.json()).sha;

// 4) коммит
const cRes = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({
    message: 'TeikerJOB v1.0.0: приложение, Android-проект, CI и автообновление через GitHub Releases',
    tree: treeSha,
    parents: headSha ? [headSha] : []
  })
});
if (!cRes.ok) {
  console.error('COMMIT ERROR', cRes.status, await cRes.text());
  process.exit(1);
}
const commitSha = (await cRes.json()).sha;

// 5) обновление ветки
const uRes = await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: commitSha, force: true })
});
if (!uRes.ok) {
  console.error('REF ERROR', uRes.status, await uRes.text());
  process.exit(1);
}
console.log('OK commit', commitSha);
