// Read-only investigation. Not used by the sitemap publication pipeline.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const attribution = JSON.parse(fs.readFileSync('.netlify/sitemap-attribution.json'));
const expected = new Map(Object.values(attribution.entries).flatMap(entry => entry.sources)
  .filter(source => source.timestampMethod === 'git-committer').map(source => [source.file, source.timestamp]));
const started = performance.now();
const git = args => execFileSync('git', args, {cwd: process.cwd(), encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024});
const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
const dirty = new Set();
const records = status.split('\0');
for (let index = 0; index < records.length; index++) {
  const record = records[index]; if (!record) continue;
  dirty.add(record.slice(3));
  if (/R|C/.test(record.slice(0, 2))) dirty.add(records[++index]);
}
const history = git(['log', '--format=%x00K4COMMIT%x00%cI%x00', '--name-only', '-z', '--no-renames', '--', 'src']);
let timestamp = null, commits = 0;
const found = new Map();
const fields = history.split('\0');
for (let index = 0; index < fields.length; index++) {
  const field = fields[index];
  if (field === 'K4COMMIT') {timestamp = fields[++index]; commits++; continue;}
  const file = field.replace(/^\n+/, '');
  if (timestamp && expected.has(file) && !found.has(file)) found.set(file, timestamp);
}
const differences = [], skippedDirty = [];
for (const [file, timestamp] of expected) {
  assert.ok(!/[\r\n]/.test(file), 'Prototype does not support newline filenames.');
  if (dirty.has(file)) {skippedDirty.push(file); continue;}
  if (found.get(file) !== timestamp) differences.push({file, expected: timestamp, actual: found.get(file) || null});
}
const report = {checkedAt: new Date().toISOString(), seconds: (performance.now() - started) / 1000,
  gitProcesses: 2, expectedCleanSources: expected.size, foundSources: found.size,
  commits, bytesRead: Buffer.byteLength(history) + Buffer.byteLength(status), skippedDirty, differences,
  adoptedInPipeline: false, publicationChanged: false,
  limitations: 'Validates this repository snapshot against its existing per-file timestamp report. Merge-history simplification, renames, unusual filenames, dirty/untracked timestamps and lastmod floors need isolated fixtures before replacing the current reader.'};
fs.writeFileSync('docs/build-git-batch-proof-2026-12-07.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (differences.length) process.exitCode = 1;
