import { mkdir, copyFile, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = process.argv[2] ? resolve(process.argv[2]) : resolve(root, '_site');
// Give the entry point and all of its relative imports a common version.
// A cached module from a previous release cannot be mixed with new markup.
const names = ['app.mjs', 'input.mjs', 'workflow.mjs', 'styles.css',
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
await writeFile(resolve(out, 'index.html'), html.replace('./app.mjs', './' + folder + '/app.mjs')
  .replace('./styles.css', './' + folder + '/styles.css'));
console.log('Built SwiftGuard in ' + out);
