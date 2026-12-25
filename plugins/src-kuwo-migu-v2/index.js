// src-kuwo-migu-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Dual-workspace KuWo & Migu Music modular source, search, direct audio resolver & mobile/desktop WebAuth.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-kuwo-migu-v2';
    var ACCENT_KUWO = '#F59E0B';
    var ACCENT_MIGU = '#E11D48';
    var STORAGE_AUTH = 'kwmg_v2.auth.v1';
    var STORAGE_PREFS = 'kwmg_v2.prefs.v1';
    var STORAGE_SAVED = 'kwmg_v2.saved.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
    var VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱)/i;

    var KUWO_CHARTS = [
      { id: 'kw_93', bangId: '93', label: '酷我飙升榜', sub: '酷我全站急速飙升', color: 'linear-gradient(135deg, #F59E0B, #FBBF24)', coverUrl: '' },
      { id: 'kw_16', bangId: '16', label: '酷我热歌榜', sub: '酷我热门金曲排行', color: 'linear-gradient(135deg, #EA580C, #FB923C)', coverUrl: '' },
      { id: 'kw_17', bangId: '17', label: '酷我新歌榜', sub: '每日新歌抢先听', color: 'linear-gradient(135deg, #D97706, #F59E0B)', coverUrl: '' }
    ];

    var MIGU_CHARTS = [
      { id: 'mg_hot', keyword: '热门金曲', label: '咪咕热门精选', sub: '咪咕版权热歌直连', color: 'linear-gradient(135deg, #E11D48, #FB7185)', coverUrl: '' },
      { id: 'mg_jay', keyword: '周杰伦', label: '咪咕华语王牌', sub: '经典华语版权曲库', color: 'linear-gradient(135deg, #BE123C, #F43F5E)', coverUrl: '' },
      { id: 'mg_canton', keyword: '粤语经典', label: '咪咕粤语典藏', sub: '港乐怀旧精选', color: 'linear-gradient(135deg, #9F1239, #E11D48)', coverUrl: '' }
    ];

    var HOT_KEYWORDS = ['周杰伦', '林俊杰', '邓紫棋', '陈奕迅', '薛之谦', '王菲', '陶喆', '粤语经典', '民谣', '国风'];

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

    function getTimeGreeting() {
      var h = new Date().getHours();
      if (h < 6) return '夜深了';
      if (h < 12) return '早安';
      if (h < 18) return '午后好';
      return '晚上好';
    }

    function isDesktopEnv() {
      if (!ctx.env) return false;
      if (typeof ctx.env.isDesktop === 'boolean') return ctx.env.isDesktop;
      var p = String(ctx.env.platform || '').toLowerCase();
      return p === 'desktop' || p === 'windows' || p === 'macos' || p === 'linux' || p === 'win32' || p === 'darwin';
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
      }
      return Math.max(0, Math.min(1, Number(score.toFixed(3))));
    }

    // Safe single-quoted JSON parser for KuWo r.s responses
    function parseKuwoJson(raw) {
      var text = String(raw || '').trim();
      if (!text) return null;
      try { return JSON.parse(text); } catch (e) {}
      var out = '', inSingle = false, inDouble = false, esc = false;
      for (var i = 0; i < text.length; i += 1) {
        var ch = text.charAt(i);
        if (esc) {
          out += (inSingle && ch === "'") ? "'" : ('\\' + ch);
          esc = false;
          continue;
        }
        if (ch === '\\') { esc = true; continue; }
        if (inSingle) {
          if (ch === "'") {
            var rest = text.slice(i + 1).replace(/^\s+/, '');
            var next = rest.charAt(0);
            if (!next || next === ':' || next === ',' || next === '}' || next === ']') {
              inSingle = false; out += '"';
            } else {
              out += "'";
            }
          } else if (ch === '"') out += '\\"';
          else if (ch === '\n') out += '\\n';
          else if (ch === '\r') out += '\\r';
          else if (ch === '\t') out += '\\t';
          else out += ch;
          continue;
        }
        if (inDouble) {
          out += ch;
          if (ch === '"') inDouble = false;
          continue;
        }
        if (ch === "'") { inSingle = true; out += '"'; }
        else if (ch === '"') { inDouble = true; out += '"'; }
        else out += ch;
      }
      try { return JSON.parse(out); } catch (e2) { return null; }
    }

    // ---- Persistent State ----
    var savedPrefs = await ctx.storage.get(STORAGE_PREFS, null);
    var prefs = {
      preferLossless: savedPrefs && typeof savedPrefs.preferLossless === 'boolean' ? savedPrefs.preferLossless : true,
      enableKuwo: savedPrefs && typeof savedPrefs.enableKuwo === 'boolean' ? savedPrefs.enableKuwo : true,
      enableMigu: savedPrefs && typeof savedPrefs.enableMigu === 'boolean' ? savedPrefs.enableMigu : true,
      enableHostSearch: savedPrefs && typeof savedPrefs.enableHostSearch === 'boolean' ? savedPrefs.enableHostSearch : true,
      enableHostResolver: savedPrefs && typeof savedPrefs.enableHostResolver === 'boolean' ? savedPrefs.enableHostResolver : true
    };

    var savedAuth = await ctx.storage.get(STORAGE_AUTH, null);
    var auth = Object.assign({
      kuwoCred: '',
      kuwoCookie: '',
      kuwoNickname: '',
      miguCookie: '',
      miguNickname: ''
    }, savedAuth || {});

    var savedLists = await ctx.storage.get(STORAGE_SAVED, null);
    var savedPlaylists = {
      kuwo: Array.isArray(savedLists && savedLists.kuwo) ? savedLists.kuwo : [],
      migu: Array.isArray(savedLists && savedLists.migu) ? savedLists.migu : []
    };

    var streamCache = {};
    var feedCache = { kuwo: { at: 0, tracks: [] }, migu: { at: 0, tracks: [] } };
    var activeTab = 'account';
    var webLoginBusy = '';

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }

    function hasKuwoLogin() { return Boolean(String(auth.kuwoCred || '').trim() || String(auth.kuwoCookie || '').trim()); }
    function hasMiguLogin() { return Boolean(String(auth.miguCookie || '').trim()); }

    function openSelfPanel() {
      if (ctx.ui && typeof ctx.ui.openSelfPanel === 'function') ctx.ui.openSelfPanel();
      else if (ctx.ui && typeof ctx.ui.openPanel === 'function') ctx.ui.openPanel();
    }

    function getWebLoginFn() {
      if (ctx.webAuth && typeof ctx.webAuth.openLogin === 'function') return function (opts) { return ctx.webAuth.openLogin(opts); };
      if (ctx.auth && typeof ctx.auth.openWebLogin === 'function') return function (opts) { return ctx.auth.openWebLogin(opts); };
      return null;
    }

    // ---- KUWO ENGINE ----
    function makeKuwoTrack(rid, fields) {
      var cleanRid = String(rid || '').replace(/^MUSIC_/i, '').trim();
      return {
        id: 'kuwo_' + cleanRid,
        hash: '',
        title: cleanHtml(fields.title || '未知歌曲'),
        artist: cleanHtml(fields.artist || '未知歌手'),
        album: cleanHtml(fields.album || ''),
        coverUrl: normalizeHttps(fields.coverUrl || ''),
        duration: Math.max(0, Math.round(Number(fields.duration || 0))),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'kuwo',
        sourceTrackId: 'kuwo:' + cleanRid,
        sourceTag: '酷我',
        extra: { kuwoRid: cleanRid }
      };
    }

    async function searchKuwo(q, page, pageSize) {
      var pn = Math.max(0, Number(page || 1) - 1);
      var rn = Math.max(1, Math.min(40, Number(pageSize || 20)));
      var url = 'https://search.kuwo.cn/r.s?client=kt&all=' + encodeURIComponent(q) +
        '&pn=' + pn + '&rn=' + rn + '&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&encoding=utf8&rformat=json&mobi=1';
      var res = await ctx.http.request({ url: url, method: 'GET', headers: { 'User-Agent': MOBILE_UA }, timeoutMs: 8500 });
      if (!res || res.status < 200 || res.status >= 300) return { songs: [], total: 0 };
      var json = parseKuwoJson(res.body);
      var list = (json && Array.isArray(json.abslist) && json.abslist) || [];
      var songs = list.map(function (it) {
        var rid = String(it.MUSICRID || it.DC_TARGETID || '').replace(/^MUSIC_/i, '').trim();
        var pic = String(it.web_albumpic_short || it.hts_MVPIC || '').trim();
        if (pic && !/^https?:\/\//i.test(pic)) pic = 'https://img1.kuwo.cn/star/albumcover/' + pic.replace(/^\/+/, '');
        return makeKuwoTrack(rid, {
          title: it.SONGNAME || it.NAME,
          artist: String(it.ARTIST || '未知歌手').replace(/&/g, ' / '),
          album: it.ALBUM || '',
          coverUrl: pic,
          duration: parseInt(it.DURATION || '0', 10) || 0
        });
      }).filter(function (t) { return Boolean(t.extra.kuwoRid); });
      return { songs: songs, total: Number((json && json.TOTAL) || songs.length) };
    }

    async function fetchKuwoChart(bangId) {
      var bid = String(bangId || '93').replace(/^kw_/i, '');
      try {
        var url = 'https://kbangserver.kuwo.cn/ksong.s?from=pc&fmt=json&pn=0&rn=35&type=bang&data=content&id=' + encodeURIComponent(bid) + '&show_copyright_off=0&pcmp4=1&isbang=1';
        var res = await ctx.http.request({ url: url, method: 'GET', headers: { 'User-Agent': DESKTOP_UA, Referer: 'https://www.kuwo.cn/' }, timeoutMs: 8500 });
        var j = res && res.body ? JSON.parse(res.body) : null;
        var list = (j && Array.isArray(j.musiclist) && j.musiclist) || [];
        var tracks = list.map(function (it) {
          var rid = String(it.id || it.rid || '').replace(/^MUSIC_/i, '').trim();
          var pic = String(it.pic || it.pic120 || '').trim();
          return makeKuwoTrack(rid, {
            title: it.name || it.songName,
            artist: String(it.artist || '未知歌手').replace(/&/g, ' / '),
            album: it.album || '',
            coverUrl: pic,
            duration: parseInt(it.duration || '0', 10) || 0
          });
        }).filter(function (t) { return Boolean(t.extra.kuwoRid); });
        if (tracks.length) return tracks;
      } catch (e) {}
      // Resilient fallback: KuWo search for popular tracks
      var fb = await searchKuwo(bid === '17' ? '新歌' : '热歌', 1, 20).catch(function () { return { songs: [] }; });
      return fb.songs;
    }

    async function resolveKuwo(rid, quality) {
      if (!rid) return null;
      var credParts = String(auth.kuwoCred || '').trim().split(/[:\s,]+/);
      var uid = credParts[0] || '';
      var sid = credParts[1] || '';
      var ladder = [];
      if (uid && sid && prefs.preferLossless && (quality === 'flac' || quality === 'high')) ladder.push({ br: '2000kflac', fmt: 'flac', q: 'flac' });
      if (quality !== '128') ladder.push({ br: '320kmp3', fmt: 'mp3', q: '320' });
      ladder.push({ br: '128kmp3', fmt: 'mp3', q: '128' });
      for (var i = 0; i < ladder.length; i += 1) {
        try {
          var qStr = 'type=convert_url&format=' + ladder[i].fmt + '&response=url&rid=MUSIC_' + encodeURIComponent(rid) + '&br=' + ladder[i].br;
          var hdr = { 'User-Agent': MOBILE_UA };
          if (uid && sid) {
            qStr += '&user=' + encodeURIComponent(uid) + '&sid=' + encodeURIComponent(sid);
            hdr.Cookie = auth.kuwoCookie || ('userid=' + uid + '; sid=' + sid);
          } else if (auth.kuwoCookie) {
            hdr.Cookie = auth.kuwoCookie;
          }
          var res = await ctx.http.request({ url: 'https://antiserver.kuwo.cn/anti.s?' + qStr, method: 'GET', headers: hdr, timeoutMs: 8500 });
          var txt = String((res && res.body) || '').trim();
          if (/^https?:\/\/\S+/.test(txt)) {
            var u = normalizeHttps(txt);
            var isFlac = /\.flac(\?|$)/i.test(u);
            return { url: u, quality: isFlac ? 'flac' : ladder[i].q, sourcePlatform: 'kuwo', sourceTag: '酷我 · ' + (isFlac ? 'FLAC' : ladder[i].q + 'k') };
          }
        } catch (e) {}
      }
      try {
        var mr = await ctx.http.request({
          url: 'https://mobi.kuwo.cn/mobi.s?f=web&source=kwplayer_ar_5.1.0.0_B_jiakong_vh.apk&type=convert_url_with_sign&rid=' + encodeURIComponent(rid) + '&br=' + (quality === '128' ? '128kmp3' : '320kmp3'),
          method: 'GET', headers: { 'User-Agent': MOBILE_UA }, timeoutMs: 8000
        });
        var mj = JSON.parse((mr && mr.body) || '{}');
        var mu = normalizeHttps((mj && mj.data && mj.data.url) || '');
        if (mu && /^https?:\/\//i.test(mu)) return { url: mu, quality: quality === '128' ? '128' : '320', sourcePlatform: 'kuwo', sourceTag: '酷我直链' };
      } catch (e) {}
      return null;
    }

    // ---- MIGU ENGINE ----
    function fixMiguImg(v) {
      var s = String(v || '').trim();
      if (!s) return '';
      if (/^https?:\/\//i.test(s) || s.indexOf('//') === 0) return normalizeHttps(s);
      return 'https://d.musicapp.migu.cn' + (s.charAt(0) === '/' ? s : '/' + s);
    }

    function makeMiguTrack(cid, crid, fields) {
      var key = String(cid || crid || '').trim();
      return {
        id: 'migu_' + key,
        hash: '',
        title: cleanHtml(fields.title || '未知歌曲'),
        artist: cleanHtml(fields.artist || '未知歌手'),
        album: cleanHtml(fields.album || ''),
        coverUrl: fixMiguImg(fields.coverUrl || ''),
        duration: Math.max(0, Math.round(Number(fields.duration || 0))),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'migu',
        sourceTrackId: 'migu:' + key,
        sourceTag: '咪咕',
        extra: { miguContentId: String(cid || ''), miguCopyrightId: String(crid || '') }
      };
    }

    async function searchMigu(q, page, pageSize) {
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(40, Number(pageSize || 20)));
      var url = 'https://app.u.nf.migu.cn/pc/resource/song/item/search/v1.0?text=' + encodeURIComponent(q) + '&pageNo=' + pg + '&pageSize=' + ps;
      var hdrs = { Referer: 'https://music.migu.cn/', 'User-Agent': DESKTOP_UA };
      if (auth.miguCookie) hdrs.Cookie = auth.miguCookie;
      var res = await ctx.http.request({ url: url, method: 'GET', headers: hdrs, timeoutMs: 8500 }).catch(function () { return null; });
      if (!res || res.status < 200 || res.status >= 300) return { songs: [], total: 0 };
      var json = null;
      try { json = JSON.parse(res.body || '{}'); } catch (e) { return { songs: [], total: 0 }; }
      var rows = (json && (json.data || (json.songResultData && json.songResultData.result) || json.musics)) || [];
      var arr = Array.isArray(rows) ? rows : Array.isArray(rows.result) ? rows.result : [];
      var songs = arr.map(function (raw) {
        var cid = String((raw && (raw.contentId || raw.id)) || '').trim();
        var crid = String((raw && raw.copyrightId) || '').trim();
        var singers = Array.isArray(raw && raw.singerList)
          ? raw.singerList.map(function (s) { return s && s.name; }).filter(Boolean).join(' / ')
          : String((raw && (raw.singer || raw.artist)) || '未知歌手');
        var pic = (raw && raw.imgItems && raw.imgItems[0] && raw.imgItems[0].img) || (raw && raw.img) || '';
        return makeMiguTrack(cid, crid, {
          title: raw.songName || raw.name || raw.title,
          artist: singers,
          album: raw.album || '',
          coverUrl: pic,
          duration: Number(raw.duration || raw.length || 0)
        });
      }).filter(function (t) { return Boolean(t.extra.miguContentId || t.extra.miguCopyrightId); });
      return { songs: songs, total: Number((json && json.totalCount) || songs.length) };
    }

    async function resolveMigu(contentId, copyrightId, quality) {
      var flags = [];
      if (prefs.preferLossless && (quality === 'flac' || quality === 'high')) flags.push({ f: 'SQ', q: 'flac' });
      if (quality !== '128') flags.push({ f: 'HQ', q: '320' });
      flags.push({ f: 'PQ', q: '128' });
      var hdrs = { 'User-Agent': 'Android_migu', Referer: 'https://music.migu.cn/' };
      if (auth.miguCookie) hdrs.Cookie = auth.miguCookie;
      for (var i = 0; i < flags.length; i += 1) {
        try {
          var qStr = 'toneFlag=' + flags[i].f + '&netType=00&userId=&ua=Android_migu&version=5.0.1&channel=0&copyrightId=' +
            encodeURIComponent(copyrightId || '') + '&contentId=' + encodeURIComponent(contentId || '') + '&resourceType=2';
          var u = 'https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/sub/listenSong.do?' + qStr;
          var res = await ctx.http.request({ url: u, method: 'GET', headers: hdrs, timeoutMs: 8500 });
          var loc = (res && res.headers && (res.headers.location || res.headers.Location)) || '';
          if (loc && /^https?:\/\//i.test(loc)) {
            return { url: normalizeHttps(loc), quality: flags[i].q, sourcePlatform: 'migu', sourceTag: '咪咕 · ' + (flags[i].q === 'flac' ? 'FLAC' : flags[i].q + 'k') };
          }
          if (res && res.url && res.url !== u && /\.(mp3|flac|m4a|aac)/i.test(res.url)) {
            return { url: normalizeHttps(res.url), quality: flags[i].q, sourcePlatform: 'migu', sourceTag: '咪咕 · ' + flags[i].q };
          }
        } catch (e) {}
      }
      if (copyrightId) {
        try {
          var h5 = await ctx.http.request({
            url: 'https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?copyrightId=' + encodeURIComponent(copyrightId) + '&resourceType=2',
            method: 'GET', headers: hdrs, timeoutMs: 8000
          });
          var j = JSON.parse((h5 && h5.body) || '{}');
          var info = j && j.resource && j.resource[0];
          var rates = (info && (info.newRateFormats || info.rateFormats)) || [];
          for (var k = rates.length - 1; k >= 0; k -= 1) {
            var rawUrl = String((rates[k] && (rates[k].androidUrl || rates[k].url)) || '');
            if (rawUrl) {
              var cleanUrl = rawUrl.replace(/^ftp:\/\/[^/]+/i, 'https://freetyst.nf.migu.cn');
              if (/^https?:\/\//i.test(cleanUrl)) {
                var isFlac = /\.flac/i.test(cleanUrl);
                return { url: normalizeHttps(cleanUrl), quality: isFlac ? 'flac' : '320', sourcePlatform: 'migu', sourceTag: isFlac ? '咪咕 FLAC' : '咪咕直链' };
              }
            }
          }
        } catch (e) {}
      }
      return null;
    }

    // ---- Mobile & Desktop WebAuth Login ----
    async function startKuwoWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录', 3000); return; }
      if (webLoginBusy) return;
      webLoginBusy = 'kuwo'; ctx.ui.refreshPanel();
      try {
        var desktop = isDesktopEnv();
        var res = await openWeb({
          url: desktop ? 'https://www.kuwo.cn/' : 'https://m.kuwo.cn/newh5app/',
          title: '酷我音乐官方网页登录',
          cookieUrls: ['https://www.kuwo.cn', 'https://m.kuwo.cn', 'https://kuwo.cn'],
          requiredCookieGroups: [['userid', 'websid'], ['userid', 'sid'], ['userid', 'token']],
          userAgent: desktop ? DESKTOP_UA : MOBILE_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) { if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3200); return; }
        var ck = res.cookies || {};
        var uid = String(ck.userid || '').trim();
        var sid = String(ck.websid || ck.sid || '').trim();
        if (uid && sid) auth.kuwoCred = uid + ':' + sid;
        auth.kuwoCookie = String(res.cookie || '').trim() || (uid && sid ? ('userid=' + uid + '; websid=' + sid) : '');
        auth.kuwoNickname = uid ? ('酷我 ' + uid) : '酷我已登录';
        streamCache = {}; await saveAuth();
        ctx.ui.haptic('success'); ctx.ui.toast('酷我音乐网页登录成功');
      } catch (e) {
        ctx.ui.toast('酷我登录失败：' + ((e && e.message) || '请重试'), 3200);
      } finally {
        webLoginBusy = ''; ctx.ui.refreshPanel();
      }
    }

    async function startMiguWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录', 3000); return; }
      if (webLoginBusy) return;
      webLoginBusy = 'migu'; ctx.ui.refreshPanel();
      try {
        var desktop = isDesktopEnv();
        var res = await openWeb({
          url: desktop ? 'https://music.migu.cn/v5/' : 'https://m.music.migu.cn/v5/',
          title: '咪咕音乐官方网页登录',
          cookieUrls: ['https://music.migu.cn', 'https://m.music.migu.cn', 'https://passport.migu.cn'],
          requiredCookieGroups: [['migu_music_status'], ['migu_music_uid'], ['migu_music_passid'], ['LTToken']],
          userAgent: desktop ? DESKTOP_UA : MOBILE_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) { if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3200); return; }
        var rawCk = String(res.cookie || '').trim();
        if (!rawCk && res.cookies) {
          var ps = [], ks = Object.keys(res.cookies);
          for (var i = 0; i < ks.length; i += 1) ps.push(ks[i] + '=' + res.cookies[ks[i]]);
          rawCk = ps.join('; ');
        }
        if (rawCk) {
          auth.miguCookie = rawCk; auth.miguNickname = '咪咕已登录';
          streamCache = {}; await saveAuth();
          ctx.ui.haptic('success'); ctx.ui.toast('咪咕音乐网页登录成功');
        }
      } catch (e) {
        ctx.ui.toast('咪咕登录失败：' + ((e && e.message) || '请重试'), 3200);
      } finally {
        webLoginBusy = ''; ctx.ui.refreshPanel();
      }
    }

    function mapKuwoCharts() {
      return KUWO_CHARTS.map(function (c) {
        return { id: c.id, playlistId: c.id, title: c.label, subtitle: c.sub, coverUrl: c.coverUrl || undefined, badge: '酷我榜', placeholderColor: c.color, action: 'playKuwoChart', payload: { bangId: c.bangId, name: c.label } };
      });
    }

    function mapMiguCharts() {
      return MIGU_CHARTS.map(function (c) {
        return { id: c.id, playlistId: c.id, title: c.label, subtitle: c.sub, coverUrl: c.coverUrl || undefined, badge: '咪咕精选', placeholderColor: c.color, action: 'playMiguChart', payload: { keyword: c.keyword, name: c.label } };
      });
    }

    // ---- 1. Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: '酷我/咪咕',
        badge: '酷咪',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          var per = Math.max(4, Math.ceil((pageSize || 20) / 2));
          var parts = await Promise.all([
            prefs.enableKuwo ? searchKuwo(q, page || 1, per).catch(function () { return { songs: [] }; }) : Promise.resolve({ songs: [] }),
            prefs.enableMigu ? searchMigu(q, page || 1, per).catch(function () { return { songs: [] }; }) : Promise.resolve({ songs: [] })
          ]);
          var merged = [];
          var maxL = Math.max(parts[0].songs.length, parts[1].songs.length);
          for (var i = 0; i < maxL; i += 1) {
            if (parts[0].songs[i]) merged.push(parts[0].songs[i]);
            if (parts[1].songs[i]) merged.push(parts[1].songs[i]);
          }
          return { songs: merged, total: merged.length };
        }
      });
    }

    // ---- 2. Audio Resolver ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: '酷我 & 咪咕音源',
      async searchCandidates(song) {
        if (!prefs.enableHostResolver || !song) return [];
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return [];
        var parts = await Promise.all([
          prefs.enableKuwo ? searchKuwo(kw, 1, 5).catch(function () { return { songs: [] }; }) : Promise.resolve({ songs: [] }),
          prefs.enableMigu ? searchMigu(kw, 1, 5).catch(function () { return { songs: [] }; }) : Promise.resolve({ songs: [] })
        ]);
        var all = parts[0].songs.concat(parts[1].songs);
        var out = [];
        for (var i = 0; i < all.length; i += 1) {
          var s = all[i];
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), s.title, s.artist, s.duration);
          if (sc < 0.48) continue;
          out.push({
            id: s.sourceTrackId, channel: 'external',
            channelLabel: s.sourcePlatform === 'migu' ? '咪咕音乐' : '酷我音乐',
            platform: s.sourcePlatform, sourcePlatform: s.sourcePlatform,
            externalId: s.sourcePlatform === 'migu' ? s.extra.miguContentId : s.extra.kuwoRid,
            title: s.title, artist: s.artist, album: s.album, duration: s.duration,
            coverUrl: s.coverUrl, quality: '320', score: sc, extra: s.extra
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });
        return out.slice(0, 6);
      },
      async resolveCandidate(cand, quality) {
        if (!cand) return null;
        var ex = cand.extra || {};
        if (cand.sourcePlatform === 'migu' || ex.miguContentId || ex.miguCopyrightId) {
          return resolveMigu(ex.miguContentId || cand.externalId, ex.miguCopyrightId || '', quality || '320');
        }
        if (ex.kuwoRid || cand.externalId) {
          return resolveKuwo(ex.kuwoRid || cand.externalId, quality || '320');
        }
        return null;
      },
      async resolveFallback(song, quality) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'kuwo' || song.sourcePlatform === 'migu';
        if (!isOwn && !prefs.enableHostResolver) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist)) + '@' + String(quality || '320');
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;

        var ex = song.extra || {};
        if (ex.kuwoRid) {
          var kwDirect = await resolveKuwo(ex.kuwoRid, quality || '320');
          if (kwDirect) { streamCache[cacheKey] = { data: kwDirect, expiresAt: Date.now() + 18 * 60 * 1000 }; return kwDirect; }
        }
        if (ex.miguContentId || ex.miguCopyrightId) {
          var mgDirect = await resolveMigu(ex.miguContentId, ex.miguCopyrightId, quality || '320');
          if (mgDirect) { streamCache[cacheKey] = { data: mgDirect, expiresAt: Date.now() + 18 * 60 * 1000 }; return mgDirect; }
        }
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return null;

        if (prefs.enableKuwo) {
          var kRes = await searchKuwo(kw, 1, 5).catch(function () { return { songs: [] }; });
          var kBest = null, kBestSc = 0;
          for (var i = 0; i < kRes.songs.length; i += 1) {
            var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), kRes.songs[i].title, kRes.songs[i].artist, kRes.songs[i].duration);
            if (sc > kBestSc) { kBestSc = sc; kBest = kRes.songs[i]; }
          }
          if (kBest && kBestSc >= 0.54) {
            var kr = await resolveKuwo(kBest.extra.kuwoRid, quality || '320');
            if (kr) { streamCache[cacheKey] = { data: kr, expiresAt: Date.now() + 18 * 60 * 1000 }; return kr; }
          }
        }
        if (prefs.enableMigu) {
          var mRes = await searchMigu(kw, 1, 5).catch(function () { return { songs: [] }; });
          var mBest = null, mBestSc = 0;
          for (var j = 0; j < mRes.songs.length; j += 1) {
            var sc2 = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), mRes.songs[j].title, mRes.songs[j].artist, mRes.songs[j].duration);
            if (sc2 > mBestSc) { mBestSc = sc2; mBest = mRes.songs[j]; }
          }
          if (mBest && mBestSc >= 0.54) {
            var mr = await resolveMigu(mBest.extra.miguContentId, mBest.extra.miguCopyrightId, quality || '320');
            if (mr) { streamCache[cacheKey] = { data: mr, expiresAt: Date.now() + 18 * 60 * 1000 }; return mr; }
          }
        }
        return null;
      }
    });

    // ---- 3. Full melune-ext/v2 Dual Source Workspace Provider (kuwo + migu) ----
    if (typeof ctx.registerSourceWorkspaceProvider === 'function') {
      ctx.registerSourceWorkspaceProvider({
        listWorkspaces: function () {
          var list = [];
          if (prefs.enableKuwo) {
            list.push({ id: 'kuwo', label: '酷我音乐', shortLabel: '酷我', badge: hasKuwoLogin() ? '已登录' : '免登录', accentColor: ACCENT_KUWO, icon: 'music', capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile'] });
          }
          if (prefs.enableMigu) {
            list.push({ id: 'migu', label: '咪咕音乐', shortLabel: '咪咕', badge: hasMiguLogin() ? '已登录' : '免登录', accentColor: ACCENT_MIGU, icon: 'music', capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile'] });
          }
          return list;
        },

        async getHomeFeed(workspaceId, options) {
          var ws = String(workspaceId || 'kuwo') === 'migu' ? 'migu' : 'kuwo';
          var force = Boolean(options && (options.force || options.forceRefresh));
          if (ws === 'migu') {
            if (force || !feedCache.migu.tracks.length || Date.now() - feedCache.migu.at > 5 * 60 * 1000) {
              var ms = await searchMigu('热门金曲', 1, 20).catch(function () { return { songs: [] }; });
              if (ms.songs.length) feedCache.migu = { at: Date.now(), tracks: ms.songs };
            }
            return {
              title: '咪咕音乐',
              subtitle: hasMiguLogin() ? '已登录咪咕账号 · 版权曲库直连' : '免登录直连咪咕热门版权曲库',
              greeting: getTimeGreeting(),
              accentColor: ACCENT_MIGU,
              shelves: [{ id: 'mg_charts', title: '咪咕精选专区', subtitle: '热门金曲与华语王牌', layout: 'grid', items: mapMiguCharts() }],
              tracks: feedCache.migu.tracks,
              tracksTitle: '咪咕热门单曲',
              loginAction: hasMiguLogin() ? undefined : { label: '网页登录咪咕音乐', action: 'wsLoginMigu' },
              refreshAction: { label: '刷新咪咕', action: 'wsRefresh', payload: { workspaceId: 'migu' } }
            };
          }
          if (force || !feedCache.kuwo.tracks.length || Date.now() - feedCache.kuwo.at > 5 * 60 * 1000) {
            var kt = await fetchKuwoChart('93').catch(function () { return []; });
            if (kt.length) feedCache.kuwo = { at: Date.now(), tracks: kt };
          }
          return {
            title: '酷我音乐',
            subtitle: hasKuwoLogin() ? (auth.kuwoNickname || '酷我已登录') + ' · 多档直链出流' : '免登录直搜酷我全库 · 登录增强无损通道',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_KUWO,
            shelves: [{ id: 'kw_charts', title: '酷我官方榜单', subtitle: '飙升 / 热歌 / 新歌直连', layout: 'grid', items: mapKuwoCharts() }],
            tracks: feedCache.kuwo.tracks,
            tracksTitle: '酷我飙升榜 · 实时热曲',
            loginAction: hasKuwoLogin() ? undefined : { label: '网页登录酷我音乐', action: 'wsLoginKuwo' },
            refreshAction: { label: '刷新酷我', action: 'wsRefresh', payload: { workspaceId: 'kuwo' } }
          };
        },

        async getLibrary(workspaceId) {
          var ws = String(workspaceId || 'kuwo') === 'migu' ? 'migu' : 'kuwo';
          var isMigu = ws === 'migu';
          var logged = isMigu ? hasMiguLogin() : hasKuwoLogin();
          var charts = isMigu ? mapMiguCharts() : mapKuwoCharts();
          return {
            loggedIn: logged,
            nickname: logged ? (isMigu ? (auth.miguNickname || '咪咕用户') : (auth.kuwoNickname || '酷我用户')) : (isMigu ? '咪咕音乐（免登录）' : '酷我音乐（免登录）'),
            avatar: '',
            subtitle: isMigu ? '支持 m.music.migu.cn/v5/ 官方移动网页登录' : '支持 m.kuwo.cn/newh5app/ 官方移动网页登录',
            badge: logged ? '已登录' : '免登录可用',
            accentColor: isMigu ? ACCENT_MIGU : ACCENT_KUWO,
            favorites: [],
            playlists: (savedPlaylists[ws] || []).concat(charts),
            sections: [{ id: ws + '_lib_charts', title: isMigu ? '咪咕曲库精选' : '酷我官方榜单', subtitle: '点击即播', items: charts }],
            loginActions: logged
              ? [{ id: ws + '_out', label: '退出登录', action: isMigu ? 'wsLogoutMigu' : 'wsLogoutKuwo', variant: 'secondary' }]
              : [{ id: ws + '_web', label: isMigu ? '咪咕网页登录' : '酷我网页登录', action: isMigu ? 'wsLoginMigu' : 'wsLoginKuwo', variant: 'primary' }],
            refreshAction: { label: '刷新', action: 'wsRefresh', payload: { workspaceId: ws } }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var ws = String(workspaceId || 'kuwo') === 'migu' ? 'migu' : 'kuwo';
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') target = target.bangId || target.keyword || target.playlistId || target.id || '';
          var s = String(target || '').trim();
          if (!s) return [];
          if (s.indexOf('mg_') === 0 || ws === 'migu') {
            var kw = s === 'mg_jay' ? '周杰伦' : (s === 'mg_canton' ? '粤语经典' : (s === 'mg_hot' ? '热门金曲' : s));
            return (await searchMigu(kw, 1, 25)).songs;
          }
          return fetchKuwoChart(s.replace(/^kw_/i, ''));
        },

        async getHotSearch() {
          return HOT_KEYWORDS.map(function (w, i) {
            return { keyword: w, title: w, score: (20 - i) * 1000, desc: '全库热搜', badge: i < 3 ? '热' : '' };
          });
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          var ws = String(workspaceId || 'kuwo') === 'migu' ? 'migu' : 'kuwo';
          var q = typeof query === 'object' && query !== null ? (query.query || query.keyword) : query;
          var sc = typeof query === 'object' && query !== null ? (query.scope || query.type || 'song') : (scope || 'song');
          var pg = typeof query === 'object' && query !== null ? Number(query.page || 1) : Number(page || 1);
          var ps = typeof query === 'object' && query !== null ? Number(query.pageSize || 20) : Number(pageSize || 20);
          var kw = String(q || '').trim();
          var sr = ws === 'migu' ? await searchMigu(kw, pg, ps) : await searchKuwo(kw, pg, ps);
          return {
            scope: String(sc).toLowerCase().replace(/s$/, ''),
            query: kw, page: pg, pageSize: ps,
            total: sr.total, hasMore: pg * ps < sr.total,
            songs: sr.songs, playlists: [], artists: [], albums: [], items: sr.songs
          };
        },

        async getProfile(workspaceId) {
          var isMigu = String(workspaceId || 'kuwo') === 'migu';
          var logged = isMigu ? hasMiguLogin() : hasKuwoLogin();
          return {
            loggedIn: logged,
            nickname: logged ? (isMigu ? (auth.miguNickname || '咪咕用户') : (auth.kuwoNickname || '酷我用户')) : (isMigu ? '咪咕音乐（免登录）' : '酷我音乐（免登录）'),
            avatar: '',
            subtitle: isMigu ? '免登录直连热门版权 · 支持网页登录' : '免登录直搜酷我全库 · 支持无损通道',
            badge: logged ? '已登录' : '免登录',
            accentColor: isMigu ? ACCENT_MIGU : ACCENT_KUWO,
            metrics: [{ label: '首选音质', value: prefs.preferLossless ? 'FLAC / 320K' : '320K' }],
            primaryAction: { label: isMigu ? '咪咕网页登录' : '酷我网页登录', action: isMigu ? 'wsLoginMigu' : 'wsLoginKuwo' },
            secondaryAction: { label: '管理配置', action: 'wsOpenPanel' },
            playlists: isMigu ? mapMiguCharts() : mapKuwoCharts()
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playKuwoChart' && p.bangId) {
            var tracks = await fetchKuwoChart(p.bangId);
            if (tracks.length) { await ctx.player.playTracks(tracks, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playMiguChart' && p.keyword) {
            var ms = await searchMigu(p.keyword, 1, 25);
            if (ms.songs.length) { await ctx.player.playTracks(ms.songs, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'wsLoginKuwo') { await startKuwoWebLogin(); return; }
          if (action === 'wsLoginMigu') { await startMiguWebLogin(); return; }
          if (action === 'wsLogoutKuwo') { auth.kuwoCred = ''; auth.kuwoCookie = ''; auth.kuwoNickname = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已退出酷我'); ctx.ui.refreshPanel(); return; }
          if (action === 'wsLogoutMigu') { auth.miguCookie = ''; auth.miguNickname = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已退出咪咕'); ctx.ui.refreshPanel(); return; }
          if (action === 'wsOpenPanel') { openSelfPanel(); ctx.ui.refreshPanel(); return; }
          if (action === 'wsRefresh') {
            var w = String(p.workspaceId || workspaceId || 'kuwo');
            if (w === 'migu') feedCache.migu = { at: 0, tracks: [] };
            else feedCache.kuwo = { at: 0, tracks: [] };
            ctx.ui.toast('已刷新榜单缓存'); ctx.ui.refreshPanel();
          }
        }
      });
    }

    // ---- 4. Panel (Mobile/Desktop WebAuth + Dual Engine Settings) ----
    ctx.registerPanel({
      title: '酷我 & 咪咕音源',
      getBadge: function () {
        var n = (prefs.enableKuwo ? 1 : 0) + (prefs.enableMigu ? 1 : 0);
        return { text: n + ' 引擎就绪', tone: 'accent' };
      },
      async render() {
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'kwmgTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'account', label: '双平台登录' },
                  { id: 'settings', label: '引擎策略' }
                ]
              }
            ]
          }
        ];
        if (activeTab === 'account') {
          sections.push({
            title: '官方网页登录（支持移动端 H5）',
            blocks: [
              {
                type: 'compact-header',
                title: hasKuwoLogin() ? (auth.kuwoNickname || '酷我已登录') : '酷我音乐（免登录可用）',
                subtitle: '移动端自动打开 m.kuwo.cn/newh5app/ · 登录后解锁更高码率通道',
                badge: hasKuwoLogin() ? '已登录' : '免登录',
                tone: 'accent',
                primaryAction: { label: webLoginBusy === 'kuwo' ? '打开中…' : (hasKuwoLogin() ? '重新登录' : '网页登录'), action: 'webLoginKuwo', disabled: Boolean(webLoginBusy) },
                secondaryAction: hasKuwoLogin() ? { label: '清除', action: 'clearKuwo' } : undefined
              },
              {
                type: 'compact-header',
                title: hasMiguLogin() ? (auth.miguNickname || '咪咕已登录') : '咪咕音乐（免登录可用）',
                subtitle: '移动端自动打开 m.music.migu.cn/v5/ · 增强版权直连',
                badge: hasMiguLogin() ? '已登录' : '免登录',
                tone: 'rose',
                primaryAction: { label: webLoginBusy === 'migu' ? '打开中…' : (hasMiguLogin() ? '重新登录' : '网页登录'), action: 'webLoginMigu', disabled: Boolean(webLoginBusy) },
                secondaryAction: hasMiguLogin() ? { label: '清除', action: 'clearMigu' } : undefined
              },
              {
                type: 'collapsible',
                id: 'kwmgManualFold',
                title: '手动凭证配置',
                defaultOpen: false,
                blocks: [
                  { type: 'text-input', id: 'kwCredIn', label: '酷我凭证（格式 userid:sid）', value: auth.kuwoCred || '', placeholder: 'userid:sid', submitLabel: '保存', action: 'saveKuwo', clearable: true },
                  { type: 'text-input', id: 'mgCkIn', label: '咪咕 Cookie', value: auth.miguCookie || '', placeholder: 'migu_music_uid=...; ...', submitLabel: '保存', action: 'saveMigu', clearable: true }
                ]
              }
            ]
          });
          return { displayMode: 'page', sections: sections };
        }
        sections.push({
          title: '双引擎开关与解析策略',
          blocks: [
            { type: 'toggle', id: 'togKw', label: '启用酷我音乐引擎', sub: '提供酷我工作区、全库搜索与直链取流', value: Boolean(prefs.enableKuwo), action: 'toggleKuwo' },
            { type: 'toggle', id: 'togMg', label: '启用咪咕音乐引擎', sub: '提供咪咕工作区、热门版权直搜与出流', value: Boolean(prefs.enableMigu), action: 'toggleMigu' },
            { type: 'toggle', id: 'togFlac', label: '优先无损 FLAC', sub: '可用时优先拉取 FLAC，否则自动回落 320K/128K', value: Boolean(prefs.preferLossless), action: 'toggleLossless' },
            { type: 'toggle', id: 'togSearch', label: '接入主搜索栏', sub: '全局搜索并入酷我与咪咕结果', value: Boolean(prefs.enableHostSearch), action: 'toggleSearch' },
            { type: 'toggle', id: 'togRes', label: '参与跨源解灰解析', sub: '允许跨源解灰桥调用酷我/咪咕出流', value: Boolean(prefs.enableHostResolver), action: 'toggleResolver' },
            { type: 'button-row', buttons: [{ id: 'kwmgClr', label: '清空音轨缓存', action: 'clearCache', variant: 'secondary' }] }
          ]
        });
        return { displayMode: 'page', sections: sections };
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') { activeTab = String(p.value || 'account'); ctx.ui.refreshPanel(); return; }
        if (action === 'webLoginKuwo') { await startKuwoWebLogin(); return; }
        if (action === 'webLoginMigu') { await startMiguWebLogin(); return; }
        if (action === 'clearKuwo') { auth.kuwoCred = ''; auth.kuwoCookie = ''; auth.kuwoNickname = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已清除酷我凭证'); ctx.ui.refreshPanel(); return; }
        if (action === 'clearMigu') { auth.miguCookie = ''; auth.miguNickname = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已清除咪咕凭证'); ctx.ui.refreshPanel(); return; }
        if (action === 'saveKuwo') { auth.kuwoCred = String(p.value || '').trim(); auth.kuwoNickname = auth.kuwoCred ? '酷我已配置' : ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已保存酷我凭证'); ctx.ui.refreshPanel(); return; }
        if (action === 'saveMigu') { auth.miguCookie = String(p.value || '').trim(); auth.miguNickname = auth.miguCookie ? '咪咕已配置' : ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已保存咪咕 Cookie'); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleKuwo') { prefs.enableKuwo = !prefs.enableKuwo; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleMigu') { prefs.enableMigu = !prefs.enableMigu; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleLossless') { prefs.preferLossless = !prefs.preferLossless; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleSearch') { prefs.enableHostSearch = !prefs.enableHostSearch; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleResolver') { prefs.enableHostResolver = !prefs.enableHostResolver; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'clearCache') { streamCache = {}; feedCache = { kuwo: { at: 0, tracks: [] }, migu: { at: 0, tracks: [] } }; ctx.ui.toast('已清空缓存'); ctx.ui.refreshPanel(); }
      }
    });
  }
});
