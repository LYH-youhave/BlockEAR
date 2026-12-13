# BlockEAR · 联机适配版

《BlockERA / 方域纪元》网页版的**联机适配工程**：在 OpusCraft 引擎之上补齐房间联机、语音、房间同听、账号与云存档、好友与大厅、随机匹配、B站 Toy 容器适配等能力，前后端都可独立部署。

- **网页端（在线体验）**：用作者分享的邀请链接打开即可玩（本仓库不内置服务器地址；自部署时用同源域名即可）。
- **B站端（Toy 小游戏）**：[https://bili2233.cn/kCIZRLw](https://bili2233.cn/kCIZRLw)
- **原项目（上游引擎）**：[https://github.com/Oppenheimerism/OpusCraft](https://github.com/Oppenheimerism/OpusCraft)

> 游戏渲染、世界生成与核心玩法来自上游 **OpusCraft**，版权归原作者所有；本仓库是其网页版的联机适配层与二次开发部分，供学习与自建联机服务器使用。请遵守上游项目的授权条款。

### 近期同步

- **v2026.12.13.30**：模组开发 API 升级到 2.3 —— 自定义方块可在运行中注册并立即放进世界，配方支持「需要某模组」标记与反注册，新增背包读写、打开背包点/拖槽位、方块放置/破坏事件、可点击 HUD 与屏幕按钮、提示消息与实体右键上下文；模组广场上传支持大源码压缩、令牌传法统一与覆盖保护。同步附带拓展触屏按键与键位映射、模组列表持久显示。
- **v2026.12.12.25**：模组 API 桥、个人私有模组空间与枪械模组示例。

完整玩家可见更新见 [`game/changelog.json`](game/changelog.json)。

---

## 功能

| 模块 | 说明 |
| --- | --- |
| 联机房间 | 邀请码开房 / 加入，房主权威同步，断线 20 秒重连窗口 |
| 随机匹配 | 多人界面一键随机进入一个可加入的房间 |
| 语音 | `/__voice` WebSocket 中继，房间内实时语音 |
| 房间同听 | `/__music` 中继，房主播放全房间同步 |
| 账号 | 注册 / 登录 / 会话 token，游玩时长与等级（服务端权威） |
| 云存档 | 按等级开放 4~10 个槽位，单档最大 512 MB |
| 社交 | 好友申请与私聊、大厅论坛、问题反馈、模组广场 |
| 外观 | 皮肤 / 帽子 / 签到奖励，服务端下发目录 |
| B站 Toy | 容器环境探测、官方 SDK 接入、一键建号、时长面板、排行榜 |
| 防护 | Host 白名单、Origin/Referer 校验、`frame-ancestors` 防套壳 |

## 快速开始

需要 Node.js 18+。

```bash
npm install
npm start                 # 默认 http://localhost:3000
```

浏览器打开 `http://localhost:3000` 即可单人游玩；同一局域网的设备访问 `http://<你的IP>:3000`，在「多人游戏」里开房 / 输邀请码即可联机。

## 目录结构

```
.
├── server.js              # 单端口服务：静态托管 + /__mp /__voice /__music 中继 + /api 路由
├── build/win-app/
│   └── account.js         # 账号、会话、等级、时长、好友、管理接口
├── community.js           # 签到、帽子目录、模组广场、反馈、音乐/皮肤代理
├── cloudsave.js           # 账号级云存档（分槽、原子写）
├── forum.js               # 大厅论坛（内存 + 限流 + 审核）
├── bridge/gate-tunnel.js  # Java 客户端 TCP ↔ WebSocket 隧道
├── downloads/             # 可下载资源（AI 技能包 zip，不进 Toy 包）
├── game/                  # 前端静态资源（index.html、引擎 bundle、fy-*.js 适配层）
│   ├── index.html
│   ├── bridge.js          # 联机地址与请求改写
│   ├── toy-env.js         # B站 Toy 环境探测 + SDK 注入
│   └── assets/            # 引擎与各功能模块
└── data/                  # 运行时生成：账号、云存档、反馈、模组（不入库）
```

## 配置

全部通过环境变量，均有安全的默认值：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `FY_ALLOWED_HOSTS` | 空（不限制） | Host 白名单，逗号分隔，支持 `.example.com` 后缀通配。**对外部署建议填写自己的域名**，可阻止他人把域名反代到你的服务器 |
| `FY_ALLOWED_ORIGINS` | 空 | 额外放行的跨源站点；同源与 B站 Toy 容器默认放行 |
| `FY_FRAME_ANCESTORS` | `'self' https://*.bilibili.com https://*.bilibilitoy.com` | iframe 套壳白名单 |
| `FY_AUTHOR_CODES` | 空 | 管理员账号编号，逗号分隔。不配置则没有任何账号能进入作者控制台 |
| `FANGYU_DATA_DIR` | `./data` | 数据目录（账号、云存档、反馈） |
| `FANGYU_GAME_ROOT` | `./game` | 静态资源根目录 |
| `WORLD_BUILD` | 自动探测 | 房间列表的版本标记，一般无需设置 |

示例：

```bash
FY_ALLOWED_HOSTS=game.example.com \
FY_AUTHOR_CODES=100001 \
PORT=8080 node server.js
```

## 部署

1. 把整个仓库放到任意支持 Node.js 的主机（1 核 1G 即可）；
2. `npm install --omit=dev && npm start`；
3. 用 Nginx / Caddy 反代到 `127.0.0.1:3000`，并放行 WebSocket 升级（`/__mp`、`/__voice`、`/__music`）；
4. 建议设置 `FY_ALLOWED_HOSTS=你的域名`，开启反套用防护。

> 静态资源与接口同源部署时无需任何额外配置；如果前端放在 CDN/对象存储、后端在另一台机器，用 `?server=api.example.com` 或 `window.__FY_SERVER_HOST__` 指定后端地址。

## AI 技能包

游戏内「更多选项 → AI 技能包」可直接下载 `downloads/fangyu-ai-skills-2.0.zip`，内含两个 Agent Skill：

| 技能 | 作用 |
| --- | --- |
| 方域纪元 · AI 陪玩 | 让 AI 以普通玩家身份进房：看视野 / 坐标 / 背包，会移动、挖掘、放置、跟随、聊天，可执行 26 条游戏指令；自带服务器运行时，也能本地起服 |
| 方域纪元 · 做模组 | 用引擎原生模组系统制作物品、方块、生物、配方与贴图，含联机同步、测试清单和发布流程 |

安装：解压后把 `方域纪元-技能包/` 下的两个目录复制到 `~/.codebuddy/skills/`，对 AI 说「让 AI 陪我玩」或「给游戏加个模组」。

> 技能包是二进制 zip，不放进 Toy 发布包（平台只收静态白名单后缀），由 `server.js` 的 `/download/fangyu-ai-skills-2.0.zip` 路由提供；部署时保留 `downloads/` 目录即可。

## B站 Toy 端

`game/toy-env.js` 会自动识别 `bilibili.com` / `bilibilitoy.com` 容器并注入官方 SDK。Toy 包的静态文件托管在 B站，接口与联机需要回到自己的服务器：

```
https://www.bilibili.com/toy/...?server=你的后端域名&relay=你的后端域名
```

不传时默认同源。仓库内不含任何具体服务器地址或平台凭证。

### 账号规则

- **账号名唯一**：网页注册与「一键建号」都先查重（忽略大小写与全角差异），重名直接拒绝；
- `作者 / 管理员 / 官方 / 系统 / 客服 / admin / gm / root` 等为保留名，任何账号都不能占用；
- B站 昵称已被占用时**不会**自动加数字后缀建小号，而是提示先用原账号登录，再到「B站相关功能」绑定 B站 身份；
- 绑定走 `POST /api/toy/login` 的 `bindToken` 字段（当前网页账号的会话 token），只挂身份，不新建账号、不改名。

## 数据与隐私

- 仓库**不包含**任何账号数据、会话、云存档、日志、密钥或私有服务器地址；
- `data/` 在首次运行时自动创建，已加入 `.gitignore`；
- 管理员身份、允许的域名等部署相关配置全部通过环境变量注入，不写死在代码里；
- 反馈与论坛内容仅保存在部署者自己的 `data/` 目录。

## 说明

- 本仓库提供的是可运行的工程源码：游戏引擎为上游构建产物（`game/assets/entry-*.js`），联机适配层与服务器为可读源码。
- 二次开发请保留上游署名与链接。
- 问题与建议欢迎提 Issue。
