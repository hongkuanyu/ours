import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { transform } from 'esbuild';

const root = process.cwd();
const preview = process.argv.includes('--preview');
const outDir = path.resolve(root, preview ? 'output/pwa' : '_site');
if (!outDir.startsWith(root + path.sep)) throw new Error('Refusing to write outside workspace');

const cssFiles = [
  'styles.css', 'third-pass.css', 'life-tools.css', 'app-shell.css', 'liquid-dock.css',
  'together-plus.css', 'relationship-log.css', 'cloud-sync.css', 'notification-center.css', 'time.css', 'ours.css', 'home.css',
];
const jsFiles = [
  'config.js', 'cloud-config.js', 'menu-extra.js', 'store.js', 'profile.js', 'app.js',
  'relationship-log.js', 'time.js', 'features.js', 'second-pass.js', 'third-pass.js', 'life-tools.js', 'liquid-dock.js',
  'app-shell.js', 'together-plus.js', 'node_modules/qrcode-generator/dist/qrcode.js',
  'pairing.js', 'cloud-sync.js', 'notification-center.js', 'home.js',
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

function copyTree(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else fs.copyFileSync(from, to);
  }
}

const cssSource = cssFiles.map((file) => `/* ${file} */\n${fs.readFileSync(file, 'utf8')}`).join('\n');
const cssBuilt = await transform(cssSource, {
  loader: 'css', minify: true, legalComments: 'none', target: 'es2020',
});
fs.writeFileSync(path.join(outDir, 'bundle.css'), cssBuilt.code, 'utf8');

const localOnly = new Set(['notification-center.js','cloud-config.js','node_modules/qrcode-generator/dist/qrcode.js']);
const sources = preview ? jsFiles.filter(file => !localOnly.has(file))
  .map(file => file === 'cloud-sync.js' ? 'scripts/preview-local.js' : file) : jsFiles;
const jsSource = sources.map((file) => `/* ${file} */\n${fs.readFileSync(file, 'utf8')}`).join('\n;\n');
if (preview && /supabase\.co|ours_push_record/.test(jsSource)) throw Error('Unexpected cloud code in preview');
const jsBuilt = await transform(jsSource, {
  loader: 'js',
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: true,
  legalComments: 'none',
  target: 'es2020',
  charset: 'utf8',
});
fs.writeFileSync(path.join(outDir, 'bundle.js'), jsBuilt.code, 'utf8');
execFileSync(process.execPath, ['--check', path.join(outDir, 'bundle.js')], { stdio: 'pipe' });

let html = fs.readFileSync('index.html', 'utf8');
const cssPattern = new RegExp(`\\s*<link rel="stylesheet" href="(?:${cssFiles.map((file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})"\\s*\\/>`, 'g');
const scriptPattern = new RegExp(`\\s*<script src="(?:${jsFiles.map((file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})" defer><\\/script>`, 'g');
if (preview) {
  html = html.replace('<title>OURS', '<title>本机预览 · OURS')
    .replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n  <meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'self\'; img-src \'self\' data: blob:; style-src \'self\' \'unsafe-inline\'; worker-src \'self\' blob:; object-src \'none\'; form-action \'none\'" />');
}
html = html.replace(cssPattern, '');
html = html.replace(scriptPattern, '');
html = html.replace('  <meta name="apple-mobile-web-app-status-bar-style" content="default" />', '  <meta name="apple-mobile-web-app-status-bar-style" content="default" />\n  <link rel="stylesheet" href="bundle.css" />');
html = html.replace('</head>', '  <script src="bundle.js" defer></script>\n</head>');
if (html.includes('styles.css') || html.includes('app.js')) throw new Error('Source assets remained in production HTML');
fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');

for (const file of ['manifest.webmanifest', 'robots.txt', '.nojekyll']) {
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(outDir, file));
}
if (preview) {
  const file = path.join(outDir, 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({...manifest, name:'OURS · 本机预览', short_name:'OURS 预览'}, null, 2));
}
copyTree(path.resolve(root, 'assets'), path.join(outDir, 'assets'));

const vendor='node_modules/@zip.js/zip.js';
fs.copyFileSync(path.join(vendor,'dist/zip-core.min.js'),path.join(outDir,'assets/zip-core.min.js'));
fs.copyFileSync(path.join(vendor,'LICENSE'),path.join(outDir,'assets/zip-license.txt'));
const assetFiles = [];
function collectAssets(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) collectAssets(path.join(dir, entry.name), rel);
    else assetFiles.push(`./assets/${rel}`);
  }
}
collectAssets(path.join(outDir, 'assets'));
assetFiles.sort();
const bundleFiles = ['bundle.css', 'bundle.js'];
const hash = crypto.createHash('sha256');
hash.update(fs.readFileSync('service-worker.js'));
for (const file of [...bundleFiles, 'index.html', 'manifest.webmanifest', ...assetFiles.map((f) => f.replace(/^\.\//, ''))]) {
  hash.update(fs.readFileSync(path.join(outDir, file)));
}
const contentHash = hash.digest('hex').slice(0, 10);
const shell = ['./', './index.html', './bundle.css', './bundle.js', './manifest.webmanifest', ...assetFiles];
let worker = fs.readFileSync('service-worker.js', 'utf8');
worker = worker.replace(/const CACHE_NAME = '[^']+';/, `const CACHE_NAME = 'ours-supper-${contentHash}';`);
worker = worker.replace(/const APP_SHELL = \[[\s\S]*?\];/, `const APP_SHELL = ${JSON.stringify(shell, null, 2)};`);
fs.writeFileSync(path.join(outDir, 'service-worker.js'), worker, 'utf8');

const report = [];
for (const file of ['index.html', 'bundle.css', 'bundle.js', 'service-worker.js']) {
  const body = fs.readFileSync(path.join(outDir, file));
  report.push({ file, bytes: body.length, gzip: zlib.gzipSync(body, { level: 9 }).length });
}
console.log(JSON.stringify({ cacheName: `ours-supper-${contentHash}`, files: report }, null, 2));
