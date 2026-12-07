// Opt-in local benchmark implementation. The production build still uses the
// original sanitizer. Both share the exact transformation and exclusion rules.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
const { sanitizePublicText, shouldScan } = createRequire(import.meta.url)('./sanitize-public-output.cjs');
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  concurrency: { type: 'string', default: '16' }, 'dry-run': { type: 'boolean', default: false },
} });
const concurrency = Number(values.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) throw Error('Concurrency must be 1–64.');
const directory = path.resolve(positionals[0] || 'dist');
const root = path.resolve(import.meta.dirname, '..');
if (!directory.startsWith(root + path.sep)) throw Error('Sanitizer target must stay within this repository.');
const started = performance.now(), initialCpu = process.cpuUsage();
const files = [];
async function walk(folder) {
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) await walk(file);
    else if (entry.isFile() && shouldScan(file)) files.push(file);
  }
}
await walk(directory);
const enumerationMilliseconds = performance.now() - started;
let cursor = 0, changed = 0, bytes = 0;
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (cursor < files.length) {
    const file = files[cursor++], original = await fs.readFile(file, 'utf8');
    bytes += Buffer.byteLength(original);
    const sanitized = sanitizePublicText(original);
    if (sanitized !== original) {
      changed++;
      if (!values['dry-run']) await fs.writeFile(file, sanitized);
    }
  }
}));
const cpu = process.cpuUsage(initialCpu);
console.log(JSON.stringify({ sanitizer: 'bounded-async-opt-in', directory, concurrency, dryRun: values['dry-run'],
  files: files.length, bytes, changedFiles: changed, enumerationMilliseconds,
  totalMilliseconds: performance.now() - started, cpuMilliseconds: (cpu.user + cpu.system) / 1000 }));
