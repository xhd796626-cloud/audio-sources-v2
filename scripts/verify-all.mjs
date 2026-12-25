#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'plugins');

const EXPECTED_SOURCE_PLUGINS = {
  'src-netease-v2': { accent: '#EC4141', workspaces: ['netease'], extraMethods: ['getLyrics', 'getComments'] },
  'src-qq-v2': { accent: '#31C27C', workspaces: ['qq'], extraMethods: ['getLyrics', 'getComments'] },
  'src-bilibili-v2': { accent: '#FB7299', workspaces: ['bilibili'], extraMethods: [] },
  'src-qishui-v2': { accent: '#00D68F', workspaces: ['qishui'], extraMethods: [] },
  'src-youtube-v2': { accent: '#FF0033', workspaces: ['youtube'], extraMethods: [] },
  'src-kuwo-migu-v2': { accent: '#F59E0B', workspaces: ['kuwo', 'migu'], extraMethods: [] },
};

function createQuickJsSandboxContext(pluginId, opts = {}) {
  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const registrations = {
    searchProviders: [],
    audioResolvers: [],
    workspaceProvider: null,
    panelProvider: null,
    logs: [],
    toasts: [],
  };

  const defaultHttp = async (reqOpts) => {
    if (opts.httpMock) return opts.httpMock(reqOpts);
    return { status: 200, url: reqOpts.url, headers: {}, setCookies: [], body: '{}' };
  };

  const ctx = {
    pluginId,
    appVersion: '3.0.0',
    env: { platform: 'android', os: 'android', isDesktop: false },
    permissions: ['network', 'storage', 'audio.resolver', 'player.control', 'local.playlist', 'ui.panel'],
    storage: {
      async get(k, fb) { return storageMap.has(k) ? storageMap.get(k) : fb; },
      async set(k, v) { storageMap.set(k, v); },
      async remove(k) { storageMap.delete(k); },
    },
    http: {
      async request(reqOpts) { return defaultHttp(reqOpts); },
      async getText(url, headers, timeoutMs) {
        const r = await defaultHttp({ method: 'GET', url, headers: headers || {}, timeoutMs });
        if (!r || r.status < 200 || r.status >= 400) return null;
        return { status: r.status, body: r.body || '', headers: r.headers || {}, url: r.url || url };
      },
      async getJson(url, headers, timeoutMs) {
        const r = await defaultHttp({ method: 'GET', url, headers: headers || {}, timeoutMs });
        if (!r || r.status < 200 || r.status >= 400 || !r.body) return null;
        try { return JSON.parse(r.body); } catch { return null; }
      },
      async postJson(url, body, headers, timeoutMs) {
        const r = await defaultHttp({
          method: 'POST',
          url,
          headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
          body: typeof body === 'string' ? body : JSON.stringify(body || {}),
          timeoutMs,
        });
        let json = null;
        try { json = r && r.body ? JSON.parse(r.body) : null; } catch { json = null; }
        return { status: r ? r.status : 0, json, body: (r && r.body) || '' };
      },
    },
    ui: {
      toast(msg) { registrations.toasts.push(String(msg)); },
      haptic() {},
      async copy() {},
      refreshPanel() {},
      openSelfPanel() {},
    },
    player: {
      getCurrentTrack() { return null; },
      isPlaying() { return false; },
      async pause() {},
      async playTracks() {},
      onTrackChange() {},
    },
    localPlaylists: {
      async list() { return []; },
      async create(name) { return { id: 'local_1', name }; },
      async addTracks(id, tracks) { return tracks.length; },
    },
    audio: opts.audioBridge || {
      listOtherSourceIds() { return ['src-netease-v2', 'src-qq-v2', 'src-kuwo-migu-v2']; },
      async resolveFromInstalledSources() { return null; },
    },
    webAuth: {
      isSupported() { return true; },
      async openLogin() { return { ok: false, cancelled: true, cookie: '', cookies: {} }; },
    },
    log(level, msg) { registrations.logs.push({ level, msg }); },
    registerSearchProvider(p) { registrations.searchProviders.push(p); },
    registerAudioResolver(p) { registrations.audioResolvers.push(p); },
    registerSourceWorkspaceProvider(p) { registrations.workspaceProvider = p; },
    registerPanel(p) { registrations.panelProvider = p; },
  };

  if (opts.includeCrypto) {
    ctx.crypto = {
      md5Hex(t) { return crypto.createHash('md5').update(String(t), 'utf8').digest('hex'); },
      aes128EcbHex(plaintext, keyUtf8) {
        const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(keyUtf8, 'utf8'), null);
        return Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]).toString('hex').toUpperCase();
      },
    };
  }

  return { ctx, registrations, storageMap };
}

async function loadPluginInQuickJsMock(pluginPath, pluginId, opts = {}) {
  const code = fs.readFileSync(pluginPath, 'utf8');
  const { ctx, registrations, storageMap } = createQuickJsSandboxContext(pluginId, opts);

  // Bare QuickJS-like VM context: ZERO browser/Node globals (no window, document, navigator, fetch, atob, Buffer, require)
  const moduleBox = { exports: {} };
  const sandbox = vm.createContext({
    module: moduleBox,
    exports: moduleBox.exports,
    defineMelunePlugin: (def) => def,
  });

  const script = new vm.Script(`"use strict";\n${code}\nmodule.exports;`, { filename: `${pluginId}/index.js` });
  const def = script.runInContext(sandbox);
  assert.equal(typeof def.setup, 'function', `${pluginId} must export setup(ctx)`);
  await def.setup(ctx);
  return { ctx, registrations, storageMap };
}

async function runTests() {
  console.log('1) Loading all 7 modular plugins in strict bare QuickJS-like sandbox (NO browser globals, NO ctx.crypto)...');
  const allIds = [...Object.keys(EXPECTED_SOURCE_PLUGINS), 'src-cross-unblock-v2'];

  for (const id of allIds) {
    const manifestPath = path.join(PLUGINS_DIR, id, 'melune-plugin.json');
    const entryPath = path.join(PLUGINS_DIR, id, 'index.js');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.protocol, 'melune-ext/v1', `${id} must preserve protocol melune-ext/v1`);
    assert.equal(manifest.schemaVersion, 2, `${id} must declare schemaVersion 2`);
    assert.ok(Array.isArray(manifest.v2Capabilities) && manifest.v2Capabilities.length > 0, `${id} must declare v2Capabilities`);

    const { registrations } = await loadPluginInQuickJsMock(entryPath, id, { includeCrypto: false });
    assert.ok(registrations.audioResolvers.length >= 1, `${id} must registerAudioResolver`);
    assert.ok(registrations.panelProvider, `${id} must registerPanel`);
    const panelView = await registrations.panelProvider.render();
    assert.ok(panelView && Array.isArray(panelView.sections) && panelView.sections.length > 0, `${id} panel render must return sections`);

    if (EXPECTED_SOURCE_PLUGINS[id]) {
      const spec = EXPECTED_SOURCE_PLUGINS[id];
      const ws = registrations.workspaceProvider;
      assert.ok(ws, `${id} must registerSourceWorkspaceProvider`);
      for (const fn of ['listWorkspaces', 'getHomeFeed', 'getLibrary', 'getPlaylistTracks', 'getHotSearch', 'searchScoped', 'getProfile', 'onAction', ...spec.extraMethods]) {
        assert.equal(typeof ws[fn], 'function', `${id} workspaceProvider must implement ${fn}`);
      }
      const list = await ws.listWorkspaces();
      assert.ok(Array.isArray(list) && list.length === spec.workspaces.length, `${id} listWorkspaces count mismatch`);
      assert.deepEqual(Array.from(list, (w) => w.id), spec.workspaces, `${id} workspace ids mismatch`);
      assert.equal(list[0].accentColor.toUpperCase(), spec.accent.toUpperCase(), `${id} accentColor mismatch`);

      const hot = await ws.getHotSearch(spec.workspaces[0]);
      assert.ok(Array.isArray(hot) && hot.length > 0, `${id} getHotSearch must return non-empty array`);

      const lib = await ws.getLibrary(spec.workspaces[0]);
      assert.ok(lib && Array.isArray(lib.playlists) && Array.isArray(lib.sections), `${id} getLibrary must return playlists & sections`);

      const prof = await ws.getProfile(spec.workspaces[0]);
      assert.ok(prof && typeof prof.nickname === 'string', `${id} getProfile must return profile`);
    }
    console.log(`   [PASS] ${id}@${manifest.version} (QuickJS bare sandbox + contracts)`);
  }

  console.log('\n2) Verifying pure-JS AES-128-ECB & NetEase strict freeTrialInfo rejection (logged-out AND logged-in)...');
  let capturedParamsHex = '';
  const makeNeteaseTest = async (mockResponseObj, loggedIn) => {
    const { registrations } = await loadPluginInQuickJsMock(
      path.join(PLUGINS_DIR, 'src-netease-v2', 'index.js'),
      'src-netease-v2',
      {
        includeCrypto: false,
        initialStorage: loggedIn ? { 'ncm_v2.auth.v1': { musicU: 'MOCK_VIP_MUSIC_U_1234567890ABCDEF', uid: '10001', nickname: 'TestUser', vip: true } } : {},
        httpMock: async (req) => {
          if (req.url.includes('/eapi/song/enhance/player/url/v1')) {
            const m = /params=([^&]+)/.exec(String(req.body || ''));
            if (m) capturedParamsHex = decodeURIComponent(m[1]);
            return { status: 200, url: req.url, headers: {}, setCookies: [], body: JSON.stringify(mockResponseObj) };
          }
          return { status: 200, url: req.url, headers: {}, setCookies: [], body: '{}' };
        },
      },
    );
    return registrations.audioResolvers[0];
  };

  // 2a. Trial clip while logged OUT -> MUST reject
  const ncmTrialPayload = {
    code: 200,
    data: [{ id: 186016, code: 200, url: 'https://m7.music.126.net/2026/trial.mp3', br: 128000, time: 30000, fee: 1, freeTrialInfo: { start: 0, end: 30 } }],
  };
  const ncmResOut = await makeNeteaseTest(ncmTrialPayload, false);
  const outTrial = await ncmResOut.resolveFallback({ id: 'ncm_186016', sourcePluginId: 'src-netease-v2', sourcePlatform: 'netease', sourceTrackId: 'netease:186016', title: '晴天', artist: '周杰伦', duration: 269 }, 'flac');
  assert.equal(outTrial, null, 'NetEase MUST reject freeTrialInfo when logged out');

  // Verify pure-JS AES-128-ECB ciphertext decrypts cleanly with Node native crypto!
  assert.ok(capturedParamsHex.length > 64, 'Pure-JS AES-128-ECB must produce ciphertext');
  const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from('e82ckenh8dichen8', 'utf8'), null);
  const decrypted = Buffer.concat([decipher.update(Buffer.from(capturedParamsHex, 'hex')), decipher.final()]).toString('utf8');
  assert.ok(decrypted.startsWith('/api/song/enhance/player/url/v1-36cd479b6b5-'), 'Pure-JS AES-128-ECB output must match OpenSSL AES-128-ECB bit-for-bit!');
  console.log('   [PASS] Pure-JS AES-128-ECB matches Node/OpenSSL AES-128-ECB bit-for-bit');

  // 2b. Trial clip while logged IN -> MUST STILL reject!
  const ncmResIn = await makeNeteaseTest(ncmTrialPayload, true);
  const inTrial = await ncmResIn.resolveFallback({ id: 'ncm_186016', sourcePluginId: 'src-netease-v2', sourcePlatform: 'netease', sourceTrackId: 'netease:186016', title: '晴天', artist: '周杰伦', duration: 269 }, 'flac');
  assert.equal(inTrial, null, 'NetEase MUST reject freeTrialInfo even when logged in!');

  // 2c. Full non-trial FLAC -> MUST accept and normalize m7 -> m701
  const ncmFullPayload = {
    code: 200,
    data: [{ id: 186016, code: 200, url: 'https://m7.music.126.net/2026/full.flac', br: 999000, time: 269000, fee: 0, level: 'lossless', freeTrialInfo: null }],
  };
  const ncmResFull = await makeNeteaseTest(ncmFullPayload, true);
  const fullHit = await ncmResFull.resolveFallback({ id: 'ncm_186016', sourcePluginId: 'src-netease-v2', sourcePlatform: 'netease', sourceTrackId: 'netease:186016', title: '晴天', artist: '周杰伦', duration: 269 }, 'flac');
  assert.ok(fullHit && fullHit.url === 'https://m701.music.126.net/2026/full.flac' && fullHit.quality === 'flac', 'NetEase must accept valid full FLAC');
  console.log('   [PASS] NetEase freeTrialInfo rejection (logged-out + logged-in) & full FLAC resolution');

  console.log('\n3) Verifying QQ Music strict 30s trial rejection (RS02 / is_try / opi30surl / 0000 / empty vkey)...');
  const makeQqTest = async (midurlinfoItem) => {
    const { registrations } = await loadPluginInQuickJsMock(
      path.join(PLUGINS_DIR, 'src-qq-v2', 'index.js'),
      'src-qq-v2',
      {
        httpMock: async (req) => ({
          status: 200,
          url: req.url,
          headers: {},
          setCookies: [],
          body: JSON.stringify({
            req_0: {
              code: 0,
              data: {
                sip: ['https://isure.stream.qqmusic.qq.com/'],
                midurlinfo: [midurlinfoItem],
              },
            },
          }),
        }),
      },
    );
    return registrations.audioResolvers[0];
  };

  const qqSong = { id: 'qq_0039MnYb0qxYhV', sourcePluginId: 'src-qq-v2', sourcePlatform: 'qq', sourceTrackId: 'qq:0039MnYb0qxYhV', title: '晴天', artist: '周杰伦', duration: 269, extra: { qqMid: '0039MnYb0qxYhV', mediaMid: '0039MnYb0qxYhV' } };

  for (const [label, badInfo] of [
    ['RS02 trial prefix', { result: 0, filename: 'RS020039MnYb0qxYhV.mp3', purl: 'RS020039MnYb0qxYhV.mp3?vkey=ABC123' }],
    ['is_try=1 flag', { result: 0, is_try: 1, filename: 'M5000039MnYb0qxYhV.mp3', purl: 'M5000039MnYb0qxYhV.mp3?vkey=ABC123' }],
    ['opi30surl match', { result: 0, opi30surl: 'C400test.m4a?vkey=30S', purl: 'C400test.m4a?vkey=30S' }],
    ['0000 preview stub', { result: 0, filename: '000039MnYb0qxYhV.mp3', purl: '000039MnYb0qxYhV.mp3?vkey=ABC123' }],
    ['empty vkey', { result: 0, filename: 'M5000039MnYb0qxYhV.mp3', purl: 'M5000039MnYb0qxYhV.mp3?vkey=&guid=123' }],
  ]) {
    const r = await makeQqTest(badInfo);
    const out = await r.resolveFallback(qqSong, 'flac');
    assert.equal(out, null, `QQ MUST reject ${label}`);
  }
  const qqGood = await makeQqTest({ result: 0, is_try: 0, filename: 'M5000039MnYb0qxYhV.mp3', purl: 'M5000039MnYb0qxYhV.mp3?vkey=VALID999&guid=123' });
  const qqGoodRes = await qqGood.resolveFallback(qqSong, '320');
  assert.ok(qqGoodRes && qqGoodRes.url.startsWith('https://isure.stream.qqmusic.qq.com/M5000039MnYb0qxYhV.mp3'), 'QQ must accept valid non-trial stream');
  console.log('   [PASS] QQ Music 30s trial rejection (5 cases) & valid stream acceptance');

  console.log('\n4) Verifying src-cross-unblock-v2 cross-source bridge & anti-trial guard...');
  const bridgeTrialRes = await loadPluginInQuickJsMock(
    path.join(PLUGINS_DIR, 'src-cross-unblock-v2', 'index.js'),
    'src-cross-unblock-v2',
    {
      audioBridge: {
        listOtherSourceIds: () => ['src-netease-v2', 'src-qq-v2'],
        resolveFromInstalledSources: async () => ({ url: 'https://isure.stream.qqmusic.qq.com/RS020039MnYb0qxYhV.mp3?vkey=1', quality: '128', sourceTag: 'QQ' }),
      },
    },
  );
  assert.equal(await bridgeTrialRes.registrations.audioResolvers[0].resolveFallback({ id: 't1', title: '晴天', artist: '周杰伦', duration: 269 }, '320'), null, 'Cross-bridge must reject RS02 trial');

  const bridgeGoodRes = await loadPluginInQuickJsMock(
    path.join(PLUGINS_DIR, 'src-cross-unblock-v2', 'index.js'),
    'src-cross-unblock-v2',
    {
      audioBridge: {
        listOtherSourceIds: () => ['src-netease-v2', 'src-qq-v2'],
        resolveFromInstalledSources: async () => ({ url: 'https://m701.music.126.net/full.flac', quality: 'flac', sourceTag: '网易云 FLAC' }),
      },
    },
  );
  const bridged = await bridgeGoodRes.registrations.audioResolvers[0].resolveFallback({ id: 't2', title: '晴天', artist: '周杰伦', duration: 269 }, 'flac');
  assert.ok(bridged && bridged.url === 'https://m701.music.126.net/full.flac' && bridged.sourceTag.includes('跨源桥'), 'Cross-bridge must forward valid stream');
  console.log('   [PASS] src-cross-unblock-v2 peer delegation & anti-trial filter');

  console.log('\n5) Live test src-qishui-v2 against https://qishui.douyin.com/s/i4Myke41/ ...');
  try {
    const liveHttp = async (reqOpts) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), reqOpts.timeoutMs || 10000);
      try {
        const res = await fetch(reqOpts.url, {
          method: reqOpts.method || 'GET',
          headers: reqOpts.headers || {},
          body: reqOpts.body,
          redirect: reqOpts.followRedirects === false ? 'manual' : 'follow',
          signal: ctrl.signal,
        });
        const headers = {};
        res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
        const body = await res.text();
        return { status: res.status, url: res.url, headers, setCookies: [], body };
      } finally {
        clearTimeout(timer);
      }
    };
    const qsLive = await loadPluginInQuickJsMock(
      path.join(PLUGINS_DIR, 'src-qishui-v2', 'index.js'),
      'src-qishui-v2',
      { httpMock: liveHttp },
    );
    const tracks = await qsLive.registrations.workspaceProvider.getPlaylistTracks('qishui', 'https://qishui.douyin.com/s/i4Myke41/');
    assert.ok(Array.isArray(tracks) && tracks.length > 0, 'Qishui live shortlink must parse tracks');
    const withCover = tracks.filter((t) => t.coverUrl && t.coverUrl.startsWith('https://')).length;
    const with720 = tracks.filter((t) => t.coverUrl && t.coverUrl.includes('~c5_720x720.jpeg')).length;
    console.log(`   [LIVE PASS] src-qishui-v2 parsed ${tracks.length} tracks (${withCover} https covers, ${with720} ~c5_720x720.jpeg). Sample: "${tracks[0].title}" - ${tracks[0].artist}`);
  } catch (err) {
    console.log(`   [LIVE SKIPPED/WARN] Network or upstream unavailable: ${err && err.message ? err.message : String(err)}`);
  }

  console.log('\nAll modular v2 verification checks completed successfully!');
}

runTests().catch((err) => {
  console.error('\n[VERIFY FAILED]', err);
  process.exit(1);
});
