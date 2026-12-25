// src-youtube-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Standalone YouTube Music modular workspace, InnerTube M4A/AAC resolver + Piped/Invidious/custom fallback.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-youtube-v2';
    var WORKSPACE_ID = 'youtube';
    var ACCENT_COLOR = '#FF0033';
    var STORAGE_AUTH = 'ytm_v2.auth.v1';
    var STORAGE_PREFS = 'ytm_v2.prefs.v1';
    var STORAGE_PLAYLISTS = 'ytm_v2.playlists.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
    var DEFAULT_BRIDGE = 'http://127.0.0.1:19876';
    var VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱)/i;

    var FEATURED_LISTS = [
      { id: 'RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs', label: 'YouTube 全球热曲', sub: 'Global Top Songs', color: 'linear-gradient(135deg, #FF0033, #FB7185)', coverUrl: '' },
      { id: 'RDCLAK5uy_n9Fbdw7e6ap-98_A-8JYBmPv64v-Uaq1g', label: '华语流行精选', sub: 'Mandopop Hits', color: 'linear-gradient(135deg, #E11D48, #F97316)', coverUrl: '' },
      { id: 'RDCLAK5uy_lBGRfHdwOXPUbdp81213212321', label: '日音 J-Pop 精选', sub: 'J-Pop & Anime', color: 'linear-gradient(135deg, #7C3AED, #EC4899)', coverUrl: '' }
    ];

    var HOT_WORDS = ['YOASOBI', 'Taylor Swift', 'The Weeknd', '周杰伦', 'Bruno Mars', 'Ado', 'Fujii Kaze', 'Billie Eilish', 'Official MV', 'Lo-Fi Beats'];

    function normalizeHttps(u) {
      var s = String(u || '').trim();
      if (!s) return '';
      if (s.indexOf('//') === 0) return 'https:' + s;
      return s.replace(/^http:\/\//i, 'https://');
    }

    function cleanText(s) {
      return String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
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
      if (ct === wt) score += 0.56;
      else if (wt.length >= 2 && (ct.indexOf(wt) >= 0 || wt.indexOf(ct) >= 0)) score += 0.42;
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

    // ---- Persistent State ----
    var savedPrefs = await ctx.storage.get(STORAGE_PREFS, null);
    var prefs = {
      enableHostSearch: savedPrefs && typeof savedPrefs.enableHostSearch === 'boolean' ? savedPrefs.enableHostSearch : false,
      enableHostResolver: savedPrefs && typeof savedPrefs.enableHostResolver === 'boolean' ? savedPrefs.enableHostResolver : true
    };

    var savedAuth = await ctx.storage.get(STORAGE_AUTH, null);
    var auth = Object.assign({
      cookie: '',
      bridgeUrl: '',
      pipedBaseUrl: '',
      invidiousBaseUrl: ''
    }, savedAuth || {});

    var savedPls = await ctx.storage.get(STORAGE_PLAYLISTS, null);
    var savedPlaylists = Array.isArray(savedPls) ? savedPls : [];

    var streamCache = {};
    var feedCache = { at: 0, tracks: [] };

    var activeTab = 'settings';
    var webLoginBusy = false;
    var linkInput = '';
    var importedTracks = [];
    var importedTitle = '';
    var probeStatus = '';

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }
    async function saveSavedPlaylists() { await ctx.storage.set(STORAGE_PLAYLISTS, savedPlaylists); }

    function hasCookie() { return Boolean(String(auth.cookie || '').trim()); }

    function openSelfPanel() {
      if (ctx.ui && typeof ctx.ui.openSelfPanel === 'function') ctx.ui.openSelfPanel();
      else if (ctx.ui && typeof ctx.ui.openPanel === 'function') ctx.ui.openPanel();
    }

    function getWebLoginFn() {
      if (ctx.webAuth && typeof ctx.webAuth.openLogin === 'function') return function (opts) { return ctx.webAuth.openLogin(opts); };
      if (ctx.auth && typeof ctx.auth.openWebLogin === 'function') return function (opts) { return ctx.auth.openWebLogin(opts); };
      return null;
    }

    // ---- InnerTube Helpers ----
    function runsText(obj) {
      if (!obj) return '';
      if (typeof obj.simpleText === 'string') return obj.simpleText;
      if (Array.isArray(obj.runs)) return obj.runs.map(function (r) { return (r && r.text) || ''; }).join('');
      return '';
    }

    function ytHeaders(isMusic) {
      var h = {
        'User-Agent': DESKTOP_UA,
        'Content-Type': 'application/json',
        Origin: isMusic ? 'https://music.youtube.com' : 'https://www.youtube.com',
        Referer: isMusic ? 'https://music.youtube.com/' : 'https://www.youtube.com/'
      };
      if (isMusic) h['X-YouTube-Client-Name'] = '67';
      if (auth.cookie) h.Cookie = auth.cookie;
      return h;
    }

    function makeYtTrack(vid, fields) {
      var cleanVid = String(vid || '').trim();
      return {
        id: 'yt_' + cleanVid,
        hash: '',
        title: cleanText(fields.title || ('YouTube ' + cleanVid)),
        artist: cleanText(fields.artist || 'YouTube'),
        album: cleanText(fields.album || 'YouTube Music'),
        coverUrl: normalizeHttps(fields.coverUrl || ('https://i.ytimg.com/vi/' + encodeURIComponent(cleanVid) + '/hqdefault.jpg')),
        duration: Math.max(0, Math.round(Number(fields.duration || 0))),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'youtube',
        sourceTrackId: 'youtube:' + cleanVid,
        sourceTag: 'YouTube',
        extra: { videoId: cleanVid }
      };
    }

    function extractVideoId(song) {
      if (!song) return '';
      if (song.extra && song.extra.videoId) return String(song.extra.videoId).trim();
      var stid = String(song.sourceTrackId || '');
      if (stid.indexOf('youtube:') === 0) return stid.slice(8).trim();
      if (stid.indexOf('ytm:') === 0) return stid.slice(4).trim();
      var id = String(song.id || '');
      if (id.indexOf('yt_') === 0) return id.slice(3).trim();
      if (id.indexOf('omni_ytm_') === 0) return id.slice(9).trim();
      return '';
    }

    function collectYtmTracks(node, out, seen, limit) {
      if (!node || typeof node !== 'object' || out.length >= limit) return;
      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i += 1) {
          collectYtmTracks(node[i], out, seen, limit);
          if (out.length >= limit) return;
        }
        return;
      }
      var item = node.musicResponsiveListItemRenderer || node.playlistVideoRenderer || node.videoRenderer;
      if (item && typeof item === 'object') {
        var vid = String(
          item.videoId ||
          (item.playlistItemData && item.playlistItemData.videoId) ||
          (item.overlay && item.overlay.musicItemThumbnailOverlayRenderer && item.overlay.musicItemThumbnailOverlayRenderer.content &&
            item.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer &&
            item.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint &&
            item.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint &&
            item.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint.videoId) || ''
        ).trim();
        if (vid && vid.length === 11 && !seen[vid]) {
          seen[vid] = true;
          var isVideo = Boolean(node.videoRenderer || node.playlistVideoRenderer);
          var cols = Array.isArray(item.flexColumns) ? item.flexColumns : [];
          var t0 = cols[0] && cols[0].musicResponsiveListItemFlexColumnRenderer && runsText(cols[0].musicResponsiveListItemFlexColumnRenderer.text);
          var t1 = cols[1] && cols[1].musicResponsiveListItemFlexColumnRenderer && runsText(cols[1].musicResponsiveListItemFlexColumnRenderer.text);
          var title = t0 || runsText(item.title) || 'YouTube Track';
          var rawByline = t1 || runsText(item.ownerText) || runsText(item.longBylineText) || runsText(item.shortBylineText) || '';
          var artistParts = String(rawByline).split('•').map(function (x) { return x.trim(); }).filter(Boolean);
          var artist = artistParts[0] === 'Song' || artistParts[0] === '歌曲' || artistParts[0] === 'Video' ? (artistParts[1] || 'YouTube') : (artistParts[0] || 'YouTube');
          var dur = Number(item.lengthSeconds || 0) || parseClockSec(runsText(item.lengthText));
          if (!dur && artistParts.length > 1) {
            var lastP = artistParts[artistParts.length - 1];
            if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(lastP)) dur = parseClockSec(lastP);
          }
          var thumbs = (item.thumbnail && item.thumbnail.thumbnails) || (item.thumbnail && item.thumbnail.musicThumbnailRenderer && item.thumbnail.musicThumbnailRenderer.thumbnail && item.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
          var cover = thumbs.length ? thumbs[thumbs.length - 1].url : ('https://i.ytimg.com/vi/' + encodeURIComponent(vid) + '/hqdefault.jpg');
          out.push(makeYtTrack(vid, { title: title, artist: artist, album: isVideo ? 'YouTube 全站音轨' : 'YouTube Music', coverUrl: cover, duration: dur }));
          if (out.length >= limit) return;
        }
      }
      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k += 1) {
        collectYtmTracks(node[keys[k]], out, seen, limit);
        if (out.length >= limit) return;
      }
    }

    function collectYtmBrowseItems(node, out, seen, kind, limit) {
      if (!node || typeof node !== 'object' || out.length >= limit) return;
      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i += 1) {
          collectYtmBrowseItems(node[i], out, seen, kind, limit);
          if (out.length >= limit) return;
        }
        return;
      }
      var item = node.musicResponsiveListItemRenderer;
      if (item && item.navigationEndpoint && item.navigationEndpoint.browseEndpoint && item.navigationEndpoint.browseEndpoint.browseId) {
        var bid = String(item.navigationEndpoint.browseEndpoint.browseId);
        if (!seen[bid]) {
          seen[bid] = true;
          var cols = Array.isArray(item.flexColumns) ? item.flexColumns : [];
          var title = cols[0] && cols[0].musicResponsiveListItemFlexColumnRenderer && runsText(cols[0].musicResponsiveListItemFlexColumnRenderer.text);
          var sub = cols[1] && cols[1].musicResponsiveListItemFlexColumnRenderer && runsText(cols[1].musicResponsiveListItemFlexColumnRenderer.text);
          var thumbs = (item.thumbnail && item.thumbnail.musicThumbnailRenderer && item.thumbnail.musicThumbnailRenderer.thumbnail && item.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
          var cover = thumbs.length ? normalizeHttps(thumbs[thumbs.length - 1].url) : '';
          out.push({
            id: bid,
            title: cleanText(title || bid),
            name: cleanText(title || bid),
            subtitle: cleanText(sub || ''),
            artist: cleanText(sub || ''),
            coverUrl: cover,
            avatar: cover,
            badge: kind === 'artist' ? '歌手' : (kind === 'album' ? '专辑' : '歌单'),
            action: 'playBrowse',
            payload: { browseId: bid, name: cleanText(title || '') }
          });
          if (out.length >= limit) return;
        }
      }
      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k += 1) {
        collectYtmBrowseItems(node[keys[k]], out, seen, kind, limit);
        if (out.length >= limit) return;
      }
    }

    async function searchYtmSongs(q, limit) {
      var maxCount = Math.max(1, Math.min(30, Number(limit || 15)));
      var musicTask = ctx.http.postJson(
        'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20260708.01.00', hl: 'zh-CN', gl: 'US' } }, query: q, params: 'EgWKAQIIAWoMEA4QChADEAQQCRAF' },
        ytHeaders(true), 9000
      ).catch(function () { return null; });
      var webTask = ctx.http.postJson(
        'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
        { context: { client: { clientName: 'WEB', clientVersion: '2.20250601.00.00', hl: 'zh-CN', gl: 'US' } }, query: q },
        ytHeaders(false), 9000
      ).catch(function () { return null; });
      var res = await Promise.all([musicTask, webTask]);
      var out = [], seen = {};
      if (res[0] && res[0].json) collectYtmTracks(res[0].json, out, seen, Math.ceil(maxCount * 0.7));
      if (res[1] && res[1].json && out.length < maxCount) collectYtmTracks(res[1].json, out, seen, maxCount);
      return { songs: out.slice(0, maxCount), total: out.length };
    }

    async function searchYtmScoped(query, scope, page, pageSize) {
      var kw = String(query || '').trim();
      var sc = String(scope || 'song').toLowerCase().replace(/s$/, '');
      var pg = Math.max(1, Number(page || 1));
      var ps = Math.max(1, Math.min(30, Number(pageSize || 15)));
      var empty = { scope: sc, query: kw, page: pg, pageSize: ps, total: 0, hasMore: false, songs: [], playlists: [], artists: [], albums: [], items: [] };
      if (!kw) return empty;
      if (sc === 'playlist' || sc === 'artist' || sc === 'album') {
        var paramsMap = { playlist: 'Eg-KAQwIABAAGAAgACgB', artist: 'EgWKAQIgAWoMEA4QChADEAQQCRAF', album: 'EgWKAQIYAWoMEA4QChADEAQQCRAF' };
        var r = await ctx.http.postJson(
          'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
          { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20260708.01.00', hl: 'zh-CN', gl: 'US' } }, query: kw, params: paramsMap[sc] },
          ytHeaders(true), 9500
        ).catch(function () { return null; });
        var items = [], seen = {};
        if (r && r.json) collectYtmBrowseItems(r.json, items, seen, sc, ps);
        return Object.assign(empty, {
          total: items.length,
          playlists: sc === 'playlist' ? items : [],
          artists: sc === 'artist' ? items : [],
          albums: sc === 'album' ? items : [],
          items: items
        });
      }
      var sr = await searchYtmSongs(kw, ps);
      return Object.assign(empty, { scope: 'song', total: sr.total, songs: sr.songs, items: sr.songs });
    }

    async function fetchYtmPlaylist(listIdOrBrowseId) {
      var raw = String(listIdOrBrowseId || '').trim();
      var browseId = (raw.indexOf('VL') === 0 || raw.indexOf('MPRE') === 0 || raw.indexOf('UC') === 0 || raw.indexOf('FE') === 0) ? raw : ('VL' + raw);
      var out = [], seen = {};
      var plTitle = 'YouTube 播放列表';
      var res = await ctx.http.postJson(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20260708.01.00', hl: 'zh-CN', gl: 'US' } }, browseId: browseId },
        ytHeaders(true), 11000
      ).catch(function () { return null; });
      if (res && res.json) collectYtmTracks(res.json, out, seen, 80);
      if (out.length < 2) {
        var webRes = await ctx.http.postJson(
          'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
          { context: { client: { clientName: 'WEB', clientVersion: '2.20250601.00.00', hl: 'zh-CN', gl: 'US' } }, browseId: browseId },
          ytHeaders(false), 11000
        ).catch(function () { return null; });
        if (webRes && webRes.json) {
          var metaTitle = webRes.json.metadata && webRes.json.metadata.playlistMetadataRenderer && webRes.json.metadata.playlistMetadataRenderer.title;
          if (metaTitle) plTitle = String(metaTitle);
          collectYtmTracks(webRes.json, out, seen, 80);
        }
      }
      return { id: browseId, title: plTitle, coverUrl: (out[0] && out[0].coverUrl) || '', tracks: out };
    }

    async function fetchSingleVideo(videoId) {
      var cover = 'https://i.ytimg.com/vi/' + encodeURIComponent(videoId) + '/hqdefault.jpg';
      var title = 'YouTube ' + videoId;
      var artist = 'YouTube';
      try {
        var oe = await ctx.http.getJson('https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + videoId) + '&format=json', { 'User-Agent': DESKTOP_UA }, 6000);
        if (oe && oe.title) title = String(oe.title);
        if (oe && oe.author_name) artist = String(oe.author_name);
        if (oe && oe.thumbnail_url) cover = normalizeHttps(oe.thumbnail_url);
      } catch (e) {}
      return makeYtTrack(videoId, { title: title, artist: artist, coverUrl: cover });
    }

    // ---- Multi-Tier Audio Resolver: Custom Bridge -> InnerTube Direct -> Piped -> Invidious ----
    async function resolveYtm(videoId) {
      if (!videoId) return null;

      // Tier 1: Custom local/remote resolver bridge (if configured)
      var customBase = String(auth.bridgeUrl || '').trim().replace(/\/+$/, '');
      if (customBase && /^https?:\/\//i.test(customBase)) {
        var br = await ctx.http.postJson(customBase + '/yt', { videoId: videoId, cookie: auth.cookie || '' }, { 'Content-Type': 'application/json' }, 10000).catch(function () { return null; });
        if (br && br.status >= 200 && br.status < 300 && br.json && typeof br.json.url === 'string' && /^https?:\/\//i.test(br.json.url)) {
          return { url: br.json.url, headers: br.json.headers || {}, quality: Number(br.json.bitrate || 0) >= 220000 ? '320' : '128', sourcePlatform: 'youtube', sourceTag: 'YouTube · Custom Bridge' };
        }
        var br2 = await ctx.http.request({ url: customBase + '/resolve?videoId=' + encodeURIComponent(videoId), method: 'GET', timeoutMs: 8000 }).catch(function () { return null; });
        if (br2 && br2.status === 200) {
          try {
            var bj = JSON.parse(br2.body || '{}');
            if (bj && bj.url && /^https?:\/\//i.test(bj.url)) {
              return { url: bj.url, headers: bj.headers || {}, quality: '320', sourcePlatform: 'youtube', sourceTag: 'YouTube · Custom Bridge' };
            }
          } catch (e) {}
        }
      }

      // Tier 2: InnerTube direct M4A/AAC (ANDROID_VR & IOS clients)
      var clients = [
        { num: 28, ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip', client: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12L', androidSdkVersion: 32, hl: 'en', gl: 'US' } },
        { num: 5, ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)', client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'en', gl: 'US' } }
      ];
      for (var i = 0; i < clients.length; i += 1) {
        var c = clients[i];
        var pHdr = { 'User-Agent': c.ua, 'Content-Type': 'application/json', 'X-YouTube-Client-Name': String(c.num), 'X-YouTube-Client-Version': c.client.clientVersion };
        if (auth.cookie) pHdr.Cookie = auth.cookie;
        var pr = await ctx.http.postJson(
          'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
          { context: { client: c.client }, videoId: videoId, contentCheckOk: true, racyCheckOk: true },
          pHdr, 10000
        ).catch(function () { return null; });
        var sd = pr && pr.json && pr.json.streamingData;
        var formats = (sd && Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : []).filter(function (f) {
          var mime = String((f && f.mimeType) || '').toLowerCase();
          return f && f.url && (mime.indexOf('audio/mp4') >= 0 || mime.indexOf('mp4a') >= 0);
        });
        if (formats.length) {
          formats.sort(function (a, b) {
            var ra = Number(a.itag) === 141 ? 3 : Number(a.itag) === 140 ? 2 : 1;
            var rb = Number(b.itag) === 141 ? 3 : Number(b.itag) === 140 ? 2 : 1;
            return rb - ra || Number(b.bitrate || 0) - Number(a.bitrate || 0);
          });
          var best = formats[0];
          return { url: best.url, headers: { 'User-Agent': c.ua }, quality: Number(best.itag) === 141 ? '320' : '128', sourcePlatform: 'youtube', sourceTag: 'YouTube · InnerTube AAC' };
        }
      }

      // Tier 3: Configurable Piped API fallback (/streams/:videoId)
      var pipedBase = String(auth.pipedBaseUrl || '').trim().replace(/\/+$/, '');
      if (pipedBase && /^https?:\/\//i.test(pipedBase)) {
        var pj = await ctx.http.getJson(pipedBase + '/streams/' + encodeURIComponent(videoId), { 'User-Agent': DESKTOP_UA }, 9000).catch(function () { return null; });
        var pStreams = (pj && Array.isArray(pj.audioStreams) ? pj.audioStreams : []).filter(function (s) {
          return s && s.url && /^https?:\/\//i.test(s.url);
        });
        if (pStreams.length) {
          pStreams.sort(function (a, b) {
            var am = String(a.mimeType || '').indexOf('mp4') >= 0 ? 1 : 0;
            var bm = String(b.mimeType || '').indexOf('mp4') >= 0 ? 1 : 0;
            return bm - am || Number(b.bitrate || 0) - Number(a.bitrate || 0);
          });
          return { url: pStreams[0].url, headers: { 'User-Agent': DESKTOP_UA }, quality: Number(pStreams[0].bitrate || 0) >= 200000 ? '320' : '128', sourcePlatform: 'youtube', sourceTag: 'YouTube · Piped' };
        }
      }

      // Tier 4: Configurable Invidious API fallback (/api/v1/videos/:videoId)
      var invBase = String(auth.invidiousBaseUrl || '').trim().replace(/\/+$/, '');
      if (invBase && /^https?:\/\//i.test(invBase)) {
        var ij = await ctx.http.getJson(invBase + '/api/v1/videos/' + encodeURIComponent(videoId), { 'User-Agent': DESKTOP_UA }, 9000).catch(function () { return null; });
        var iFormats = (ij && Array.isArray(ij.adaptiveFormats) ? ij.adaptiveFormats : []).filter(function (f) {
          var t = String((f && f.type) || '').toLowerCase();
          return f && f.url && /^https?:\/\//i.test(f.url) && (t.indexOf('audio/mp4') >= 0 || t.indexOf('audio/') >= 0);
        });
        if (iFormats.length) {
          iFormats.sort(function (a, b) { return Number(b.bitrate || 0) - Number(a.bitrate || 0); });
          return { url: iFormats[0].url, headers: { 'User-Agent': DESKTOP_UA }, quality: Number(iFormats[0].bitrate || 0) >= 200000 ? '320' : '128', sourcePlatform: 'youtube', sourceTag: 'YouTube · Invidious' };
        }
      }

      return null;
    }

    async function startWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录，可在下方手动粘贴 Cookie', 3200); return; }
      if (webLoginBusy) return;
      webLoginBusy = true; ctx.ui.refreshPanel();
      try {
        var desktop = isDesktopEnv();
        var res = await openWeb({
          url: 'https://music.youtube.com/',
          title: 'YouTube Music 官方网页登录',
          cookieUrls: ['https://music.youtube.com', 'https://www.youtube.com', 'https://m.youtube.com'],
          requiredCookieGroups: [['SAPISID'], ['__Secure-3PAPISID']],
          userAgent: desktop ? DESKTOP_UA : MOBILE_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) { if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3400); return; }
        var rawCk = String(res.cookie || '').trim();
        if (!rawCk && res.cookies) {
          var ps = [], ks = Object.keys(res.cookies);
          for (var i = 0; i < ks.length; i += 1) ps.push(ks[i] + '=' + res.cookies[ks[i]]);
          rawCk = ps.join('; ');
        }
        if (rawCk) {
          auth.cookie = rawCk; streamCache = {}; await saveAuth();
          ctx.ui.haptic('success'); ctx.ui.toast('YouTube Music 登录成功');
        }
      } catch (e) {
        ctx.ui.toast('网页登录失败：' + ((e && e.message) || '请检查代理'), 3200);
      } finally {
        webLoginBusy = false; ctx.ui.refreshPanel();
      }
    }

    function mapFeaturedItems() {
      return FEATURED_LISTS.map(function (c) {
        return {
          id: c.id, playlistId: c.id, title: c.label, subtitle: c.sub,
          coverUrl: c.coverUrl || undefined, badge: 'YouTube', placeholderColor: c.color,
          action: 'playBrowse', payload: { browseId: c.id, name: c.label }
        };
      });
    }

    function mapSavedItems() {
      return savedPlaylists.map(function (pl) {
        return {
          id: pl.id, playlistId: pl.id, title: pl.title,
          subtitle: (pl.trackCount || 0) + ' 首 · 已保存',
          coverUrl: pl.coverUrl || undefined, trackCount: pl.trackCount || 0,
          badge: 'YTM 歌单', placeholderColor: ACCENT_COLOR,
          action: 'playBrowse', payload: { browseId: pl.id, name: pl.title }
        };
      });
    }

    // ---- 1. Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: 'YouTube',
        badge: 'YT',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          return searchYtmSongs(q, pageSize || 15);
        }
      });
    }

    // ---- 2. Audio Resolver ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: 'YouTube Music 源',
      async searchCandidates(song) {
        if (!prefs.enableHostResolver || !song) return [];
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return [];
        var sr = await searchYtmSongs(kw, 6).catch(function () { return { songs: [] }; });
        var out = [];
        for (var i = 0; i < sr.songs.length; i += 1) {
          var s = sr.songs[i];
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), s.title, s.artist, s.duration);
          if (sc < 0.48) continue;
          out.push({
            id: s.sourceTrackId, channel: 'external', channelLabel: 'YouTube Music',
            platform: 'youtube', sourcePlatform: 'youtube', externalId: s.extra.videoId,
            title: s.title, artist: s.artist, album: s.album, duration: s.duration,
            coverUrl: s.coverUrl, quality: '320', score: sc, extra: s.extra
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });
        return out.slice(0, 4);
      },
      async resolveCandidate(cand) {
        var vid = String((cand && ((cand.extra && cand.extra.videoId) || cand.externalId)) || '').trim();
        return vid ? resolveYtm(vid) : null;
      },
      async resolveFallback(song) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'youtube' || song.sourcePlatform === 'ytm';
        if (!isOwn && !prefs.enableHostResolver) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist));
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;
        var vid = extractVideoId(song);
        if (vid) {
          var direct = await resolveYtm(vid);
          if (direct) streamCache[cacheKey] = { data: direct, expiresAt: Date.now() + 20 * 60 * 1000 };
          return direct;
        }
        var kw = (String(song.title || '') + ' ' + String(song.artist || '').split(/[/、,&，]+/)[0]).trim();
        if (!kw) return null;
        var sr = await searchYtmSongs(kw, 5).catch(function () { return { songs: [] }; });
        var best = null, bestScore = 0;
        for (var i = 0; i < sr.songs.length; i += 1) {
          var sc = scoreTrackMatch(song.title, song.artist, Number(song.duration || 0), sr.songs[i].title, sr.songs[i].artist, sr.songs[i].duration);
          if (sc > bestScore) { bestScore = sc; best = sr.songs[i]; }
        }
        if (!best || bestScore < 0.54) return null;
        var resolved = await resolveYtm(best.extra.videoId);
        if (resolved) streamCache[cacheKey] = { data: resolved, expiresAt: Date.now() + 20 * 60 * 1000 };
        return resolved;
      }
    });

    // ---- 3. Full melune-ext/v2 Source Workspace Provider ----
    if (typeof ctx.registerSourceWorkspaceProvider === 'function') {
      ctx.registerSourceWorkspaceProvider({
        listWorkspaces: function () {
          return [
            {
              id: WORKSPACE_ID,
              label: 'YouTube Music',
              shortLabel: 'YouTube',
              badge: hasCookie() ? '已登录' : 'InnerTube',
              accentColor: ACCENT_COLOR,
              icon: 'music',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          if (force || !feedCache.tracks.length || Date.now() - feedCache.at > 5 * 60 * 1000) {
            var ch = await fetchYtmPlaylist('FEmusic_charts').catch(function () { return { tracks: [] }; });
            var tracks = (ch && ch.tracks && ch.tracks.length) ? ch.tracks.slice(0, 24) : (await searchYtmSongs('Top Hits 2026', 16).catch(function () { return { songs: [] }; })).songs;
            if (tracks.length) feedCache = { at: Date.now(), tracks: tracks };
          }
          var shelves = [];
          if (savedPlaylists.length) {
            shelves.push({ id: 'yt_saved_pls', title: '已导入的 YouTube 歌单', subtitle: savedPlaylists.length + ' 个', layout: 'row', items: mapSavedItems() });
          }
          shelves.push({ id: 'yt_featured', title: 'YouTube Music 精选', subtitle: '需网络可达 · M4A/AAC 直出', layout: 'grid', items: mapFeaturedItems() });
          return {
            title: 'YouTube Music',
            subtitle: hasCookie() ? '已配置登录态 · InnerTube + 自定义节点回退' : '免登录直连 InnerTube · 支持 Piped / Invidious 回退',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: feedCache.tracks,
            tracksTitle: 'YouTube Music 热门单曲',
            loginAction: hasCookie() ? undefined : { label: '网页登录 YouTube Music', action: 'wsLogin' },
            refreshAction: { label: '刷新 YouTube', action: 'wsRefresh' }
          };
        },

        async getLibrary() {
          var saved = mapSavedItems();
          var sections = [];
          if (saved.length) sections.push({ id: 'yt_lib_saved', title: '已保存播放列表', subtitle: saved.length + ' 个', items: saved });
          sections.push({ id: 'yt_lib_featured', title: '精选歌单', subtitle: '全球 / 华语 / 日音', items: mapFeaturedItems() });
          return {
            loggedIn: hasCookie(),
            nickname: hasCookie() ? 'YouTube 已登录' : 'YouTube Music（免登录）',
            avatar: '',
            subtitle: '已保存 ' + savedPlaylists.length + ' 个播放列表 · 支持自定义 Piped/Invidious 节点',
            badge: hasCookie() ? '已登录' : 'InnerTube',
            accentColor: ACCENT_COLOR,
            favorites: [],
            playlists: saved,
            sections: sections,
            loginActions: hasCookie()
              ? [{ id: 'yt_cfg', label: '节点与导入', action: 'wsOpenSettings', variant: 'primary' }, { id: 'yt_out', label: '退出登录', action: 'wsLogout', variant: 'secondary' }]
              : [{ id: 'yt_web', label: '网页登录', action: 'wsLogin', variant: 'primary' }, { id: 'yt_cfg', label: '配置回退节点', action: 'wsOpenSettings', variant: 'secondary' }],
            refreshAction: { label: '刷新曲库', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') target = target.browseId || target.playlistId || target.id || target.url || '';
          var s = String(target || '').trim();
          if (!s) return [];
          if (s === 'charts') return (await fetchYtmPlaylist('FEmusic_charts')).tracks;
          var listM = /[?&]list=([A-Za-z0-9_-]{10,80})/i.exec(s);
          if (listM) return (await fetchYtmPlaylist(listM[1])).tracks;
          var vidM = /(?:watch\?[^\s]*v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(s);
          if (vidM) return [await fetchSingleVideo(vidM[1])];
          if (/^[A-Za-z0-9_-]{11}$/.test(s)) return [await fetchSingleVideo(s)];
          return (await fetchYtmPlaylist(s)).tracks;
        },

        async getHotSearch() {
          return HOT_WORDS.map(function (w, i) {
            return { keyword: w, title: w, score: (20 - i) * 1000, desc: 'YouTube Music', badge: i < 3 ? '热' : '' };
          });
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          if (typeof query === 'object' && query !== null) {
            return searchYtmScoped(query.query || query.keyword, query.scope || query.type, query.page, query.pageSize);
          }
          return searchYtmScoped(query, scope || 'song', page || 1, pageSize || 15);
        },

        async getProfile() {
          return {
            loggedIn: hasCookie(),
            nickname: hasCookie() ? 'YouTube Music 用户' : 'YouTube Music（免登录）',
            avatar: '',
            subtitle: 'InnerTube M4A/AAC 直连' + (auth.pipedBaseUrl ? ' · 已配 Piped' : '') + (auth.invidiousBaseUrl ? ' · 已配 Invidious' : ''),
            badge: hasCookie() ? '已登录' : '免登录',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: '已存列表', value: String(savedPlaylists.length) },
              { label: '回退节点', value: (auth.bridgeUrl || auth.pipedBaseUrl || auth.invidiousBaseUrl) ? '已配置' : '直连' }
            ],
            primaryAction: hasCookie() ? { label: '管理节点与导入', action: 'wsOpenSettings' } : { label: '网页登录 YouTube', action: 'wsLogin' },
            secondaryAction: { label: '刷新榜单', action: 'wsRefresh' },
            playlists: mapSavedItems().slice(0, 12)
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playBrowse' && p.browseId) {
            ctx.ui.toast('正在载入 YouTube 列表…', 1500);
            var pl = await fetchYtmPlaylist(p.browseId);
            if (pl.tracks.length) { await ctx.player.playTracks(pl.tracks, 0); ctx.ui.haptic('light'); }
            else ctx.ui.toast('未能加载该列表，请检查代理连通性');
            return;
          }
          if (action === 'wsLogin') { await startWebLogin(); return; }
          if (action === 'wsOpenSettings') { activeTab = 'settings'; openSelfPanel(); ctx.ui.refreshPanel(); return; }
          if (action === 'wsLogout') { auth.cookie = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已清除 YouTube Cookie'); ctx.ui.refreshPanel(); return; }
          if (action === 'wsRefresh') { feedCache = { at: 0, tracks: [] }; ctx.ui.toast('YouTube 工作区已刷新'); ctx.ui.refreshPanel(); }
        }
      });
    }

    // ---- 4. Panel (Nodes + Cookie + Link Importer) ----
    ctx.registerPanel({
      title: 'YouTube Music 源',
      getBadge: function () {
        return { text: hasCookie() ? '已登录' : 'InnerTube', tone: 'accent' };
      },
      async render() {
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'ytTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'settings', label: '节点与账号' },
                  { id: 'import', label: '链接导入' }
                ]
              }
            ]
          }
        ];
        if (activeTab === 'settings') {
          sections.push({
            blocks: [
              {
                type: 'compact-header',
                title: hasCookie() ? 'YouTube Music 已登录' : 'YouTube Music 音源配置',
                subtitle: 'InnerTube 直出 M4A/AAC，可选配置 Piped / Invidious / 自定义桥接回退（需海外网络可达）',
                badge: hasCookie() ? '已登录' : '免登录可用',
                tone: 'rose',
                primaryAction: { label: webLoginBusy ? '打开中…' : (hasCookie() ? '重新登录' : '网页登录'), action: 'webLogin', disabled: webLoginBusy },
                secondaryAction: hasCookie() ? { label: '退出', action: 'logout' } : undefined
              },
              { type: 'toggle', id: 'ytTogSearch', label: '接入主搜索栏', sub: '开启后在全局搜索中并入 YouTube Music 结果（建议有代理时开启）', value: Boolean(prefs.enableHostSearch), action: 'toggleHostSearch' },
              { type: 'toggle', id: 'ytTogRes', label: '参与跨源音频解析', sub: '允许为 YouTube 曲目及跨源解灰桥解析 M4A 音轨', value: Boolean(prefs.enableHostResolver), action: 'toggleHostResolver' }
            ]
          });
          sections.push({
            title: '回退节点与凭证（可选）',
            blocks: [
              { type: 'text-input', id: 'ytBridgeIn', label: '自定义桥接服务地址（yt-bridge，可选）', value: auth.bridgeUrl || '', placeholder: '例如 ' + DEFAULT_BRIDGE, submitLabel: '保存', action: 'saveBridge', clearable: true },
              { type: 'text-input', id: 'ytPipedIn', label: 'Piped API 实例地址（可选回退）', value: auth.pipedBaseUrl || '', placeholder: '例如 https://pipedapi.example.com', submitLabel: '保存', action: 'savePiped', clearable: true },
              { type: 'text-input', id: 'ytInvIn', label: 'Invidious 实例地址（可选回退）', value: auth.invidiousBaseUrl || '', placeholder: '例如 https://invidious.example.com', submitLabel: '保存', action: 'saveInvidious', clearable: true },
              { type: 'text-input', id: 'ytCkIn', label: 'YouTube Cookie（可选，风控兜底）', value: auth.cookie || '', placeholder: 'SAPISID=...; ...', submitLabel: '保存', action: 'saveCookie', clearable: true },
              {
                type: 'button-row',
                buttons: [
                  { id: 'ytProbeBtn', label: '探测连通性', action: 'probeConn', variant: 'secondary' },
                  { id: 'ytClrCache', label: '清空缓存', action: 'clearCache', variant: 'secondary' }
                ]
              }
            ]
          });
          if (probeStatus) sections.push({ blocks: [{ type: 'notice', tone: 'info', text: probeStatus }] });
          return { displayMode: 'page', sections: sections };
        }
        sections.push({
          title: '导入 YouTube 歌单或视频',
          blocks: [
            {
              type: 'text-input',
              id: 'ytLinkIn',
              label: 'YouTube / YTM 播放列表或单曲链接',
              value: linkInput,
              placeholder: 'https://music.youtube.com/playlist?list=... 或 https://youtu.be/...',
              submitLabel: '读取',
              action: 'importLink',
              clearable: true
            }
          ]
        });
        if (importedTracks.length) {
          sections.push({
            title: importedTitle || '已读取列表',
            blocks: [
              {
                type: 'button-row',
                buttons: [
                  { id: 'ytPlayImp', label: '播放全部 (' + importedTracks.length + ')', action: 'playImported', variant: 'primary' },
                  { id: 'ytSaveImp', label: '存本地歌单', action: 'saveImported', variant: 'secondary' }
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
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') { activeTab = String(p.value || 'settings'); ctx.ui.refreshPanel(); return; }
        if (action === 'webLogin') { await startWebLogin(); return; }
        if (action === 'logout') { auth.cookie = ''; streamCache = {}; await saveAuth(); ctx.ui.toast('已清除 Cookie'); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostSearch') { prefs.enableHostSearch = !prefs.enableHostSearch; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleHostResolver') { prefs.enableHostResolver = !prefs.enableHostResolver; await savePrefs(); ctx.ui.refreshPanel(); return; }
        if (action === 'saveBridge') { auth.bridgeUrl = String(p.value || '').trim(); streamCache = {}; await saveAuth(); ctx.ui.toast('已保存自定义桥接地址'); ctx.ui.refreshPanel(); return; }
        if (action === 'savePiped') { auth.pipedBaseUrl = String(p.value || '').trim(); streamCache = {}; await saveAuth(); ctx.ui.toast('已保存 Piped 地址'); ctx.ui.refreshPanel(); return; }
        if (action === 'saveInvidious') { auth.invidiousBaseUrl = String(p.value || '').trim(); streamCache = {}; await saveAuth(); ctx.ui.toast('已保存 Invidious 地址'); ctx.ui.refreshPanel(); return; }
        if (action === 'saveCookie') { auth.cookie = String(p.value || '').trim(); streamCache = {}; await saveAuth(); ctx.ui.toast('已保存 Cookie'); ctx.ui.refreshPanel(); return; }
        if (action === 'clearCache') { streamCache = {}; feedCache = { at: 0, tracks: [] }; ctx.ui.toast('已清空缓存'); ctx.ui.refreshPanel(); return; }
        if (action === 'probeConn') {
          var t0 = Date.now();
          var r = await searchYtmSongs('music', 1).catch(function () { return { songs: [] }; });
          probeStatus = r.songs.length ? ('InnerTube 连通正常（' + (Date.now() - t0) + 'ms）') : 'InnerTube 不可达，请检查代理或配置 Piped/Invidious 节点';
          ctx.ui.toast(probeStatus); ctx.ui.refreshPanel(); return;
        }
        if (action === 'importLink') {
          linkInput = String(p.value || '').trim();
          var listM = /[?&]list=([A-Za-z0-9_-]{10,80})/i.exec(linkInput);
          var vidM = /(?:watch\?[^\s]*v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(linkInput);
          if (listM) {
            var pl = await fetchYtmPlaylist(listM[1]);
            importedTitle = pl.title; importedTracks = pl.tracks;
            if (pl.tracks.length) {
              savedPlaylists = savedPlaylists.filter(function (x) { return x.id !== pl.id; });
              savedPlaylists.unshift({ id: pl.id, title: pl.title, coverUrl: pl.coverUrl, trackCount: pl.tracks.length });
              savedPlaylists = savedPlaylists.slice(0, 20);
              await saveSavedPlaylists();
            }
          } else if (vidM) {
            var tr = await fetchSingleVideo(vidM[1]);
            importedTitle = tr.title; importedTracks = [tr];
          } else {
            importedTracks = [];
          }
          ctx.ui.toast(importedTracks.length ? '读取成功，共 ' + importedTracks.length + ' 首' : '未识别到有效 YouTube 链接');
          ctx.ui.refreshPanel(); return;
        }
        if (action === 'playImported' && importedTracks.length) { await ctx.player.playTracks(importedTracks, 0); return; }
        if (action === 'playImportedAt' && typeof p.index === 'number') { await ctx.player.playTracks(importedTracks, p.index); return; }
        if (action === 'saveImported' && importedTracks.length && ctx.localPlaylists) {
          var created = await ctx.localPlaylists.create(importedTitle || 'YouTube 歌单', '来自 YouTube Music 源 v2');
          if (created && created.id) { await ctx.localPlaylists.addTracks(created.id, importedTracks); ctx.ui.toast('已存入本地歌单'); }
        }
      }
    });
  }
});
