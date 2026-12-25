# audio-sources-v2

模块化多平台音源扩展仓库（兼容 `melune-ext/v1` 加载协议与 `schemaVersion: 2` 全能力工作区规范），全量通过严格 ES2019 语法门禁（QuickJS / 低版本 WebView 零语法异常）与强制 SHA-256 完整性校验。

## 订阅地址

- **通用全量源（GitHub Raw）**：
  `https://raw.githubusercontent.com/xhd796626-cloud/audio-sources-v2/main/registry.json`
- **桌面端扩展源（GitHub Raw）**：
  `https://raw.githubusercontent.com/xhd796626-cloud/audio-sources-v2/main/desktop-registry.json`
- **jsDelivr CDN 镜像**：
  `https://cdn.jsdelivr.net/gh/xhd796626-cloud/audio-sources-v2@main/registry.json`

## 模块化插件清单（7 款独立组件 · 按需安装）

| 插件 ID | 名称 | 版本 | 主题色 | 核心能力 |
| :--- | :--- | :---: | :---: | :--- |
| `src-netease-v2` | 网易云音乐源 | `2.0.0` | `#EC4141` | 完整 v2 工作区（首页热榜 / 个人云歌单库 / 歌单直读 / 歌曲歌单歌手专辑分域搜索 / 热搜 / 双语及罗马音歌词 / 热门与最新评论）、QR & WebAuth 登录、严拒 `freeTrialInfo` 试听片段 |
| `src-qq-v2` | QQ 音乐源 | `2.0.0` | `#31C27C` | 完整 v2 工作区（首页热榜 / 红心自建收藏库 / 歌单直读 / 分域搜索 / 热搜 / 歌词 / 评论）、QQ & 微信扫码 + WebAuth 登录、严拒 30 秒试听片段 |
| `src-bilibili-v2` | B 站音频源 | `2.0.0` | `#FB7299` | 完整 v2 工作区（音乐区榜单 / 个人收藏夹 / 多 P 视频展开 / 分域搜索 / 热搜）、免登录 DASH 192K（附官方 Referer）与大会员 Hi-Res、QR + H5/桌面 WebAuth 登录 |
| `src-qishui-v2` | 汽水音乐源 | `2.0.0` | `#00D68F` | 完整 v2 工作区（抖音热歌榜 / 导入歌单库 / 汽水短链与 HTML `_ROUTER_DATA` 高清封面解析 / 搜索 / 热搜）、抖音官方 WebAuth 登录、跨源桥接出流 |
| `src-youtube-v2` | YouTube Music 源 | `2.0.0` | `#FF0033` | 完整 v2 工作区（精选榜单 / 保存列表 / 分域搜索 / 热搜）、InnerTube M4A/AAC 直出 + 可配 Piped / Invidious / 自定义桥接回退 + 可选 Cookie 登录 |
| `src-kuwo-migu-v2` | 酷我 & 咪咕音源 | `2.0.0` | `#F59E0B` | 双独立工作区（`kuwo` / `migu`）、免登录直搜与直链取流、移动端 `m.kuwo.cn/newh5app/` 与 `m.music.migu.cn/v5/` WebAuth 登录 |
| `src-cross-unblock-v2` | 跨源自动解灰桥 | `2.0.0` | `#6366F1` | 纯轻量级跨源解灰调度器：自动感知已安装的模块化音源插件并按自定义优先级透明桥接灰歌/试听曲目，含试听过滤、单曲锁源与诊断面板 |

## 构建与校验

```bash
# 重新计算 SHA-256、生成 registry.json / desktop-registry.json 与离线 .melune 包
node scripts/build-registry.mjs

# 校验语法、哈希、索引一致性与隔离规则
node scripts/build-registry.mjs --check

# 运行 QuickJS 沙箱模拟、试听拦截断言与端到端验证
node scripts/verify-all.mjs
```
