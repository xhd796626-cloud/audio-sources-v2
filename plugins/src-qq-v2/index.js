// src-qq-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Standalone QQ Music modular source workspace, resolver, lyrics, comments & QQ/WeChat auth center.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-qq-v2';
    var WORKSPACE_ID = 'qq';
    var ACCENT_COLOR = '#31C27C';
    var STORAGE_AUTH = 'qq_v2.auth.v1';
    var STORAGE_DEV = 'qq_v2.dev.v1';
    var STORAGE_PREFS = 'qq_v2.prefs.v1';
    var STORAGE_PLAYLISTS = 'qq_v2.playlists.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var QQ_ANDROID_UA = 'QQMusic 20090008(android 14)';
    var VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱)/i;

    var CHARTS = [
      { id: '26', label: 'QQ 热歌榜', sub: '全站高热金曲', color: 'linear-gradient(135deg, #059669, #31C27C)', coverUrl: '' },
      { id: '62', label: 'QQ 飙升榜', sub: '实时热度飙升', color: 'linear-gradient(135deg, #0EA5E9, #38BDF8)', coverUrl: '' },
      { id: '27', label: 'QQ 新歌榜', sub: '最新发行单曲', color: 'linear-gradient(135deg, #2563EB, #60A5FA)', coverUrl: '' },
      { id: '60', label: '抖音排行榜', sub: '短视频热歌风向', color: 'linear-gradient(135deg, #DB2777, #F472B6)', coverUrl: '' }
    ];

    var FALLBACK_HOT_WORDS = ['周杰伦', '林俊杰', '陈奕迅', '邓紫棋', '陶喆', '五月天', '蔡依林', '张学友', '王力宏', '华语金曲'];

    function delay(ms) {
      if (typeof setTimeout !== 'function') return Promise.resolve();
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function randHex(len) {
      var chars = '0123456789abcdef';
      var out = '';
      for (var i = 0; i < len; i += 1) out += chars.charAt(Math.floor(Math.random() * 16));
      return out;
    }

    function randUuid() {
      var h = randHex(32);
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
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

    // Pure-JS UTF-8 Base64 decoder (QuickJS safe, no atob needed)
    var B64_MAP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function base64DecodeUtf8(input) {
      var str = String(input || '').replace(/[^A-Za-z0-9+/=]/g, '');
      if (!str) return '';
      var bytes = [];
      for (var i = 0; i < str.length; i += 4) {
        var e1 = B64_MAP.indexOf(str.charAt(i));
        var e2 = B64_MAP.indexOf(str.charAt(i + 1));
        var c3 = str.charAt(i + 2);
        var c4 = str.charAt(i + 3);
        var e3 = c3 === '=' ? -1 : B64_MAP.indexOf(c3);
        var e4 = c4 === '=' ? -1 : B64_MAP.indexOf(c4);
        if (e1 < 0 || e2 < 0) break;
        bytes.push((e1 << 2) | (e2 >> 4));
        if (e3 >= 0) bytes.push(((e2 & 15) << 4) | (e3 >> 2));
        if (e4 >= 0) bytes.push(((e3 & 3) << 6) | e4);
      }
      var out = '';
      var idx = 0;
      while (idx < bytes.length) {
        var b0 = bytes[idx++];
        if (b0 < 0x80) {
          out += String.fromCharCode(b0);
        } else if ((b0 & 0xe0) === 0xc0 && idx < bytes.length) {
          var b1 = bytes[idx++];
          out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
        } else if ((b0 & 0xf0) === 0xe0 && idx + 1 < bytes.length) {
          var b2 = bytes[idx++];
          var b3 = bytes[idx++];
          out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
        } else if ((b0 & 0xf8) === 0xf0 && idx + 2 < bytes.length) {
          var c1 = bytes[idx++];
          var c2 = bytes[idx++];
          var c3b = bytes[idx++];
          var cp = (((b0 & 0x07) << 18) | ((c1 & 0x3f) << 12) | ((c2 & 0x3f) << 6) | (c3b & 0x3f)) - 0x10000;
          out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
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

    function parseSetCookiesToMap(setCookies, existingMap) {
      var jar = existingMap instanceof Map ? new Map(existingMap) : new Map();
      var list = Array.isArray(setCookies) ? setCookies : setCookies ? [String(setCookies)] : [];
      for (var i = 0; i < list.length; i += 1) {
        var firstPart = String(list[i] || '').split(';')[0].trim();
        var eqIdx = firstPart.indexOf('=');
        if (eqIdx <= 0) continue;
        var name = firstPart.slice(0, eqIdx).trim();
        var val = firstPart.slice(eqIdx + 1).trim();
        if (!name || !val) continue;
        jar.set(name, val);
      }
      return jar;
    }

    function serializeCookieMap(jar) {
      var pairs = [];
      jar.forEach(function (v, k) { pairs.push(k + '=' + v); });
      return pairs.join('; ');
    }

    function extractCookieFromList(setCookies, name) {
      var jar = parseSetCookiesToMap(setCookies);
      if (jar.has(name)) return jar.get(name) || '';
      var lower = String(name || '').toLowerCase();
      var found = '';
      jar.forEach(function (v, k) {
        if (!found && k.toLowerCase() === lower) found = v;
      });
      return found;
    }

    // ---- Persistent State ----
    var dev = await ctx.storage.get(STORAGE_DEV, null);
    if (!dev || !dev.guid) {
      dev = { guid: randHex(32) };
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
      cookie: '',
      uin: '',
      key: '',
      encryptUin: '',
      loginType: 0,
      nickname: '',
      avatar: '',
      vipLabel: ''
    }, savedAuth || {});

    var savedPls = await ctx.storage.get(STORAGE_PLAYLISTS, null);
    var userPlaylists = Array.isArray(savedPls) ? savedPls : [];

    var streamCache = {};
    var feedCache = { at: 0, tracks: [] };
    var hotCache = { at: 0, items: [] };

    var activeTab = 'account';
    var syncing = false;
    var webLoginBusy = false;
    var linkInput = '';
    var importedTracks = [];
    var importedTitle = '';
    var qrSession = { active: false, mode: 'qq', imageUrl: '', status: 'idle', statusText: '' };
    var qrPollGen = 0;

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }
    async function saveUserPlaylists() { await ctx.storage.set(STORAGE_PLAYLISTS, userPlaylists); }

    function stopQrSession(clearUi) {
      qrPollGen += 1;
      if (clearUi) qrSession = { active: false, mode: 'qq', imageUrl: '', status: 'idle', statusText: '' };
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

    // ---- QQ Credentials & MusicU Client ----
    function inferQqLoginType(explicitType, musickey) {
      var n = Number(explicitType || 0);
      if (n === 1 || n === 2 || n === 6) return n;
      var key = String(musickey || '');
      if (key.indexOf('W_X') === 0) return 1;
      if (key.indexOf('Q_H_L') === 0) return 2;
      return n > 0 ? n : 2;
    }

    function parseQqCreds() {
      var raw = String(auth.cookie || '').trim();
      var uinM = /(?:^|[;\s])(?:qqmusic_|wx|p_)?uin=o?(\d+)/i.exec(raw);
      var keyM = /(?:^|[;\s])(?:qqmusic_key|qm_keyst)=([^;\s]+)/i.exec(raw);
      var euinM = /(?:^|[;\s])(?:euin|encryptUin)=([^;\s]+)/i.exec(raw);
      var uin = String(auth.uin || (uinM ? uinM[1] : '')).replace(/\D/g, '');
      var key = String(auth.key || (keyM ? keyM[1] : '')).trim();
      var euin = String(auth.encryptUin || (euinM ? euinM[1] : '')).trim();
      var loginType = inferQqLoginType(auth.loginType, key);
      var cookie = raw || (uin && key ? ('uin=' + uin + '; qqmusic_uin=' + uin + '; qqmusic_key=' + key + '; qm_keyst=' + key + '; tmeLoginType=' + loginType + (euin ? '; euin=' + euin : '')) : '');
      return { uin: uin, key: key, euin: euin, loginType: loginType, raw: cookie };
    }

    function hasLogin() {
      var c = parseQqCreds();
      return Boolean(c.uin && c.key);
    }

    function buildQqAndroidComm(extra) {
      var cred = parseQqCreds();
      var uidPart = cred.uin || dev.guid;
      var comm = {
        ct: '11',
        cv: '20090008',
        v: '20090008',
        chid: '10003505',
        tmeAppID: 'qqmusic',
        traceid: '10002_' + uidPart + '_' + Math.floor(Date.now() / 1000),
        QIMEI36: '',
        OpenUDID: dev.guid,
        udid: dev.guid,
        os_ver: '14',
        phonetype: 'Pixel 8'
      };
      if (cred.uin && cred.key) {
        comm.qq = cred.uin;
        comm.authst = cred.key;
        comm.tmeLoginType = String(cred.loginType);
      }
      if (extra) {
        var ks = Object.keys(extra);
        for (var i = 0; i < ks.length; i += 1) {
          var k = ks[i];
          if (extra[k] === '' || extra[k] === null || extra[k] === undefined) delete comm[k];
          else comm[k] = String(extra[k]);
        }
      }
      return comm;
    }

    async function musicuAndroidBatchPost(requestsMap, commExtra, timeoutMs) {
      var cred = parseQqCreds();
      var payload = Object.assign({ comm: buildQqAndroidComm(commExtra) }, requestsMap || {});
      var headers = { 'User-Agent': QQ_ANDROID_UA, 'Content-Type': 'application/json' };
      if (cred.raw) headers.Cookie = cred.raw;
      var res = await ctx.http.request({
        method: 'POST',
        url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        headers: headers,
        body: JSON.stringify(payload),
        timeoutMs: timeoutMs || 9500
      });
      var rawBody = String((res && res.body) || '');
      try {
        var parsed = rawBody ? JSON.parse(rawBody) : null;
        if (parsed && parsed.req && parsed.req.data && typeof parsed.req.data === 'object') {
          var strM = /"str_musicid"\s*:\s*"(\d+)"/.exec(rawBody);
          var numM = /"musicid"\s*:\s*(\d{5,})/.exec(rawBody);
          if (strM && strM[1]) parsed.req.data._exactMusicId = strM[1];
          else if (numM && numM[1]) parsed.req.data._exactMusicId = numM[1];
        }
        return parsed;
      } catch (e) {
        return null;
      }
    }

    async function musicuPost(bodyObj, timeoutMs) {
      var cred = parseQqCreds();
      var headers = { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', 'User-Agent': DESKTOP_UA };
      if (cred.raw) headers.Cookie = cred.raw;
      var res = await ctx.http.request({
        method: 'POST',
        url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        headers: headers,
        body: JSON.stringify(bodyObj),
        timeoutMs: timeoutMs || 9000
      });
      try { return res && res.body ? JSON.parse(res.body) : null; } catch (e) { return null; }
    }

    function mapQqSong(s) {
      var mid = String((s && (s.mid || s.songmid)) || '').trim();
      if (!mid) return null;
      var mediaMid = String((s.file && s.file.media_mid) || s.strMediaMid || mid);
      var albumMid = String((s.album && (s.album.mid || s.album.pmid)) || s.albummid || '');
      var singers = Array.isArray(s.singer)
        ? s.singer.map(function (a) { return a && (a.name || a.title); }).filter(Boolean).join(' / ')
        : '';
      return {
        id: 'qq_' + mid,
        hash: '',
        title: cleanText(s.title || s.name || s.songname || '未知歌曲'),
        artist: cleanText(singers || '未知歌手'),
        album: cleanText((s.album && (s.album.name || s.album.title)) || s.albumname || ''),
        coverUrl: albumMid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + albumMid + '.jpg' : '',
        duration: Number(s.interval || 0),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'qq',
        sourceTrackId: 'qq:' + mid,
        sourceTag: 'QQ音乐',
        extra: { qqMid: mid, mediaMid: mediaMid, songId: s.id ? String(s.id) : '' }
      };
    }

    function extractQqMid(song) {
      if (!song) return { mid: '', mediaMid: '', songId: '' };
      var ex = song.extra || {};
      var mid = String(ex.qqMid || '').trim();
      var mediaMid = String(ex.mediaMid || '').trim();
      var songId = String(ex.songId || '').trim();
      if (!mid) {
        var stid = String(song.sourceTrackId || '');
        if (stid.indexOf('qq:') === 0) mid = stid.slice(3).trim();
      }
      if (!mid) {
        var id = String(song.id || '');
        if (id.indexOf('qq_') === 0) mid = id.slice(3).trim();
        else if (id.indexOf('omni_qq_') === 0) mid = id.slice(8).trim();
      }
      return { mid: mid, mediaMid: mediaMid || mid, songId: songId };
    }

    // Strict 30s trial & preview rejection gate
    function isQqTrialOrInvalidUrl(info, purl) {
      if (!info || !purl) return true;
      var code = Number(info.result || 0);
      if (code !== 0 && code !== 200) return true;
      if (info.is_try === 1 || info.is_try === true || Number(info.is_try || 0) === 1) return true;
      if (info.isTry === 1 || info.isTry === true) return true;
      var fn = String(info.filename || '').trim();
      var opi30 = String(info.opi30surl || '').trim();
      if (opi30 && purl === opi30) return true;
      if (/[?&]vkey=(?:&|$)/i.test(purl)) return true;
      if (/(?:^|\/)RS02/i.test(purl) || /^RS02/i.test(fn)) return true;
      if (/(?:^|\/)0000[^/?#]*\.(?:mp3|m4a|flac|ogg)/i.test(purl) || /^0000/i.test(fn)) return true;
      if (/[?&](?:is_try|try|preview)=1/i.test(purl) || /(?:^|\/)(?:try_|preview_|sample_)/i.test(purl)) return true;
      return false;
    }

    async function resolveQq(qqMid, mediaMid, quality) {
      if (!qqMid) return null;
      var cred = parseQqCreds();
      var mMid = mediaMid || qqMid;
      var tiers = [];
      if (cred.key && prefs.preferLossless && (quality === 'flac' || quality === 'high')) {
        tiers.push({ file: 'F000' + mMid + '.flac', q: 'flac' });
      }
      if (cred.key && quality !== '128') {
        tiers.push({ file: 'M800' + mMid + '.mp3', q: '320' });
      }
      tiers.push({ file: 'M500' + mMid + '.mp3', q: '128' });
      tiers.push({ file: 'C400' + mMid + '.m4a', q: '128' });

      var cdnHosts = [
        'https://isure.stream.qqmusic.qq.com/',
        'https://dl.stream.qqmusic.qq.com/',
        'https://ws.stream.qqmusic.qq.com/'
      ];
      for (var i = 0; i < tiers.length; i += 1) {
        try {
          var vkeyReq = {
            req_0: {
              module: 'vkey.GetVkeyServer',
              method: 'CgiGetVkey',
              param: {
                guid: dev.guid || '7823415620',
                songmid: [qqMid],
                songtype: [0],
                filename: [tiers[i].file],
                uin: cred.uin || '0',
                loginflag: 1,
                platform: '20'
              }
            }
          };
          var json = cred.key ? await musicuAndroidBatchPost(vkeyReq) : await musicuPost(vkeyReq);
          var data = json && json.req_0 && json.req_0.data;
          var info = data && Array.isArray(data.midurlinfo) ? data.midurlinfo[0] : null;
          var purl = String((info && info.purl) || '').trim();
          if (purl && !isQqTrialOrInvalidUrl(info, purl)) {
            var sip = (data && Array.isArray(data.sip) && data.sip[0] && /^https?:\/\//i.test(data.sip[0]))
              ? normalizeHttps(data.sip[0])
              : cdnHosts[0];
            var fullUrl = /^https?:\/\//i.test(purl) ? normalizeHttps(purl) : sip + purl;
            var actualQ = /\.flac(\?|$)/i.test(fullUrl) ? 'flac' : tiers[i].q;
            return {
              url: fullUrl,
              quality: actualQ,
              sourcePlatform: 'qq',
              sourceTag: 'QQ音乐 · ' + (actualQ === 'flac' ? 'FLAC' : actualQ + 'k')
            };
          }
        } catch (e) {}
      }
      return null;
    }

    async function searchQqSongs(q, page, pageSize) {
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(50, Number(pageSize || 20)));
      var json = await musicuPost({
        req_0: {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: { query: q, page_num: pg, num_per_page: ps, search_type: 0 }
        }
      });
      var body = json && json.req_0 && json.req_0.data && json.req_0.data.body;
      var list = (body && body.song && Array.isArray(body.song.list) && body.song.list) || [];
      var total = Number((json && json.req_0 && json.req_0.data && json.req_0.data.meta && json.req_0.data.meta.sum) || list.length);
      return { songs: list.map(mapQqSong).filter(Boolean), total: total };
    }

    async function searchQqScoped(query, scope, page, pageSize) {
      var kw = String(query || '').trim();
      var sc = String(scope || 'song').toLowerCase();
      if (sc === 'songs') sc = 'song';
      if (sc === 'playlists') sc = 'playlist';
      if (sc === 'artists') sc = 'artist';
      if (sc === 'albums') sc = 'album';
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(50, Number(pageSize || 20)));
      var empty = {
        scope: sc, query: kw, page: pg, pageSize: ps, total: 0, hasMore: false,
        songs: [], playlists: [], artists: [], albums: [], items: []
      };
      if (!kw) return empty;

      if (sc === 'playlist') {
        var pj = await musicuPost({
          req_0: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicDesktop',
            param: { query: kw, page_num: pg, num_per_page: ps, search_type: 3 }
          }
        });
        var rawPls = (pj && pj.req_0 && pj.req_0.data && pj.req_0.data.body && pj.req_0.data.body.songlist && pj.req_0.data.body.songlist.list) || [];
        var pTotal = Number((pj && pj.req_0 && pj.req_0.data && pj.req_0.data.meta && pj.req_0.data.meta.sum) || rawPls.length);
        var playlists = rawPls.map(function (pl) {
          return {
            id: String(pl.dissid || ''),
            title: cleanText(pl.dissname || 'QQ 音乐歌单'),
            subtitle: cleanText(((pl.creator && pl.creator.name) || '') + (pl.song_count ? ' · ' + pl.song_count + ' 首' : '')),
            creator: cleanText((pl.creator && pl.creator.name) || ''),
            coverUrl: normalizeHttps(pl.imgurl || ''),
            trackCount: Number(pl.song_count || 0),
            playCount: Number(pl.listennum || 0),
            badge: 'QQ歌单',
            action: 'playPlaylist',
            payload: { playlistId: String(pl.dissid || ''), name: cleanText(pl.dissname || '') }
          };
        }).filter(function (x) { return Boolean(x.id); });
        return Object.assign(empty, { total: pTotal, hasMore: pg * ps < pTotal, playlists: playlists, items: playlists });
      }

      if (sc === 'artist') {
        var aj = await musicuPost({
          req_0: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicDesktop',
            param: { query: kw, page_num: pg, num_per_page: ps, search_type: 9 }
          }
        });
        var rawArts = (aj && aj.req_0 && aj.req_0.data && aj.req_0.data.body && aj.req_0.data.body.singer && aj.req_0.data.body.singer.list) || [];
        var aTotal = Number((aj && aj.req_0 && aj.req_0.data && aj.req_0.data.meta && aj.req_0.data.meta.sum) || rawArts.length);
        var artists = rawArts.map(function (ar) {
          var smid = String(ar.singerMID || ar.singerMid || '');
          return {
            id: smid || String(ar.singerID || ''),
            name: cleanText(ar.singerName || ''),
            title: cleanText(ar.singerName || ''),
            coverUrl: normalizeHttps(ar.singerPic || (smid ? 'https://y.gtimg.cn/music/photo_new/T001R300x300M000' + smid + '.jpg' : '')),
            avatar: normalizeHttps(ar.singerPic || (smid ? 'https://y.gtimg.cn/music/photo_new/T001R300x300M000' + smid + '.jpg' : '')),
            albumCount: Number(ar.albumNum || 0),
            trackCount: Number(ar.songNum || 0),
            badge: '歌手',
            action: 'playArtist',
            payload: { singerMid: smid, name: cleanText(ar.singerName || '') }
          };
        }).filter(function (x) { return Boolean(x.id); });
        return Object.assign(empty, { total: aTotal, hasMore: pg * ps < aTotal, artists: artists, items: artists });
      }

      if (sc === 'album') {
        var alj = await musicuPost({
          req_0: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicDesktop',
            param: { query: kw, page_num: pg, num_per_page: ps, search_type: 2 }
          }
        });
        var rawAlbs = (alj && alj.req_0 && alj.req_0.data && alj.req_0.data.body && alj.req_0.data.body.album && alj.req_0.data.body.album.list) || [];
        var alTotal = Number((alj && alj.req_0 && alj.req_0.data && alj.req_0.data.meta && alj.req_0.data.meta.sum) || rawAlbs.length);
        var albums = rawAlbs.map(function (al) {
          var amid = String(al.albumMID || '');
          return {
            id: amid || String(al.albumID || ''),
            title: cleanText(al.albumName || ''),
            name: cleanText(al.albumName || ''),
            artist: cleanText(al.singerName || ''),
            coverUrl: normalizeHttps(al.albumPic || (amid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + amid + '.jpg' : '')),
            trackCount: Number(al.song_count || 0),
            publishTime: String(al.publicTime || ''),
            badge: '专辑',
            action: 'playAlbum',
            payload: { albumMid: amid, name: cleanText(al.albumName || '') }
          };
        }).filter(function (x) { return Boolean(x.id); });
        return Object.assign(empty, { total: alTotal, hasMore: pg * ps < alTotal, albums: albums, items: albums });
      }

      var sr = await searchQqSongs(kw, pg, ps);
      return Object.assign(empty, { scope: 'song', total: sr.total, hasMore: pg * ps < sr.total, songs: sr.songs, items: sr.songs });
    }

    async function fetchQqToplist(topId) {
      var json = await musicuPost({
        detail: {
          module: 'musicToplist.ToplistInfoServer',
          method: 'GetDetail',
          param: { topId: Number(topId), offset: 0, num: 50, period: '' }
        }
      });
      var data = json && json.detail && json.detail.data;
      var meta = data && data.data;
      var list = (data && Array.isArray(data.songInfoList) && data.songInfoList) || [];
      var tracks = list.map(mapQqSong).filter(Boolean);
      var cover = normalizeHttps((meta && (meta.frontPicUrl || meta.mbFrontLogoUrl || meta.headPicUrl)) || (tracks[0] && tracks[0].coverUrl) || '');
      return { title: cleanText((meta && meta.title) || 'QQ 榜单'), coverUrl: cover, tracks: tracks };
    }

    async function fetchQqPlaylist(disstid, dirId) {
      var cred = parseQqCreds();
      var numTid = Number(String(disstid || '').replace(/\D/g, '') || 0);
      var numDirId = Number(dirId || 0);
      var param = {
        disstid: numDirId === 201 && !numTid ? 0 : numTid,
        dirid: numDirId,
        tag: 1,
        song_begin: 0,
        song_num: 120,
        userinfo: 1,
        orderlist: 1,
        onlysong: 0
      };
      if (cred.euin) param.enc_host_uin = cred.euin;
      var json = cred.key
        ? await musicuAndroidBatchPost({ diss: { module: 'music.srfDissInfo.DissInfo', method: 'CgiGetDiss', param: param } })
        : await musicuPost({ diss: { module: 'music.srfDissInfo.DissInfo', method: 'CgiGetDiss', param: param } });
      var d = json && json.diss && json.diss.data;
      var list = (d && Array.isArray(d.songlist) && d.songlist) || [];
      var tracks = list.map(mapQqSong).filter(Boolean);
      return {
        title: cleanText((d && d.dirinfo && (d.dirinfo.title || d.dirinfo.dissname)) || 'QQ 音乐歌单'),
        coverUrl: normalizeHttps((d && d.dirinfo && (d.dirinfo.picurl || d.dirinfo.logo)) || (tracks[0] && tracks[0].coverUrl) || ''),
        tracks: tracks
      };
    }

    async function fetchQqAlbumTracks(albumMid) {
      var json = await musicuPost({
        req_0: {
          module: 'music.musichallAlbum.AlbumSongList',
          method: 'GetAlbumSongList',
          param: { albumMid: String(albumMid || ''), begin: 0, num: 60, order: 2 }
        }
      });
      var list = (json && json.req_0 && json.req_0.data && Array.isArray(json.req_0.data.songList) && json.req_0.data.songList) || [];
      return list.map(function (it) { return mapQqSong(it && it.songInfo ? it.songInfo : it); }).filter(Boolean);
    }

    async function fetchQqArtistTracks(singerMid) {
      var json = await musicuPost({
        req_0: {
          module: 'music.web_singer_info_svr',
          method: 'get_singer_detail_info',
          param: { singermid: String(singerMid || ''), sin: 0, num: 40, sort: 5 }
        }
      });
      var list = (json && json.req_0 && json.req_0.data && Array.isArray(json.req_0.data.songlist) && json.req_0.data.songlist) || [];
      return list.map(mapQqSong).filter(Boolean);
    }

    async function fetchHotSearch() {
      if (hotCache.items.length && Date.now() - hotCache.at < 15 * 60 * 1000) return hotCache.items;
      try {
        var json = await musicuPost({
          req_0: { module: 'tencent_musicsoso_hotkey.HotkeyService', method: 'GetHotkeyForQQMusicMobile', param: { remoteplace: 'txt.miniapp.search', searchid: String(Date.now()) } }
        }, 6500);
        var list = (json && json.req_0 && json.req_0.data && Array.isArray(json.req_0.data.vec_hotkey) && json.req_0.data.vec_hotkey) || [];
        if (list.length) {
          hotCache = {
            at: Date.now(),
            items: list.slice(0, 20).map(function (it, idx) {
              var kw = cleanText(it.query || it.title || '');
              return { keyword: kw, title: kw, score: Number(it.score || (20 - idx) * 1000), desc: cleanText(it.description || ''), badge: idx < 3 ? '热' : '' };
            }).filter(function (x) { return Boolean(x.keyword); })
          };
          if (hotCache.items.length) return hotCache.items;
        }
      } catch (e) {}
      return FALLBACK_HOT_WORDS.map(function (w, i) {
        return { keyword: w, title: w, score: (20 - i) * 1000, desc: '', badge: i < 3 ? '热' : '' };
      });
    }

    async function fetchLyrics(song) {
      var ref = extractQqMid(song);
      var mid = ref.mid;
      if (!mid && song && song.title) {
        var sr = await searchQqSongs((song.title + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim(), 1, 3).catch(function () { return { songs: [] }; });
        if (sr.songs[0]) mid = extractQqMid(sr.songs[0]).mid;
      }
      if (!mid) return { lrc: '', tlyric: '', romaLrc: '', source: 'qq' };
      var res = await ctx.http.request({
        url: 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' + encodeURIComponent(mid) + '&format=json&nobase64=0',
        method: 'GET',
        headers: { Referer: 'https://y.qq.com/', 'User-Agent': DESKTOP_UA },
        timeoutMs: 8000
      }).catch(function () { return null; });
      var j = null;
      try { j = res && res.body ? JSON.parse(res.body) : null; } catch (e) { j = null; }
      if (!j) return { lrc: '', tlyric: '', romaLrc: '', source: 'qq' };
      return {
        lrc: j.lyric ? base64DecodeUtf8(j.lyric) : '',
        tlyric: j.trans ? base64DecodeUtf8(j.trans) : '',
        romaLrc: '',
        source: 'qq'
      };
    }

    async function fetchComments(song, options) {
      var ref = extractQqMid(song);
      var songId = ref.songId;
      if (!songId && song && song.title) {
        var sr = await searchQqSongs((song.title + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim(), 1, 3).catch(function () { return { songs: [] }; });
        if (sr.songs[0] && sr.songs[0].extra) songId = sr.songs[0].extra.songId || '';
      }
      if (!songId) return { total: 0, hot: [], newest: [] };
      var limit = Math.max(1, Math.min(50, Number((options && options.limit) || 20)));
      var res = await ctx.http.request({
        url: 'https://c.y.qq.com/base/fcgi-bin/fcg_global_comment_h5.fcg?biztype=1&topid=' + encodeURIComponent(songId) + '&cmd=8&pagenum=0&pagesize=' + limit + '&format=json',
        method: 'GET',
        headers: { Referer: 'https://y.qq.com/', 'User-Agent': DESKTOP_UA },
        timeoutMs: 8500
      }).catch(function () { return null; });
      var j = null;
      try { j = res && res.body ? JSON.parse(res.body) : null; } catch (e) { j = null; }
      if (!j) return { total: 0, hot: [], newest: [] };
      function mapC(c) {
        return {
          id: String((c && c.commentid) || ''),
          user: cleanText((c && c.nick) || 'QQ音乐听友'),
          avatar: normalizeHttps((c && c.avatarurl) || ''),
          content: String((c && c.rootcommentcontent) || '').replace(/\\n/g, '\n').trim(),
          likes: Number((c && c.praisenum) || 0),
          time: '',
          timestamp: Number((c && c.time) || 0) * 1000,
          liked: false
        };
      }
      var hot = (j.hot_comment && Array.isArray(j.hot_comment.commentlist) ? j.hot_comment.commentlist : []).map(mapC);
      var newest = (j.comment && Array.isArray(j.comment.commentlist) ? j.comment.commentlist : []).map(mapC);
      return { total: Number((j.comment && j.comment.commenttotal) || hot.length + newest.length), hot: hot, newest: newest };
    }

    async function hydrateChartCovers() {
      var body = {};
      for (var i = 0; i < CHARTS.length; i += 1) {
        body['top_' + CHARTS[i].id] = {
          module: 'musicToplist.ToplistInfoServer',
          method: 'GetDetail',
          param: { topId: Number(CHARTS[i].id), offset: 0, num: 1, period: '' }
        };
      }
      var json = await musicuPost(body, 6500).catch(function () { return null; });
      if (!json) return;
      for (var k = 0; k < CHARTS.length; k += 1) {
        var node = json['top_' + CHARTS[k].id] && json['top_' + CHARTS[k].id].data;
        var meta = node && node.data;
        var pic = normalizeHttps((meta && (meta.frontPicUrl || meta.mbFrontLogoUrl || meta.headPicUrl)) || '');
        if (pic) CHARTS[k].coverUrl = pic;
        if (meta && meta.updateTime) CHARTS[k].sub = '更新于 ' + String(meta.updateTime);
      }
    }

    async function syncProfileAndPlaylists() {
      var cred = parseQqCreds();
      if (!cred.uin || !cred.key) return false;
      try {
        var batch = {
          req_created: { module: 'music.musicasset.PlaylistBaseRead', method: 'GetPlaylistByUin', param: { uin: cred.uin } },
          req_vip: { module: 'VipLogin.VipLoginInter', method: 'vip_login_base', param: {} }
        };
        var knownEuin = cred.euin;
        if (knownEuin) {
          batch.req_home = { module: 'music.UnifiedHomepage.UnifiedHomepageSrv', method: 'GetHomepageHeader', param: { uin: knownEuin, IsQueryTabDetail: 1 } };
          batch.req_fav = { module: 'music.musicasset.PlaylistFavRead', method: 'CgiGetPlaylistFavInfo', param: { uin: knownEuin, offset: 0, size: 30 } };
        }
        var json = await musicuAndroidBatchPost(batch, null, 8500);
        var createdRaw = (json && json.req_created && Number(json.req_created.code || 0) === 0 && json.req_created.data && Array.isArray(json.req_created.data.v_playlist))
          ? json.req_created.data.v_playlist : [];
        var vipData = json && json.req_vip && Number(json.req_vip.code || 0) === 0 ? json.req_vip.data : null;
        if (vipData && typeof vipData === 'object') {
          var vid = vipData.identity || {};
          if (Number(vipData.svip || 0) > 0) auth.vipLabel = '超级会员';
          else if (Number(vid.HugeVip || vid.huge_vip || 0) > 0) auth.vipLabel = '豪华绿钻';
          else if (Number(vid.vip || 0) > 0) auth.vipLabel = '绿钻 VIP';
          else auth.vipLabel = '';
        }
        var homeBase = (json && json.req_home && Number(json.req_home.code || 0) === 0 && json.req_home.data && json.req_home.data.Info)
          ? json.req_home.data.Info.BaseInfo : null;
        var favRaw = (json && json.req_fav && Number(json.req_fav.code || 0) === 0 && json.req_fav.data && Array.isArray(json.req_fav.data.v_list))
          ? json.req_fav.data.v_list : [];

        var mapped = [];
        var seen = {};
        for (var i = 0; i < createdRaw.length; i += 1) {
          var r = createdRaw[i];
          if (!r || r.invalid === true) continue;
          var dirId = Number(r.dirId !== undefined ? r.dirId : (r.dirid !== undefined ? r.dirid : 0));
          var tid = Number(r.tid || r.id || r.dissid || 0);
          if (Number(r.dirShow === undefined ? 1 : r.dirShow) === 0 && dirId !== 201) continue;
          if (!tid && dirId !== 201) continue;
          var pid = tid ? String(tid) : 'dir_' + dirId;
          seen[pid] = true;
          if (r.nick && (!auth.nickname || /^QQ\s+\d+$/.test(auth.nickname))) auth.nickname = String(r.nick).trim();
          if (r.avatar && !auth.avatar) auth.avatar = normalizeHttps(r.avatar);
          mapped.push({
            id: pid,
            tid: tid,
            dirId: dirId,
            name: cleanText(r.dirName || r.title || r.dissname || (dirId === 201 ? '我喜欢' : 'QQ 自建歌单')),
            coverUrl: normalizeHttps(r.bigpicUrl || r.picUrl || r.picurl || r.albumPicUrl || r.logo || ''),
            trackCount: Math.max(0, Number(r.songNum || r.songnum || r.song_cnt || 0)),
            isOwner: true,
            isFavorite: dirId === 201,
            badge: dirId === 201 ? 'QQ红心' : '自建'
          });
        }
        mapped.sort(function (a, b) { return a.dirId === 201 ? -1 : b.dirId === 201 ? 1 : 0; });

        if (!knownEuin) {
          var probe = mapped[0] || { tid: 0, dirId: 201 };
          var dp = await musicuAndroidBatchPost({
            diss: {
              module: 'music.srfDissInfo.DissInfo',
              method: 'CgiGetDiss',
              param: { disstid: probe.dirId === 201 && !probe.tid ? 0 : probe.tid, dirid: probe.dirId, tag: 1, song_begin: 0, song_num: 1, userinfo: 1, orderlist: 0 }
            }
          }, null, 6500).catch(function () { return null; });
          var creator = dp && dp.diss && dp.diss.data && dp.diss.data.dirinfo && dp.diss.data.dirinfo.creator;
          if (creator) {
            if (creator.encrypt_uin) knownEuin = String(creator.encrypt_uin).trim();
            if (creator.nick) auth.nickname = String(creator.nick).trim();
            if (creator.headurl) auth.avatar = normalizeHttps(creator.headurl);
          }
          if (knownEuin) {
            var follow = await musicuAndroidBatchPost({
              req_home: { module: 'music.UnifiedHomepage.UnifiedHomepageSrv', method: 'GetHomepageHeader', param: { uin: knownEuin, IsQueryTabDetail: 1 } },
              req_fav: { module: 'music.musicasset.PlaylistFavRead', method: 'CgiGetPlaylistFavInfo', param: { uin: knownEuin, offset: 0, size: 30 } }
            }, null, 6500).catch(function () { return null; });
            if (follow && follow.req_home && follow.req_home.data && follow.req_home.data.Info) homeBase = follow.req_home.data.Info.BaseInfo;
            if (follow && follow.req_fav && follow.req_fav.data && Array.isArray(follow.req_fav.data.v_list)) favRaw = follow.req_fav.data.v_list;
          }
        }
        if (homeBase) {
          if (homeBase.Name) auth.nickname = String(homeBase.Name).trim();
          var av = normalizeHttps(homeBase.BigAvatar || homeBase.Avatar || '');
          if (av) auth.avatar = av;
          if (homeBase.EncryptedUin && !knownEuin) knownEuin = String(homeBase.EncryptedUin).trim();
        }
        if (knownEuin) auth.encryptUin = knownEuin;

        for (var j = 0; j < favRaw.length; j += 1) {
          var f = favRaw[j];
          var ftid = Number((f && (f.tid || f.id || f.dissid)) || 0);
          if (!ftid || seen[String(ftid)]) continue;
          seen[String(ftid)] = true;
          mapped.push({
            id: String(ftid),
            tid: ftid,
            dirId: 0,
            name: cleanText(f.title || f.dirName || f.dissname || 'QQ 收藏歌单'),
            coverUrl: normalizeHttps(f.picUrl || f.picurl || f.albumPicUrl || f.logo || ''),
            trackCount: Math.max(0, Number(f.songNum || f.songnum || f.song_cnt || 0)),
            isOwner: false,
            isFavorite: false,
            badge: '收藏'
          });
        }
        userPlaylists = mapped.slice(0, 30);
        await saveAuth();
        await saveUserPlaylists();
        return true;
      } catch (e) {
        return false;
      }
    }

    // ---- QQ & WeChat QR + WebView Auth ----
    function computePtqrToken(qrsig) {
      var e = 0;
      var s = String(qrsig || '');
      for (var i = 0; i < s.length; i += 1) e += (e << 5) + s.charCodeAt(i);
      return 2147483647 & e;
    }

    function computeGtk(pSkey) {
      var h = 5381;
      var s = String(pSkey || '');
      for (var i = 0; i < s.length; i += 1) h += (h << 5) + s.charCodeAt(i);
      return h & 0x7fffffff;
    }

    async function exchangeQqLoginCode(code, channel) {
      var isWx = channel === 'wx';
      var json = await musicuAndroidBatchPost(
        {
          req: isWx
            ? { module: 'music.login.LoginServer', method: 'Login', param: { code: String(code), strAppid: 'wx48db31d50e334801' } }
            : { module: 'QQConnectLogin.LoginServer', method: 'QQLogin', param: { code: String(code) } }
        },
        { qq: '', authst: '', tmeLoginType: isWx ? 1 : 2 },
        10000
      );
      var node = json && json.req;
      if (!node || Number(node.code || 0) !== 0 || !node.data) {
        throw new Error('QQ 音乐换票失败 (' + (node ? node.code : '无响应') + ')');
      }
      var d = node.data;
      var uin = String(d.str_musicid || d._exactMusicId || d.musicid || d.uin || '').replace(/\D/g, '').trim();
      var musickey = String(d.musickey || d.qqmusic_key || d.qm_keyst || '').trim();
      if (!uin || !musickey) throw new Error('登录未返回完整 musickey');
      var lt = inferQqLoginType(d.loginType || d.login_type || (isWx ? 1 : 2), musickey);
      var euin = String(d.encryptUin || d.encrypt_uin || d.euin || '').trim();
      var ckParts = ['uin=' + uin, 'qqmusic_uin=' + uin, 'qqmusic_key=' + musickey, 'qm_keyst=' + musickey, 'tmeLoginType=' + lt];
      if (euin) ckParts.push('euin=' + euin);
      auth.uin = uin; auth.key = musickey; auth.encryptUin = euin; auth.loginType = lt;
      auth.cookie = ckParts.join('; ');
      auth.nickname = String(d.nick || d.nickname || (isWx ? '微信 QQ 音乐用户' : 'QQ ' + uin)).trim();
      auth.avatar = normalizeHttps(d.headpic || d.avatar || '');
      streamCache = {};
      feedCache = { at: 0, tracks: [] };
      await saveAuth();
      stopQrSession(true);
      await syncProfileAndPlaylists();
      ctx.ui.haptic('success');
      ctx.ui.toast('QQ 音乐登录成功：' + auth.nickname);
      ctx.ui.refreshPanel();
    }

    async function authorizeQqQrCallback(redirectUrl) {
      var sigxM = /[?&]ptsigx=([^&]+)/.exec(redirectUrl);
      var uinM = /[?&]uin=([^&]+)/.exec(redirectUrl);
      var checkSigUrl = sigxM && uinM
        ? 'https://ssl.ptlogin2.graph.qq.com/check_sig?uin=' + encodeURIComponent(uinM[1]) +
          '&pttype=1&service=ptqrlogin&nodirect=0&ptsigx=' + encodeURIComponent(sigxM[1]) +
          '&s_url=' + encodeURIComponent('https://graph.qq.com/oauth2.0/login_jump') +
          '&ptlang=2052&ptredirect=100&aid=716027609&daid=383&j_later=0&low_login_hour=0&regmaster=0' +
          '&pt_login_type=3&pt_aid=0&pt_aaid=16&pt_light=0&pt_3rd_aid=100497308'
        : redirectUrl;
      var jRes = await ctx.http.request({
        method: 'GET', url: checkSigUrl,
        headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://xui.ptlogin2.qq.com/' },
        followRedirects: false, timeoutMs: 9000
      });
      var jar = parseSetCookiesToMap(collectSetCookies(jRes));
      var pSkey = jar.get('p_skey') || '';
      if (!pSkey) throw new Error('QQ 互联未返回 p_skey，建议改用网页登录或微信扫码');
      var gtk = computeGtk(pSkey);
      var body = 'response_type=code&client_id=100497308&redirect_uri=' +
        encodeURIComponent('https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/') +
        '&scope=get_user_info,get_app_friends&state=state&switch=&from_ptlogin=1&src=1&update_auth=1&openapi=1010_1030&g_tk=' +
        encodeURIComponent(String(gtk)) +
        '&auth_time=' + encodeURIComponent(String(Math.floor(Date.now() / 1000) * 1000)) +
        '&ui=' + encodeURIComponent(randUuid());
      var oauthRes = await ctx.http.request({
        method: 'POST', url: 'https://graph.qq.com/oauth2.0/authorize',
        headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://graph.qq.com/oauth2.0/show', 'Content-Type': 'application/x-www-form-urlencoded', Cookie: serializeCookieMap(jar) },
        body: body, followRedirects: false, timeoutMs: 9000
      });
      var loc = String((oauthRes && oauthRes.headers && (oauthRes.headers.location || oauthRes.headers.Location)) || (oauthRes && oauthRes.url) || '');
      var codeM = /[?&]code=([^&#\s]+)/.exec(loc);
      if (!codeM || !codeM[1]) throw new Error('QQ 授权未返回 code');
      await exchangeQqLoginCode(codeM[1], 'qq');
    }

    async function startQqQrLogin() {
      stopQrSession(false);
      var myGen = qrPollGen;
      qrSession = { active: true, mode: 'qq', imageUrl: '', status: 'loading', statusText: '正在申请 QQ 扫码二维码…' };
      ctx.ui.refreshPanel();
      try {
        var showRes = await ctx.http.request({
          method: 'GET',
          url: 'https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=' + Math.random() + '&daid=383&pt_3rd_aid=100497308',
          headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://xui.ptlogin2.qq.com/' },
          responseType: 'base64', timeoutMs: 9000
        });
        if (myGen !== qrPollGen) return;
        var qrsig = extractCookieFromList(collectSetCookies(showRes), 'qrsig');
        var b64 = String((showRes && showRes.body) || '').trim();
        if (!qrsig || b64.length < 80) {
          qrSession = { active: true, mode: 'qq', imageUrl: '', status: 'error', statusText: '未能采集 qrsig，请改用「微信扫码」或「网页登录」' };
          ctx.ui.refreshPanel();
          return;
        }
        var ptqrtoken = computePtqrToken(qrsig);
        qrSession = { active: true, mode: 'qq', imageUrl: 'data:image/png;base64,' + b64, status: 'waiting', statusText: '请使用手机 QQ 扫一扫授权登录…' };
        ctx.ui.refreshPanel();
        (async function () {
          for (var round = 0; round < 65; round += 1) {
            await delay(2200);
            if (myGen !== qrPollGen) return;
            try {
              var pollUrl = 'https://ssl.ptlogin2.qq.com/ptqrlogin?u1=' +
                encodeURIComponent('https://graph.qq.com/oauth2.0/login_jump') +
                '&ptqrtoken=' + ptqrtoken + '&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-' + Date.now() +
                '&js_ver=20102616&js_type=1&login_sig=&pt_uistyle=40&aid=716027609&daid=383&pt_3rd_aid=100497308&has_onekey=1';
              var pRes = await ctx.http.request({
                method: 'GET', url: pollUrl,
                headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://xui.ptlogin2.qq.com/', Cookie: 'qrsig=' + qrsig },
                timeoutMs: 8000
              });
              if (myGen !== qrPollGen) return;
              var cb = /ptuiCB\('([^']*)','([^']*)','([^']*)','([^']*)','([^']*)'/.exec(String((pRes && pRes.body) || ''));
              if (!cb) continue;
              if (cb[1] === '67') { qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '已扫码，请在手机 QQ 确认授权' }); ctx.ui.refreshPanel(); continue; }
              if (cb[1] === '65' || cb[1] === '68') { qrSession = Object.assign({}, qrSession, { status: 'expired', statusText: '二维码已失效，请刷新' }); ctx.ui.refreshPanel(); return; }
              if (cb[1] === '0' && cb[3]) {
                qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '正在换取 QQ 音乐凭证…' });
                ctx.ui.refreshPanel();
                try { await authorizeQqQrCallback(cb[3]); } catch (err) {
                  if (myGen === qrPollGen) { qrSession = Object.assign({}, qrSession, { status: 'error', statusText: (err && err.message) || '换票失败' }); ctx.ui.refreshPanel(); }
                }
                return;
              }
            } catch (e) {}
          }
        })();
      } catch (e) {
        if (myGen !== qrPollGen) return;
        qrSession = { active: true, mode: 'qq', imageUrl: '', status: 'error', statusText: '二维码申请失败，请改用网页登录' };
        ctx.ui.refreshPanel();
      }
    }

    async function startWxQrLogin() {
      stopQrSession(false);
      var myGen = qrPollGen;
      qrSession = { active: true, mode: 'wx', imageUrl: '', status: 'loading', statusText: '正在申请微信二维码…' };
      ctx.ui.refreshPanel();
      try {
        var pageRes = await ctx.http.request({
          method: 'GET',
          url: 'https://open.weixin.qq.com/connect/qrconnect?appid=wx48db31d50e334801&redirect_uri=https%3A%2F%2Fy.qq.com%2Fportal%2Fwx_redirect.html%3Flogin_type%3D2%26surl%3Dhttps%253A%252F%252Fy.qq.com%252F&response_type=code&scope=snsapi_login&state=STATE#wechat_redirect',
          headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://y.qq.com/' },
          timeoutMs: 9000
        });
        var uuidM = /\/connect\/qrcode\/([a-zA-Z0-9_-]+)/.exec(String((pageRes && pageRes.body) || ''));
        if (!uuidM || !uuidM[1]) throw new Error('未能提取微信凭证');
        var uuid = uuidM[1];
        var imgRes = await ctx.http.request({
          method: 'GET', url: 'https://open.weixin.qq.com/connect/qrcode/' + uuid,
          headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://open.weixin.qq.com/' },
          responseType: 'base64', timeoutMs: 9000
        });
        if (myGen !== qrPollGen) return;
        var b64 = String((imgRes && imgRes.body) || '').trim();
        var mime = b64.indexOf('iVBOR') === 0 ? 'image/png' : 'image/jpeg';
        qrSession = { active: true, mode: 'wx', imageUrl: b64.length > 80 ? ('data:' + mime + ';base64,' + b64) : ('https://open.weixin.qq.com/connect/qrcode/' + uuid), status: 'waiting', statusText: '请使用微信扫一扫授权登录 QQ 音乐…' };
        ctx.ui.refreshPanel();
        (async function () {
          var lastCode = '';
          for (var round = 0; round < 40; round += 1) {
            if (myGen !== qrPollGen) return;
            try {
              var lpRes = await ctx.http.request({
                method: 'GET',
                url: 'https://lp.open.weixin.qq.com/connect/l/qrconnect?uuid=' + encodeURIComponent(uuid) + '&_=' + Date.now() + (lastCode ? '&last=' + lastCode : ''),
                headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://open.weixin.qq.com/' },
                timeoutMs: 22000
              });
              if (myGen !== qrPollGen) return;
              var body = String((lpRes && lpRes.body) || '');
              var errM = /window\.wx_errcode\s*=\s*(\d+)/.exec(body);
              var codeM = /window\.wx_code\s*=\s*['"]([^'"]*)['"]/.exec(body);
              var errCode = errM ? Number(errM[1]) : 408;
              if (errCode === 405 && codeM && codeM[1]) {
                qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '微信授权成功，正在换票…' });
                ctx.ui.refreshPanel();
                try { await exchangeQqLoginCode(codeM[1], 'wx'); } catch (err) {
                  if (myGen === qrPollGen) { qrSession = Object.assign({}, qrSession, { status: 'error', statusText: (err && err.message) || '换票失败' }); ctx.ui.refreshPanel(); }
                }
                return;
              }
              if (errCode === 404) { lastCode = '404'; qrSession = Object.assign({}, qrSession, { status: 'scanned', statusText: '已扫码，请在微信确认登录' }); ctx.ui.refreshPanel(); continue; }
              if (errCode === 402 || errCode === 403) { qrSession = Object.assign({}, qrSession, { status: 'expired', statusText: '二维码已失效，请刷新' }); ctx.ui.refreshPanel(); return; }
            } catch (e) { await delay(1500); }
          }
        })();
      } catch (e) {
        if (myGen !== qrPollGen) return;
        qrSession = { active: true, mode: 'wx', imageUrl: '', status: 'error', statusText: '微信二维码申请失败，请改用网页登录' };
        ctx.ui.refreshPanel();
      }
    }

    async function startWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录，请使用扫码或手动 Cookie', 3200); return; }
      if (webLoginBusy) return;
      stopQrSession(true);
      webLoginBusy = true;
      ctx.ui.refreshPanel();
      try {
        var res = await openWeb({
          url: 'https://y.qq.com/',
          title: 'QQ 音乐官方网页登录（支持 QQ / 微信）',
          cookieUrls: ['https://y.qq.com/', 'https://u.y.qq.com/', 'https://c.y.qq.com/', 'https://qq.com/'],
          requiredCookieGroups: [['qqmusic_key', 'uin'], ['qm_keyst', 'uin'], ['qqmusic_key', 'qqmusic_uin'], ['qm_keyst', 'qqmusic_uin'], ['qqmusic_key', 'wxuin'], ['qm_keyst', 'wxuin']],
          userAgent: DESKTOP_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) {
          if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3400);
          return;
        }
        var ck = res.cookies || {};
        var rawUin = String(ck.qqmusic_uin || ck.wxuin || ck.uin || ck.p_uin || '').replace(/^o/i, '').replace(/\D/g, '');
        var rawKey = String(ck.qqmusic_key || ck.qm_keyst || '').trim();
        var rawEuin = String(ck.euin || ck.encryptUin || '').trim();
        if (!rawUin || !rawKey) { ctx.ui.toast('未采集到完整 uin / qqmusic_key', 3200); return; }
        var lt = inferQqLoginType(Number(ck.tmeLoginType || 0), rawKey);
        var composed = 'uin=' + rawUin + '; qqmusic_uin=' + rawUin + '; qqmusic_key=' + rawKey + '; qm_keyst=' + rawKey + '; tmeLoginType=' + lt;
        if (rawEuin) composed += '; euin=' + rawEuin;
        if (res.cookie) composed = composed + '; ' + res.cookie;
        auth.uin = rawUin; auth.key = rawKey; auth.encryptUin = rawEuin; auth.loginType = lt; auth.cookie = composed;
        auth.nickname = lt === 1 ? '微信 QQ 音乐用户' : ('QQ ' + rawUin);
        streamCache = {};
        feedCache = { at: 0, tracks: [] };
        await saveAuth();
        await syncProfileAndPlaylists();
        ctx.ui.haptic('success');
        ctx.ui.toast('QQ 音乐登录成功：' + auth.nickname);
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
          subtitle: pl.trackCount ? pl.trackCount + ' 首' : (pl.badge || 'QQ 歌单'),
          coverUrl: pl.coverUrl || undefined,
          trackCount: pl.trackCount || 0,
          isOwner: Boolean(pl.isOwner),
          isFavorite: Boolean(pl.isFavorite),
          badge: pl.badge || '歌单',
          placeholderColor: ACCENT_COLOR,
          action: 'playPlaylist',
          payload: { playlistId: pl.id, tid: pl.tid || 0, dirId: pl.dirId || 0, name: pl.name }
        };
      });
    }

    function mapChartItems() {
      return CHARTS.map(function (c) {
        return {
          id: 'toplist:' + c.id,
          playlistId: 'toplist:' + c.id,
          title: c.label,
          subtitle: c.sub,
          coverUrl: c.coverUrl || undefined,
          badge: '官方榜',
          placeholderColor: c.color,
          action: 'playChart',
          payload: { topId: c.id, name: c.label }
        };
      });
    }

    // ---- 1. Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: 'QQ音乐',
        badge: 'QQ',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          return searchQqSongs(q, page || 1, pageSize || 20);
        }
      });
    }

    // ---- 2. Audio Resolver (Strictly Rejects 30s Trials!) ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: 'QQ 音乐源',
      async searchCandidates(song) {
        if (!prefs.enableHostResolver || !song) return [];
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return [];
        var sr = await searchQqSongs(kw, 1, 8).catch(function () { return { songs: [] }; });
        var out = [];
        for (var i = 0; i < sr.songs.length; i += 1) {
          var s = sr.songs[i];
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), s.title, s.artist, s.duration);
          if (sc < 0.48) continue;
          out.push({
            id: s.sourceTrackId,
            channel: 'external',
            channelLabel: 'QQ 音乐',
            platform: 'qq',
            sourcePlatform: 'qq',
            externalId: s.extra.qqMid,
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
      async resolveCandidate(cand, quality) {
        var mid = String((cand && ((cand.extra && cand.extra.qqMid) || cand.externalId)) || '').trim();
        var mediaMid = String((cand && cand.extra && cand.extra.mediaMid) || mid).trim();
        if (!mid) return null;
        return resolveQq(mid, mediaMid, quality || 'flac');
      },
      async resolveFallback(song, quality) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'qq';
        if (!isOwn && !prefs.enableHostResolver) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist)) + '@' + String(quality || 'flac');
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;

        var ref = extractQqMid(song);
        if (ref.mid) {
          var direct = await resolveQq(ref.mid, ref.mediaMid, quality || 'flac');
          if (direct) {
            streamCache[cacheKey] = { data: direct, expiresAt: Date.now() + 18 * 60 * 1000 };
            return direct;
          }
          return null;
        }
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return null;
        var sr = await searchQqSongs(kw, 1, 6).catch(function () { return { songs: [] }; });
        var best = null;
        var bestScore = 0;
        for (var i = 0; i < sr.songs.length; i += 1) {
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), sr.songs[i].title, sr.songs[i].artist, sr.songs[i].duration);
          if (sc > bestScore) { bestScore = sc; best = sr.songs[i]; }
        }
        if (!best || bestScore < 0.54) return null;
        var resolved = await resolveQq(best.extra.qqMid, best.extra.mediaMid, quality || 'flac');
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
              label: 'QQ 音乐',
              shortLabel: 'QQ 音乐',
              badge: logged ? (auth.vipLabel || '已登录') : '免登录',
              accentColor: ACCENT_COLOR,
              icon: 'music',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'lyrics', 'comments', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          if (force || !CHARTS[0].coverUrl) await hydrateChartCovers();
          var tracks = feedCache.tracks;
          if (force || !tracks.length || Date.now() - feedCache.at > 5 * 60 * 1000) {
            var top = await fetchQqToplist(26).catch(function () { return { tracks: [] }; });
            tracks = (top.tracks || []).slice(0, 24);
            if (tracks.length) feedCache = { at: Date.now(), tracks: tracks };
          }
          var logged = hasLogin();
          var shelves = [];
          if (logged && userPlaylists.length) {
            shelves.push({
              id: 'qq_user_playlists',
              title: '我的 QQ 音乐歌单',
              subtitle: (auth.nickname || ('QQ ' + parseQqCreds().uin)) + ' · 红心/自建/收藏',
              layout: 'row',
              items: mapPlaylistItems(userPlaylists.slice(0, 12))
            });
          }
          shelves.push({
            id: 'qq_official_charts',
            title: 'QQ 音乐官方榜单',
            subtitle: '热歌 / 飙升 / 新歌 / 抖音实时榜单',
            layout: 'grid',
            items: mapChartItems()
          });
          return {
            title: 'QQ 音乐',
            subtitle: logged
              ? (auth.nickname || ('QQ ' + parseQqCreds().uin)) + (auth.vipLabel ? ' · ' + auth.vipLabel : ' · 已同步个人歌单')
              : '免登录直听 QQ 热榜 · 登录解锁红心歌单与无损通道',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: tracks,
            tracksTitle: 'QQ 热歌榜 · 全站高热',
            loginAction: logged ? undefined : { label: '扫码 / 网页登录 QQ 音乐', action: 'wsLogin' },
            refreshAction: { label: '刷新 QQ 音乐', action: 'wsRefresh' }
          };
        },

        async getLibrary(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          var logged = hasLogin();
          if (logged && (force || !userPlaylists.length)) await syncProfileAndPlaylists();
          var allItems = mapPlaylistItems(userPlaylists);
          var favorites = allItems.filter(function (p) { return p.isFavorite; });
          var created = allItems.filter(function (p) { return p.isOwner && !p.isFavorite; });
          var collected = allItems.filter(function (p) { return !p.isOwner; });
          var sections = [];
          if (favorites.length) sections.push({ id: 'qq_fav', title: '我喜欢', subtitle: 'QQ 红心曲库', items: favorites });
          if (created.length) sections.push({ id: 'qq_created', title: '自建歌单', subtitle: created.length + ' 个', items: created });
          if (collected.length) sections.push({ id: 'qq_collected', title: '收藏歌单', subtitle: collected.length + ' 个', items: collected });
          if (!logged) sections.push({ id: 'qq_charts_lib', title: '免登录官方热榜', subtitle: '登录后同步个人歌单', items: mapChartItems() });
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || ('QQ ' + parseQqCreds().uin)) : '未登录 QQ 音乐',
            avatar: auth.avatar || '',
            subtitle: logged ? ('已同步 ' + userPlaylists.length + ' 个 QQ 歌单') : '支持 QQ 扫码、微信扫码与官方网页登录',
            badge: logged ? (auth.vipLabel || '已登录') : '未登录',
            accentColor: ACCENT_COLOR,
            favorites: favorites,
            playlists: allItems,
            sections: sections,
            loginActions: logged
              ? [{ id: 'qq_sync', label: '同步歌单', action: 'wsRefresh', variant: 'primary' }, { id: 'qq_logout', label: '退出登录', action: 'wsLogout', variant: 'secondary' }]
              : [
                  { id: 'qq_qr', label: 'QQ 扫码', action: 'wsStartQr', variant: 'primary' },
                  { id: 'qq_wx', label: '微信扫码', action: 'wsStartQrWx', variant: 'secondary' },
                  { id: 'qq_web', label: '网页登录', action: 'wsLogin', variant: 'secondary' }
                ],
            refreshAction: { label: '刷新曲库', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          var dirId = 0;
          if (target && typeof target === 'object') {
            dirId = Number(target.dirId || 0);
            target = target.playlistId || target.topId || target.tid || target.id || target.albumMid || target.singerMid || '';
          }
          var s = String(target || '').trim();
          if (!s) return [];
          if (s.indexOf('toplist:') === 0) return (await fetchQqToplist(s.slice(8))).tracks;
          if (s.indexOf('qq_') === 0 && /^\d+$/.test(s.slice(3))) return (await fetchQqToplist(s.slice(3))).tracks;
          if (s.indexOf('album:') === 0) return fetchQqAlbumTracks(s.slice(6));
          if (s.indexOf('artist:') === 0) return fetchQqArtistTracks(s.slice(7));
          if (s === 'dir_201') return (await fetchQqPlaylist(0, 201)).tracks;
          var urlM = /(?:playlist\/|id=)(\d{6,})/i.exec(s);
          var tid = urlM ? urlM[1] : s;
          return (await fetchQqPlaylist(tid, dirId)).tracks;
        },

        async getHotSearch() {
          return fetchHotSearch();
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          if (typeof query === 'object' && query !== null) {
            return searchQqScoped(query.query || query.keyword, query.scope || query.type, query.page, query.pageSize);
          }
          return searchQqScoped(query, scope || 'song', page || 1, pageSize || 20);
        },

        async getLyrics(workspaceId, song) {
          return fetchLyrics(typeof song === 'undefined' ? workspaceId : song);
        },

        async getComments(workspaceId, song, options) {
          var targetSong = typeof song === 'undefined' ? workspaceId : song;
          return fetchComments(targetSong, typeof song === 'undefined' ? {} : (options || {}));
        },

        async getProfile() {
          var logged = hasLogin();
          var cred = parseQqCreds();
          return {
            loggedIn: logged,
            nickname: logged ? (auth.nickname || ('QQ ' + cred.uin)) : '未登录 QQ 音乐',
            avatar: auth.avatar || '',
            subtitle: logged ? '已同步红心、自建与收藏歌单' : '支持 QQ / 微信扫码及官方网页登录',
            badge: logged ? (auth.vipLabel || '已登录') : '未登录',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: 'QQ 歌单', value: String(userPlaylists.length) },
              { label: '首选音质', value: prefs.preferLossless ? 'FLAC' : '320K' }
            ],
            primaryAction: logged ? { label: '同步 QQ 歌单', action: 'wsRefresh' } : { label: '网页登录 QQ 音乐', action: 'wsLogin' },
            secondaryAction: logged ? { label: '管理账号', action: 'wsOpenAccounts' } : { label: 'QQ 扫码', action: 'wsStartQr' },
            playlists: mapPlaylistItems(userPlaylists.slice(0, 12))
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playChart' && p.topId) {
            ctx.ui.toast('正在载入 QQ 榜单…', 1500);
            var col = await fetchQqToplist(p.topId);
            if (col.tracks.length) { await ctx.player.playTracks(col.tracks, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playPlaylist' && (p.playlistId || p.tid || p.dirId)) {
            ctx.ui.toast('正在载入 QQ 歌单…', 1500);
            var pl = await fetchQqPlaylist(p.tid || p.playlistId, p.dirId || 0);
            if (pl.tracks.length) { await ctx.player.playTracks(pl.tracks, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playAlbum' && p.albumMid) {
            var al = await fetchQqAlbumTracks(p.albumMid);
            if (al.length) await ctx.player.playTracks(al, 0);
            return;
          }
          if (action === 'playArtist' && p.singerMid) {
            var ar = await fetchQqArtistTracks(p.singerMid);
            if (ar.length) await ctx.player.playTracks(ar, 0);
            return;
          }
          if (action === 'wsLogin') {
            if (isWebLoginAvailable()) { await startWebLogin(); return; }
            activeTab = 'account'; openSelfPanel(); await startQqQrLogin(); return;
          }
          if (action === 'wsStartQr') { activeTab = 'account'; openSelfPanel(); await startQqQrLogin(); return; }
          if (action === 'wsStartQrWx') { activeTab = 'account'; openSelfPanel(); await startWxQrLogin(); return; }
          if (action === 'wsOpenAccounts') { activeTab = 'account'; openSelfPanel(); ctx.ui.refreshPanel(); return; }
          if (action === 'wsLogout') {
            auth = { cookie: '', uin: '', key: '', encryptUin: '', loginType: 0, nickname: '', avatar: '', vipLabel: '' };
            userPlaylists = []; streamCache = {};
            await saveAuth(); await saveUserPlaylists();
            ctx.ui.toast('已退出 QQ 音乐登录'); ctx.ui.refreshPanel(); return;
          }
          if (action === 'wsRefresh') {
            feedCache = { at: 0, tracks: [] };
            await Promise.all([hydrateChartCovers(), syncProfileAndPlaylists()]);
            ctx.ui.toast('QQ 音乐工作区已刷新'); ctx.ui.refreshPanel();
          }
        }
      });
    }

    // ---- 4. Panel (QQ / WeChat QR + WebAuth + Link Importer) ----
    ctx.registerPanel({
      title: 'QQ 音乐源',
      getBadge: function () {
        if (!hasLogin()) return { text: '免登录可用', tone: 'muted' };
        return { text: auth.vipLabel || '已登录', tone: 'success' };
      },
      async render() {
        var logged = hasLogin();
        var cred = parseQqCreds();
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'qqTab',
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
              title: logged ? (auth.nickname || ('QQ ' + cred.uin)) : 'QQ 音乐账号中心',
              subtitle: logged
                ? ('已同步 ' + userPlaylists.length + ' 个歌单 · ' + (auth.vipLabel || '已连接红心曲库'))
                : '支持 QQ 扫码、微信扫码与官方网页登录，严拒 30 秒试听片段',
              coverUrl: logged && auth.avatar ? auth.avatar : undefined,
              badge: logged ? (auth.vipLabel || '已登录') : '未登录',
              tone: 'emerald',
              primaryAction: logged
                ? { label: syncing ? '同步中…' : '同步歌单', action: 'syncNow', loading: syncing }
                : { label: 'QQ 扫码', action: 'startQrQq' },
              secondaryAction: logged
                ? { label: '退出登录', action: 'logout' }
                : { label: webLoginBusy ? '打开中…' : '网页登录', action: 'startWeb', disabled: webLoginBusy }
            }
          ];
          if (!logged) {
            accBlocks.push({
              type: 'button-row',
              buttons: [
                { id: 'qqBtnQqQr', label: 'QQ 扫码登录', action: 'startQrQq', variant: 'primary' },
                { id: 'qqBtnWxQr', label: '微信扫码登录', action: 'startQrWx', variant: 'secondary' }
              ]
            });
          }
          if (qrSession.active) {
            var refAct = qrSession.mode === 'wx' ? 'startQrWx' : 'startQrQq';
            if (qrSession.imageUrl) {
              accBlocks.push({
                type: 'qr-card',
                id: 'qqQrCard',
                value: '',
                imageUrl: qrSession.imageUrl,
                title: qrSession.mode === 'wx' ? 'QQ 音乐 · 微信扫码' : 'QQ 音乐 · 手机 QQ 扫码',
                subtitle: '扫码授权后自动换取音乐登录态',
                statusText: qrSession.statusText,
                actionLabel: '刷新二维码',
                action: refAct
              });
            } else {
              accBlocks.push({ type: 'notice', tone: qrSession.status === 'error' ? 'warning' : 'info', text: qrSession.statusText });
            }
            accBlocks.push({
              type: 'button-row',
              buttons: [
                { id: 'qqQrRef', label: '刷新二维码', action: refAct, variant: 'secondary' },
                { id: 'qqQrCan', label: '取消扫码', action: 'cancelQr', variant: 'secondary' }
              ]
            });
          }
          sections.push({ blocks: accBlocks });
          sections.push({
            blocks: [
              {
                type: 'collapsible',
                id: 'qqManualFold',
                title: '手动配置 QQ 音乐 Cookie',
                defaultOpen: false,
                blocks: [
                  {
                    type: 'text-input',
                    id: 'qqCookieInput',
                    label: 'QQ 音乐 Cookie（含 uin 与 qqmusic_key）',
                    value: auth.cookie || '',
                    placeholder: 'uin=...; qqmusic_key=...',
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
          sections.push({ title: '官方热榜', blocks: [{ type: 'media-grid', columns: 2, items: mapChartItems() }] });
          sections.push({
            title: '歌单链接直读',
            blocks: [
              {
                type: 'text-input',
                id: 'qqLinkInput',
                label: 'QQ 音乐歌单链接或歌单 ID',
                value: linkInput,
                placeholder: 'https://y.qq.com/n/ryqq/playlist/... 或纯数字 ID',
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
                    { id: 'qqPlayImp', label: '播放全部 (' + importedTracks.length + ')', action: 'playImported', variant: 'primary' },
                    { id: 'qqSaveImp', label: '存本地歌单', action: 'saveImported', variant: 'secondary' }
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
            { type: 'toggle', id: 'qqTogLossless', label: '优先无损 FLAC', sub: '已登录绿钻时优先拉取 F000 无损流，严拒 30 秒试听', value: Boolean(prefs.preferLossless), action: 'toggleLossless' },
            { type: 'toggle', id: 'qqTogSearch', label: '接入主搜索栏', sub: '在全局搜索中提供 QQ 音乐直搜结果', value: Boolean(prefs.enableHostSearch), action: 'toggleHostSearch' },
            { type: 'toggle', id: 'qqTogRes', label: '参与跨源音频解析', sub: '允许其他音源或解灰桥调度 QQ 音乐完整流', value: Boolean(prefs.enableHostResolver), action: 'toggleHostResolver' },
            { type: 'button-row', buttons: [{ id: 'qqClrCache', label: '清空音轨缓存', action: 'clearCache', variant: 'secondary' }] }
          ]
        });
        return { displayMode: 'page', sections: sections };
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') { activeTab = String(p.value || 'account'); if (activeTab !== 'account') stopQrSession(true); ctx.ui.refreshPanel(); return; }
        if (action === 'startQrQq') { await startQqQrLogin(); return; }
        if (action === 'startQrWx') { await startWxQrLogin(); return; }
        if (action === 'cancelQr') { stopQrSession(true); ctx.ui.refreshPanel(); return; }
        if (action === 'startWeb') { await startWebLogin(); return; }
        if (action === 'syncNow') {
          syncing = true; ctx.ui.refreshPanel();
          try { await syncProfileAndPlaylists(); ctx.ui.toast('已同步 ' + userPlaylists.length + ' 个歌单'); } finally { syncing = false; ctx.ui.refreshPanel(); }
          return;
        }
        if (action === 'logout') {
          auth = { cookie: '', uin: '', key: '', encryptUin: '', loginType: 0, nickname: '', avatar: '', vipLabel: '' };
          userPlaylists = []; streamCache = {};
          await saveAuth(); await saveUserPlaylists();
          ctx.ui.toast('已退出 QQ 音乐登录'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'saveManualCookie') {
          auth.cookie = String(p.value || '').trim(); auth.uin = ''; auth.key = ''; auth.encryptUin = '';
          streamCache = {}; await saveAuth(); await syncProfileAndPlaylists();
          ctx.ui.toast('已保存 QQ Cookie'); ctx.ui.refreshPanel(); return;
        }
        if (action === 'playChart' && p.topId) {
          var col = await fetchQqToplist(p.topId);
          if (col.tracks.length) await ctx.player.playTracks(col.tracks, 0);
          return;
        }
        if (action === 'importLink') {
          linkInput = String(p.value || '').trim();
          var m = /(?:playlist\/|id=)(\d{6,})/i.exec(linkInput);
          var pl = await fetchQqPlaylist(m ? m[1] : linkInput, 0);
          importedTitle = pl.title; importedTracks = pl.tracks || [];
          ctx.ui.toast(importedTracks.length ? '读取成功，共 ' + importedTracks.length + ' 首' : '未读取到歌单曲目');
          ctx.ui.refreshPanel(); return;
        }
        if (action === 'playImported' && importedTracks.length) { await ctx.player.playTracks(importedTracks, 0); return; }
        if (action === 'playImportedAt' && typeof p.index === 'number') { await ctx.player.playTracks(importedTracks, p.index); return; }
        if (action === 'saveImported' && importedTracks.length && ctx.localPlaylists) {
          var created = await ctx.localPlaylists.create(importedTitle || 'QQ 音乐导入歌单', '来自 QQ 音乐源 v2');
          if (created && created.id) { await ctx.localPlaylists.addTracks(created.id, importedTracks); ctx.ui.toast('已存入本地歌单'); }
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
