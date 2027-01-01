// Публикация файлов проекта в GitHub через Git Data API (без git).
// Использование: node scripts/push-repo.mjs
//   PUSH_WORKFLOWS=1 — включить .github/workflows (нужен scope workflow у токена gh)
import { readFile, readdir } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (EXCLUDE_DIRS.has(e.name)) continue;
      out.push(...await walk(full, r));
    } else if (e.isFile()) {
      if (EXCLUDE_FILES.has(e.name)) continue;
      if (EXCLUDE_EXT.some(x => e.name.endsWith(x))) continue;
      if (r.startsWith('android/app/src/main/assets/public/')) continue;
      if (r.startsWith('.github/workflows/') && process.env.PUSH_WORKFLOWS !== '1') continue;
      out.push(r);
    }
  }
  return out;
}

function gitBlobSha(buf) {
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

const files = await walk(ROOT);

// текущее состояние ветки
let headSha = null, remoteTreeSha = null, remoteBlobs = new Map();
const refRes = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
if (refRes.ok) {
  headSha = (await refRes.json()).object.sha;
  const c = await api(`/repos/${OWNER}/${REPO}/git/commits/${headSha}`);
  if (c.ok) remoteTreeSha = (await c.json()).tree.sha;
  if (remoteTreeSha) {
    const t = await api(`/repos/${OWNER}/${REPO}/git/trees/${remoteTreeSha}?recursive=1`);
    if (t.ok) {
      const j = await t.json();
      for (const e of j.tree || []) if (e.type === 'blob') remoteBlobs.set(e.path, e.sha);
    }
  }
}

// отбираем только изменённые/новые файлы
const tree = [];
let unchanged = 0;
for (const rel of files) {
  const buf = await readFile(path.join(ROOT, rel));
  const sha = gitBlobSha(buf);
  if (remoteBlobs.get(rel) === sha) { unchanged++; continue; }
  const res = await api(`/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' })
  });
  if (!res.ok) throw new Error(`blob ${rel}: ${res.status} ${await res.text()}`);
  const j = await res.json();
  tree.push({ path: rel, mode: '100644', type: 'blob', sha: j.sha });
  console.log('  изменён:', rel);
  await new Promise(r => setTimeout(r, 120));
}

if (!tree.length) {
  console.log(`Нечего пушить: все ${files.length} файлов уже актуальны (${unchanged} без изменений)`);
  process.exit(0);
}

const tRes = await api(`/repos/${OWNER}/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ base_tree: remoteTreeSha || undefined, tree })
});
if (!tRes.ok) { console.error('TREE ERROR', tRes.status, await tRes.text()); process.exit(1); }
const treeSha = (await tRes.json()).sha;

const cRes = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({
    message: `TeikerJOB: обновление файлов (${tree.length})`,
    tree: treeSha,
    parents: headSha ? [headSha] : []
  })
});
if (!cRes.ok) { console.error('COMMIT ERROR', cRes.status, await cRes.text()); process.exit(1); }
const commitSha = (await cRes.json()).sha;

const uRes = await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: commitSha, force: true })
});
if (!uRes.ok) { console.error('REF ERROR', uRes.status, await uRes.text()); process.exit(1); }
console.log(`OK commit ${commitSha}: изменено ${tree.length}, без изменений ${unchanged}`);
