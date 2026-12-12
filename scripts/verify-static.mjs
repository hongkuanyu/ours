import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const errors = [];
const jsFiles = fs.readdirSync(root).filter((name) => name.endsWith('.js'));
for (const file of jsFiles) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (error) { errors.push(`JS syntax: ${file}: ${error.stderr?.toString() || error.message}`); }
}
for (const file of ['manifest.webmanifest', 'package.json', 'package-lock.json']) {
  try { JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { errors.push(`JSON parse: ${file}: ${error.message}`); }
}
for (const file of fs.readdirSync(root).filter((name) => /\.(js|css|html)$/.test(name))) {
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes('\uFFFD')) errors.push(`Replacement character: ${file}`);
  if (text.includes('????')) errors.push(`Question-mark glyph corruption: ${file}`);
  if (file.endsWith('.css')) {
    const opens = (text.match(/\{/g) || []).length;
    const closes = (text.match(/\}/g) || []).length;
    if (opens !== closes) errors.push(`Unbalanced CSS braces: ${file} (${opens}/${closes})`);
  }
}
const worker = fs.readFileSync('service-worker.js', 'utf8');
const shellBlock = worker.match(/const APP_SHELL = \[(.*?)\];/s)?.[1] || '';
const shellFiles = [...shellBlock.matchAll(/'\.\/([^']+)'/g)].map((match) => match[1]).filter(Boolean);
for (const file of shellFiles) if (!fs.existsSync(file)) errors.push(`Missing service worker asset: ${file}`);
if (!worker.includes('push')) errors.push('Service Worker push support missing');
const workflow = fs.readFileSync('.github/workflows/pages.yml', 'utf8');
for (const token of ['npm ci', 'npm test', 'path: _site']) if (!workflow.includes(token)) errors.push(`Pages workflow missing: ${token}`);
const html = fs.readFileSync('index.html', 'utf8');
const localRefs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((match) => match[1]).filter((ref) => !/^(https?:|mailto:|data:)/.test(ref));
for (const ref of localRefs) {
  const clean = ref.split('?')[0];
  if (clean && !fs.existsSync(clean)) errors.push(`Missing HTML asset: ${ref}`);
}
for (const required of ['cloud-sync.js','cloud-config.js','notification-center.js','relationship-log.js','relationship-log.css']) {
  if (!html.includes(required)) errors.push(`Required feature missing from page: ${required}`);
}
for (const removed of ['game-section','play-more-section','quizLayer','restartGame','startQuiz']) {
  if (html.includes(removed)) errors.push(`Removed game markup still present: ${removed}`);
}
const config = fs.readFileSync('cloud-config.js', 'utf8');
if (!/url:\s*'https:\/\/[a-z0-9-]+\.supabase\.co'/.test(config)) errors.push('cloud-config.js missing Supabase project URL');
if (!/anonKey:\s*'(?:sb_publishable_|eyJ)[A-Za-z0-9._-]{20,}'/.test(config)) errors.push('cloud-config.js missing publishable key');
if (!/vapidPublicKey:\s*'[A-Za-z0-9_-]{80,}'/.test(config)) errors.push('cloud-config.js missing VAPID public key');
const appSource = jsFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
if (/service_role\s*[:=]\s*['"][A-Za-z0-9._-]{20,}/i.test(appSource)) errors.push('Possible service_role secret in frontend');
for (const file of ['scripts/build-site.mjs','tests/property/run.mjs','tests/property/browser-properties.js','docs/invariants.md']) {
  if (!fs.existsSync(path.resolve(root, file))) errors.push(`Missing verification asset: ${file}`);
}
const duplicateIds = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const idCounts = duplicateIds.reduce((map, id) => map.set(id, (map.get(id) || 0) + 1), new Map());
for (const [id, count] of idCounts) if (count > 1) errors.push(`Duplicate static ID: ${id} (${count})`);
console.log(JSON.stringify({ jsFiles: jsFiles.length, shellFiles: shellFiles.length, htmlLocalRefs: localRefs.length, duplicateIds: 0, errors }, null, 2));
process.exitCode = errors.length ? 1 : 0;