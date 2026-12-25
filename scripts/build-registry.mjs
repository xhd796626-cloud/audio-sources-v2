#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'plugins');
const REGISTRY_PATH = path.join(ROOT, 'registry.json');
const DESKTOP_REGISTRY_PATH = path.join(ROOT, 'desktop-registry.json');
const BACKUP_V2_DIR = path.resolve(ROOT, '..', 'private-plugin-backups', 'v2');
const RAW_BASE = 'https://raw.githubusercontent.com/xhd796626-cloud/audio-sources-v2/main';
const checkOnly = process.argv.includes('--check');

const PLUGIN_ORDER = [
  'src-netease-v2',
  'src-qq-v2',
  'src-bilibili-v2',
  'src-qishui-v2',
  'src-youtube-v2',
  'src-kuwo-migu-v2',
  'src-cross-unblock-v2',
];

function sha256Utf8(content) {
  return crypto.createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex').toLowerCase();
}

function checkStrictEs2019(pluginId, code) {
  const errors = [];
  try {
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', 'defineMelunePlugin', `"use strict";\n${code}\nreturn module.exports;`);
  } catch (err) {
    errors.push(`SyntaxError: ${err && err.message ? err.message : String(err)}`);
  }
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
  if (/\?\.(?!\d)/.test(stripped)) {
    errors.push('Contains ES2020 optional chaining (?.)');
  }
  if (/\?\?/.test(stripped)) {
    errors.push('Contains ES2020 nullish coalescing (??)');
  }
  if (/\\p\{[^}]+\}/i.test(code)) {
    errors.push('Contains ES2018 Unicode property regex (\\p{...})');
  }
  if (errors.length) {
    throw new Error(`[ES2019 GUARD FAILED] ${pluginId}:\n  - ${errors.join('\n  - ')}`);
  }
}

const dirs = fs
  .readdirSync(PLUGINS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const plugins = [];
let hasMismatch = false;

if (!checkOnly) {
  fs.mkdirSync(BACKUP_V2_DIR, { recursive: true });
}

for (const dir of dirs) {
  const pluginDir = path.join(PLUGINS_DIR, dir);
  const manifestPath = path.join(pluginDir, 'melune-plugin.json');
  if (!fs.existsSync(manifestPath)) continue;

  const rawManifestText = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(rawManifestText);

  const entry = manifest.entry || 'index.js';
  const entryPath = path.join(pluginDir, entry);
  if (!fs.existsSync(entryPath)) {
    throw new Error(`Missing entry file for ${dir}: ${entryPath}`);
  }

  const rawCode = fs.readFileSync(entryPath, 'utf8');
  const normalizedCode = rawCode.replace(/\r\n/g, '\n');
  if (!checkOnly && rawCode !== normalizedCode) {
    fs.writeFileSync(entryPath, normalizedCode, 'utf8');
  }

  checkStrictEs2019(manifest.id || dir, normalizedCode);

  const digest = sha256Utf8(normalizedCode);

  if (manifest.sha256 !== digest) {
    if (checkOnly) {
      console.error(`[SHA MISMATCH] ${manifest.id}: manifest=${manifest.sha256} actual=${digest}`);
      hasMismatch = true;
    } else {
      manifest.sha256 = digest;
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    }
  }

  const entryManifest = {
    ...manifest,
    sha256: digest,
    downloadUrl: `${RAW_BASE}/plugins/${dir}/${entry}`,
  };
  plugins.push(entryManifest);

  if (!checkOnly) {
    const bundle = {
      format: 'melune-ext-bundle/v1',
      exportedAt: new Date().toISOString(),
      manifest: {
        ...manifest,
        sha256: digest,
      },
      code: normalizedCode,
    };
    const outFile = path.join(BACKUP_V2_DIR, `${manifest.id}-v${manifest.version}.melune`);
    fs.writeFileSync(outFile, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
  }
}

plugins.sort((a, b) => {
  const ia = PLUGIN_ORDER.indexOf(a.id);
  const ib = PLUGIN_ORDER.indexOf(b.id);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return a.id.localeCompare(b.id);
});

const registry = {
  protocol: 'melune-registry/v1',
  schemaVersion: 2,
  id: 'xhd796626-cloud-audio-sources-v2',
  name: 'Audio Sources v2 · 模块化多源扩展仓库',
  maintainer: 'xhd796626-cloud',
  description: '模块化多平台音源扩展源（melune-ext/v1 + schemaVersion 2），含 6 大独立音源工作区与 1 款轻量跨源自动解灰桥，全部附带 SHA-256 强制校验与严格 ES2019 兼容门禁。',
  homepage: 'https://github.com/xhd796626-cloud/audio-sources-v2',
  updatedAt: new Date().toISOString().slice(0, 10),
  plugins,
};

const desktopPlugins = plugins.filter(
  (p) => !Array.isArray(p.platforms) || p.platforms.includes('desktop'),
);

const desktopRegistry = {
  protocol: 'melune-registry/v1',
  schemaVersion: 2,
  id: 'xhd796626-cloud-audio-sources-v2-desktop',
  name: 'Audio Sources v2 · 桌面端模块化扩展源',
  maintainer: 'xhd796626-cloud',
  description: '面向桌面端客户端的模块化多平台音源扩展源（melune-ext/v1 + schemaVersion 2），附带 SHA-256 校验与 ES2019 门禁。',
  homepage: 'https://github.com/xhd796626-cloud/audio-sources-v2',
  updatedAt: new Date().toISOString().slice(0, 10),
  plugins: desktopPlugins,
};

const serialized = `${JSON.stringify(registry, null, 2)}\n`;
const serializedDesktop = `${JSON.stringify(desktopRegistry, null, 2)}\n`;

if (checkOnly) {
  const existing = fs.existsSync(REGISTRY_PATH) ? fs.readFileSync(REGISTRY_PATH, 'utf8') : '';
  const parsedExisting = existing ? JSON.parse(existing) : null;
  if (!parsedExisting || JSON.stringify(parsedExisting.plugins) !== JSON.stringify(registry.plugins)) {
    console.error('[REGISTRY MISMATCH] registry.json is out of sync');
    hasMismatch = true;
  }
  const existingDesktop = fs.existsSync(DESKTOP_REGISTRY_PATH) ? fs.readFileSync(DESKTOP_REGISTRY_PATH, 'utf8') : '';
  const parsedDesktop = existingDesktop ? JSON.parse(existingDesktop) : null;
  if (!parsedDesktop || JSON.stringify(parsedDesktop.plugins) !== JSON.stringify(desktopRegistry.plugins)) {
    console.error('[REGISTRY MISMATCH] desktop-registry.json is out of sync');
    hasMismatch = true;
  }
  if (hasMismatch) process.exit(1);
  console.log(`Verified ${plugins.length} mobile/all & ${desktopPlugins.length} desktop v2 plugins cleanly.`);
} else {
  fs.writeFileSync(REGISTRY_PATH, serialized, 'utf8');
  fs.writeFileSync(DESKTOP_REGISTRY_PATH, serializedDesktop, 'utf8');
  console.log(`Built registry.json (${plugins.length}), desktop-registry.json (${desktopPlugins.length}) & .melune backups in ${BACKUP_V2_DIR}:`);
  for (const p of plugins) {
    console.log(`  - ${p.id}@${p.version} sha256=${p.sha256}`);
  }
}
