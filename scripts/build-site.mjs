import { mkdir, copyFile, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = process.argv[2] ? resolve(process.argv[2]) : resolve(root, '_site');
// Give the entry point and all of its relative imports a common version.
// A cached module from a previous release cannot be mixed with new markup.
const names = ['app.mjs', 'local.mjs', 'input.mjs', 'workflow.mjs', 'styles.css',
  'src/check.mjs', 'src/github.mjs', 'src/swift.mjs'];
const files = await Promise.all(names.map(name =>
  readFile(resolve(root, name.startsWith('src/') ? name : 'site/' + name))));
const hash = createHash('sha256');
for (const [i, data] of files.entries()) hash.update(names[i]).update('\0').update(data).update('\0');
const folder = 'assets/' + hash.digest('hex').slice(0, 20);
await rm(resolve(out, 'assets'), { recursive: true, force: true });
await mkdir(resolve(out, folder, 'src'), { recursive: true });
await Promise.all(names.map((name, i) => writeFile(resolve(out, folder, name), files[i])));
for (const name of ['mark.svg', 'package.svg', 'check.svg']) {
  await copyFile(resolve(root, 'site', name), resolve(out, name));
}
const html = await readFile(resolve(root, 'site/index.html'), 'utf8');
const base = 'https://saidi19.github.io/swiftguard/';
const pages = [
  ['index', 'SwiftPM checksum checker', 'Compare Package.swift binary checksums with GitHub release digests or calculate the SHA-256 of a local ZIP in your browser.'],
  ['checksum-mismatch', 'Fix a SwiftPM binary target checksum mismatch', 'Compare the manifest, original ZIP and hosted archive to find a wrong URL, swapped checksum or changed release file.'],
  ['missing-digest', 'Missing GitHub release digest or API limit', 'Understand an unknown SwiftPM checksum result and verify the archive when GitHub metadata is unavailable.'],
  ['xcframework-zip', 'Diagnose an invalid XCFramework ZIP', 'Inspect the bundle root, Info.plist and slice binaries before testing an XCFramework in a clean Swift consumer.'],
];
const locations = [];
for (const [page, title, description] of pages) {
  const url = base + (page === 'index' ? '' : page + '.html');
  const markup = page === 'index' ? html : html
    .replace(/  <script type="module".*<\/script>\n/, '')
    .replace(/  <main[\s\S]*?<\/main>/, await readFile(resolve(root, 'site', page + '.html'), 'utf8'));
  await writeFile(resolve(out, page + '.html'), markup
    .replaceAll('@title', title + ' | SwiftGuard').replaceAll('@description', description)
    .replaceAll('@url', url).replace('./app.mjs', './' + folder + '/app.mjs')
    .replace('./styles.css', './' + folder + '/styles.css'));
  locations.push('  <url><loc>' + url + '</loc></url>');
}
await writeFile(resolve(out, 'sitemap.xml'), [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...locations, '</urlset>', '',
].join('\n'));
console.log('Built SwiftGuard in ' + out);
