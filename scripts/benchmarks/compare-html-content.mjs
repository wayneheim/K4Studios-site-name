import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parse} from 'parse5';

const [before, after, reportFile] = process.argv.slice(2);
assert.ok(before && after && reportFile, 'Usage: before-dir after-dir report.json');
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.name.endsWith('.html')) files.push(path.relative(before, file));
  }
}
walk(before);
function content(html) {
  const text = [], links = [], headings = [];
  function visit(node) {
    if (['script', 'style', 'template', 'head'].includes(node.tagName)) return;
    const attrs = Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value]));
    // This component already shuffles preview thumbnails with Math.random().
    // Exclude only that named component, and report the exclusion explicitly.
    if (attrs.class?.split(/\s+/).includes('gallery-preview-strip')) return;
    if (node.nodeName === '#text') text.push(node.value);
    if (node.tagName === 'a') links.push(attrs.href || '');
    if (/^h[1-6]$/.test(node.tagName || '')) headings.push(node.tagName);
    for (const child of node.childNodes || []) visit(child);
  }
  // Parse actual noscript fallback elements too, rather than comparing their
  // raw HTML entity spelling as though it were visible body text.
  visit(parse(html, {scriptingEnabled: false}));
  return {text: text.join(' ').replace(/\s+/g, ' ').trim(), links: links.sort(), headings};
}
const differences = [], counts = {text: 0, links: 0, headings: 0};
for (const file of files) {
  const a = content(fs.readFileSync(path.join(before, file), 'utf8'));
  const b = content(fs.readFileSync(path.join(after, file), 'utf8'));
  for (const key of Object.keys(counts)) {
    if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
    counts[key]++;
    if (differences.length >= 200) continue;
    const row = {file, kind: key};
    if (key === 'text') {
      let first = 0;
      while (first < a.text.length && a.text[first] === b.text[first]) first++;
      row.before = a.text.slice(Math.max(0, first - 70), first + 170);
      row.after = b.text.slice(Math.max(0, first - 70), first + 170);
    } else {row.before = a[key]; row.after = b[key];}
    differences.push(row);
  }
}
const report = {before, after, htmlRoutes: files.length, passed: Object.values(counts).every(count => count === 0), counts,
  scope: 'Parsed body and noscript-fallback text with whitespace normalized, anchor destinations including query strings, and heading sequence across every physical HTML page. Script/style/template/head nodes excluded. Only the explicitly randomized gallery-preview-strip component is excluded; commercial metadata/JSON-LD are checked separately.', differences};
fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({htmlRoutes: report.htmlRoutes, passed: report.passed, counts}));
