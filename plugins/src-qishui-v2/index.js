// src-qishui-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Standalone Qishui Music modular workspace, Douyin Hot Chart, proven shortlink/HTML parser & Douyin WebAuth.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-qishui-v2';
    var WORKSPACE_ID = 'qishui';
    var ACCENT_COLOR = '#00D68F';
    var STORAGE_AUTH = 'qishui_v2.auth.v1';
    var STORAGE_PREFS = 'qishui_v2.prefs.v1';
    var STORAGE_PLAYLISTS = 'qishui_v2.imported.v1';

    var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
    var MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';

    var CHARTS = [
      { id: 'douyin_hot', label: '抖音热歌榜', sub: '短视频爆款 · 实时更新', color: 'linear-gradient(135deg, #00D68F, #0EA5E9)', coverUrl: '' },
      { id: 'douyin_rising', label: '汽水飙升风向', sub: '高热新声精选', color: 'linear-gradient(135deg, #10B981, #34D399)', coverUrl: '' }
    ];

    var FALLBACK_HOT_WORDS = ['抖音热歌', '周杰伦', '陶喆', '林俊杰', '王菲', '邓紫棋', 'DJ热曲', '伤感情歌', '粤语翻唱', '纯音乐'];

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

    function isDesktopEnv() {
      if (!ctx.env) return false;
      if (typeof ctx.env.isDesktop === 'boolean') return ctx.env.isDesktop;
      var p = String(ctx.env.platform || '').toLowerCase();
      return p === 'desktop' || p === 'windows' || p === 'macos' || p === 'linux' || p === 'win32' || p === 'darwin';
    }

    // ---- Persistent State ----
    var savedPrefs = await ctx.storage.get(STORAGE_PREFS, null);
    var prefs = {
      enableHostSearch: savedPrefs && typeof savedPrefs.enableHostSearch === 'boolean' ? savedPrefs.enableHostSearch : true,
      enableHostResolver: savedPrefs && typeof savedPrefs.enableHostResolver === 'boolean' ? savedPrefs.enableHostResolver : true
    };

    var savedAuth = await ctx.storage.get(STORAGE_AUTH, null);
    var auth = Object.assign({ cookie: '', nickname: '' }, savedAuth || {});

    var savedImported = await ctx.storage.get(STORAGE_PLAYLISTS, null);
    var importedPlaylists = Array.isArray(savedImported) ? savedImported : [];

    var hotChartCache = { at: 0, tracks: [] };
    var streamCache = {};

    var activeTab = 'importer';
    var webLoginBusy = false;
    var parsing = false;
    var linkInput = '';
    var activePlaylist = null;

    async function saveAuth() { await ctx.storage.set(STORAGE_AUTH, auth); }
    async function savePrefs() { await ctx.storage.set(STORAGE_PREFS, prefs); }
    async function saveImportedPlaylists() { await ctx.storage.set(STORAGE_PLAYLISTS, importedPlaylists); }

    function hasLogin() { return Boolean(String(auth.cookie || '').trim()); }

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

    function makeQishuiTrack(rawId, fields) {
      var cleanId = String(rawId || '').trim();
      return {
        id: 'qishui_' + cleanId,
        hash: '',
        title: cleanText(fields.title || '未知歌曲'),
        artist: cleanText(fields.artist || '汽水音乐人'),
        album: cleanText(fields.album || ''),
        coverUrl: normalizeHttps(fields.coverUrl || ''),
        duration: Math.max(0, Math.round(Number(fields.duration || 0))),
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'qishui',
        sourceTrackId: 'qishui:' + cleanId,
        sourceTag: '汽水',
        extra: Object.assign({ qishuiId: cleanId }, fields.extra || {})
      };
    }

    // ---- Proven Qishui Shortlink & HTML _ROUTER_DATA Parser ----
    function extractBalancedJson(html, marker) {
      var str = String(html || '');
      var idx = str.indexOf(marker);
      if (idx < 0) return null;
      var start = str.indexOf('{', idx);
      if (start < 0) return null;
      var depth = 0; var inStr = false; var esc = false;
      for (var i = start; i < str.length; i += 1) {
        var ch = str.charAt(i);
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try { return JSON.parse(str.slice(start, i + 1)); } catch (e) { return null; }
          }
        }
      }
      return null;
    }

    function pickQishuiCoverUrl(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return normalizeHttps(obj);
      var urls = Array.isArray(obj.urls) ? obj.urls : (Array.isArray(obj.url_list) ? obj.url_list : []);
      var uri = String(obj.uri || '').trim();
      if (urls.length) {
        var prefix = String(urls[0] || '').trim();
        if (prefix && uri && prefix.indexOf(uri) === -1) {
          return normalizeHttps(prefix + uri + '~c5_720x720.jpeg');
        }
        return normalizeHttps(prefix);
      }
      return '';
    }

    function pickNonEmptyList(candidates) {
      for (var i = 0; i < candidates.length; i += 1) {
        if (Array.isArray(candidates[i]) && candidates[i].length > 0) return candidates[i];
      }
      return [];
    }

    function findQishuiPageData(rd) {
      var loader = (rd && rd.loaderData) || {};
      if (loader.playlist_page) return loader.playlist_page;
      if (loader.playlist) return loader.playlist;
      var keys = Object.keys(loader);
      for (var i = 0; i < keys.length; i += 1) {
        var v = loader[keys[i]];
        if (v && typeof v === 'object' && (v.playlistInfo || v.playlist_info || v.medias || v.trackList || v.track_list || v.audioWithLyricsOptionList)) {
          return v;
        }
      }
      return {};
    }

    function parseQishuiPlaylistRouterData(rd, fallbackId) {
      var page = findQishuiPageData(rd);
      var info = page.playlistInfo || page.playlist_info || page.playlist || {};
      var list = pickNonEmptyList([
        page.medias,
        page.audioWithLyricsOptionList,
        page.trackList,
        page.track_list,
        info.tracks,
        info.trackList,
        info.medias
      ]);
      var tracks = [];
      for (var i = 0; i < list.length; i += 1) {
        var raw = list[i];
        if (!raw) continue;
        var t = raw.track || (raw.entity && raw.entity.track) || raw;
        var title = String(t.name || t.title || raw.name || raw.title || '').trim();
        if (!title) continue;
        var arts = Array.isArray(t.artists)
          ? t.artists.map(function (a) { return a && (a.name || a.title); }).filter(Boolean).join(' / ')
          : String(t.artist || '');
        var cUrl = pickQishuiCoverUrl((t.album && t.album.url_cover) || t.url_cover || t.cover || raw.coverUrl);
        var rawDur = Number(t.duration || t.duration_ms || 0);
        var durSec = rawDur > 10000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
        tracks.push(makeQishuiTrack(String(t.id || t.track_id || (fallbackId + '_' + i)), {
          title: title,
          artist: arts || '汽水音乐人',
          album: (t.album && (t.album.name || t.album.title)) || t.albumName || '',
          coverUrl: cUrl,
          duration: durSec
        }));
      }
      var plCover = pickQishuiCoverUrl(info.url_cover || info.cover) || (tracks[0] && tracks[0].coverUrl) || '';
      return {
        id: String(info.id || fallbackId || ('qs_' + Date.now())),
        title: cleanText(info.title || info.name || info.public_title || '汽水分享歌单'),
        coverUrl: plCover,
        tracks: tracks
      };
    }

    async function fetchQishuiShare(rawInput) {
      var text = String(rawInput || '').trim();
      var hdrs = {
        'User-Agent': MOBILE_UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      };
      if (auth.cookie) hdrs.Cookie = auth.cookie;

      var searchBlob = text;
      var directRouterData = null;

      var shortM = /https?:\/\/(?:qishui\.douyin\.com|luna\.douyin\.com|v\.douyin\.com)\/[^\s"'<>，。！？）】》]+/i.exec(text);
      if (shortM && !/(?:playlist_id|track_id)=\d+/i.test(shortM[0])) {
        var hop = await ctx.http.request({ url: shortM[0], method: 'GET', headers: hdrs, timeoutMs: 10000 });
        var hopLoc = (hop && hop.headers && (hop.headers.location || hop.headers.Location)) || '';
        var hopUrl = (hop && (hop.url || hop.finalUrl)) || '';
        var hopBody = String((hop && hop.body) || '');
        searchBlob = [text, hopUrl, hopLoc, hopBody.slice(0, 80000)].join('\n');
        var hopRd = extractBalancedJson(hopBody, '_ROUTER_DATA');
        if (hopRd && hopRd.loaderData) {
          directRouterData = hopRd;
          var hopPage = findQishuiPageData(hopRd);
          var hopInfo = hopPage.playlistInfo || hopPage.playlist_info || hopPage.playlist || {};
          if (hopInfo && hopInfo.id) searchBlob += '\nplaylist_id=' + hopInfo.id;
        }
      }

      if (directRouterData) {
        var directParsed = parseQishuiPlaylistRouterData(directRouterData, 'qishui');
        if (directParsed.tracks.length) return directParsed;
      }

      var plM = /playlist_id=(\d+)/i.exec(searchBlob) || /\/playlist\/(\d+)/i.exec(searchBlob) || /^(\d{10,})$/.exec(text);
      if (plM && plM[1]) {
        var h5 = await ctx.http.request({
          url: 'https://music.douyin.com/qishui/share/playlist?playlist_id=' + encodeURIComponent(plM[1]),
          method: 'GET',
          headers: hdrs,
          timeoutMs: 10000
        });
        if (!h5 || (h5.status && (h5.status < 200 || h5.status >= 400))) {
          throw new Error('汽水歌单页请求异常（HTTP ' + ((h5 && h5.status) || 0) + '）');
        }
        var rd = extractBalancedJson(h5.body, '_ROUTER_DATA');
        if (!rd) throw new Error('未能从汽水分享页提取 _ROUTER_DATA');
        var parsedPl = parseQishuiPlaylistRouterData(rd, plM[1]);
        if (!parsedPl.tracks.length) throw new Error('歌单曲目为空（请确认歌单已公开）');
        return parsedPl;
      }

      var trM = /track_id=(\d+)/i.exec(searchBlob) || /\/track\/(\d+)/i.exec(searchBlob);
      if (trM && trM[1]) {
        var seo = await ctx.http.request({
          url: 'https://beta-luna.douyin.com/luna/h5/seo_track?track_id=' + encodeURIComponent(trM[1]),
          method: 'GET',
          headers: hdrs,
          timeoutMs: 9000
        }).catch(function () { return null; });
        var sj = null;
        try { sj = seo && seo.body ? JSON.parse(seo.body) : null; } catch (e) { sj = null; }
        var tr = sj && (sj.track || (sj.seo_track && sj.seo_track.track));
        if (!tr) {
          var th5 = await ctx.http.request({
            url: 'https://music.douyin.com/qishui/share/track?track_id=' + encodeURIComponent(trM[1]),
            method: 'GET', headers: hdrs, timeoutMs: 9000
          }).catch(function () { return null; });
          var trd = extractBalancedJson(th5 && th5.body, '_ROUTER_DATA');
          var tPage = (trd && trd.loaderData && trd.loaderData.track_page) || {};
          tr = tPage.track || (tPage.audioWithLyricsOption && tPage.audioWithLyricsOption.track) || null;
        }
        if (tr && (tr.name || tr.title)) {
          var a2 = Array.isArray(tr.artists) ? tr.artists.map(function (a) { return a && (a.name || a.title); }).filter(Boolean).join(' / ') : '';
          var c2 = pickQishuiCoverUrl((tr.album && tr.album.url_cover) || tr.url_cover || tr.cover);
          var rawDur2 = Number(tr.duration || tr.duration_ms || 0);
          var dur2 = rawDur2 > 10000 ? Math.round(rawDur2 / 1000) : Math.round(rawDur2);
          return {
            id: 'track_' + trM[1],
            title: cleanText(tr.name || tr.title || '汽水单曲'),
            coverUrl: c2,
            tracks: [makeQishuiTrack(trM[1], {
              title: tr.name || tr.title,
              artist: a2 || '汽水音乐人',
              album: (tr.album && (tr.album.name || tr.album.title)) || '',
              coverUrl: c2,
              duration: dur2
            })]
          };
        }
        throw new Error('未能提取该汽水单曲信息');
      }

      throw new Error('短链未能解析出 playlist_id 或 track_id');
    }

    async function persistImportedPlaylist(pl) {
      if (!pl || !pl.tracks || !pl.tracks.length) return;
      importedPlaylists = importedPlaylists.filter(function (x) { return x.id !== pl.id; });
      importedPlaylists.unshift({
        id: pl.id,
        title: pl.title,
        coverUrl: pl.coverUrl || '',
        trackCount: pl.tracks.length,
        importedAt: Date.now(),
        tracks: pl.tracks.slice(0, 200)
      });
      importedPlaylists = importedPlaylists.slice(0, 25);
      await saveImportedPlaylists();
    }

    // ---- Douyin Hot Chart (Public Music Chart Feed) ----
    async function fetchDouyinHotChart(topId) {
      var tid = Number(topId || 60);
      try {
        var res = await ctx.http.request({
          method: 'POST',
          url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
          headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', 'User-Agent': DESKTOP_UA },
          body: JSON.stringify({
            detail: { module: 'musicToplist.ToplistInfoServer', method: 'GetDetail', param: { topId: tid, offset: 0, num: 40, period: '' } }
          }),
          timeoutMs: 8500
        });
        var j = res && res.body ? JSON.parse(res.body) : null;
        var data = j && j.detail && j.detail.data;
        var meta = data && data.data;
        var list = (data && Array.isArray(data.songInfoList) && data.songInfoList) || [];
        var tracks = list.map(function (s) {
          var mid = String((s && (s.mid || s.songmid)) || '').trim();
          var albumMid = String((s && s.album && (s.album.mid || s.album.pmid)) || '');
          var singers = Array.isArray(s && s.singer) ? s.singer.map(function (a) { return a && a.name; }).filter(Boolean).join(' / ') : '';
          return makeQishuiTrack('dy_' + (mid || s.id), {
            title: s.title || s.name,
            artist: singers || '热门歌手',
            album: (s.album && s.album.name) || '抖音热歌榜',
            coverUrl: albumMid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + albumMid + '.jpg' : '',
            duration: Number(s.interval || 0)
          });
        }).filter(function (t) { return Boolean(t.title); });
        if (meta && (meta.frontPicUrl || meta.mbFrontLogoUrl)) {
          CHARTS[tid === 60 ? 0 : 1].coverUrl = normalizeHttps(meta.frontPicUrl || meta.mbFrontLogoUrl);
        } else if (tracks[0] && tracks[0].coverUrl) {
          CHARTS[tid === 60 ? 0 : 1].coverUrl = tracks[0].coverUrl;
        }
        return tracks;
      } catch (e) {
        return [];
      }
    }

    // ---- Search (Imported Library + Hot Catalog + Direct Qishui Share URL) ----
    async function searchQishui(query, pageSize) {
      var kw = String(query || '').trim();
      if (!kw) return { songs: [], total: 0 };
      if (/qishui\.douyin\.com|music\.douyin\.com\/qishui|luna\.douyin\.com|v\.douyin\.com/i.test(kw)) {
        try {
          var parsed = await fetchQishuiShare(kw);
          await persistImportedPlaylist(parsed);
          return { songs: parsed.tracks, total: parsed.tracks.length };
        } catch (e) {}
      }
      var lower = kw.toLowerCase();
      var localHits = [];
      var seen = {};
      for (var i = 0; i < importedPlaylists.length; i += 1) {
        var pl = importedPlaylists[i];
        var trs = Array.isArray(pl.tracks) ? pl.tracks : [];
        for (var j = 0; j < trs.length; j += 1) {
          var t = trs[j];
          var hay = (String(t.title || '') + ' ' + String(t.artist || '') + ' ' + String(t.album || '')).toLowerCase();
          if (hay.indexOf(lower) >= 0 && !seen[t.id]) {
            seen[t.id] = true;
            localHits.push(t);
          }
        }
      }
      // Also search Douyin hot chart tracks if loaded
      if (!hotChartCache.tracks.length) {
        hotChartCache = { at: Date.now(), tracks: await fetchDouyinHotChart(60) };
      }
      for (var h = 0; h < hotChartCache.tracks.length; h += 1) {
        var ht = hotChartCache.tracks[h];
        var hh = (String(ht.title || '') + ' ' + String(ht.artist || '')).toLowerCase();
        if (hh.indexOf(lower) >= 0 && !seen[ht.id]) {
          seen[ht.id] = true;
          localHits.push(ht);
        }
      }
      var limit = Math.max(1, Math.min(40, Number(pageSize || 20)));
      return { songs: localHits.slice(0, limit), total: localHits.length };
    }

    // ---- Douyin Mobile/Desktop Official WebView Login ----
    async function startDouyinWebLogin() {
      var openWeb = getWebLoginFn();
      if (!openWeb) { ctx.ui.toast('当前环境不支持内置网页登录，分享链接免登录亦可直接解析', 3200); return; }
      if (webLoginBusy) return;
      webLoginBusy = true;
      ctx.ui.refreshPanel();
      try {
        var desktop = isDesktopEnv();
        var res = await openWeb({
          url: 'https://sso.douyin.com/',
          title: '抖音 / 汽水音乐官方登录',
          cookieUrls: ['https://www.douyin.com', 'https://sso.douyin.com', 'https://music.douyin.com', 'https://m.douyin.com', 'https://www.qishui.com', 'https://api.qishui.com'],
          requiredCookieGroups: [['sessionid'], ['sessionid_ss'], ['sid_tt']],
          userAgent: desktop ? DESKTOP_UA : MOBILE_UA,
          clearExistingCookies: true
        });
        if (!res || !res.ok) {
          if (res && !res.cancelled && res.error) ctx.ui.toast(res.error, 3400);
          return;
        }
        var rawCk = String(res.cookie || '').trim();
        if (!rawCk && res.cookies) {
          var ps = [];
          var ks = Object.keys(res.cookies);
          for (var i = 0; i < ks.length; i += 1) ps.push(ks[i] + '=' + res.cookies[ks[i]]);
          rawCk = ps.join('; ');
        }
        if (!rawCk) { ctx.ui.toast('未采集到有效会话 Cookie', 3000); return; }
        auth.cookie = rawCk;
        auth.nickname = '汽水已登录';
        await saveAuth();
        ctx.ui.haptic('success');
        ctx.ui.toast('抖音 / 汽水音乐登录成功');
      } catch (e) {
        ctx.ui.toast('网页登录失败：' + ((e && e.message) || '请重试'), 3200);
      } finally {
        webLoginBusy = false;
        ctx.ui.refreshPanel();
      }
    }

    function mapImportedShelfItems() {
      return importedPlaylists.map(function (pl) {
        return {
          id: pl.id,
          playlistId: pl.id,
          title: pl.title,
          subtitle: (pl.trackCount || (pl.tracks ? pl.tracks.length : 0)) + ' 首 · 汽水导入',
          coverUrl: pl.coverUrl || undefined,
          trackCount: pl.trackCount || (pl.tracks ? pl.tracks.length : 0),
          isOwner: true,
          badge: '汽水歌单',
          placeholderColor: ACCENT_COLOR,
          action: 'playImportedPlaylist',
          payload: { playlistId: pl.id, name: pl.title }
        };
      });
    }

    function mapChartShelfItems() {
      return CHARTS.map(function (c) {
        return {
          id: c.id,
          playlistId: c.id,
          title: c.label,
          subtitle: c.sub,
          coverUrl: c.coverUrl || undefined,
          badge: '抖音热榜',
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
        label: '汽水音乐',
        badge: '汽水',
        async search(q, page, pageSize) {
          if (!prefs.enableHostSearch) return { songs: [], total: 0 };
          return searchQishui(q, pageSize || 20);
        }
      });
    }

    // ---- 2. Audio Resolver (Bridges Qishui tracks cleanly to installed source plugins!) ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: '汽水音乐源',
      async searchCandidates() {
        return [];
      },
      async resolveCandidate() {
        return null;
      },
      async resolveFallback(song, quality) {
        if (!song) return null;
        var isOwn = song.sourcePluginId === PLUGIN_ID || song.sourcePlatform === 'qishui';
        if (!isOwn) return null;
        var cacheKey = String(song.id || (song.title + '|' + song.artist)) + '@' + String(quality || '320');
        var cached = streamCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;

        // Primary: cleanly delegate Qishui track metadata to user's installed playable audio sources
        if (ctx.audio && typeof ctx.audio.resolveFromInstalledSources === 'function') {
          try {
            var bridged = await ctx.audio.resolveFromInstalledSources(song, quality || '320');
            if (bridged && bridged.url && /^https?:\/\//i.test(bridged.url)) {
              var out = Object.assign({}, bridged, {
                sourceTag: bridged.sourceTag || '汽水 · 跨源桥接'
              });
              streamCache[cacheKey] = { data: out, expiresAt: Date.now() + 18 * 60 * 1000 };
              return out;
            }
          } catch (e) {}
        }
        return null;
      }
    });

    // ---- 3. Full melune-ext/v2 Source Workspace Provider ----
    if (typeof ctx.registerSourceWorkspaceProvider === 'function') {
      ctx.registerSourceWorkspaceProvider({
        listWorkspaces: function () {
          return [
            {
              id: WORKSPACE_ID,
              label: '汽水音乐',
              shortLabel: '汽水',
              badge: hasLogin() ? '已登录' : (importedPlaylists.length ? importedPlaylists.length + ' 歌单' : '短链直解'),
              accentColor: ACCENT_COLOR,
              icon: 'sparkles',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          if (force || !hotChartCache.tracks.length || Date.now() - hotChartCache.at > 5 * 60 * 1000) {
            var dy = await fetchDouyinHotChart(60);
            if (dy.length) hotChartCache = { at: Date.now(), tracks: dy };
          }
          var shelves = [];
          if (importedPlaylists.length) {
            shelves.push({
              id: 'qishui_imported_shelf',
              title: '已导入的汽水歌单',
              subtitle: '共 ' + importedPlaylists.length + ' 个分享歌单',
              layout: 'row',
              items: mapImportedShelfItems().slice(0, 12)
            });
          }
          shelves.push({
            id: 'qishui_hot_charts',
            title: '抖音热门音乐榜',
            subtitle: '爆款金曲 · 搭配任意音源插件跨源出声',
            layout: 'grid',
            items: mapChartShelfItems()
          });
          return {
            title: '汽水音乐',
            subtitle: hasLogin()
              ? '抖音会话已连接 · 支持短链直解与热歌榜'
              : '免登录直解汽水短链歌单 · 登录抖音增强解析稳定性',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: hotChartCache.tracks.slice(0, 24),
            tracksTitle: '抖音热歌榜 · 实时风向',
            loginAction: hasLogin() ? undefined : { label: '抖音 / 汽水网页登录', action: 'wsLogin' },
            refreshAction: { label: '刷新汽水榜单', action: 'wsRefresh' }
          };
        },

        async getLibrary() {
          var impItems = mapImportedShelfItems();
          var sections = [];
          if (impItems.length) {
            sections.push({ id: 'qishui_lib_imported', title: '我的汽水导入歌单', subtitle: impItems.length + ' 个', items: impItems });
          }
          sections.push({ id: 'qishui_lib_charts', title: '抖音热歌榜单', subtitle: '实时热曲', items: mapChartShelfItems() });
          return {
            loggedIn: hasLogin(),
            nickname: hasLogin() ? (auth.nickname || '汽水已登录') : '汽水音乐（免登录直解）',
            avatar: '',
            subtitle: '已导入 ' + importedPlaylists.length + ' 个汽水分享歌单',
            badge: hasLogin() ? '已登录' : '免登录可用',
            accentColor: ACCENT_COLOR,
            favorites: [],
            playlists: impItems,
            sections: sections,
            loginActions: hasLogin()
              ? [{ id: 'qs_imp', label: '导入汽水短链', action: 'wsOpenImporter', variant: 'primary' }, { id: 'qs_logout', label: '退出登录', action: 'wsLogout', variant: 'secondary' }]
              : [{ id: 'qs_web', label: '抖音网页登录', action: 'wsLogin', variant: 'primary' }, { id: 'qs_imp', label: '免登导入短链', action: 'wsOpenImporter', variant: 'secondary' }],
            refreshAction: { label: '刷新汽水曲库', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') {
            target = target.url || target.playlistId || target.id || target.chartId || '';
          }
          var s = String(target || '').trim();
          if (!s) return [];
          if (s === 'douyin_hot') return fetchDouyinHotChart(60);
          if (s === 'douyin_rising') return fetchDouyinHotChart(62);
          // Check already-imported playlists first
          for (var i = 0; i < importedPlaylists.length; i += 1) {
            if (importedPlaylists[i].id === s && Array.isArray(importedPlaylists[i].tracks) && importedPlaylists[i].tracks.length) {
              return importedPlaylists[i].tracks;
            }
          }
          // Parse live Qishui shortlink / playlist URL / playlist_id
          var parsed = await fetchQishuiShare(s);
          if (parsed && parsed.tracks && parsed.tracks.length) {
            await persistImportedPlaylist(parsed);
            return parsed.tracks;
          }
          return [];
        },

        async getHotSearch() {
          return FALLBACK_HOT_WORDS.map(function (w, i) {
            return { keyword: w, title: w, score: (20 - i) * 1000, desc: '抖音热门', badge: i < 3 ? '热' : '' };
          });
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          var q = typeof query === 'object' && query !== null ? (query.query || query.keyword) : query;
          var sc = typeof query === 'object' && query !== null ? (query.scope || query.type || 'song') : (scope || 'song');
          var pg = typeof query === 'object' && query !== null ? Number(query.page || 1) : Number(page || 1);
          var ps = typeof query === 'object' && query !== null ? Number(query.pageSize || 20) : Number(pageSize || 20);
          var kw = String(q || '').trim();
          var normSc = String(sc).toLowerCase().replace(/s$/, '');
          if (normSc === 'playlist') {
            var pls = mapImportedShelfItems().filter(function (p) {
              return !kw || p.title.toLowerCase().indexOf(kw.toLowerCase()) >= 0;
            });
            return { scope: 'playlist', query: kw, page: pg, pageSize: ps, total: pls.length, hasMore: false, songs: [], playlists: pls, artists: [], albums: [], items: pls };
          }
          var sr = await searchQishui(kw, ps);
          return { scope: 'song', query: kw, page: pg, pageSize: ps, total: sr.total, hasMore: false, songs: sr.songs, playlists: [], artists: [], albums: [], items: sr.songs };
        },

        async getProfile() {
          return {
            loggedIn: hasLogin(),
            nickname: hasLogin() ? (auth.nickname || '汽水音乐用户') : '汽水音乐（免登录）',
            avatar: '',
            subtitle: '已导入 ' + importedPlaylists.length + ' 个汽水分享歌单 · 支持短链直解与高清封面',
            badge: hasLogin() ? '已登录' : '免登录可用',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: '导入歌单', value: String(importedPlaylists.length) },
              { label: '短链解析', value: '已就绪' }
            ],
            primaryAction: { label: '导入汽水分享链接', action: 'wsOpenImporter' },
            secondaryAction: hasLogin() ? { label: '退出抖音登录', action: 'wsLogout' } : { label: '抖音网页登录', action: 'wsLogin' },
            playlists: mapImportedShelfItems().slice(0, 12)
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playChart') {
            var tracks = await fetchDouyinHotChart(p.chartId === 'douyin_rising' ? 62 : 60);
            if (tracks.length) { await ctx.player.playTracks(tracks, 0); ctx.ui.haptic('light'); }
            return;
          }
          if (action === 'playImportedPlaylist' && p.playlistId) {
            for (var i = 0; i < importedPlaylists.length; i += 1) {
              if (importedPlaylists[i].id === p.playlistId && importedPlaylists[i].tracks.length) {
                await ctx.player.playTracks(importedPlaylists[i].tracks, 0);
                return;
              }
            }
            return;
          }
          if (action === 'wsImportLink' && p.url) {
            var parsed = await fetchQishuiShare(p.url);
            await persistImportedPlaylist(parsed);
            ctx.ui.toast('已解析汽水歌单「' + parsed.title + '」(' + parsed.tracks.length + ' 首)');
            ctx.ui.refreshPanel();
            return;
          }
          if (action === 'wsLogin') { await startDouyinWebLogin(); return; }
          if (action === 'wsOpenImporter') { activeTab = 'importer'; openSelfPanel(); ctx.ui.refreshPanel(); return; }
          if (action === 'wsLogout') { auth = { cookie: '', nickname: '' }; await saveAuth(); ctx.ui.toast('已退出抖音/汽水登录'); ctx.ui.refreshPanel(); return; }
          if (action === 'wsRefresh') {
            hotChartCache = { at: 0, tracks: [] };
            await fetchDouyinHotChart(60);
            ctx.ui.toast('汽水音乐工作区已刷新'); ctx.ui.refreshPanel();
          }
        }
      });
    }

    // ---- 4. Panel (Link Importer + Douyin WebAuth) ----
    ctx.registerPanel({
      title: '汽水音乐源',
      getBadge: function () {
        if (importedPlaylists.length) return { text: importedPlaylists.length + ' 歌单', tone: 'accent' };
        return { text: hasLogin() ? '已登录' : '短链直解', tone: 'success' };
      },
      async render() {
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'qsTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'importer', label: '短链解析' },
                  { id: 'account', label: '抖音登录' }
                ]
              }
            ]
          }
        ];
        if (activeTab === 'importer') {
          sections.push({
            blocks: [
              {
                type: 'compact-header',
                title: '汽水音乐短链解析与导入',
                subtitle: '粘贴 qishui.douyin.com/s/... 短链或歌单链接，免登录提取完整曲目与 720p 封面',
                badge: importedPlaylists.length + ' 已存',
                tone: 'emerald'
              },
              {
                type: 'text-input',
                id: 'qsLinkInput',
                label: '汽水音乐分享链接 / 短链',
                value: linkInput,
                placeholder: 'https://qishui.douyin.com/s/... 或分享口令',
                submitLabel: parsing ? '解析中…' : '解析',
                action: 'parseLink',
                clearable: true
              }
            ]
          });
          if (activePlaylist && activePlaylist.tracks && activePlaylist.tracks.length) {
            sections.push({
              title: activePlaylist.title + ' (' + activePlaylist.tracks.length + ' 首)',
              blocks: [
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'qsPlayAll', label: '播放全部', action: 'playActiveAll', variant: 'primary' },
                    { id: 'qsSaveLoc', label: '存本地歌单', action: 'saveActiveLocal', variant: 'secondary' }
                  ]
                },
                {
                  type: 'track-list',
                  items: activePlaylist.tracks.slice(0, 50).map(function (s, idx) {
                    return { id: s.id + '_' + idx, title: s.title, artist: s.artist, album: s.album, coverUrl: s.coverUrl, action: 'playActiveAt', payload: { index: idx } };
                  })
                }
              ]
            });
          }
          if (importedPlaylists.length) {
            sections.push({
              title: '已保存的汽水歌单',
              blocks: [{ type: 'media-grid', columns: 2, items: mapImportedShelfItems().slice(0, 12) }]
            });
          }
          return { displayMode: 'page', sections: sections };
        }
        sections.push({
          blocks: [
            {
              type: 'compact-header',
              title: hasLogin() ? (auth.nickname || '抖音 / 汽水已登录') : '抖音 / 汽水官方网页登录',
              subtitle: hasLogin() ? '已保存会话 Cookie，增强汽水歌单解析稳定性' : '通过 sso.douyin.com 官方网页登录（短链解析免登录亦可直接使用）',
              badge: hasLogin() ? '已登录' : '免登录可用',
              tone: 'emerald',
              primaryAction: { label: webLoginBusy ? '打开中…' : (hasLogin() ? '重新登录' : '网页登录'), action: 'webLogin', disabled: webLoginBusy },
              secondaryAction: hasLogin() ? { label: '清除凭证', action: 'logout' } : undefined
            },
            {
              type: 'collapsible',
              id: 'qsManualFold',
              title: '手动粘贴抖音 / 汽水 Cookie',
              defaultOpen: false,
              blocks: [
                {
                  type: 'text-input',
                  id: 'qsCookieInput',
                  label: 'Cookie（含 sessionid / sid_tt）',
                  value: auth.cookie || '',
                  placeholder: 'sessionid=...; sid_tt=...',
                  submitLabel: '保存',
                  action: 'saveManualCookie',
                  clearable: true
                }
              ]
            }
          ]
        });
        return { displayMode: 'page', sections: sections };
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') { activeTab = String(p.value || 'importer'); ctx.ui.refreshPanel(); return; }
        if (action === 'parseLink') {
          linkInput = String(p.value || '').trim();
          if (!linkInput) return;
          parsing = true; ctx.ui.refreshPanel();
          try {
            var parsed = await fetchQishuiShare(linkInput);
            activePlaylist = parsed;
            await persistImportedPlaylist(parsed);
            ctx.ui.haptic('success');
            ctx.ui.toast('解析成功「' + parsed.title + '」，共 ' + parsed.tracks.length + ' 首');
          } catch (e) {
            ctx.ui.toast('解析失败：' + ((e && e.message) || '请确认分享链接有效'), 3500);
          } finally {
            parsing = false; ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'playImportedPlaylist' && p.playlistId) {
          for (var i = 0; i < importedPlaylists.length; i += 1) {
            if (importedPlaylists[i].id === p.playlistId) {
              activePlaylist = importedPlaylists[i];
              if (activePlaylist.tracks && activePlaylist.tracks.length) await ctx.player.playTracks(activePlaylist.tracks, 0);
              ctx.ui.refreshPanel();
              return;
            }
          }
          return;
        }
        if (action === 'playActiveAll' && activePlaylist && activePlaylist.tracks.length) { await ctx.player.playTracks(activePlaylist.tracks, 0); return; }
        if (action === 'playActiveAt' && activePlaylist && typeof p.index === 'number') { await ctx.player.playTracks(activePlaylist.tracks, p.index); return; }
        if (action === 'saveActiveLocal' && activePlaylist && activePlaylist.tracks.length && ctx.localPlaylists) {
          var created = await ctx.localPlaylists.create(activePlaylist.title || '汽水导入歌单', '来自汽水音乐源 v2');
          if (created && created.id) { await ctx.localPlaylists.addTracks(created.id, activePlaylist.tracks); ctx.ui.toast('已存入本地歌单'); }
          return;
        }
        if (action === 'webLogin') { await startDouyinWebLogin(); return; }
        if (action === 'logout') { auth = { cookie: '', nickname: '' }; await saveAuth(); ctx.ui.toast('已清除凭证'); ctx.ui.refreshPanel(); return; }
        if (action === 'saveManualCookie') {
          auth.cookie = String(p.value || '').trim(); auth.nickname = auth.cookie ? '汽水已登录' : '';
          await saveAuth(); ctx.ui.toast('已保存 Cookie'); ctx.ui.refreshPanel();
        }
      }
    });
  }
});
