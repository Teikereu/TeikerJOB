// Создание GitHub Release и загрузка APK-ассета через API (без git).
// node scripts/create-release.mjs <путь-к-apk>
import { readFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OWNER = 'Teikereu';
const REPO = 'TeikerJOB';

const token = execSync('gh auth token', { encoding: 'utf8' }).trim();
const api = (url, opts = {}) => fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
  ...opts,
  headers: {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'teikerjob-release',
    ...(opts.headers || {})
  }
});

const version = JSON.parse(await readFile(path.join(ROOT, 'www/version.json'), 'utf8')).version.trim();
const tag = `v${version}`;
const apkPath = process.argv[2] || path.resolve(ROOT, '..', `TeikerJOB-${version}.apk`);
const apk = await readFile(apkPath);
const notes = await readFile(path.join(ROOT, 'release-notes.md'), 'utf8');
console.log(`Релиз ${tag}, APK ${apk.length} байт`);

// найти или создать релиз
let rel = null;
const existing = await api(`/repos/${OWNER}/${REPO}/releases/tags/${tag}`);
if (existing.ok) rel = await existing.json();
else {
  const r = await api(`/repos/${OWNER}/${REPO}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      name: `TeikerJOB ${version}`,
      body: notes,
      target_commitish: 'main',
      draft: false,
      prerelease: false,
      make_latest: 'true'
    })
  });
  if (!r.ok) { console.error('CREATE RELEASE ERROR', r.status, await r.text()); process.exit(1); }
  rel = await r.json();
}
console.log('release id', rel.id, rel.html_url);

// заменить ассет, если уже есть
const assets = rel.assets || [];
const old = assets.find(a => a.name === `TeikerJOB-${version}.apk`);
if (old) {
  await api(`/repos/${OWNER}/${REPO}/releases/assets/${old.id}`, { method: 'DELETE' });
  console.log('старый ассет удалён');
}

const up = await fetch(`https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${rel.id}/assets?name=${encodeURIComponent(`TeikerJOB-${version}.apk`)}`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/vnd.android.package-archive',
    'User-Agent': 'teikerjob-release'
  },
  body: apk
});
if (!up.ok) { console.error('UPLOAD ERROR', up.status, await up.text()); process.exit(1); }
const asset = await up.json();
console.log('ASSET', asset.name, asset.size, asset.browser_download_url);

// перечитать latest
const latest = await api(`/repos/${OWNER}/${REPO}/releases/latest`);
if (latest.ok) {
  const l = await latest.json();
  console.log('LATEST', l.tag_name, (l.assets || []).map(a => a.name).join(', '));
}
