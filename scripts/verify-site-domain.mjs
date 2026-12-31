#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteConfig = JSON.parse(readFileSync(path.join(root, 'site.config.json'), 'utf8'));
const productionOrigin = new URL(siteConfig.productionOrigin).origin;
const productionHost = new URL(productionOrigin).host;
const read = (file) => readFileSync(path.join(root, file), 'utf8');

assert.equal(new URL(siteConfig.productionOrigin).protocol, 'https:', 'Production origin must use HTTPS');
assert.equal(siteConfig.productionOrigin, productionOrigin, 'productionOrigin must be a clean origin without path or trailing slash');

const html = read('index.html');
assert.equal((html.match(/__PRODUCTION_ORIGIN__/g) ?? []).length, 2, 'HTML must contain exactly two production-origin placeholders');
assert.match(html, /rel="canonical" href="__PRODUCTION_ORIGIN__\/"(?:\s|>)/, 'Canonical URL placeholder is missing');
assert.match(html, /property="og:url" content="__PRODUCTION_ORIGIN__\/"(?:\s|>)/, 'Open Graph URL placeholder is missing');

const viteConfig = read('vite.config.ts');
assert.match(viteConfig, /site\.config\.json/, 'Vite must read the central site configuration');
assert.match(viteConfig, /replaceAll\('__PRODUCTION_ORIGIN__'/, 'Vite must inject the configured production origin into HTML');

const apiVerifier = read('scripts/verify-api-sync.mjs');
assert.match(apiVerifier, /site\.config\.json/, 'API verifier must read the central site configuration');
assert.match(apiVerifier, /new URL\(siteConfig\.productionOrigin\)\.origin/, 'API verifier default must use the configured production origin');

const readme = read('README.md');
const readmeDomain = readme.match(/^Domain produksi aktif:\s*(\S+)\s*$/m)?.[1];
assert.equal(readmeDomain, productionOrigin, 'README production domain does not match site.config.json');

const packageJson = JSON.parse(read('package.json'));
const metadata = JSON.parse(read('metadata.json'));
assert.equal(metadata.version, packageJson.version, 'metadata.json version must match package.json');
assert.ok(readme.includes(`Versi: ${packageJson.version}`), 'README version must match package.json');

const ignoredDirectories = new Set(['.git', '.vercel', 'node_modules', 'dist', 'coverage', 'audit']);
const textExtensions = new Set(['.md', '.html', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.yml', '.yaml', '.toml', '.sh', '.env', '.example', '.txt']);
const staleDomains = [];

function scanDirectory(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) scanDirectory(path.join(directory, entry.name));
      continue;
    }

    const filePath = path.join(directory, entry.name);
    const extension = path.extname(entry.name).toLowerCase();
    if (!textExtensions.has(extension) && !['.env.example', '.npmrc', '.gitignore', '.dockerignore', '.vercelignore'].includes(entry.name)) continue;
    if (!statSync(filePath).isFile()) continue;

    const content = readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const matches = lines[index].match(/[a-z0-9.-]+\.vercel\.app/gi) ?? [];
      for (const host of matches) {
        if (host.toLowerCase() !== productionHost.toLowerCase()) {
          staleDomains.push(`${path.relative(root, filePath)}:${index + 1} -> ${host}`);
        }
      }
    }
  }
}

scanDirectory(root);
assert.deepEqual(staleDomains, [], `Non-production Vercel domains remain in repository:\\n${staleDomains.join('\\n')}`);

console.log(`Domain consistency passed: ${productionOrigin}`);
console.log('Canonical, Open Graph, API verifier default, README, metadata version, and repository host scan are consistent.');
