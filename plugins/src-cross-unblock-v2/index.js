// src-cross-unblock-v2 v2.0.0 (melune-ext/v1 + schemaVersion 2, strict ES2019, QuickJS safe)
// Lightweight cross-source unblock bridge orchestrating installed modular audio-source plugins cleanly.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'src-cross-unblock-v2';
    var ACCENT_COLOR = '#6366F1';
    var STORAGE_CFG = 'cross_bridge_v2.cfg.v1';
    var STORAGE_PIN = 'cross_bridge_v2.pin.v1';
    var STORAGE_STATS = 'cross_bridge_v2.stats.v1';
    var PIN_TTL_MS = 15 * 60 * 1000;

    var DEFAULT_PRIORITY = [
      'src-netease-v2',
      'src-qq-v2',
      'src-kuwo-migu-v2',
      'src-bilibili-v2',
      'src-youtube-v2'
    ];

    var SOURCE_LABELS = {
      'src-netease-v2': '网易云音乐源',
      'src-qq-v2': 'QQ 音乐源',
      'src-kuwo-migu-v2': '酷我 & 咪咕音源',
      'src-bilibili-v2': 'B 站音频源',
      'src-youtube-v2': 'YouTube Music 源',
      'src-qishui-v2': '汽水音乐源'
    };

    var savedCfg = await ctx.storage.get(STORAGE_CFG, null);
    var config = {
      enabled: savedCfg && typeof savedCfg.enabled === 'boolean' ? savedCfg.enabled : true,
      strictAntiTrial: savedCfg && typeof savedCfg.strictAntiTrial === 'boolean' ? savedCfg.strictAntiTrial : true,
      priorityOrder: Array.isArray(savedCfg && savedCfg.priorityOrder) && savedCfg.priorityOrder.length
        ? savedCfg.priorityOrder.slice()
        : DEFAULT_PRIORITY.slice(),
      disabledPeers: (savedCfg && savedCfg.disabledPeers && typeof savedCfg.disabledPeers === 'object')
        ? Object.assign({}, savedCfg.disabledPeers)
        : {}
    };

    var savedPins = await ctx.storage.get(STORAGE_PIN, null);
    var pinnedMap = savedPins && typeof savedPins === 'object' && !Array.isArray(savedPins) ? savedPins : {};

    var savedStats = await ctx.storage.get(STORAGE_STATS, null);
    var stats = Object.assign({ attempts: 0, hits: 0, rejectedTrials: 0, lastHitTag: '', lastHitTitle: '', history: [] }, savedStats || {});
    if (!Array.isArray(stats.history)) stats.history = [];

    var diagBusy = false;
    var diagMessage = '';
    var diagQuery = '七里香 周杰伦';
    var resolveCache = {};

    async function saveConfig() { await ctx.storage.set(STORAGE_CFG, config); }
    async function savePins() { await ctx.storage.set(STORAGE_PIN, pinnedMap); }
    async function saveStats() {
      if (stats.history.length > 15) stats.history = stats.history.slice(0, 15);
      await ctx.storage.set(STORAGE_STATS, stats);
    }

    function trackKey(song) {
      if (!song) return '';
      if (song.hash) return 'hash:' + String(song.hash).toLowerCase();
      if (song.id) return 'id:' + String(song.id);
      return 'meta:' + String(song.title || '').toLowerCase() + '|' + String(song.artist || '').toLowerCase();
    }

    function discoverInstalledPeers() {
      var list = [];
      if (ctx.audio && typeof ctx.audio.listOtherSourceIds === 'function') {
        try {
          var raw = ctx.audio.listOtherSourceIds();
          if (Array.isArray(raw)) {
            for (var i = 0; i < raw.length; i += 1) {
              var id = String(raw[i] || '').trim();
              if (id && id !== PLUGIN_ID && list.indexOf(id) === -1) list.push(id);
            }
          }
        } catch (e) {}
      }
      return list;
    }

    function getEffectivePriorityOrder() {
      var peers = discoverInstalledPeers();
      var ordered = [];
      for (var i = 0; i < config.priorityOrder.length; i += 1) {
        var id = config.priorityOrder[i];
        if (id && id !== PLUGIN_ID && ordered.indexOf(id) === -1) ordered.push(id);
      }
      for (var j = 0; j < peers.length; j += 1) {
        if (ordered.indexOf(peers[j]) === -1) ordered.push(peers[j]);
      }
      return ordered;
    }

    function isTrialOrInvalidResult(res, expectedDurationSec) {
      if (!res || !res.url || !/^https?:\/\//i.test(String(res.url))) return true;
      var u = String(res.url).trim();
      if (res.isTrial === true || res.freeTrialInfo) return true;
      if (String(res.sourceTag || '') === '试听片段') return true;
      if (config.strictAntiTrial) {
        if (/(?:^|\/)RS02/i.test(u)) return true;
        if (/(?:^|\/)0000[^/?#]*\.(?:mp3|m4a|flac|ogg)/i.test(u)) return true;
        if (/[?&](?:is_try|try|preview|freeTrial)=1/i.test(u)) return true;
        var exp = Number(expectedDurationSec || 0);
        var durMs = Number(res.durationMs || 0);
        if (exp > 75 && durMs > 0 && durMs <= 45000) return true;
      }
      return false;
    }

    function recordHistory(title, ok, tag, ms) {
      stats.history.unshift({
        ts: Date.now(),
        title: String(title || '未知歌曲'),
        ok: Boolean(ok),
        tag: String(tag || (ok ? '命中' : '未命中')),
        ms: Math.max(0, Number(ms || 0))
      });
      if (stats.history.length > 15) stats.history = stats.history.slice(0, 15);
    }

    async function resolveAcrossInstalled(song, quality) {
      if (!song || !config.enabled) return null;
      var t0 = Date.now();
      stats.attempts += 1;
      var expDur = Number(song.duration || 0);
      var q = quality || '320';
      var order = getEffectivePriorityOrder().filter(function (id) { return !config.disabledPeers[id]; });

      // Prefer per-plugin ordered dispatch if Flutter v3 host exposes resolveFromPlugin
      if (ctx.audio && typeof ctx.audio.resolveFromPlugin === 'function' && order.length) {
        var installedSet = discoverInstalledPeers();
        for (var i = 0; i < order.length; i += 1) {
          var pid = order[i];
          if (installedSet.length && installedSet.indexOf(pid) === -1) continue;
          if (song.sourcePluginId && song.sourcePluginId === pid) continue;
          try {
            var res = await ctx.audio.resolveFromPlugin(pid, song, q);
            if (!res) continue;
            if (isTrialOrInvalidResult(res, expDur)) {
              stats.rejectedTrials += 1;
              continue;
            }
            var tag = '跨源桥 · ' + (res.sourceTag || SOURCE_LABELS[pid] || pid);
            stats.hits += 1;
            stats.lastHitTag = tag;
            stats.lastHitTitle = String(song.title || '');
            recordHistory(song.title, true, tag, Date.now() - t0);
            void saveStats();
            return Object.assign({}, res, { sourceTag: tag });
          } catch (e) {}
        }
      }

      // Standard host bridge: ctx.audio.resolveFromInstalledSources(song, quality, opts?)
      if (ctx.audio && typeof ctx.audio.resolveFromInstalledSources === 'function') {
        try {
          var peerRes = await ctx.audio.resolveFromInstalledSources(song, q, { priorityOrder: order });
          if (peerRes) {
            if (isTrialOrInvalidResult(peerRes, expDur)) {
              stats.rejectedTrials += 1;
              recordHistory(song.title, false, '拦截试听片段', Date.now() - t0);
              void saveStats();
              return null;
            }
            var bridgedTag = '跨源桥 · ' + (peerRes.sourceTag || '已装音源');
            stats.hits += 1;
            stats.lastHitTag = bridgedTag;
            stats.lastHitTitle = String(song.title || '');
            recordHistory(song.title, true, bridgedTag, Date.now() - t0);
            void saveStats();
            return Object.assign({}, peerRes, { sourceTag: bridgedTag });
          }
        } catch (e) {}
      }

      recordHistory(song.title, false, '已装音源未命中', Date.now() - t0);
      void saveStats();
      return null;
    }

    // ---- Audio Resolver Registration ----
    ctx.registerAudioResolver({
      id: PLUGIN_ID,
      label: '跨源自动解灰桥',
      async getPinned(song) {
        var k = trackKey(song);
        return (k && pinnedMap[k]) || null;
      },
      async pin(song, candidate, resolvedUrl, headers) {
        var k = trackKey(song);
        if (!k || !resolvedUrl) return;
        pinnedMap[k] = {
          trackKey: k,
          title: (candidate && candidate.title) || song.title,
          artist: (candidate && candidate.artist) || song.artist,
          quality: (candidate && candidate.quality) || '320',
          sourceTag: (candidate && candidate.channelLabel) || '跨源锁源',
          url: resolvedUrl,
          headers: headers || (candidate && candidate.headers) || undefined,
          urlCachedAt: Date.now()
        };
        await savePins();
        ctx.ui.refreshPanel();
      },
      async unpin(song) {
        var k = trackKey(song);
        if (k && pinnedMap[k]) {
          delete pinnedMap[k];
          await savePins();
          ctx.ui.refreshPanel();
        }
      },
      async searchCandidates() {
        return [];
      },
      async resolveCandidate(cand) {
        if (cand && cand.url && /^https?:\/\//i.test(cand.url)) {
          return { url: cand.url, quality: cand.quality || '320', headers: cand.headers, sourceTag: cand.sourceTag || '跨源自动解灰桥' };
        }
        return null;
      },
      async resolveFallback(song, quality) {
        if (!song || !config.enabled) return null;
        var k = trackKey(song);
        var pinned = k ? pinnedMap[k] : null;
        if (pinned && pinned.url && Date.now() - Number(pinned.urlCachedAt || 0) <= PIN_TTL_MS) {
          return { url: pinned.url, quality: pinned.quality || '320', headers: pinned.headers, sourceTag: pinned.sourceTag || '跨源锁源' };
        }
        var cacheKey = k + '@' + String(quality || '320');
        var cached = resolveCache[cacheKey];
        if (cached && cached.expiresAt > Date.now()) return cached.data;
        var hit = await resolveAcrossInstalled(song, quality);
        if (hit) {
          resolveCache[cacheKey] = { data: hit, expiresAt: Date.now() + 12 * 60 * 1000 };
        }
        return hit;
      }
    });

    // ---- Priority & Diagnostics Panel ----
    ctx.registerPanel({
      title: '跨源自动解灰桥',
      getBadge: function () {
        var peers = discoverInstalledPeers();
        if (!config.enabled) return { text: '已暂停', tone: 'muted' };
        return { text: '联动 ' + peers.length + ' 音源', tone: peers.length > 0 ? 'success' : 'warning' };
      },
      async render() {
        var peers = discoverInstalledPeers();
        var order = getEffectivePriorityOrder();
        var hitRate = stats.attempts > 0 ? Math.round((stats.hits / stats.attempts) * 100) + '%' : '--';
        var pinCount = Object.keys(pinnedMap).length;

        var priorityItems = order.map(function (id, idx) {
          var installed = peers.indexOf(id) >= 0;
          var enabled = !config.disabledPeers[id];
          var row = {
            id: 'prio_' + id,
            title: (idx + 1) + '. ' + (SOURCE_LABELS[id] || id),
            subtitle: installed ? ('已安装 · ID: ' + id) : ('未安装 · 装后自动生效 (' + id + ')'),
            badge: !installed ? '未安装' : (enabled ? (idx === 0 ? '首选' : '已联调') : '已跳过'),
            badgeTone: !installed ? 'muted' : (enabled ? (idx === 0 ? 'accent' : 'success') : 'warning'),
            action: 'togglePeer',
            payload: { id: id },
            actionLabel: enabled ? '跳过' : '启用',
            variant: enabled ? 'secondary' : 'primary'
          };
          if (idx > 0) {
            row.secondaryAction = {
              label: idx === 1 ? '置顶' : '上移',
              action: idx === 1 ? 'moveTop' : 'moveUp',
              payload: { id: id }
            };
          }
          return row;
        });

        var diagBlocks = [
          {
            type: 'text-input',
            id: 'cbDiagIn',
            label: '一键跨源诊断测试曲目（歌名 歌手）',
            value: diagQuery,
            placeholder: '例如 七里香 周杰伦',
            submitLabel: diagBusy ? '测试中…' : '测桥接',
            action: 'runDiag',
            clearable: true
          }
        ];
        if (diagMessage) {
          diagBlocks.push({ type: 'notice', tone: diagMessage.indexOf('命中') >= 0 ? 'success' : 'warning', text: diagMessage });
        }
        if (stats.history.length) {
          diagBlocks.push({
            type: 'action-list',
            title: '最近跨源命中记录',
            items: stats.history.slice(0, 8).map(function (h, i) {
              return {
                id: 'hist_' + i,
                title: h.title,
                subtitle: h.tag + ' · ' + h.ms + 'ms',
                badge: h.ok ? '成功' : '未命中',
                badgeTone: h.ok ? 'success' : 'muted'
              };
            })
          });
        }

        return {
          displayMode: 'sheet',
          sections: [
            {
              blocks: [
                {
                  type: 'compact-header',
                  title: '跨源自动解灰桥',
                  subtitle: '零冗余爬虫 · 自动按优先级桥接已安装的模块化音源插件，拦截试听片段',
                  badge: peers.length + ' 源在线',
                  tone: 'indigo',
                  primaryAction: { label: '重置优先级', action: 'resetOrder' }
                },
                {
                  type: 'kv-grid',
                  columns: 3,
                  items: [
                    { label: '已发现音源', value: peers.length + ' 个', accent: peers.length > 0 },
                    { label: '命中率', value: hitRate + ' (' + stats.hits + '/' + stats.attempts + ')' },
                    { label: '拦截试听', value: stats.rejectedTrials + ' 次 · 锁 ' + pinCount + ' 首' }
                  ]
                },
                {
                  type: 'toggle',
                  id: 'cbTogEnabled',
                  label: '开启自动跨源解灰桥接',
                  sub: '灰歌、无版权或仅试听曲目自动按下方优先级顺延至其他已装音源',
                  value: Boolean(config.enabled),
                  action: 'toggleEnabled'
                },
                {
                  type: 'toggle',
                  id: 'cbTogTrial',
                  label: '严格拦截试听片段',
                  sub: '自动过滤 RS02、freeTrialInfo 及 45 秒内短试听流',
                  value: Boolean(config.strictAntiTrial),
                  action: 'toggleAntiTrial'
                }
              ]
            },
            {
              title: '跨源调度优先级（实时识别已安装插件）',
              blocks: [{ type: 'action-list', items: priorityItems }]
            },
            {
              title: '诊断与命中日志',
              blocks: diagBlocks.concat([
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'cbClrCache', label: '清空桥接缓存', action: 'clearCache', variant: 'secondary' },
                    { id: 'cbClrStats', label: '清空统计与锁源', action: 'clearStats', variant: 'secondary' }
                  ]
                }
              ])
            }
          ]
        };
      },
      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'toggleEnabled') { config.enabled = !config.enabled; await saveConfig(); ctx.ui.refreshPanel(); return; }
        if (action === 'toggleAntiTrial') { config.strictAntiTrial = !config.strictAntiTrial; await saveConfig(); ctx.ui.refreshPanel(); return; }
        if (action === 'togglePeer' && p.id) {
          config.disabledPeers[p.id] = !config.disabledPeers[p.id];
          resolveCache = {}; await saveConfig(); ctx.ui.refreshPanel(); return;
        }
        if (action === 'moveUp' && p.id) {
          var list = getEffectivePriorityOrder();
          var idx = list.indexOf(p.id);
          if (idx > 0) {
            var tmp = list[idx - 1]; list[idx - 1] = list[idx]; list[idx] = tmp;
            config.priorityOrder = list; resolveCache = {}; await saveConfig(); ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'moveTop' && p.id) {
          var l2 = getEffectivePriorityOrder();
          var i2 = l2.indexOf(p.id);
          if (i2 > 0) {
            l2.splice(i2, 1); l2.unshift(p.id);
            config.priorityOrder = l2; resolveCache = {}; await saveConfig(); ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'resetOrder') {
          config.priorityOrder = DEFAULT_PRIORITY.slice();
          config.disabledPeers = {};
          resolveCache = {};
          await saveConfig();
          ctx.ui.toast('已恢复默认跨源优先级');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'runDiag') {
          diagQuery = String(p.value || diagQuery || '七里香 周杰伦').trim();
          var parts = diagQuery.split(/\s+/);
          var testSong = { id: 'diag_' + Date.now(), title: parts[0] || diagQuery, artist: parts.slice(1).join(' ') || '', duration: 240 };
          diagBusy = true; diagMessage = ''; ctx.ui.refreshPanel();
          try {
            var t0 = Date.now();
            var res = await resolveAcrossInstalled(testSong, '320');
            diagMessage = res && res.url
              ? ('命中：' + (res.sourceTag || '已装音源') + ' · ' + (res.quality || '320') + ' (' + (Date.now() - t0) + 'ms)')
              : '未命中：请确认已安装至少 1 款音频源插件并检查网络';
            ctx.ui.toast(diagMessage, 3200);
          } finally {
            diagBusy = false; ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'clearCache') { resolveCache = {}; ctx.ui.toast('已清空桥接缓存'); ctx.ui.refreshPanel(); return; }
        if (action === 'clearStats') {
          pinnedMap = {};
          stats = { attempts: 0, hits: 0, rejectedTrials: 0, lastHitTag: '', lastHitTitle: '', history: [] };
          resolveCache = {};
          await savePins(); await saveStats();
          ctx.ui.toast('已清空统计与单曲锁源'); ctx.ui.refreshPanel();
        }
      }
    });
  }
});
