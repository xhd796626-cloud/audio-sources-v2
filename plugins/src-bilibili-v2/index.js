// src-bilibili-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Standalone Bilibili Audio modular source workspace, DASH 192K/Hi-Res resolver, fav folders & QR/H5 WebAuth.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-bilibili-v2';
    var WORKSPACE_ID = 'bilibili';
    var ACCENT_COLOR = '#FB7299';
    var STORAGE_AUTH = 'bili_v2.auth.v1';
    var STORAGE_PREFS = 'bili_v2.prefs.v1';
    var STORAGE_FAVS = 'bili_v2.favs.v1';
    var STORAGE_SAVED_BV = 'bili_v2.saved_bv.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
    var BILI_REFERER = 'https://www.bilibili.com/';
    var VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱)/i;

    var MIXIN_KEY_ENC_TAB = [
      46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
      27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
      37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
      22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
    ];

    var ZONES = [
      { id: '3', label: 'B站音乐总榜', sub: '音乐区全站实时排行', color: 'linear-gradient(135deg, #FB7299, #FF9DB5)', coverUrl: '' },
      { id: '130', label: '音乐综合精选', sub: '高能二创与现场合集', color: 'linear-gradient(135deg, #00A1D6, #38BDF8)', coverUrl: '' },
      { id: '31', label: '人气翻唱榜', sub: '宝藏唱见高燃翻唱', color: 'linear-gradient(135deg, #F43F5E, #FB7185)', coverUrl: '' },
      { id: '30', label: 'VOCALOID·UTAU', sub: '虚拟歌姬与术力口', color: 'linear-gradient(135deg, #8B5CF6, #C084FC)', coverUrl: '' }
    ];

    var FALLBACK_HOT_WORDS = ['音乐现场', 'VOCALOID', '翻唱', '动漫OST', '纯音乐', '周杰伦', 'YOASOBI', '米津玄师', '粤语经典', '电音'];

    function delay(ms) {
      if (typeof setTimeout !== 'function') return Promise.resolve();
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function normalizeHttps(u) {
      var s = String(u || '').trim();
      if (!s) return '';
      if (s.indexOf('//') === 0) return 'https:' + s;
      return s.replace(/^http:\/\//i, 'https://');
    }

    function cleanHtml(s) {
      return String(s || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;|&apos;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
    }

    function parseClockSec(text) {
      if (typeof text === 'number' && isFinite(text)) return Math.max(0, Math.round(text));
      var parts = String(text || '').trim().split(':').map(function (n) { return parseInt(n, 10) || 0; });
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return 0;
    }

    function getTimeGreeting() {
      var h = new Date().getHours();
      if (h < 6) return '夜深了';
      if (h < 12) return '早安';
      if (h < 18) return '午后好';
      return '晚上好';
    }

    function utf8ToBytes(str) {
      var s = String(str || '');
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var code = s.charCodeAt(i);
        if (code < 0x80) bytes.push(code);
        else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
          var next = s.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            var cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
            bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
            i += 1;
            continue;
          }
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }
      return bytes;
    }

    function pureMd5Hex(input) {
      if (ctx.crypto && typeof ctx.crypto.md5Hex === 'function') {
        return String(ctx.crypto.md5Hex(String(input || ''))).toLowerCase();
      }
      var bytes = utf8ToBytes(String(input || ''));
      var len = bytes.length;
      var x = [];
      for (var i = 0; i < len; i += 1) x[i >> 2] |= (bytes[i] & 0xff) << ((i % 4) * 8);
      x[len >> 2] |= 0x80 << ((len % 4) * 8);
      var bitLen = len * 8;
      var wordCount = (((len + 8) >> 6) + 1) * 16;
      x[wordCount - 2] = bitLen & 0xffffffff;
      x[wordCount - 1] = Math.floor(bitLen / 4294967296);
      function add(a, b) { var l = (a & 0xffff) + (b & 0xffff); return (((a >> 16) + (b >> 16) + (l >> 16)) << 16) | (l & 0xffff); }
      function rol(n, c) { return (n << c) | (n >>> (32 - c)); }
      function cmn(q, a, b, xk, s, t) { return add(rol(add(add(a, q), add(xk || 0, t)), s), b); }
      function ff(a, b, c, d, xk, s, t) { return cmn((b & c) | (~b & d), a, b, xk, s, t); }
      function gg(a, b, c, d, xk, s, t) { return cmn((b & d) | (c & ~d), a, b, xk, s, t); }
      function hh(a, b, c, d, xk, s, t) { return cmn(b ^ c ^ d, a, b, xk, s, t); }
      function ii(a, b, c, d, xk, s, t) { return cmn(c ^ (b | ~d), a, b, xk, s, t); }
      var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
      for (var k = 0; k < wordCount; k += 16) {
        var oa = a, ob = b, oc = c, od = d;
        a = ff(a, b, c, d, x[k + 0], 7, -680876936); d = ff(d, a, b, c, x[k + 1], 12, -389564586);
        c = ff(c, d, a, b, x[k + 2], 17, 606105819); b = ff(b, c, d, a, x[k + 3], 22, -1044525330);
        a = ff(a, b, c, d, x[k + 4], 7, -176418897); d = ff(d, a, b, c, x[k + 5], 12, 1200080426);
        c = ff(c, d, a, b, x[k + 6], 17, -1473231341); b = ff(b, c, d, a, x[k + 7], 22, -45705983);
        a = ff(a, b, c, d, x[k + 8], 7, 1770035416); d = ff(d, a, b, c, x[k + 9], 12, -1958414417);
        c = ff(c, d, a, b, x[k + 10], 17, -42063); b = ff(b, c, d, a, x[k + 11], 22, -1990404162);
        a = ff(a, b, c, d, x[k + 12], 7, 1804603682); d = ff(d, a, b, c, x[k + 13], 12, -40341101);
        c = ff(c, d, a, b, x[k + 14], 17, -1502002290); b = ff(b, c, d, a, x[k + 15], 22, 1236535329);
        a = gg(a, b, c, d, x[k + 1], 5, -165796510); d = gg(d, a, b, c, x[k + 6], 9, -1069501632);
        c = gg(c, d, a, b, x[k + 11], 14, 643717713); b = gg(b, c, d, a, x[k + 0], 20, -373897302);
        a = gg(a, b, c, d, x[k + 5], 5, -701558691); d = gg(d, a, b, c, x[k + 10], 9, 38016083);
        c = gg(c, d, a, b, x[k + 15], 14, -660478335); b = gg(b, c, d, a, x[k + 4], 20, -405537848);
        a = gg(a, b, c, d, x[k + 9], 5, 568446438); d = gg(d, a, b, c, x[k + 14], 9, -1019803690);
        c = gg(c, d, a, b, x[k + 3], 14, -187363961); b = gg(b, c, d, a, x[k + 8], 20, 1163531501);
        a = gg(a, b, c, d, x[k + 13], 5, -1444681467); d = gg(d, a, b, c, x[k + 2], 9, -51403784);
        c = gg(c, d, a, b, x[k + 7], 14, 1735328473); b = gg(b, c, d, a, x[k + 12], 20, -1926607734);
        a = hh(a, b, c, d, x[k + 5], 4, -378558); d = hh(d, a, b, c, x[k + 8], 11, -2022574463);
        c = hh(c, d, a, b, x[k + 11], 16, 1839030562); b = hh(b, c, d, a, x[k + 14], 23, -35309556);
        a = hh(a, b, c, d, x[k + 1], 4, -1530992060); d = hh(d, a, b, c, x[k + 4], 11, 1272893353);
        c = hh(c, d, a, b, x[k + 7], 16, -155497632); b = hh(b, c, d, a, x[k + 10], 23, -1094730640);
        a = hh(a, b, c, d, x[k + 13], 4, 681279174); d = hh(d, a, b, c, x[k + 0], 11, -358537222);
        c = hh(c, d, a, b, x[k + 3], 16, -722521979); b = hh(b, c, d, a, x[k + 6], 23, 76029189);
        a = hh(a, b, c, d, x[k + 9], 4, -640364487); d = hh(d, a, b, c, x[k + 12], 11, -421815835);
        c = hh(c, d, a, b, x[k + 15], 16, 530742520); b = hh(b, c, d, a, x[k + 2], 23, -995338651);
        a = ii(a, b, c, d, x[k + 0], 6, -198630844); d = ii(d, a, b, c, x[k + 7], 10, 1126891415);
        c = ii(c, d, a, b, x[k + 14], 15, -1416354905); b = ii(b, c, d, a, x[k + 5], 21, -57434055);
        a = ii(a, b, c, d, x[k + 12], 6, 1700485571); d = ii(d, a, b, c, x[k + 3], 10, -1894986606);
        c = ii(c, d, a, b, x[k + 10], 15, -1051523); b = ii(b, c, d, a, x[k + 1], 21, -2054922799);
        a = ii(a, b, c, d, x[k + 8], 6, 1873313359); d = ii(d, a, b, c, x[k + 15], 10, -30611744);
        c = ii(c, d, a, b, x[k + 6], 15, -1560198380); b = ii(b, c, d, a, x[k + 13], 21, 1309151649);
        a = ii(a, b, c, d, x[k + 4], 6, -145523070); d = ii(d, a, b, c, x[k + 11], 10, -1120210379);
        c = ii(c, d, a, b, x[k + 2], 15, 718787259); b = ii(b, c, d, a, x[k + 9], 21, -343485551);
        a = add(a, oa); b = add(b, ob); c = add(c, oc); d = add(d, od);
      }
      var words = [a, b, c, d], hex = '', chs = '0123456789abcdef';
      for (var w = 0; w < 4; w += 1) {
        for (var j = 0; j < 4; j += 1) {
          var bv = (words[w] >>> (j * 8)) & 0xff;
          hex += chs.charAt((bv >>> 4) & 0x0f) + chs.charAt(bv & 0x0f);
        }
      }
      return hex;
    }

    function normCmp(s) {
      return String(s || '')
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】|《[^》]*》/g, ' ')
        .replace(/[^0-9a-z\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, '')
        .trim();
    }

    function scoreTrackMatch(wantTitle, wantArtist, wantDur, candTitle, candArtist, candDur) {
      var wt = normCmp(wantTitle);
      var ct = normCmp(candTitle);
      if (!wt || !ct) return 0;
      if (VER_RE.test(String(wantTitle || '')) !== VER_RE.test(String(candTitle || ''))) return 0;
      var score = 0;
      if (ct === wt) score += 0.56;
      else if (wt.length >= 2 && (ct.indexOf(wt) >= 0 || wt.indexOf(ct) >= 0)) score += 0.42;
      else return 0;
      var primaryWa = normCmp(String(wantArtist || '').split(/[/、,&，]+/)[0] || '');
      var combinedCand = normCmp(String(candArtist || '') + ' ' + String(candTitle || ''));
      if (primaryWa && combinedCand) {
        if (combinedCand.indexOf(primaryWa) >= 0) score += 0.3;
        else if (score < 0.55) return 0;
      }
      if (wantDur > 10 && candDur > 10) {
        var diff = Math.abs(wantDur - candDur);
        if (diff > 25) return 0;
        else if (diff <= 6) score += 0.14;
        else if (diff <= 15) score += 0.06;
      }
      return Math.max(0, Math.min(1, Number(score.toFixed(3))));
    }

    function collectSetCookies(res) {
      var out = [];
      if (res && Array.isArray(res.setCookies)) {
        for (var i = 0; i < res.setCookies.length; i += 1) out.push(String(res.setCookies[i] || ''));
      }
      if (res && res.headers) {
        var hdr = res.headers['set-cookie'] || res.headers['Set-Cookie'];
        if (hdr && out.length === 0) out.push(String(hdr));
      }
      return out;
    }

    function extractCookieFromList(setCookies, name) {
      var lower = String(name || '').toLowerCase();
      for (var i = 0; i < setCookies.length; i += 1) {
        var first = String(setCookies[i] || '').split(';')[0].trim();
        var eq = first.indexOf('=');
        if (eq > 0 && first.slice(0, eq).trim().toLowerCase() === lower) {
          return first.slice(eq + 1).trim();
        }
      }
      return '';
    }

    function extractBiliSessdata(raw) {
      var s = String(raw || '').trim();
      if (!s) return '';
      var m = /(?:^|[;\s])SESSDATA=([^;\s\r\n&]+)/i.exec(s);
      if (m && m[1]) return m[1].trim();
      if (s.indexOf('=') === -1 && s.length >= 12) return s;
      return '';
    }

    // ---- Persistent State ----
    var savedPrefs = await ctx.storage.get(STORAGE_PREFS, null);
    var prefs = {
      preferLossless: savedPrefs && typeof savedPrefs.preferLossless === 'boolean' ? savedPrefs.preferLossless : true,
      enableHostSearch: savedPrefs && typeof savedPrefs.enableHostSearch === 'boolean' ? savedPrefs.enableHostSearch : true,
      enableHostResolver: savedPrefs && typeof savedPrefs.enableHostResolver === 'boolean' ? savedPrefs.enableHostResolver : true
    };

    var savedAuth = await ctx.storage.get(STORAGE_AUTH, null);
    var auth = Object.assign({
      sessdata: '',
      mid: '',
      nickname: '',
      avatar: '',
      vip: false
    }, savedAuth || {});

    var savedFavs = await ctx.storage.get(STORAGE_FAVS, null);
    var favFolders = Array.isArray(savedFavs) ? savedFavs : [];

    var savedBvList = await ctx.storage.get(STORAGE_SAVED_BV, null);
    var savedCollections = Array.isArray(savedBvList) ? savedBvList : [];

    var buvidState = { b3: '', b4: '', at: 0 };
    var wbiState = { mixinKey: '', at: 0 };
    var streamCache = {};
    var feedCache = { at: 0, tracks: [] };
    var hotCache = { at: 0, items: [] };

    var activeTab = 'account';
    var syncing = false;
    var webLoginBusy = false;
    var linkInput = '';
    var importedTracks = [];
    var importedTitle = '';
    var qrSession = { active: false, value: '', status: 'idle', statusText: '' };
    var qrPollGen = 0;

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }
    async function saveFavs() { await ctx.storage.set(STORAGE_FAVS, favFolders); }
    async function saveCollections() { await ctx.storage.set(STORAGE_SAVED_BV, savedCollections); }

    function hasLogin() { return Boolean(String(auth.sessdata || '').trim()); }

    function isDesktopEnv() {
      if (!ctx.env) return false;
      if (typeof ctx.env.isDesktop === 'boolean') return ctx.env.isDesktop;
      var p = String(ctx.env.platform || '').toLowerCase();
      return p === 'desktop' || p === 'windows' || p === 'macos' || p === 'linux' || p === 'win32' || p === 'darwin';
    }

    function stopQrSession(clearUi) {
      qrPollGen += 1;
      if (clearUi) qrSession = { active: false, value: '', status: 'idle', statusText: '' };
    }

    function openSelfPanel() {
      if (ctx.ui && typeof ctx.ui.openSelfPanel === 'function') ctx.ui.openSelfPanel();
      else if (ctx.ui && typeof ctx.ui.openPanel === 'function') ctx.ui.openPanel();
    }

    function getWebLoginFn() {
      if (ctx.webAuth && typeof ctx.webAuth.openLogin === 'function') return function (opts) { return ctx.webAuth.openLogin(opts); };
      if (ctx.auth && typeof ctx.auth.openWebLogin === 'function') return function (opts) { return ctx.auth.openWebLogin(opts); };
      return null;
    }

    function isWebLoginAvailable() {
      if (ctx.webAuth && typeof ctx.webAuth.openLogin === 'function') {
        return typeof ctx.webAuth.isSupported === 'function' ? Boolean(ctx.webAuth.isSupported()) : true;
      }
      if (ctx.auth && typeof ctx.auth.openWebLogin === 'function') {
        return typeof ctx.auth.isWebLoginSupported === 'function' ? Boolean(ctx.auth.isWebLoginSupported()) : true;
      }
      return false;
    }

    // ---- Bilibili WBI & API Core ----
    function biliHeaders() {
      var parts = [];
      if (buvidState.b3) parts.push('buvid3=' + buvidState.b3);
      if (buvidState.b4) parts.push('buvid4=' + buvidState.b4);
      var sd = String(auth.sessdata || '').trim();
      if (sd) parts.push(sd.indexOf('SESSDATA=') >= 0 ? sd : 'SESSDATA=' + sd);
      var h = { 'User-Agent': DESKTOP_UA, Referer: BILI_REFERER, Origin: 'https://www.bilibili.com' };
      if (parts.length) h.Cookie = parts.join('; ');
      return h;
    }

    async function ensureBiliWbi() {
      if (!buvidState.b3 || Date.now() - buvidState.at > 4 * 3600 * 1000) {
        var spi = await ctx.http.getJson('https://api.bilibili.com/x/frontend/finger/spi', { 'User-Agent': DESKTOP_UA, Referer: BILI_REFERER }, 7000).catch(function () { return null; });
        if (spi && spi.code === 0 && spi.data && spi.data.b_3) {
          buvidState = { b3: String(spi.data.b_3), b4: String(spi.data.b_4 || ''), at: Date.now() };
        }
      }
      if (wbiState.mixinKey && Date.now() - wbiState.at < 3 * 3600 * 1000) return wbiState.mixinKey;
      var nav = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/nav', biliHeaders(), 8000).catch(function () { return null; });
      var img = nav && nav.data && nav.data.wbi_img;
      if (!img || !img.img_url || !img.sub_url) return '';
      function tailKey(u) {
        var s = String(u || '');
        var f = s.slice(s.lastIndexOf('/') + 1);
        var d = f.indexOf('.');
        return d >= 0 ? f.slice(0, d) : f;
      }
      var raw = tailKey(img.img_url) + tailKey(img.sub_url);
      var out = '';
      for (var i = 0; i < MIXIN_KEY_ENC_TAB.length; i += 1) {
        if (MIXIN_KEY_ENC_TAB[i] < raw.length) out += raw.charAt(MIXIN_KEY_ENC_TAB[i]);
      }
      wbiState = { mixinKey: out.slice(0, 32), at: Date.now() };
      return wbiState.mixinKey;
    }

    async function signBiliQuery(params) {
      var mixin = await ensureBiliWbi();
      var copy = Object.assign({}, params, { wts: Math.floor(Date.now() / 1000) });
      var keys = Object.keys(copy).sort();
      var pairs = [];
      for (var i = 0; i < keys.length; i += 1) {
        var v = String(copy[keys[i]] == null ? '' : copy[keys[i]]).replace(/[!'()*]/g, '');
        pairs.push(encodeURIComponent(keys[i]) + '=' + encodeURIComponent(v));
      }
      var qs = pairs.join('&');
      return mixin ? qs + '&w_rid=' + pureMd5Hex(qs + mixin) : qs;
    }

    function makeBiliTrack(bvid, cid, fields) {
      var cleanBv = String(bvid || '').trim();
      var cleanCid = String(cid || '').trim();
      var key = cleanBv + (cleanCid ? '_' + cleanCid : '');
      return {
        id: 'bili_' + key,
        hash: '',
        title: cleanHtml(fields.title || cleanBv),
        artist: cleanHtml(fields.artist || 'UP 主'),
        album: cleanHtml(fields.album || 'B站音频'),
        coverUrl: normalizeHttps(fields.coverUrl || ''),
        duration: Math.max(0, Math.round(Number(fields.duration || 0))),
        lyricsMode: 'unsupported',
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'bilibili',
        sourceTrackId: 'bilibili:' + key,
        sourceTag: 'B站',
        extra: { bvid: cleanBv, cid: cleanCid }
      };
    }

    function extractBiliRef(song) {
      if (!song) return { bvid: '', cid: '' };
      if (song.extra && song.extra.bvid) return { bvid: String(song.extra.bvid), cid: String(song.extra.cid || '') };
      var stid = String(song.sourceTrackId || '');
      if (stid.indexOf('bilibili:') === 0) {
        var parts = stid.slice(9).split('_');
        return { bvid: parts[0] || '', cid: parts[1] || '' };
      }
      var id = String(song.id || '');
      if (id.indexOf('bili_') === 0) {
        var p2 = id.slice(5).split('_');
        return { bvid: p2[0] || '', cid: p2[1] || '' };
      }
      return { bvid: '', cid: '' };
    }

    async function resolveBilibili(bvid, cid) {
      if (!bvid) return null;
      var cleanCid = String(cid || '');
      if (!cleanCid) {
        var pRes = await ctx.http.getJson('https://api.bilibili.com/x/player/pagelist?bvid=' + encodeURIComponent(bvid), biliHeaders(), 8000).catch(function () { return null; });
        var first = pRes && pRes.code === 0 && Array.isArray(pRes.data) ? pRes.data[0] : null;
        if (first && first.cid) cleanCid = String(first.cid);
      }
      if (!cleanCid) return null;
      var qs = await signBiliQuery({ bvid: bvid, cid: cleanCid, qn: 127, fnval: 4048, fnver: 0, fourk: 1 });
      var playRes = await ctx.http.getJson('https://api.bilibili.com/x/player/wbi/playurl?' + qs, biliHeaders(), 9500).catch(function () { return null; });
      var dash = playRes && playRes.code === 0 && playRes.data && playRes.data.dash;
      if (!dash) return null;
      var playHeaders = { Referer: BILI_REFERER, 'User-Agent': DESKTOP_UA };
      if (prefs.preferLossless && dash.flac && dash.flac.audio) {
        var fu = dash.flac.audio.baseUrl || dash.flac.audio.base_url;
        if (fu && /^https?:\/\//i.test(fu)) {
          return { url: fu, headers: playHeaders, quality: 'flac', sourcePlatform: 'bilibili', sourceTag: 'B站 · Hi-Res FLAC' };
        }
      }
      var audios = Array.isArray(dash.audio) ? dash.audio.slice() : [];
      if (!audios.length) return null;
      audios.sort(function (a, b) {
        var ord = { 30280: 4, 30232: 3, 30216: 2 };
        return (ord[Number(b && b.id)] || 1) - (ord[Number(a && a.id)] || 1) || Number((b && b.bandwidth) || 0) - Number((a && a.bandwidth) || 0);
      });
      var bestUrl = audios[0] && (audios[0].baseUrl || audios[0].base_url || (audios[0].backupUrl && audios[0].backupUrl[0]));
      if (!bestUrl) return null;
      var q = Number(audios[0].id || 0) === 30280 ? '320' : '128';
      return { url: bestUrl, headers: playHeaders, quality: q, sourcePlatform: 'bilibili', sourceTag: 'B站 · DASH 192K' };
    }

    async function fetchBiliZoneRanking(rid) {
      var targetRid = Number(rid || 3);
      if (targetRid === 3) {
        var qs = await signBiliQuery({ rid: 3, type: 'all' });
        var res = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/ranking/v2?' + qs, biliHeaders(), 9000).catch(function () { return null; });
        var list = (res && res.code === 0 && res.data && Array.isArray(res.data.list) && res.data.list) || [];
        return list.slice(0, 30).map(function (it) {
          return makeBiliTrack(it.bvid, it.cid, {
            title: it.title,
            artist: (it.owner && it.owner.name) || 'UP 主',
            album: it.tname || 'B站音乐总榜',
            coverUrl: it.pic || '',
            duration: Number(it.duration || 0)
          });
        });
      }
      var dyn = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/dynamic/region?rid=' + targetRid + '&ps=30', biliHeaders(), 9000).catch(function () { return null; });
      var arr = (dyn && dyn.code === 0 && dyn.data && Array.isArray(dyn.data.archives) && dyn.data.archives) || [];
      return arr.slice(0, 30).map(function (it) {
        return makeBiliTrack(it.bvid, it.cid, {
          title: it.title,
          artist: (it.owner && it.owner.name) || 'UP 主',
          album: it.tname || 'B站音乐区',
          coverUrl: it.pic || '',
          duration: Number(it.duration || 0)
        });
      });
    }

    async function searchBiliSongs(q, page, pageSize) {
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(30, Number(pageSize || 15)));
      var qs = await signBiliQuery({ search_type: 'video', keyword: q, tids: 3, page: pg, page_size: ps });
      var res = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/wbi/search/type?' + qs, biliHeaders(), 8500).catch(function () { return null; });
      var list = (res && res.code === 0 && res.data && Array.isArray(res.data.result) && res.data.result) || [];
      var total = Number((res && res.data && res.data.numResults) || list.length);
      var songs = list.map(function (it) {
        return makeBiliTrack(it.bvid, '', {
          title: cleanHtml(it.title),
          artist: cleanHtml(it.author || 'UP 主'),
          album: it.typename || 'B站音频',
          coverUrl: it.pic || '',
          duration: parseClockSec(it.duration)
        });
      }).filter(function (t) { return Boolean(t.extra.bvid); });
      return { songs: songs, total: total };
    }

    async function searchBiliScoped(query, scope, page, pageSize) {
      var kw = String(query || '').trim();
      var sc = String(scope || 'song').toLowerCase();
      if (sc === 'songs') sc = 'song';
      if (sc === 'playlists') sc = 'playlist';
      if (sc === 'artists') sc = 'artist';
      if (sc === 'albums') sc = 'album';
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(30, Number(pageSize || 15)));
      var empty = { scope: sc, query: kw, page: pg, pageSize: ps, total: 0, hasMore: false, songs: [], playlists: [], artists: [], albums: [], items: [] };
      if (!kw) return empty;

      if (sc === 'artist') {
        var uqs = await signBiliQuery({ search_type: 'bili_user', keyword: kw, page: pg, page_size: ps });
        var ur = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/wbi/search/type?' + uqs, biliHeaders(), 8500).catch(function () { return null; });
        var users = (ur && ur.code === 0 && ur.data && Array.isArray(ur.data.result) && ur.data.result) || [];
        var artists = users.map(function (u) {
          return {
            id: String(u.mid || ''),
            name: cleanHtml(u.uname || 'UP 主'),
            title: cleanHtml(u.uname || 'UP 主'),
            coverUrl: normalizeHttps(u.upic || ''),
            avatar: normalizeHttps(u.upic || ''),
            trackCount: Number(u.videos || 0),
            badge: 'UP 主',
            action: 'searchByArtist',
            payload: { keyword: cleanHtml(u.uname || '') }
          };
        }).filter(function (x) { return Boolean(x.id); });
        return Object.assign(empty, { total: Number((ur && ur.data && ur.data.numResults) || artists.length), artists: artists, items: artists });
      }

      if (sc === 'playlist' || sc === 'album') {
        var cqs = await signBiliQuery({ search_type: 'video', keyword: kw + ' 合集', tids: 3, page: pg, page_size: ps });
        var cr = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/wbi/search/type?' + cqs, biliHeaders(), 8500).catch(function () { return null; });
        var rows = (cr && cr.code === 0 && cr.data && Array.isArray(cr.data.result) && cr.data.result) || [];
        var colItems = rows.map(function (it) {
          return {
            id: 'bv:' + String(it.bvid || ''),
            title: cleanHtml(it.title || ''),
            subtitle: cleanHtml(it.author || 'UP 主'),
            creator: cleanHtml(it.author || 'UP 主'),
            coverUrl: normalizeHttps(it.pic || ''),
            badge: 'B站合集/多P',
            action: 'playBv',
            payload: { bvid: String(it.bvid || ''), name: cleanHtml(it.title || '') }
          };
        }).filter(function (x) { return x.id.length > 3; });
        return Object.assign(empty, {
          total: colItems.length,
          playlists: sc === 'playlist' ? colItems : [],
          albums: sc === 'album' ? colItems : [],
          items: colItems
        });
      }

      var sr = await searchBiliSongs(kw, pg, ps);
      return Object.assign(empty, { scope: 'song', total: sr.total, hasMore: pg * ps < sr.total, songs: sr.songs, items: sr.songs });
    }

    async function fetchBiliFavList(mediaId) {
      var fid = String(mediaId || '').replace(/^fav:/i, '').replace(/^ml/i, '').trim();
      if (!/^\d+$/.test(fid)) throw new Error('无效的 B 站收藏夹 ID');
      await ensureBiliWbi();
      var all = [];
      var title = 'B 站收藏夹';
      var cover = '';
      for (var pn = 1; pn <= 4; pn += 1) {
        var res = await ctx.http.getJson(
          'https://api.bilibili.com/x/v3/fav/resource/list?media_id=' + encodeURIComponent(fid) + '&pn=' + pn + '&ps=20&platform=web',
          biliHeaders(), 9000
        );
        if (!res || res.code !== 0 || !res.data) {
          if (pn === 1) throw new Error((res && res.message) || '读取 B 站收藏夹失败');
          break;
        }
        if (pn === 1 && res.data.info) {
          if (res.data.info.title) title = cleanHtml(res.data.info.title);
          if (res.data.info.cover) cover = normalizeHttps(res.data.info.cover);
        }
        var medias = Array.isArray(res.data.medias) ? res.data.medias : [];
        for (var i = 0; i < medias.length; i += 1) {
          var m = medias[i];
          if (!m || !m.bvid || m.attr === 9) continue;
          all.push(makeBiliTrack(m.bvid, '', {
            title: m.title,
            artist: (m.upper && m.upper.name) || 'UP 主',
            album: title,
            coverUrl: m.cover || '',
            duration: Number(m.duration || 0)
          }));
        }
        if (!res.data.has_more || medias.length < 20) break;
      }
      return { title: title, coverUrl: cover || (all[0] && all[0].coverUrl) || '', tracks: all };
    }

    async function expandBiliVideo(raw) {
      var m = /(BV[0-9A-Za-z]{10})/.exec(String(raw || ''));
      var bvid = m ? m[1] : '';
      if (!bvid && /b23\.tv\/[0-9A-Za-z]+/i.test(String(raw || ''))) {
        var uM = /https?:\/\/b23\.tv\/[0-9A-Za-z]+/i.exec(String(raw || ''));
        if (uM) {
          var hop = await ctx.http.getText(uM[0], biliHeaders(), 8000).catch(function () { return null; });
          var m2 = /(BV[0-9A-Za-z]{10})/.exec(((hop && hop.url) || '') + '\n' + ((hop && hop.body) || ''));
          if (m2) bvid = m2[1];
        }
      }
      if (!bvid) return null;
      await ensureBiliWbi();
      var info = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid), biliHeaders(), 9000);
      if (!info || info.code !== 0 || !info.data) return null;
      var d = info.data;
      var pages = Array.isArray(d.pages) && d.pages.length ? d.pages : [{ cid: d.cid, part: d.title, duration: d.duration, page: 1 }];
      return {
        id: 'bv:' + d.bvid,
        title: cleanHtml(d.title || bvid),
        coverUrl: normalizeHttps(d.pic || ''),
        tracks: pages.map(function (pg) {
          return makeBiliTrack(d.bvid, pg.cid, {
            title: pages.length > 1 ? (pg.part || d.title + ' P' + pg.page) : d.title,
            artist: (d.owner && d.owner.name) || 'UP 主',
            album: d.title,
            coverUrl: d.pic || '',
            duration: Number(pg.duration || d.duration || 0)
          });
        })
      };
    }

    async function fetchHotSearch() {
      if (hotCache.items.length && Date.now() - hotCache.at < 15 * 60 * 1000) return hotCache.items;
      try {
        var res = await ctx.http.getJson('https://s.search.bilibili.com/main/hotword', { 'User-Agent': DESKTOP_UA, Referer: BILI_REFERER }, 6500);
        var list = (res && Array.isArray(res.list) && res.list) || [];
        if (list.length) {
          hotCache = {
            at: Date.now(),
            items: list.slice(0, 18).map(function (it, idx) {
              var kw = cleanHtml(it.show_name || it.keyword || '');
              return { keyword: kw, title: kw, score: (20 - idx) * 1000, desc: '', badge: idx < 3 ? '热' : '' };
            }).filter(function (x) { return Boolean(x.keyword); })
          };
          if (hotCache.items.length) return hotCache.items;
        }
      } catch (e) {}
      return FALLBACK_HOT_WORDS.map(function (w, i) {
        return { keyword: w, title: w, score: (20 - i) * 1000, desc: '', badge: i < 3 ? '热' : '' };
      });
    }

    async function syncProfileAndFavorites() {
      if (!hasLogin()) return false;
      try {
        var nav = await ctx.http.getJson('https://api.bilibili.com/x/web-interface/nav', biliHeaders(), 8000);
        var d = nav && nav.code === 0 ? nav.data : null;
        if (d && d.isLogin) {
          auth.mid = String(d.mid || auth.mid || '');
          auth.nickname = String(d.uname || auth.nickname || 'B站用户');
          auth.avatar = normalizeHttps(d.face || auth.avatar || '');
          auth.vip = Number(d.vipStatus || 0) === 1;
          await saveAuth();
          if (auth.mid) {
            var favRes = await ctx.http.getJson('https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=' + encodeURIComponent(auth.mid), biliHeaders(), 8000).catch(function () { return null; });
            var flist = (favRes && favRes.code === 0 && favRes.data && Array.isArray(favRes.data.list)) ? favRes.data.list : [];
            favFolders = flist.slice(0, 24).map(function (f, idx) {
              return {
                id: 'fav:' + String(f.id),
                mediaId: String(f.id),
                name: cleanHtml(f.title || 'B 站收藏夹'),
                coverUrl: '',
                trackCount: Number(f.media_count || 0),
                isFavorite: idx === 0,
                badge: 'B站收藏夹'
              };
            });
            await saveFavs();
          }
          return true;
        }
        return false;
      } catch (e) {
        return false;
      }
    }

    // ---- Auth Flows (Native QR + Mobile H5 / Desktop WebAuth) ----
    async function startQrLogin() {
      stopQrSession(false);
      var myGen = qrPollGen;
      qrSession = { active: true, value: '', status: 'loading', statusText: '正在申请 B 站登录二维码…' };
      ctx.ui.refreshPanel();
      try {
        var gen = await ctx.http.getJson('https://passport.bilibili.com/x/passport-login/web/qrcode/generate', { 'User-Agent': DESKTOP_UA, Referer: 'https://passport.bilibili.com/login' }, 8000);
        if (myGen !== qrPollGen) return;
        var qUrl = gen && gen.code === 0 && gen.data ? String(gen.data.url || '') : '';
        var qKey = gen && gen.code === 0 && gen.data ? String(gen.data.qrcode_key || '') : '';
        if (!qUrl || !qKey) throw new Error('未能获取 B 站二维码');
        qrSession = { active: true, value: qUrl, status: 'waiting', statusText: '打开手机哔哩哔哩 App 扫一扫确认登录…' };
        ctx.ui.refreshPanel();
        (async function () {
          for (var round = 0; round < 65; round += 1) {
            await delay(2200);
            if (myGen !== qrPollGen) return;
            try {
              var pr = await ctx.http.request({
                url: 'https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=' + encodeURIComponent(qKey),
                method: 'GET', headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://passport.bilibili.com/login' }, timeoutMs: 8000
              });
              if (myGen !== qrPollGen) return;
              var pj = JSON.parse((pr && pr.body) || '{}');
              var d = pj && pj.data ? pj.data : {};
              var code = Number(d.code);
              if (code === 86038) { qrSession = Object.assign({}, qrSession, { status: 'expired', statusText: '二维码已过期，请刷新' }); ctx.ui.refreshPanel(); return; }
              if (code === 86090) { qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '已扫码，请在 B 站 App 点击确认' }); ctx.ui.refreshPanel(); continue; }
              if (code === 0) {
                var ckList = collectSetCookies(pr);
                var retUrl = String(d.url || '');
                var sessM = /[?&]SESSDATA=([^&]+)/i.exec(retUrl);
                var uidM = /[?&]DedeUserID=([^&]+)/i.exec(retUrl);
                var sessdata = (sessM && decodeURIComponent(sessM[1])) || extractCookieFromList(ckList, 'SESSDATA');
                var mid = (uidM && decodeURIComponent(uidM[1])) || extractCookieFromList(ckList, 'DedeUserID');
                if (!sessdata) { qrSession = Object.assign({}, qrSession, { status: 'error', statusText: '未提取到 SESSDATA，请改用网页登录' }); ctx.ui.refreshPanel(); return; }
                auth.sessdata = sessdata;
                if (mid) auth.mid = mid;
                streamCache = {};
                await saveAuth();
                stopQrSession(true);
                await syncProfileAndFavorites();
                ctx.ui.haptic('success');
                ctx.ui.toast('B 站登录成功' + (auth.nickname ? '：' + auth.nickname : ''));
                ctx.ui.refreshPanel();
                return;
              }
            } catch (e) {}
          }
        })();
      } catch (e) {
        if (myGen !== qrPollGen) return;
        qrSession = { active: true, value: '', status: 'error', statusText: '二维码生成失败，请改用网页登录' };
        ctx.ui.refreshPanel();
      }
    }

    async function startWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录，请使用扫码或手动 SESSDATA', 3200); return; }
      if (webLoginBusy) return;
      stopQrSession(true);
      webLoginBusy = true;
      ctx.ui.refreshPanel();
      try {
        var desktop = isDesktopEnv();
        var res = await openWeb({
          url: desktop ? 'https://passport.bilibili.com/login' : 'https://passport.bilibili.com/h5-app/passport/login',
          title: 'Bilibili 官方网页登录',
          cookieUrls: ['https://www.bilibili.com', 'https://m.bilibili.com', 'https://passport.bilibili.com', 'https://api.bilibili.com'],
          requiredCookieGroups: [['SESSDATA']],
          userAgent: desktop ? DESKTOP_UA : MOBILE_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) {
          if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3400);
          return;
        }
        var sd = String((res.cookies && res.cookies.SESSDATA) || extractBiliSessdata(res.cookie) || '').trim();
        if (!sd) { ctx.ui.toast('未采集到有效 SESSDATA', 3000); return; }
        auth.sessdata = sd;
        var uidM = /(?:^|[;\s])DedeUserID=(\d+)/i.exec(String(res.cookie || ''));
        if (res.cookies && res.cookies.DedeUserID) auth.mid = String(res.cookies.DedeUserID);
        else if (uidM && uidM[1]) auth.mid = uidM[1];
        streamCache = {};
        await saveAuth();
        await syncProfileAndFavorites();
        ctx.ui.haptic('success');
        ctx.ui.toast('B 站登录成功' + (auth.nickname ? '：' + auth.nickname : ''));
      } catch (e) {
        ctx.ui.toast('网页登录失败：' + ((e && e.message) || '请重试'), 3200);
      } finally {
        webLoginBusy = false;
        ctx.ui.refreshPanel();
      }
    }

    function mapZoneItems() {
      return ZONES.map(function (z) {
        return {
          id: 'rank:' + z.id,
          playlistId: 'rank:' + z.id,
          title: z.label,
          subtitle: z.sub,
          coverUrl: z.coverUrl || undefined,
          badge: '音乐区',
          placeholderColor: z.color,
          action: 'playZone',
          payload: { rid: z.id, name: z.label }
        };
      });
    }

    function mapFavItems(list) {
      return (list || []).map(function (f) {
        return {
          id: f.id,
          playlistId: f.id,
          title: f.name,
          subtitle: f.trackCount ? f.trackCount + ' 个稿件' : 'B 站收藏夹',
          coverUrl: f.coverUrl || undefined,
          trackCount: f.trackCount || 0,
          isOwner: true,
          isFavorite: Boolean(f.isFavorite),
          badge: f.badge || '收藏夹',
          placeholderColor: ACCENT_COLOR,
          action: 'playFav',
          payload: { mediaId: f.mediaId || f.id, name: f.name }
        };
      });
    }

    // ---- 1. Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: 'B站音频',
        badge: 'B站',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          return searchBiliSongs(q, page || 1, pageSize || 15);
        }
      });
    }

    // ---- 2. Audio Resolver (DASH 192K / Hi-Res FLAC with Official Referer) ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: 'B 站音频源',
      async searchCandidates(song) {
        if (!prefs.enableHostResolver || !song) return [];
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return [];
        var sr = await searchBiliSongs(kw, 1, 8).catch(function () { return { songs: [] }; });
        var out = [];
        for (var i = 0; i < sr.songs.length; i += 1) {
          var s = sr.songs[i];
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), s.title, s.artist, s.duration);
          if (sc < 0.5) continue;
          out.push({
            id: s.sourceTrackId,
            channel: 'external',
            channelLabel: 'Bilibili 音频',
            platform: 'bilibili',
            sourcePlatform: 'bilibili',
            externalId: s.extra.bvid,
            title: s.title,
            artist: s.artist,
            album: s.album,
            duration: s.duration,
            coverUrl: s.coverUrl,
            quality: '320',
            score: sc,
            extra: s.extra
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });
        return out.slice(0, 4);
      },
      async resolveCandidate(cand) {
        var bvid = String((cand && ((cand.extra && cand.extra.bvid) || cand.externalId)) || '').trim();
        var cid = String((cand && cand.extra && cand.extra.cid) || '').trim();
        if (!bvid) return null;
        return resolveBilibili(bvid, cid);
      },
      async resolveFallback(song) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'bilibili';
        if (!isOwn && !prefs.enableHostResolver) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist));
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;
        var ref = extractBiliRef(song);
        if (ref.bvid) {
          var direct = await resolveBilibili(ref.bvid, ref.cid);
          if (direct) {
            streamCache[cacheKey] = { data: direct, expiresAt: Date.now() + 25 * 60 * 1000 };
            return direct;
          }
          return null;
        }
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return null;
        var sr = await searchBiliSongs(kw, 1, 6).catch(function () { return { songs: [] }; });
        var best = null, bestScore = 0;
        for (var i = 0; i < sr.songs.length; i += 1) {
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), sr.songs[i].title, sr.songs[i].artist, sr.songs[i].duration);
          if (sc > bestScore) { bestScore = sc; best = sr.songs[i]; }
        }
        if (!best || bestScore < 0.56) return null;
        var resolved = await resolveBilibili(best.extra.bvid, best.extra.cid);
        if (resolved) streamCache[cacheKey] = { data: resolved, expiresAt: Date.now() + 25 * 60 * 1000 };
        return resolved;
      }
    });

    // ---- 3. Full melune-ext/v2 Source Workspace Provider ----
    if (typeof ctx.registerSourceWorkspaceProvider === 'function') {
      ctx.registerSourceWorkspaceProvider({
        listWorkspaces: function () {
          var logged = hasLogin();
          return [
            {
              id: WORKSPACE_ID,
              label: 'Bilibili 音频',
              shortLabel: 'B 站音频',
              badge: logged ? (auth.vip ? '大会员 Hi-Res' : '已登录') : '免登录 192K',
              accentColor: ACCENT_COLOR,
              icon: 'disc',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          var tracks = feedCache.tracks;
          if (force || !tracks.length || Date.now() - feedCache.at > 5 * 60 * 1000) {
            tracks = await fetchBiliZoneRanking(3).catch(function () { return []; });
            if (tracks.length) {
              feedCache = { at: Date.now(), tracks: tracks };
              if (tracks[0] && tracks[0].coverUrl) ZONES[0].coverUrl = tracks[0].coverUrl;
            }
          }
          var logged = hasLogin();
          var shelves = [];
          if (logged && favFolders.length) {
            shelves.push({
              id: 'bili_user_favs',
              title: '我的 B 站收藏夹',
              subtitle: (auth.nickname || '已登录') + (auth.vip ? ' · Hi-Res FLAC' : ''),
              layout: 'row',
              items: mapFavItems(favFolders.slice(0, 12))
            });
          }
          shelves.push({
            id: 'bili_music_zones',
            title: 'B站音乐区榜单',
            subtitle: '总榜 · 综合 · 翻唱 · VOCALOID 免登录直听',
            layout: 'grid',
            items: mapZoneItems()
          });
          return {
            title: 'Bilibili 音频',
            subtitle: logged
              ? (auth.nickname || 'B站用户') + (auth.vip ? ' · 大会员 Hi-Res FLAC' : ' · 收藏夹已同步')
              : '免登录直出 DASH 192K 音频 · 扫码解锁个人收藏夹与 Hi-Res',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: tracks,
            tracksTitle: 'B站音乐区实时总榜',
            loginAction: logged ? undefined : { label: '扫码 / 网页登录 B 站', action: 'wsLogin' },
            refreshAction: { label: '刷新 B 站音乐区', action: 'wsRefresh' }
          };
        },

        async getLibrary(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          var logged = hasLogin();
          if (logged && (force || !favFolders.length)) await syncProfileAndFavorites();
          var favItems = mapFavItems(favFolders);
          var savedItems = savedCollections.map(function (c) {
            return {
              id: c.id,
              playlistId: c.id,
              title: c.title,
              subtitle: (c.trackCount || 0) + ' 个分 P',
              coverUrl: c.coverUrl || undefined,
              trackCount: c.trackCount || 0,
              badge: '已存分P',
              placeholderColor: ACCENT_COLOR,
              action: 'playBv',
              payload: { bvid: c.id.replace(/^bv:/, ''), name: c.title }
            };
          });
          var sections = [];
          if (favItems.length) sections.push({ id: 'bili_favs', title: '我的收藏夹', subtitle: favItems.length + ' 个', items: favItems });
          if (savedItems.length) sections.push({ id: 'bili_saved_bv', title: '已解析多 P 合集', subtitle: savedItems.length + ' 个', items: savedItems });
          if (!logged) sections.push({ id: 'bili_zones_lib', title: '免登录音乐分区', subtitle: '登录后同步个人收藏夹', items: mapZoneItems() });
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || 'B站用户') : '免登录模式（DASH 192K）',
            avatar: auth.avatar || '',
            subtitle: logged ? ('已同步 ' + favFolders.length + ' 个个人收藏夹') : '免登录可畅听公开音乐区，登录解锁收藏夹与 Hi-Res',
            badge: logged ? (auth.vip ? '大会员' : '已登录') : '免登录可用',
            accentColor: ACCENT_COLOR,
            favorites: favItems.slice(0, 1),
            playlists: favItems.concat(savedItems),
            sections: sections,
            loginActions: logged
              ? [{ id: 'bili_sync', label: '同步收藏夹', action: 'wsRefresh', variant: 'primary' }, { id: 'bili_logout', label: '退出登录', action: 'wsLogout', variant: 'secondary' }]
              : [{ id: 'bili_qr', label: '扫码登录', action: 'wsStartQr', variant: 'primary' }, { id: 'bili_web', label: '网页登录', action: 'wsLogin', variant: 'secondary' }],
            refreshAction: { label: '刷新收藏夹', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') {
            target = target.playlistId || target.mediaId || target.bvid || target.rid || target.id || '';
          }
          var s = String(target || '').trim();
          if (!s) return [];
          if (s.indexOf('rank:') === 0) return fetchBiliZoneRanking(s.slice(5));
          if (s.indexOf('bv:') === 0 || /BV[0-9A-Za-z]{10}|b23\.tv\//i.test(s)) {
            var expanded = await expandBiliVideo(s.replace(/^bv:/i, ''));
            return (expanded && expanded.tracks) || [];
          }
          var favM = /(?:fav:|favlist\?[^\s]*?fid=|medialist\/detail\/ml)(\d+)/i.exec(s);
          var fid = favM ? favM[1] : (/^\d+$/.test(s) ? s : '');
          if (fid) return (await fetchBiliFavList(fid)).tracks;
          return [];
        },

        async getHotSearch() {
          return fetchHotSearch();
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          if (typeof query === 'object' && query !== null) {
            return searchBiliScoped(query.query || query.keyword, query.scope || query.type, query.page, query.pageSize);
          }
          return searchBiliScoped(query, scope || 'song', page || 1, pageSize || 15);
        },

        async getProfile() {
          var logged = hasLogin();
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || 'B站用户') : 'Bilibili 音频（免登录）',
            avatar: auth.avatar || '',
            subtitle: logged ? (auth.vip ? '大会员 Hi-Res FLAC 与收藏夹已就绪' : '已同步 B 站个人收藏夹') : '免登录直出 192K AAC · 扫码/网页登录解锁收藏夹',
            badge: logged ? (auth.vip ? '大会员' : '已登录') : '免登录',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: '收藏夹', value: String(favFolders.length) },
              { label: '音轨规格', value: auth.vip ? 'Hi-Res FLAC' : 'DASH 192K' }
            ],
            primaryAction: logged ? { label: '同步收藏夹', action: 'wsRefresh' } : { label: '网页登录 B 站', action: 'wsLogin' },
            secondaryAction: logged ? { label: '管理账号', action: 'wsOpenAccounts' } : { label: 'B 站扫码', action: 'wsStartQr' },
            playlists: mapFavItems(favFolders.slice(0, 12))
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playZone' && p.rid) {
            ctx.ui.toast('正在载入 B 站音乐区…', 1400);
            var list = await fetchBiliZoneRanking(p.rid);
            if (list.length) { await ctx.player.playTracks(list, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playFav' && p.mediaId) {
            ctx.ui.toast('正在读取 B 站收藏夹…', 1400);
            var fav = await fetchBiliFavList(p.mediaId);
            if (fav.tracks.length) { await ctx.player.playTracks(fav.tracks, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playBv' && p.bvid) {
            var bvRes = await expandBiliVideo(p.bvid);
            if (bvRes && bvRes.tracks.length) await ctx.player.playTracks(bvRes.tracks, 0);
            return;
          }
          if (action === 'searchByArtist' && p.keyword) {
            var sr = await searchBiliSongs(p.keyword, 1, 15);
            if (sr.songs.length) await ctx.player.playTracks(sr.songs, 0);
            return;
          }
          if (action === 'wsLogin') {
            if (isWebLoginAvailable()) { await startWebLogin(); return; }
            activeTab = 'account'; openSelfPanel(); await startQrLogin(); return;
          }
          if (action === 'wsStartQr') { activeTab = 'account'; openSelfPanel(); await startQrLogin(); return; }
          if (action === 'wsOpenAccounts') { activeTab = 'account'; openSelfPanel(); ctx.ui.refreshPanel(); return; }
          if (action === 'wsLogout') {
            auth = { sessdata: '', mid: '', nickname: '', avatar: '', vip: false };
            favFolders = []; streamCache = {};
            await saveAuth(); await saveFavs();
            ctx.ui.toast('已退出 B 站登录'); ctx.ui.refreshPanel(); return;
          }
          if (action === 'wsRefresh') {
            feedCache = { at: 0, tracks: [] };
            await syncProfileAndFavorites();
            ctx.ui.toast('B 站音频工作区已刷新'); ctx.ui.refreshPanel();
          }
        }
      });
    }

    // ---- 4. Panel (Login-free + QR + H5/Desktop WebAuth + BV/Fav Importer) ----
    ctx.registerPanel({
      title: 'B 站音频源',
      getBadge: function () {
        if (!hasLogin()) return { text: '免登录 192K', tone: 'accent' };
        return { text: auth.vip ? 'Hi-Res FLAC' : '已登录', tone: 'success' };
      },
      async render() {
        var logged = hasLogin();
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'biliTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'account', label: '免登与账号' },
                  { id: 'discover', label: '音乐区与导入' },
                  { id: 'settings', label: '音源设置' }
                ]
              }
            ]
          }
        ];
        if (activeTab === 'account') {
          var accBlocks = [
            {
              type: 'compact-header',
              title: logged ? (auth.nickname || 'Bilibili 用户') : 'B 站音频（免登录即用）',
              subtitle: logged
                ? ('已同步 ' + favFolders.length + ' 个收藏夹 · ' + (auth.vip ? '大会员 Hi-Res 已解锁' : 'DASH 192K 已就绪'))
                : '无需登录即可直出 DASH 192K；扫码或网页登录同步个人收藏夹',
              coverUrl: logged && auth.avatar ? auth.avatar : undefined,
              badge: logged ? (auth.vip ? '大会员' : '已登录') : '免登录可用',
              tone: 'indigo',
              primaryAction: logged
                ? { label: syncing ? '同步中…' : '同步收藏夹', action: 'syncNow', loading: syncing }
                : { label: '扫码登录', action: 'startQr' },
              secondaryAction: logged
                ? { label: '退出登录', action: 'logout' }
                : { label: webLoginBusy ? '打开中…' : '网页登录', action: 'startWeb', disabled: webLoginBusy }
            }
          ];
          if (qrSession.active) {
            if (qrSession.value) {
              accBlocks.push({
                type: 'qr-card',
                id: 'biliQrCard',
                value: qrSession.value,
                title: 'Bilibili · 扫码登录',
                subtitle: '使用哔哩哔哩 App 扫一扫授权',
                statusText: qrSession.statusText,
                actionLabel: '刷新二维码',
                action: 'startQr'
              });
            } else {
              accBlocks.push({ type: 'notice', tone: qrSession.status === 'error' ? 'warning' : 'info', text: qrSession.statusText });
            }
            accBlocks.push({
              type: 'button-row',
              buttons: [
                { id: 'biliQrRef', label: '刷新二维码', action: 'startQr', variant: 'secondary' },
                { id: 'biliQrCan', label: '取消扫码', action: 'cancelQr', variant: 'secondary' }
              ]
            });
          }
          sections.push({ blocks: accBlocks });
          sections.push({
            blocks: [
              {
                type: 'collapsible',
                id: 'biliManualFold',
                title: '手动配置 SESSDATA',
                defaultOpen: false,
                blocks: [
                  {
                    type: 'text-input',
                    id: 'biliSessInput',
                    label: 'B 站 SESSDATA（可选，解锁 Hi-Res FLAC）',
                    value: auth.sessdata || '',
                    placeholder: '粘贴 SESSDATA 值或完整 Cookie…',
                    submitLabel: '保存',
                    action: 'saveManualSess',
                    clearable: true
                  }
                ]
              }
            ]
          });
          return { displayMode: 'page', sections: sections };
        }
        if (activeTab === 'discover') {
          sections.push({ title: 'B站音乐区榜单', blocks: [{ type: 'media-grid', columns: 2, items: mapZoneItems() }] });
          sections.push({
            title: 'BV 分 P / 收藏夹链接解析',
            blocks: [
              {
                type: 'text-input',
                id: 'biliLinkInput',
                label: 'BV 号、b23.tv 短链或 B 站收藏夹链接',
                value: linkInput,
                placeholder: 'BV1xx... / https://b23.tv/... / 收藏夹 fid 链接',
                submitLabel: '解析',
                action: 'importLink',
                clearable: true
              }
            ]
          });
          if (importedTracks.length) {
            sections.push({
              title: importedTitle || '已解析列表',
              blocks: [
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'biliPlayImp', label: '播放全部 (' + importedTracks.length + ')', action: 'playImported', variant: 'primary' },
                    { id: 'biliSaveImp', label: '存本地歌单', action: 'saveImported', variant: 'secondary' }
                  ]
                },
                {
                  type: 'track-list',
                  items: importedTracks.slice(0, 40).map(function (s, idx) {
                    return { id: s.id + '_' + idx, title: s.title, artist: s.artist, coverUrl: s.coverUrl, action: 'playImportedAt', payload: { index: idx } };
                  })
                }
              ]
            });
          }
          return { displayMode: 'page', sections: sections };
        }
        sections.push({
          title: '解析与检索策略',
          blocks: [
            { type: 'toggle', id: 'biliTogFlac', label: '优先 Hi-Res FLAC（大会员）', sub: '可用时优先拉取无损音频流，否则自动走 DASH 192K AAC', value: Boolean(prefs.preferLossless), action: 'toggleLossless' },
            { type: 'toggle', id: 'biliTogSearch', label: '接入主搜索栏', sub: '在全局搜索中返回 B 站音乐区结果', value: Boolean(prefs.enableHostSearch), action: 'toggleHostSearch' },
            { type: 'toggle', id: 'biliTogRes', label: '参与跨源音频解析', sub: '允许跨源解灰桥调用 B 站 DASH 音轨', value: Boolean(prefs.enableHostResolver), action: 'toggleHostResolver' },
            { type: 'button-row', buttons: [{ id: 'biliClrCache', label: '清空音轨缓存', action: 'clearCache', variant: 'secondary' }] }
          ]
        });
        return { displayMode: 'page', sections: sections };
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') { activeTab = String(p.value || 'account'); if (activeTab !== 'account') stopQrSession(true); ctx.ui.refreshPanel(); return; }
        if (action === 'startQr') { await startQrLogin(); return; }
        if (action === 'cancelQr') { stopQrSession(true); ctx.ui.refreshPanel(); return; }
        if (action === 'startWeb') { await startWebLogin(); return; }
        if (action === 'syncNow') {
          syncing = true; ctx.ui.refreshPanel();
          try { await syncProfileAndFavorites(); ctx.ui.toast('已同步 ' + favFolders.length + ' 个收藏夹'); } finally { syncing = false; ctx.ui.refreshPanel(); }
          return;
        }
        if (action === 'logout') {
          auth = { sessdata: '', mid: '', nickname: '', avatar: '', vip: false };
          favFolders = []; streamCache = {};
          await saveAuth(); await saveFavs();
          ctx.ui.toast('已退出 B 站登录'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'saveManualSess') {
          auth.sessdata = extractBiliSessdata(p.value || '') || String(p.value || '').trim();
          streamCache = {}; await saveAuth(); await syncProfileAndFavorites();
          ctx.ui.toast('已保存 SESSDATA'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'playZone' && p.rid) {
          var tracks = await fetchBiliZoneRanking(p.rid);
          if (tracks.length) await ctx.player.playTracks(tracks, 0);
          return;
        }
        if (action === 'importLink') {
          linkInput = String(p.value || '').trim();
          try {
            var favM = /(?:favlist\?[^\s]*?fid=|medialist\/detail\/ml)(\d+)/i.exec(linkInput);
            if (favM) {
              var fr = await fetchBiliFavList(favM[1]);
              importedTitle = fr.title; importedTracks = fr.tracks;
            } else {
              var bv = await expandBiliVideo(linkInput);
              if (bv && bv.tracks.length) {
                importedTitle = bv.title; importedTracks = bv.tracks;
                savedCollections = savedCollections.filter(function (x) { return x.id !== bv.id; });
                savedCollections.unshift({ id: bv.id, title: bv.title, coverUrl: bv.coverUrl, trackCount: bv.tracks.length });
                savedCollections = savedCollections.slice(0, 20);
                await saveCollections();
              } else {
                importedTracks = [];
              }
            }
            ctx.ui.toast(importedTracks.length ? '解析成功，共 ' + importedTracks.length + ' 轨' : '未识别到有效 BV 或收藏夹');
          } catch (e) {
            ctx.ui.toast('解析失败：' + ((e && e.message) || '请重试'));
          }
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playImported' && importedTracks.length) { await ctx.player.playTracks(importedTracks, 0); return; }
        if (action === 'playImportedAt' && typeof p.index === 'number') { await ctx.player.playTracks(importedTracks, p.index); return; }
        if (action === 'saveImported' && importedTracks.length && ctx.localPlaylists) {
          var created = await ctx.localPlaylists.create(importedTitle || 'B站导入音频', '来自 B 站音频源 v2');
          if (created && created.id) { await ctx.localPlaylists.addTracks(created.id, importedTracks); ctx.ui.toast('已存入本地歌单'); }
          return;
        }
        if (action === 'toggleLossless') { prefs.preferLossless = !prefs.preferLossless; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostSearch') { prefs.enableHostSearch = !prefs.enableHostSearch; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostResolver') { prefs.enableHostResolver = !prefs.enableHostResolver; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'clearCache') { streamCache = {}; feedCache = { at: 0, tracks: [] }; ctx.ui.toast('已清空缓存'); ctx.ui.refreshPanel(); }
      }
    });

    if (hasLogin()) syncProfileAndFavorites().catch(function () {});
  }
});
