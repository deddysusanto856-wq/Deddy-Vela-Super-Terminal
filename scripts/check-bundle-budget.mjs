#!/usr/bin/env node
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {gzipSync} from 'node:zlib';

const directory = path.resolve(process.argv[2] ?? 'dist/assets');
const maxRawBytes = 1024 * 1024;
const maxGzipBytes = 350 * 1024;

async function collectJavaScript(dir) {
  const out = [];
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await collectJavaScript(absolute));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(absolute);
  }
  return out;
}

const files = await collectJavaScript(directory);
if (files.length === 0) {
  throw new Error(`No JavaScript chunks found under ${directory}`);
}

const results = [];
for (const file of files) {
  const bytes = await readFile(file);
  const rawBytes = bytes.byteLength;
  const gzipBytes = gzipSync(bytes, {level: 9}).byteLength;
  results.push({file: path.relative(process.cwd(), file), rawBytes, gzipBytes});
}

const exceeded = results.filter((item) => item.rawBytes > maxRawBytes || item.gzipBytes > maxGzipBytes);
for (const item of results.sort((a,b) => b.gzipBytes-a.gzipBytes)) {
  console.log(`${item.gzipBytes.toString().padStart(7)} gzip / ${item.rawBytes.toString().padStart(8)} raw  ${item.file}`);
}
console.log(`Bundle budget: ${files.length} JS chunks; raw <= ${maxRawBytes} bytes; gzip <= ${maxGzipBytes} bytes.`);
if (exceeded.length) {
  console.error('Bundle budget exceeded:', exceeded);
  process.exit(1);
}
console.log('Bundle transfer budget passed.');
