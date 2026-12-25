// src-netease-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Standalone NetEase Cloud Music modular source workspace, resolver, lyrics, comments & auth center.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-netease-v2';
    var WORKSPACE_ID = 'netease';
    var ACCENT_COLOR = '#EC4141';
    var STORAGE_AUTH = 'ncm_v2.auth.v1';
    var STORAGE_DEV = 'ncm_v2.dev.v1';
    var STORAGE_PREFS = 'ncm_v2.prefs.v1';
    var STORAGE_PLAYLISTS = 'ncm_v2.playlists.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var NCM_PC_UA = 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.0.18.203152';
    var EAPI_KEY = 'e82ckenh8dichen8';
    var VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱)/i;

    var CHARTS = [
      { id: '19723756', label: '云音乐飙升榜', sub: '每日更新 · 热度飙升', color: 'linear-gradient(135deg, #EC4141, #FB7185)', coverUrl: '' },
      { id: '3778678', label: '云音乐热歌榜', sub: '全站高热金曲', color: 'linear-gradient(135deg, #EA580C, #F97316)', coverUrl: '' },
      { id: '3779629', label: '云音乐新歌榜', sub: '每日新声首发', color: 'linear-gradient(135deg, #2563EB, #60A5FA)', coverUrl: '' },
      { id: '2884035', label: '云音乐原创榜', sub: '独立与原创佳作', color: 'linear-gradient(135deg, #7C3AED, #A78BFA)', coverUrl: '' }
    ];

    var FALLBACK_HOT_WORDS = ['周杰伦', '陈奕迅', '林俊杰', '王菲', '邓紫棋', '薛之谦', '毛不易', 'YOASOBI', '粤语经典', '民谣'];

    // ---- Pure ES2019 & QuickJS-safe Utilities ----
    function delay(ms) {
      if (typeof setTimeout !== 'function') return Promise.resolve();
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function randHex(len, upper) {
      var chars = upper ? '0123456789ABCDEF' : '0123456789abcdef';
      var out = '';
      for (var i = 0; i < len; i += 1) {
        out += chars.charAt(Math.floor(Math.random() * 16));
      }
      return out;
    }

    function normalizeHttps(u) {
      var s = String(u || '').trim();
      if (!s) return '';
      if (s.indexOf('//') === 0) return 'https:' + s;
      return s.replace(/^http:\/\//i, 'https://');
    }

    function cleanText(s) {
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
        if (code < 0x80) {
          bytes.push(code);
        } else if (code < 0x800) {
          bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
          var next = s.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            var cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
            bytes.push(
              0xf0 | (cp >> 18),
              0x80 | ((cp >> 12) & 0x3f),
              0x80 | ((cp >> 6) & 0x3f),
              0x80 | (cp & 0x3f)
            );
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
      for (var i = 0; i < len; i += 1) {
        x[i >> 2] |= (bytes[i] & 0xff) << ((i % 4) * 8);
      }
      x[len >> 2] |= 0x80 << ((len % 4) * 8);
      var bitLen = len * 8;
      var wordCount = (((len + 8) >> 6) + 1) * 16;
      x[wordCount - 2] = bitLen & 0xffffffff;
      x[wordCount - 1] = Math.floor(bitLen / 4294967296);

      function add(a, b) {
        var lsw = (a & 0xffff) + (b & 0xffff);
        var msw = (a >> 16) + (b >> 16) + (lsw >> 16);
        return (msw << 16) | (lsw & 0xffff);
      }
      function rol(num, cnt) { return (num << cnt) | (num >>> (32 - cnt)); }
      function cmn(q, a, b, xk, s, t) { return add(rol(add(add(a, q), add(xk || 0, t)), s), b); }
      function ff(a, b, c, d, xk, s, t) { return cmn((b & c) | (~b & d), a, b, xk, s, t); }
      function gg(a, b, c, d, xk, s, t) { return cmn((b & d) | (c & ~d), a, b, xk, s, t); }
      function hh(a, b, c, d, xk, s, t) { return cmn(b ^ c ^ d, a, b, xk, s, t); }
      function ii(a, b, c, d, xk, s, t) { return cmn(c ^ (b | ~d), a, b, xk, s, t); }

      var a = 1732584193;
      var b = -271733879;
      var c = -1732584194;
      var d = 271733878;
      for (var k = 0; k < wordCount; k += 16) {
        var oa = a; var ob = b; var oc = c; var od = d;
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
      var words = [a, b, c, d];
      var hex = '';
      var chs = '0123456789abcdef';
      for (var w = 0; w < 4; w += 1) {
        for (var j = 0; j < 4; j += 1) {
          var bv = (words[w] >>> (j * 8)) & 0xff;
          hex += chs.charAt((bv >>> 4) & 0x0f) + chs.charAt(bv & 0x0f);
        }
      }
      return hex;
    }

    // Pure-JS AES-128-ECB (PKCS7, uppercase hex) fallback for bare QuickJS runtimes without ctx.crypto
    var AES_SBOX = [
      99,124,119,123,242,107,111,197,48,1,103,43,254,215,171,118,
      202,130,201,125,250,89,71,240,173,212,162,175,156,164,114,192,
      183,253,147,38,54,63,247,204,52,165,229,241,113,216,49,21,
      4,199,35,195,24,150,5,154,7,18,128,226,235,39,178,117,
      9,131,44,26,27,110,90,160,82,59,214,179,41,227,47,132,
      83,209,0,237,32,252,177,91,106,203,190,57,74,76,88,207,
      208,239,170,251,67,77,51,133,69,249,2,127,80,60,159,168,
      81,163,64,143,146,157,56,245,188,182,218,33,16,255,243,210,
      205,12,19,236,95,151,68,23,196,167,126,61,100,93,25,115,
      96,129,79,220,34,42,144,136,70,238,184,20,222,94,11,219,
      224,50,58,10,73,6,36,92,194,211,172,98,145,149,228,121,
      231,200,55,109,141,213,78,169,108,86,244,234,101,122,174,8,
      186,120,37,46,28,166,180,198,232,221,116,31,75,189,139,138,
      112,62,181,102,72,3,246,14,97,53,87,185,134,193,29,158,
      225,248,152,17,105,217,142,148,155,30,135,233,206,85,40,223,
      140,161,137,13,191,230,66,104,65,153,45,15,176,84,187,22
    ];
    var AES_RCON = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54];

    function aesXtime(a) { return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; }

    function pureAes128EcbHex(plaintext, keyUtf8) {
      if (ctx.crypto && typeof ctx.crypto.aes128EcbHex === 'function') {
        return String(ctx.crypto.aes128EcbHex(plaintext, keyUtf8)).toUpperCase();
      }
      var kb = utf8ToBytes(keyUtf8);
      var rk = [];
      for (var i = 0; i < 16; i += 1) rk[i] = kb[i] || 0;
      for (var r = 1; r <= 10; r += 1) {
        var prev = (r - 1) * 16;
        var cur = r * 16;
        rk[cur + 0] = rk[prev + 0] ^ AES_SBOX[rk[prev + 13]] ^ AES_RCON[r];
        rk[cur + 1] = rk[prev + 1] ^ AES_SBOX[rk[prev + 14]];
        rk[cur + 2] = rk[prev + 2] ^ AES_SBOX[rk[prev + 15]];
        rk[cur + 3] = rk[prev + 3] ^ AES_SBOX[rk[prev + 12]];
        for (var j = 4; j < 16; j += 1) {
          rk[cur + j] = rk[prev + j] ^ rk[cur + j - 4];
        }
      }
      var data = utf8ToBytes(plaintext);
      var pad = 16 - (data.length % 16);
      for (var p = 0; p < pad; p += 1) data.push(pad);
      var hexChars = '0123456789ABCDEF';
      var out = '';
      var s = new Array(16);
      for (var off = 0; off < data.length; off += 16) {
        for (var b0 = 0; b0 < 16; b0 += 1) s[b0] = data[off + b0] ^ rk[b0];
        for (var round = 1; round <= 10; round += 1) {
          for (var sb = 0; sb < 16; sb += 1) s[sb] = AES_SBOX[s[sb]];
          // ShiftRows
          var t1 = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t1;
          var t2 = s[2]; s[2] = s[10]; s[10] = t2;
          var t6 = s[6]; s[6] = s[14]; s[14] = t6;
          var t15 = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t15;
          if (round < 10) {
            for (var col = 0; col < 16; col += 4) {
              var a0 = s[col], a1 = s[col + 1], a2 = s[col + 2], a3 = s[col + 3];
              var tm = a0 ^ a1 ^ a2 ^ a3;
              s[col] = a0 ^ tm ^ aesXtime(a0 ^ a1);
              s[col + 1] = a1 ^ tm ^ aesXtime(a1 ^ a2);
              s[col + 2] = a2 ^ tm ^ aesXtime(a2 ^ a3);
              s[col + 3] = a3 ^ tm ^ aesXtime(a3 ^ a0);
            }
          }
          var roff = round * 16;
          for (var k = 0; k < 16; k += 1) s[k] ^= rk[roff + k];
        }
        for (var o = 0; o < 16; o += 1) {
          out += hexChars.charAt((s[o] >>> 4) & 0x0f) + hexChars.charAt(s[o] & 0x0f);
        }
      }
      return out;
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
      if (ct === wt) score += 0.58;
      else if (wt.length >= 2 && (ct.indexOf(wt) >= 0 || wt.indexOf(ct) >= 0)) score += 0.4;
      else return 0;
      var primaryWa = normCmp(String(wantArtist || '').split(/[/、,&，]+/)[0] || '');
      var ca = normCmp(candArtist);
      if (primaryWa && ca) {
        if (ca.indexOf(primaryWa) >= 0 || primaryWa.indexOf(ca) >= 0) score += 0.3;
        else if (score < 0.55) return 0;
      }
      if (wantDur > 10 && candDur > 10) {
        var diff = Math.abs(wantDur - candDur);
        if (diff > 30) score -= 0.25;
        else if (diff <= 6) score += 0.12;
        else if (diff <= 15) score += 0.05;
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

    function extractMusicU(sources) {
      var list = Array.isArray(sources) ? sources : [sources];
      for (var i = 0; i < list.length; i += 1) {
        var text = String(list[i] || '').trim();
        if (!text) continue;
        var m = /MUSIC_U=([^;\s\r\n,]+)/i.exec(text);
        if (m && m[1] && m[1].trim().length >= 16) return m[1].trim();
        if (list.length === 1 && text.indexOf('=') === -1 && text.length >= 16) return text;
      }
      return '';
    }

    // ---- Persistent State ----
    var dev = await ctx.storage.get(STORAGE_DEV, null);
    if (!dev || !dev.ncmDevId) {
      dev = { ncmDevId: randHex(52, true), nmtid: randHex(32, false) };
      await ctx.storage.set(STORAGE_DEV, dev);
    }

    var savedPrefs = await ctx.storage.get(STORAGE_PREFS, null);
    var prefs = {
      preferLossless: savedPrefs && typeof savedPrefs.preferLossless === 'boolean' ? savedPrefs.preferLossless : true,
      enableHostSearch: savedPrefs && typeof savedPrefs.enableHostSearch === 'boolean' ? savedPrefs.enableHostSearch : true,
      enableHostResolver: savedPrefs && typeof savedPrefs.enableHostResolver === 'boolean' ? savedPrefs.enableHostResolver : true
    };

    var savedAuth = await ctx.storage.get(STORAGE_AUTH, null);
    var auth = Object.assign({
      musicU: '',
      uid: '',
      nickname: '',
      avatar: '',
      vip: false
    }, savedAuth || {});

    var savedPls = await ctx.storage.get(STORAGE_PLAYLISTS, null);
    var userPlaylists = Array.isArray(savedPls) ? savedPls : [];

    var streamCache = {};
    var feedCache = { at: 0, tracks: [] };
    var hotCache = { at: 0, items: [] };

    // Panel UI state
    var activeTab = 'account'; // 'account' | 'discover' | 'settings'
    var syncing = false;
    var webLoginBusy = false;
    var linkInput = '';
    var importedTracks = [];
    var importedTitle = '';
    var qrSession = { active: false, value: '', status: 'idle', statusText: '' };
    var qrPollGen = 0;

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }
    async function saveUserPlaylists() { await ctx.storage.set(STORAGE_PLAYLISTS, userPlaylists); }

    function hasLogin() {
      return Boolean(extractMusicU(auth.musicU));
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
      if (ctx.webAuth && typeof ctx.webAuth.openLogin === 'function') {
        return function (opts) { return ctx.webAuth.openLogin(opts); };
      }
      if (ctx.auth && typeof ctx.auth.openWebLogin === 'function') {
        return function (opts) { return ctx.auth.openWebLogin(opts); };
      }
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

    // ---- Core NetEase EAPI Client ----
    async function eapiPostFull(apiPath, payload, timeoutMs) {
      var mu = extractMusicU(auth.musicU);
      var headerObj = {
        osver: 'Microsoft-Windows-10-Professional-build-22631-64bit',
        deviceId: dev.ncmDevId,
        os: 'pc',
        appver: '3.0.18.203152',
        versioncode: '3001800',
        channel: 'netease',
        requestId: String(Date.now()) + '_' + String(Math.floor(Math.random() * 1000))
      };
      if (mu) headerObj.MUSIC_U = mu;
      var bodyObj = Object.assign({}, payload || {}, { e_r: false, header: JSON.stringify(headerObj) });
      var text = JSON.stringify(bodyObj);
      var digest = pureMd5Hex('nobody' + apiPath + 'use' + text + 'md5forencrypt');
      var paramsHex = pureAes128EcbHex(apiPath + '-36cd479b6b5-' + text + '-36cd479b6b5-' + digest, EAPI_KEY);
      var cookieParts = ['os=pc', 'appver=3.0.18.203152', 'channel=netease', 'deviceId=' + dev.ncmDevId, 'NMTID=' + dev.nmtid];
      if (mu) cookieParts.push('MUSIC_U=' + mu);
      var res = await ctx.http.request({
        method: 'POST',
        url: 'https://interface.music.163.com' + apiPath.replace(/^\/api\//, '/eapi/'),
        headers: {
          'User-Agent': NCM_PC_UA,
          Referer: 'https://music.163.com',
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: cookieParts.join('; ')
        },
        body: 'params=' + encodeURIComponent(paramsHex),
        timeoutMs: timeoutMs || 9000
      });
      var json = null;
      try { json = res && res.body ? JSON.parse(res.body) : null; } catch (e) { json = null; }
      return { status: res ? res.status : 0, json: json, setCookies: collectSetCookies(res) };
    }

    async function eapiPost(apiPath, payload, timeoutMs) {
      var full = await eapiPostFull(apiPath, payload, timeoutMs);
      return full.json;
    }

    function mapNcmSong(raw) {
      var idStr = String((raw && raw.id) || '').trim();
      var arList = Array.isArray(raw && raw.ar) ? raw.ar : (Array.isArray(raw && raw.artists) ? raw.artists : []);
      var ar = arList.map(function (a) { return a && a.name; }).filter(Boolean).join(' / ');
      var al = (raw && (raw.al || raw.album)) || {};
      var dt = Number((raw && (raw.dt !== undefined ? raw.dt : raw.duration)) || 0);
      return {
        id: 'ncm_' + idStr,
        hash: '',
        title: cleanText((raw && raw.name) || '未知歌曲'),
        artist: cleanText(ar || '未知歌手'),
        album: cleanText(al.name || ''),
        coverUrl: normalizeHttps(al.picUrl || ''),
        duration: dt > 3600 ? Math.round(dt / 1000) : Math.round(dt),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'netease',
        sourceTrackId: 'netease:' + idStr,
        sourceTag: '网易云',
        extra: { neteaseId: idStr, albumId: al.id ? String(al.id) : '' }
      };
    }

    function extractNcmId(song) {
      if (!song) return '';
      if (song.extra && song.extra.neteaseId) return String(song.extra.neteaseId).replace(/\D/g, '');
      var stid = String(song.sourceTrackId || '');
      if (stid.indexOf('netease:') === 0) return stid.slice(8).replace(/\D/g, '');
      var id = String(song.id || '');
      if (id.indexOf('ncm_') === 0) return id.slice(4).replace(/\D/g, '');
      if (id.indexOf('omni_netease_') === 0) return id.slice(13).replace(/\D/g, '');
      return '';
    }

    // Strict non-trial gate: ALWAYS reject freeTrialInfo regardless of login state
    function isNcmTrialOrInvalidItem(item, expectedDurationSec) {
      if (!item || typeof item !== 'object') return true;
      if (item.code && Number(item.code) !== 200) return true;
      var rawUrl = String(item.url || '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return true;
      if (item.freeTrialInfo) return true;
      var itemTimeMs = Number(item.time || 0);
      var itemFee = Number(item.fee || 0);
      var expDur = Number(expectedDurationSec || 0);
      if (itemTimeMs > 0 && itemTimeMs <= 45000) {
        if (expDur > 75 || itemFee === 1 || itemFee === 4) return true;
      }
      return false;
    }

    async function resolveNetease(ncmId, quality, expectedDurationSec) {
      var cleanId = String(ncmId || '').replace(/\D/g, '');
      if (!cleanId) return null;
      var levels = (prefs.preferLossless && (quality === 'flac' || quality === 'high'))
        ? ['lossless', 'exhigh', 'standard']
        : quality === '128'
          ? ['standard']
          : ['exhigh', 'standard'];
      for (var i = 0; i < levels.length; i += 1) {
        try {
          var json = await eapiPost('/api/song/enhance/player/url/v1', {
            ids: JSON.stringify([Number(cleanId)]),
            level: levels[i],
            encodeType: 'flac'
          });
          var item = json && Array.isArray(json.data) ? json.data[0] : null;
          if (isNcmTrialOrInvalidItem(item, expectedDurationSec)) continue;
          var cleanUrl = normalizeHttps(item.url).replace(/^https:\/\/m([78])\.music\.126\.net\//i, 'https://m$101.music.126.net/');
          var itemBr = Number(item.br || 0);
          var itemLevel = String(item.level || '').toLowerCase();
          var isFlac = /\.flac(\?|$)/i.test(cleanUrl) || itemLevel === 'lossless' || itemLevel === 'hires' || itemBr >= 700000;
          var q = isFlac ? 'flac' : (itemBr >= 256000 || itemLevel === 'exhigh' ? '320' : '128');
          return {
            url: cleanUrl,
            quality: q,
            sourcePlatform: 'netease',
            sourceTag: '网易云 · ' + (q === 'flac' ? 'FLAC' : q + 'k'),
            durationMs: Number(item.time || 0) > 0 ? Number(item.time) : undefined
          };
        } catch (e) {}
      }
      return null;
    }

    async function searchNeteaseSongs(q, page, pageSize) {
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(50, Number(pageSize || 20)));
      var json = await eapiPost('/api/cloudsearch/pc', { s: q, type: 1, limit: ps, offset: (pg - 1) * ps });
      var list = (json && json.result && Array.isArray(json.result.songs) && json.result.songs) || [];
      var total = Number((json && json.result && json.result.songCount) || list.length);
      return { songs: list.map(mapNcmSong), total: total };
    }

    async function searchNeteaseScoped(query, scope, page, pageSize) {
      var kw = String(query || '').trim();
      var sc = String(scope || 'song').toLowerCase();
      if (sc === 'songs') sc = 'song';
      if (sc === 'playlists') sc = 'playlist';
      if (sc === 'artists') sc = 'artist';
      if (sc === 'albums') sc = 'album';
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(50, Number(pageSize || 20)));
      var offset = (pg - 1) * ps;

      var empty = {
        scope: sc, query: kw, page: pg, pageSize: ps, total: 0, hasMore: false,
        songs: [], playlists: [], artists: [], albums: [], items: []
      };
      if (!kw) return empty;

      if (sc === 'playlist') {
        var pj = await eapiPost('/api/cloudsearch/pc', { s: kw, type: 1000, limit: ps, offset: offset });
        var rawPls = (pj && pj.result && Array.isArray(pj.result.playlists) && pj.result.playlists) || [];
        var pTotal = Number((pj && pj.result && pj.result.playlistCount) || rawPls.length);
        var playlists = rawPls.map(function (pl) {
          return {
            id: String(pl.id),
            title: cleanText(pl.name || '网易云歌单'),
            subtitle: cleanText(((pl.creator && pl.creator.nickname) || '') + (pl.trackCount ? ' · ' + pl.trackCount + ' 首' : '')),
            creator: cleanText((pl.creator && pl.creator.nickname) || ''),
            coverUrl: normalizeHttps(pl.coverImgUrl || ''),
            trackCount: Number(pl.trackCount || 0),
            playCount: Number(pl.playCount || 0),
            badge: '网易歌单',
            action: 'playPlaylist',
            payload: { playlistId: String(pl.id), name: cleanText(pl.name || '') }
          };
        });
        return Object.assign(empty, { total: pTotal, hasMore: offset + playlists.length < pTotal, playlists: playlists, items: playlists });
      }

      if (sc === 'artist') {
        var aj = await eapiPost('/api/cloudsearch/pc', { s: kw, type: 100, limit: ps, offset: offset });
        var rawArts = (aj && aj.result && Array.isArray(aj.result.artists) && aj.result.artists) || [];
        var aTotal = Number((aj && aj.result && aj.result.artistCount) || rawArts.length);
        var artists = rawArts.map(function (ar) {
          return {
            id: String(ar.id),
            name: cleanText(ar.name || ''),
            title: cleanText(ar.name || ''),
            coverUrl: normalizeHttps(ar.img1v1Url || ar.picUrl || ''),
            avatar: normalizeHttps(ar.img1v1Url || ar.picUrl || ''),
            albumCount: Number(ar.albumSize || 0),
            trackCount: Number(ar.musicSize || 0),
            badge: '歌手',
            action: 'playArtist',
            payload: { artistId: String(ar.id), name: cleanText(ar.name || '') }
          };
        });
        return Object.assign(empty, { total: aTotal, hasMore: offset + artists.length < aTotal, artists: artists, items: artists });
      }

      if (sc === 'album') {
        var alj = await eapiPost('/api/cloudsearch/pc', { s: kw, type: 10, limit: ps, offset: offset });
        var rawAlbs = (alj && alj.result && Array.isArray(alj.result.albums) && alj.result.albums) || [];
        var alTotal = Number((alj && alj.result && alj.result.albumCount) || rawAlbs.length);
        var albums = rawAlbs.map(function (al) {
          return {
            id: String(al.id),
            title: cleanText(al.name || ''),
            name: cleanText(al.name || ''),
            artist: cleanText((al.artist && al.artist.name) || ''),
            coverUrl: normalizeHttps(al.picUrl || ''),
            trackCount: Number(al.size || 0),
            publishTime: Number(al.publishTime || 0),
            badge: '专辑',
            action: 'playAlbum',
            payload: { albumId: String(al.id), name: cleanText(al.name || '') }
          };
        });
        return Object.assign(empty, { total: alTotal, hasMore: offset + albums.length < alTotal, albums: albums, items: albums });
      }

      var sr = await searchNeteaseSongs(kw, pg, ps);
      return Object.assign(empty, {
        scope: 'song',
        total: sr.total,
        hasMore: offset + sr.songs.length < sr.total,
        songs: sr.songs,
        items: sr.songs
      });
    }

    async function fetchNeteasePlaylistDetail(rawId) {
      var str = String(rawId || '').trim();
      var urlM = /(?:playlist\?[^#\s]*?id=|playlist\/)(\d+)/i.exec(str);
      var cleanId = urlM ? urlM[1] : str.replace(/^ncm_/i, '').replace(/\D/g, '');
      if (!cleanId) return { title: '网易云歌单', coverUrl: '', tracks: [] };

      var json = await eapiPost('/api/v6/playlist/detail', { id: Number(cleanId), n: 100, s: 0 });
      var pl = json && json.playlist;
      var coverUrl = normalizeHttps((pl && pl.coverImgUrl) || '');
      var rawTracks = (pl && Array.isArray(pl.tracks) && pl.tracks) || [];
      var trackIds = (pl && Array.isArray(pl.trackIds))
        ? pl.trackIds.slice(0, 150).map(function (t) { return Number(t && t.id); }).filter(Boolean)
        : [];
      var songs = rawTracks;
      if (trackIds.length > rawTracks.length) {
        try {
          var detail = await eapiPost('/api/v3/song/detail', {
            c: JSON.stringify(trackIds.map(function (id) { return { id: id }; }))
          });
          if (detail && Array.isArray(detail.songs) && detail.songs.length) {
            songs = detail.songs;
          }
        } catch (e) {}
      }
      return {
        id: cleanId,
        title: cleanText((pl && pl.name) || '网易云歌单'),
        coverUrl: coverUrl,
        tracks: songs.slice(0, 150).map(mapNcmSong)
      };
    }

    async function fetchNeteaseAlbumTracks(albumId) {
      var cleanId = String(albumId || '').replace(/\D/g, '');
      if (!cleanId) return [];
      var json = await eapiPost('/api/v1/album/' + cleanId, {}, 8500).catch(function () { return null; });
      var list = (json && Array.isArray(json.songs) && json.songs) || [];
      return list.map(mapNcmSong);
    }

    async function fetchNeteaseArtistTopTracks(artistId) {
      var cleanId = String(artistId || '').replace(/\D/g, '');
      if (!cleanId) return [];
      var json = await eapiPost('/api/artist/top/song', { id: Number(cleanId) }, 8500).catch(function () { return null; });
      var list = (json && Array.isArray(json.songs) && json.songs) || [];
      return list.map(mapNcmSong);
    }

    async function fetchHotSearch() {
      if (hotCache.items.length && Date.now() - hotCache.at < 15 * 60 * 1000) {
        return hotCache.items;
      }
      try {
        var json = await eapiPost('/api/search/hot/detail', {}, 7000);
        var list = (json && Array.isArray(json.data) && json.data) || [];
        if (list.length) {
          hotCache = {
            at: Date.now(),
            items: list.slice(0, 20).map(function (it, idx) {
              var kw = cleanText(it.searchWord || it.first || '');
              return {
                keyword: kw,
                title: kw,
                score: Number(it.score || (20 - idx) * 1000),
                desc: cleanText(it.content || ''),
                badge: it.iconType === 1 ? '热' : (it.iconType === 2 ? '新' : '')
              };
            }).filter(function (x) { return Boolean(x.keyword); })
          };
          if (hotCache.items.length) return hotCache.items;
        }
      } catch (e) {}
      return FALLBACK_HOT_WORDS.map(function (w, i) {
        return { keyword: w, title: w, score: (20 - i) * 1000, desc: '', badge: i < 3 ? '热' : '' };
      });
    }

    async function resolveSongNcmId(song) {
      var direct = extractNcmId(song);
      if (direct) return direct;
      var kw = (String((song && song.title) || '') + ' ' + String((song && song.artist) || '').split(/[/、,&，]+/)[0]).trim();
      if (!kw) return '';
      var sr = await searchNeteaseSongs(kw, 1, 5).catch(function () { return { songs: [] }; });
      var best = null;
      var bestScore = 0;
      for (var i = 0; i < sr.songs.length; i += 1) {
        var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), sr.songs[i].title, sr.songs[i].artist, sr.songs[i].duration);
        if (sc > bestScore) { bestScore = sc; best = sr.songs[i]; }
      }
      return best ? extractNcmId(best) : (sr.songs[0] ? extractNcmId(sr.songs[0]) : '');
    }

    async function fetchLyrics(song) {
      var ncmId = await resolveSongNcmId(song);
      if (!ncmId) return { lrc: '', tlyric: '', romaLrc: '', klyric: '', source: 'netease' };
      var json = await eapiPost('/api/song/lyric', { id: Number(ncmId), lv: -1, tv: -1, rv: -1, yv: -1 }, 8000).catch(function () { return null; });
      if (!json) return { lrc: '', tlyric: '', romaLrc: '', klyric: '', source: 'netease' };
      return {
        lrc: String((json.lrc && json.lrc.lyric) || ''),
        tlyric: String((json.tlyric && json.tlyric.lyric) || ''),
        romaLrc: String((json.romalrc && json.romalrc.lyric) || ''),
        klyric: String((json.yrc && json.yrc.lyric) || (json.klyric && json.klyric.lyric) || ''),
        source: 'netease'
      };
    }

    async function fetchComments(song, options) {
      var ncmId = await resolveSongNcmId(song);
      if (!ncmId) return { total: 0, hot: [], newest: [] };
      var limit = Math.max(1, Math.min(50, Number((options && options.limit) || 20)));
      var offset = Math.max(0, Number((options && options.offset) || 0));
      var res = await ctx.http.request({
        url: 'https://music.163.com/api/v1/resource/comments/R_SO_4_' + encodeURIComponent(ncmId) + '?limit=' + limit + '&offset=' + offset,
        method: 'GET',
        headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://music.163.com/' },
        timeoutMs: 9000
      }).catch(function () { return null; });
      var json = null;
      try { json = res && res.body ? JSON.parse(res.body) : null; } catch (e) { json = null; }
      if (!json) return { total: 0, hot: [], newest: [] };
      function mapCmt(c) {
        return {
          id: String((c && c.commentId) || ''),
          user: cleanText((c && c.user && c.user.nickname) || '云村听友'),
          avatar: normalizeHttps((c && c.user && c.user.avatarUrl) || ''),
          content: String((c && c.content) || '').trim(),
          likes: Number((c && c.likedCount) || 0),
          time: String((c && c.timeStr) || ''),
          timestamp: Number((c && c.time) || 0),
          liked: Boolean(c && c.liked)
        };
      }
      var hot = (Array.isArray(json.hotComments) ? json.hotComments : []).map(mapCmt);
      var newest = (Array.isArray(json.comments) ? json.comments : []).map(mapCmt);
      return {
        total: Number(json.total || hot.length + newest.length),
        hot: hot,
        newest: newest
      };
    }

    async function hydrateChartCovers() {
      try {
        var json = await eapiPost('/api/toplist', {}, 6500);
        var list = (json && Array.isArray(json.list) && json.list) || [];
        var byId = {};
        for (var i = 0; i < list.length; i += 1) {
          if (list[i] && list[i].id) byId[String(list[i].id)] = list[i];
        }
        for (var j = 0; j < CHARTS.length; j += 1) {
          var hit = byId[CHARTS[j].id];
          if (hit) {
            if (hit.coverImgUrl) CHARTS[j].coverUrl = normalizeHttps(hit.coverImgUrl);
            if (hit.updateFrequency) CHARTS[j].sub = String(hit.updateFrequency);
          }
        }
      } catch (e) {}
    }

    async function syncProfileAndPlaylists() {
      if (!hasLogin()) return false;
      try {
        var json = await eapiPost('/api/nuser/account/get', {}, 7500);
        var profile = json && json.profile;
        var account = json && json.account;
        if (profile && (profile.userId || profile.nickname)) {
          auth.uid = String(profile.userId || auth.uid || '');
          auth.nickname = String(profile.nickname || auth.nickname || '网易云用户');
          auth.avatar = normalizeHttps(profile.avatarUrl || auth.avatar || '');
          auth.vip = Number((account && account.vipType) || profile.vipType || 0) > 0;
          await saveAuth();
        }
        if (auth.uid) {
          var plRes = await eapiPost('/api/user/playlist', { uid: Number(auth.uid), limit: 40, offset: 0, includeVideo: false }, 8500);
          var list = (plRes && Array.isArray(plRes.playlist) && plRes.playlist) || [];
          if (list.length) {
            userPlaylists = list.slice(0, 30).map(function (pl, idx) {
              var isOwner = String((pl.creator && pl.creator.userId) || '') === String(auth.uid);
              return {
                id: String(pl.id),
                name: cleanText(pl.name || '网易云歌单'),
                coverUrl: normalizeHttps(pl.coverImgUrl || ''),
                trackCount: Number(pl.trackCount || 0),
                isOwner: isOwner,
                isFavorite: idx === 0 && isOwner && (Number(pl.specialType || 0) === 5 || String(pl.name || '').indexOf('喜欢') >= 0),
                badge: idx === 0 && isOwner ? '红心歌单' : (isOwner ? '自建' : '收藏')
              };
            });
            await saveUserPlaylists();
          }
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    // ---- Auth Flows (Native QR + Official WebView) ----
    async function startQrLogin() {
      stopQrSession(false);
      var myGen = qrPollGen;
      qrSession = { active: true, value: '', status: 'loading', statusText: '正在申请网易云二维码…' };
      ctx.ui.refreshPanel();
      try {
        var usePlain = false;
        var unikey = '';
        var keyCode = 0;
        try {
          var keyRes = await eapiPostFull('/api/login/qrcode/unikey', { type: 3 }, 7000);
          keyCode = Number((keyRes && keyRes.json && keyRes.json.code) || 0);
          unikey = String((keyRes && keyRes.json && keyRes.json.unikey) || '').trim();
        } catch (e) {}
        if (!unikey && keyCode !== -462 && keyCode !== 8821) {
          usePlain = true;
          var pRes = await ctx.http.request({
            url: 'https://music.163.com/api/login/qrcode/unikey?type=1',
            method: 'GET',
            headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://music.163.com/' },
            timeoutMs: 7000
          });
          var pj = JSON.parse((pRes && pRes.body) || '{}');
          keyCode = Number(pj.code || 0);
          unikey = String(pj.unikey || '').trim();
        }
        if (myGen !== qrPollGen) return;
        if (keyCode === -462 || keyCode === 8821) {
          qrSession = { active: true, value: '', status: 'error', statusText: '触发网易风控 (' + keyCode + ')，请改用「网页登录」' };
          ctx.ui.refreshPanel();
          return;
        }
        if (!unikey) throw new Error('未能获取二维码凭证');
        qrSession = { active: true, value: 'https://music.163.com/login?codekey=' + unikey, status: 'waiting', statusText: '请打开手机网易云音乐 App 扫一扫' };
        ctx.ui.refreshPanel();

        (async function () {
          for (var round = 0; round < 65; round += 1) {
            await delay(2300);
            if (myGen !== qrPollGen) return;
            try {
              var chk = null;
              var ckList = [];
              if (usePlain) {
                var r = await ctx.http.request({
                  url: 'https://music.163.com/api/login/qrcode/client/login?key=' + encodeURIComponent(unikey) + '&type=1',
                  method: 'GET',
                  headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://music.163.com/' },
                  timeoutMs: 7000
                });
                chk = JSON.parse((r && r.body) || '{}');
                ckList = collectSetCookies(r);
              } else {
                var full = await eapiPostFull('/api/login/qrcode/client/login', { key: unikey, type: 3 }, 7000);
                chk = full.json || {};
                ckList = full.setCookies || [];
              }
              if (myGen !== qrPollGen) return;
              var code = Number((chk && chk.code) || 0);
              if (code === 800) {
                qrSession = Object.assign({}, qrSession, { status: 'expired', statusText: '二维码已过期，请刷新' });
                ctx.ui.refreshPanel();
                return;
              }
              if (code === 802) {
                qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '已扫码，请在 App 上确认登录' });
                ctx.ui.refreshPanel();
                continue;
              }
              if (code === -462 || code === 8821) {
                qrSession = Object.assign({}, qrSession, { status: 'error', statusText: '网易安全校验拦截，请改用网页登录' });
                ctx.ui.refreshPanel();
                return;
              }
              if (code === 803) {
                var mu = extractMusicU(ckList) || extractMusicU((chk && chk.cookie) || '');
                if (!mu) {
                  qrSession = Object.assign({}, qrSession, { status: 'error', statusText: '未捕获到 MUSIC_U，请改用网页登录' });
                  ctx.ui.refreshPanel();
                  return;
                }
                auth.musicU = mu;
                streamCache = {};
                feedCache = { at: 0, tracks: [] };
                await saveAuth();
                stopQrSession(true);
                await syncProfileAndPlaylists();
                ctx.ui.haptic('success');
                ctx.ui.toast('网易云登录成功' + (auth.nickname ? '：' + auth.nickname : ''));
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
      if (!openWeb) {
        ctx.ui.toast('当前环境不支持内置网页登录，请使用扫码或手动 MUSIC_U', 3200);
        return;
      }
      if (webLoginBusy) return;
      stopQrSession(true);
      webLoginBusy = true;
      ctx.ui.refreshPanel();
      try {
        var res = await openWeb({
          url: 'https://music.163.com/#/login',
          title: '网易云音乐官方网页登录',
          cookieUrls: ['https://music.163.com/', 'https://interface.music.163.com/', 'https://y.music.163.com/', 'https://163.com/'],
          requiredCookieGroups: [['MUSIC_U']],
          userAgent: DESKTOP_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) {
          if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3400);
          return;
        }
        var captured = String((res.cookies && res.cookies.MUSIC_U) || extractMusicU(res.cookie) || '').trim();
        if (captured.length < 16) {
          ctx.ui.toast('未采集到有效 MUSIC_U，请重试', 3000);
          return;
        }
        auth.musicU = captured;
        streamCache = {};
        feedCache = { at: 0, tracks: [] };
        await saveAuth();
        await syncProfileAndPlaylists();
        ctx.ui.haptic('success');
        ctx.ui.toast('网易云登录成功' + (auth.nickname ? '：' + auth.nickname : ''));
      } catch (e) {
        ctx.ui.toast('网页登录失败：' + ((e && e.message) || '请重试'), 3200);
      } finally {
        webLoginBusy = false;
        ctx.ui.refreshPanel();
      }
    }

    function mapPlaylistItems(list) {
      return (list || []).map(function (pl) {
        return {
          id: pl.id,
          playlistId: pl.id,
          title: pl.name,
          subtitle: pl.trackCount ? pl.trackCount + ' 首' : (pl.badge || '网易云歌单'),
          coverUrl: pl.coverUrl || undefined,
          trackCount: pl.trackCount || 0,
          isOwner: Boolean(pl.isOwner),
          isFavorite: Boolean(pl.isFavorite),
          badge: pl.badge || '歌单',
          placeholderColor: ACCENT_COLOR,
          action: 'playPlaylist',
          payload: { playlistId: pl.id, name: pl.name }
        };
      });
    }

    function mapChartItems() {
      return CHARTS.map(function (c) {
        return {
          id: c.id,
          playlistId: c.id,
          title: c.label,
          subtitle: c.sub,
          coverUrl: c.coverUrl || undefined,
          badge: '官方榜',
          placeholderColor: c.color,
          action: 'playChart',
          payload: { chartId: c.id, name: c.label }
        };
      });
    }

    // ---- 1. Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: '网易云',
        badge: '网易',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          return searchNeteaseSongs(q, page || 1, pageSize || 20);
        }
      });
    }

    // ---- 2. Audio Resolver (Strictly Rejects freeTrialInfo!) ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: '网易云音乐源',
      async searchCandidates(song) {
        if (!prefs.enableHostResolver || !song) return [];
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return [];
        var sr = await searchNeteaseSongs(kw, 1, 8).catch(function () { return { songs: [] }; });
        var out = [];
        for (var i = 0; i < sr.songs.length; i += 1) {
          var s = sr.songs[i];
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), s.title, s.artist, s.duration);
          if (sc < 0.48) continue;
          out.push({
            id: s.sourceTrackId,
            channel: 'external',
            channelLabel: '网易云音乐',
            platform: 'netease',
            sourcePlatform: 'netease',
            externalId: extractNcmId(s),
            title: s.title,
            artist: s.artist,
            album: s.album,
            duration: s.duration,
            coverUrl: s.coverUrl,
            quality: prefs.preferLossless ? 'flac' : '320',
            score: sc,
            extra: s.extra
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });
        return out.slice(0, 5);
      },
      async resolveCandidate(cand, quality, expectedDurationSec) {
        var ncmId = String((cand && ((cand.extra && cand.extra.neteaseId) || cand.externalId)) || '').replace(/\D/g, '');
        if (!ncmId) return null;
        return resolveNetease(ncmId, quality || 'flac', expectedDurationSec || Number((cand && cand.duration) || 0));
      },
      async resolveFallback(song, quality) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'netease';
        if (!isOwn && !prefs.enableHostResolver) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist)) + '@' + String(quality || 'flac');
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;

        var ncmId = extractNcmId(song);
        var expDur = Number(song.duration || 0);
        if (ncmId) {
          var direct = await resolveNetease(ncmId, quality || 'flac', expDur);
          if (direct) {
            streamCache[cacheKey] = { data: direct, expiresAt: Date.now() + 18 * 60 * 1000 };
            return direct;
          }
          return null;
        }
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return null;
        var sr = await searchNeteaseSongs(kw, 1, 6).catch(function () { return { songs: [] }; });
        var best = null;
        var bestScore = 0;
        for (var i = 0; i < sr.songs.length; i += 1) {
          var sc = scoreTrackMatch(song.title, song.artist, expDur, sr.songs[i].title, sr.songs[i].artist, sr.songs[i].duration);
          if (sc > bestScore) { bestScore = sc; best = sr.songs[i]; }
        }
        if (!best || bestScore < 0.54) return null;
        var resolved = await resolveNetease(extractNcmId(best), quality || 'flac', Number(best.duration || expDur));
        if (resolved) {
          streamCache[cacheKey] = { data: resolved, expiresAt: Date.now() + 18 * 60 * 1000 };
        }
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
              label: '网易云音乐',
              shortLabel: '网易云',
              badge: logged ? (auth.vip ? '黑胶 VIP' : '已登录') : '免登录',
              accentColor: ACCENT_COLOR,
              icon: 'music',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'lyrics', 'comments', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          if (force || !CHARTS[0].coverUrl) {
            await hydrateChartCovers();
          }
          var tracks = feedCache.tracks;
          if (force || !tracks.length || Date.now() - feedCache.at > 5 * 60 * 1000) {
            var pl = await fetchNeteasePlaylistDetail('19723756').catch(function () { return { tracks: [] }; });
            tracks = (pl.tracks || []).slice(0, 24);
            if (tracks.length) feedCache = { at: Date.now(), tracks: tracks };
          }
          var logged = hasLogin();
          var shelves = [];
          if (logged && userPlaylists.length) {
            shelves.push({
              id: 'ncm_user_playlists',
              title: '我的云歌单',
              subtitle: (auth.nickname || '已登录') + ' · 共 ' + userPlaylists.length + ' 个',
              layout: 'row',
              items: mapPlaylistItems(userPlaylists.slice(0, 12))
            });
          }
          shelves.push({
            id: 'ncm_official_charts',
            title: '网易云官方热榜',
            subtitle: '飙升 / 热歌 / 新歌 / 原创实时直连',
            layout: 'grid',
            items: mapChartItems()
          });
          return {
            title: '网易云音乐',
            subtitle: logged
              ? (auth.nickname || '已登录') + (auth.vip ? ' · 黑胶 VIP 无损直连' : ' · 云歌单已同步')
              : '免登录直听云音乐热榜 · 登录解锁红心歌单与黑胶无损',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: tracks,
            tracksTitle: '云音乐飙升榜 · 实时热曲',
            loginAction: logged ? undefined : { label: '扫码 / 网页登录网易云', action: 'wsLogin' },
            refreshAction: { label: '刷新网易云', action: 'wsRefresh' }
          };
        },

        async getLibrary(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          var logged = hasLogin();
          if (logged && (force || !userPlaylists.length)) {
            await syncProfileAndPlaylists();
          }
          var allItems = mapPlaylistItems(userPlaylists);
          var favorites = allItems.filter(function (p) { return p.isFavorite; });
          var created = allItems.filter(function (p) { return p.isOwner && !p.isFavorite; });
          var collected = allItems.filter(function (p) { return !p.isOwner; });
          var sections = [];
          if (favorites.length) {
            sections.push({ id: 'ncm_fav', title: '我喜欢的音乐', subtitle: '红心收藏', items: favorites });
          }
          if (created.length) {
            sections.push({ id: 'ncm_created', title: '自建歌单', subtitle: created.length + ' 个', items: created });
          }
          if (collected.length) {
            sections.push({ id: 'ncm_collected', title: '收藏歌单', subtitle: collected.length + ' 个', items: collected });
          }
          if (!logged) {
            sections.push({ id: 'ncm_charts_lib', title: '免登录精选榜单', subtitle: '登录后自动同步个人云歌单', items: mapChartItems() });
          }
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || '网易云用户') : '未登录网易云音乐',
            avatar: auth.avatar || '',
            subtitle: logged ? ('已同步 ' + userPlaylists.length + ' 个云歌单') : '扫码或官方网页登录以同步个人歌单与红心曲库',
            badge: logged ? (auth.vip ? '黑胶 VIP' : '已登录') : '未登录',
            accentColor: ACCENT_COLOR,
            favorites: favorites,
            playlists: allItems,
            sections: sections,
            loginActions: logged
              ? [{ id: 'ncm_sync', label: '同步歌单', action: 'wsRefresh', variant: 'primary' }, { id: 'ncm_logout', label: '退出登录', action: 'wsLogout', variant: 'secondary' }]
              : [{ id: 'ncm_qr', label: '扫码登录', action: 'wsStartQr', variant: 'primary' }, { id: 'ncm_web', label: '网页登录', action: 'wsLogin', variant: 'secondary' }],
            refreshAction: { label: '刷新曲库', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId, options) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') {
            target = target.playlistId || target.id || target.chartId || target.albumId || target.artistId || '';
          }
          var s = String(target || '').trim();
          if (!s) return [];
          if (s.indexOf('album:') === 0) return fetchNeteaseAlbumTracks(s.slice(6));
          if (s.indexOf('artist:') === 0) return fetchNeteaseArtistTopTracks(s.slice(7));
          var res = await fetchNeteasePlaylistDetail(s);
          return res.tracks || [];
        },

        async getHotSearch() {
          return fetchHotSearch();
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          if (typeof query === 'object' && query !== null) {
            return searchNeteaseScoped(query.query || query.keyword, query.scope || query.type, query.page, query.pageSize);
          }
          return searchNeteaseScoped(query, scope || 'song', page || 1, pageSize || 20);
        },

        async getLyrics(workspaceId, song) {
          var targetSong = typeof song === 'undefined' ? workspaceId : song;
          return fetchLyrics(targetSong);
        },

        async getComments(workspaceId, song, options) {
          var targetSong = typeof song === 'undefined' ? workspaceId : song;
          var opts = typeof song === 'undefined' ? {} : (options || {});
          return fetchComments(targetSong, opts);
        },

        async getProfile() {
          var logged = hasLogin();
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || '网易云用户') : '未登录网易云音乐',
            avatar: auth.avatar || '',
            subtitle: logged ? '已连接网易云账号，支持云歌单、双语歌词与无损直连' : '支持原生扫码与官方网页登录',
            badge: logged ? (auth.vip ? '黑胶 VIP' : '已登录') : '未登录',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: '云歌单', value: String(userPlaylists.length) },
              { label: '首选音质', value: prefs.preferLossless ? 'FLAC' : '320K' }
            ],
            primaryAction: logged
              ? { label: '同步网易云歌单', action: 'wsRefresh' }
              : { label: '网页登录网易云', action: 'wsLogin' },
            secondaryAction: logged
              ? { label: '管理账号', action: 'wsOpenAccounts' }
              : { label: '网易云扫码', action: 'wsStartQr' },
            playlists: mapPlaylistItems(userPlaylists.slice(0, 12))
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if ((action === 'playChart' || action === 'playPlaylist') && (p.chartId || p.playlistId || p.id)) {
            ctx.ui.toast('正在载入网易云歌单…', 1500);
            var pl = await fetchNeteasePlaylistDetail(p.chartId || p.playlistId || p.id);
            if (pl.tracks && pl.tracks.length) {
              await ctx.player.playTracks(pl.tracks, 0);
              ctx.ui.haptic('light');
            } else {
              ctx.ui.toast('未能读取歌单曲目');
            }
            return;
          }
          if (action === 'playAlbum' && p.albumId) {
            var aTracks = await fetchNeteaseAlbumTracks(p.albumId);
            if (aTracks.length) await ctx.player.playTracks(aTracks, 0);
            return;
          }
          if (action === 'playArtist' && p.artistId) {
            var arTracks = await fetchNeteaseArtistTopTracks(p.artistId);
            if (arTracks.length) await ctx.player.playTracks(arTracks, 0);
            return;
          }
          if (action === 'wsLogin') {
            if (isWebLoginAvailable()) { await startWebLogin(); return; }
            activeTab = 'account';
            openSelfPanel();
            await startQrLogin();
            return;
          }
          if (action === 'wsStartQr') {
            activeTab = 'account';
            openSelfPanel();
            await startQrLogin();
            return;
          }
          if (action === 'wsOpenAccounts') {
            activeTab = 'account';
            openSelfPanel();
            ctx.ui.refreshPanel();
            return;
          }
          if (action === 'wsLogout') {
            auth = { musicU: '', uid: '', nickname: '', avatar: '', vip: false };
            userPlaylists = [];
            streamCache = {};
            await saveAuth();
            await saveUserPlaylists();
            ctx.ui.toast('已退出网易云登录');
            ctx.ui.refreshPanel();
            return;
          }
          if (action === 'wsRefresh') {
            feedCache = { at: 0, tracks: [] };
            await Promise.all([hydrateChartCovers(), syncProfileAndPlaylists()]);
            ctx.ui.toast('网易云工作区已刷新');
            ctx.ui.refreshPanel();
          }
        }
      });
    }

    // ---- 4. Panel (Account Center + QR/WebAuth + Link Importer) ----
    ctx.registerPanel({
      title: '网易云音乐源',
      getBadge: function () {
        if (!hasLogin()) return { text: '免登录可用', tone: 'muted' };
        return { text: auth.vip ? '黑胶 VIP' : '已登录', tone: 'accent' };
      },
      async render() {
        var logged = hasLogin();
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'ncmTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'account', label: '账号中心' },
                  { id: 'discover', label: '榜单与导入' },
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
              title: logged ? (auth.nickname || '网易云用户') : '网易云音乐账号中心',
              subtitle: logged
                ? ('已同步 ' + userPlaylists.length + ' 个歌单 · ' + (auth.vip ? '黑胶 VIP 无损直连' : '已连接云曲库'))
                : '支持应用内原生扫码与官方网页登录，严格拦截试听片段',
              coverUrl: logged && auth.avatar ? auth.avatar : undefined,
              badge: logged ? (auth.vip ? '黑胶 VIP' : '已登录') : '未登录',
              tone: 'rose',
              primaryAction: logged
                ? { label: syncing ? '同步中…' : '同步云歌单', action: 'syncNow', loading: syncing }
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
                id: 'ncmQrCard',
                value: qrSession.value,
                title: '网易云音乐 · 扫码登录',
                subtitle: '打开手机网易云 App 扫一扫确认登录',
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
                { id: 'ncmQrRef', label: '刷新二维码', action: 'startQr', variant: 'secondary' },
                { id: 'ncmQrCancel', label: '取消扫码', action: 'cancelQr', variant: 'secondary' }
              ]
            });
          }
          sections.push({ blocks: accBlocks });
          sections.push({
            blocks: [
              {
                type: 'collapsible',
                id: 'ncmManualFold',
                title: '手动配置 MUSIC_U Cookie',
                defaultOpen: false,
                blocks: [
                  {
                    type: 'text-input',
                    id: 'ncmMusicUInput',
                    label: 'MUSIC_U（支持粘贴完整 Cookie）',
                    value: auth.musicU || '',
                    placeholder: '粘贴 MUSIC_U 值或完整 Cookie…',
                    submitLabel: '保存',
                    action: 'saveManualCookie',
                    clearable: true
                  }
                ]
              }
            ]
          });
          return { displayMode: 'page', sections: sections };
        }

        if (activeTab === 'discover') {
          sections.push({
            title: '官方热榜',
            blocks: [{ type: 'media-grid', columns: 2, items: mapChartItems() }]
          });
          sections.push({
            title: '歌单链接直读',
            blocks: [
              {
                type: 'text-input',
                id: 'ncmLinkInput',
                label: '网易云歌单链接或歌单 ID',
                value: linkInput,
                placeholder: 'https://music.163.com/playlist?id=... 或纯数字 ID',
                submitLabel: '读取',
                action: 'importLink',
                clearable: true
              }
            ]
          });
          if (importedTracks.length) {
            sections.push({
              title: importedTitle || '已读取歌单',
              blocks: [
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'ncmPlayImp', label: '播放全部 (' + importedTracks.length + ')', action: 'playImported', variant: 'primary' },
                    { id: 'ncmSaveImp', label: '存本地歌单', action: 'saveImported', variant: 'secondary' }
                  ]
                },
                {
                  type: 'track-list',
                  items: importedTracks.slice(0, 40).map(function (s, idx) {
                    return { id: s.id + '_' + idx, title: s.title, artist: s.artist, album: s.album, coverUrl: s.coverUrl, action: 'playImportedAt', payload: { index: idx } };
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
            { type: 'toggle', id: 'ncmTogLossless', label: '优先无损 FLAC', sub: '已登录黑胶 VIP 时优先获取无损流，严拒 30 秒试听', value: Boolean(prefs.preferLossless), action: 'toggleLossless' },
            { type: 'toggle', id: 'ncmTogSearch', label: '接入主搜索栏', sub: '在全局搜索中提供网易云直搜结果', value: Boolean(prefs.enableHostSearch), action: 'toggleHostSearch' },
            { type: 'toggle', id: 'ncmTogRes', label: '参与跨源音频解析', sub: '允许其他音源或解灰桥调度网易云完整流', value: Boolean(prefs.enableHostResolver), action: 'toggleHostResolver' },
            { type: 'button-row', buttons: [{ id: 'ncmClrCache', label: '清空音轨缓存', action: 'clearCache', variant: 'secondary' }] }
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
          try { await syncProfileAndPlaylists(); ctx.ui.toast('已同步 ' + userPlaylists.length + ' 个歌单'); } finally { syncing = false; ctx.ui.refreshPanel(); }
          return;
        }
        if (action === 'logout') {
          auth = { musicU: '', uid: '', nickname: '', avatar: '', vip: false };
          userPlaylists = []; streamCache = {};
          await saveAuth(); await saveUserPlaylists();
          ctx.ui.toast('已退出网易云登录'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'saveManualCookie') {
          auth.musicU = extractMusicU(p.value || '') || String(p.value || '').trim();
          streamCache = {}; await saveAuth();
          await syncProfileAndPlaylists();
          ctx.ui.toast('已保存 MUSIC_U'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'playChart' && p.chartId) {
          var col = await fetchNeteasePlaylistDetail(p.chartId);
          if (col.tracks.length) await ctx.player.playTracks(col.tracks, 0);
          return;
        }
        if (action === 'importLink') {
          linkInput = String(p.value || '').trim();
          var pl = await fetchNeteasePlaylistDetail(linkInput);
          importedTitle = pl.title;
          importedTracks = pl.tracks || [];
          ctx.ui.toast(importedTracks.length ? '读取成功，共 ' + importedTracks.length + ' 首' : '未读取到歌单曲目');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playImported' && importedTracks.length) { await ctx.player.playTracks(importedTracks, 0); return; }
        if (action === 'playImportedAt' && typeof p.index === 'number') { await ctx.player.playTracks(importedTracks, p.index); return; }
        if (action === 'saveImported' && importedTracks.length && ctx.localPlaylists) {
          var created = await ctx.localPlaylists.create(importedTitle || '网易云导入歌单', '来自网易云音乐源 v2');
          if (created && created.id) {
            await ctx.localPlaylists.addTracks(created.id, importedTracks);
            ctx.ui.toast('已存入本地歌单');
          }
          return;
        }
        if (action === 'toggleLossless') { prefs.preferLossless = !prefs.preferLossless; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostSearch') { prefs.enableHostSearch = !prefs.enableHostSearch; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostResolver') { prefs.enableHostResolver = !prefs.enableHostResolver; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'clearCache') { streamCache = {}; feedCache = { at: 0, tracks: [] }; ctx.ui.toast('已清空缓存'); ctx.ui.refreshPanel(); }
      }
    });

    hydrateChartCovers().catch(function () {});
    if (hasLogin()) syncProfileAndPlaylists().catch(function () {});
  }
});
