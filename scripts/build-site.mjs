import { mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '_site');
await mkdir(resolve(out, 'src'), { recursive: true });
for (const name of ['index.html', 'app.mjs', 'input.mjs', 'workflow.mjs', 'styles.css', 'mark.svg', 'package.svg', 'check.svg']) {
  await copyFile(resolve(root, 'site', name), resolve(out, name));
}
for (const name of ['check.mjs', 'github.mjs', 'swift.mjs']) {
  await copyFile(resolve(root, 'src', name), resolve(out, 'src', name));
}
console.log('Built SwiftGuard in _site');
