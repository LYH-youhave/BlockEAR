// 由 docs/详细教程-Java版互通-完整版.md 自动生成，请勿手改；重新生成：python3 scripts/build_tutorial.py
window.__TUTORIAL_HTML = `<div class="ttut-layout">
  <aside class="ttut-nav">
    <div class="ttut-nav-head">教程目录<\/div>
    <nav class="ttut-toc"><ul class="ttoc-list">
<li class="ttoc-li"><a href="#sec-1" data-anchor="sec-1">1. 这套东西到底是怎么跑通的<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-1-1" data-anchor="sec-1-1">1.1 三个角色<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-1-2" data-anchor="sec-1-2">1.2 关键组件<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-1-3" data-anchor="sec-1-3">1.3 两个方向的完整链路<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-1-4" data-anchor="sec-1-4">1.4 为什么反向一定要在本地起门面<\/a><\/li>
<li class="ttoc-li"><a href="#sec-2" data-anchor="sec-2">2. 环境准备与核对<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-2-1" data-anchor="sec-2-1">2.1 必需组件<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-2-2" data-anchor="sec-2-2">2.2 开服前自检<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-2-3" data-anchor="sec-2-3">2.3 目录确认<\/a><\/li>
<li class="ttoc-li"><a href="#sec-3" data-anchor="sec-3">3. 部署中继服务端（完整）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-3-1" data-anchor="sec-3-1">3.1 安装依赖与启动<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-3-2" data-anchor="sec-3-2">3.2 环境变量完整表<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-3-3" data-anchor="sec-3-3">3.3 三种典型启动姿势<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-3-4" data-anchor="sec-3-4">3.4 服务端就绪验证（4 条命令）<\/a><\/li>
<li class="ttoc-li"><a href="#sec-4" data-anchor="sec-4">4. 网页端完整操作<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-4-1" data-anchor="sec-4-1">4.1 标题屏按钮一览<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-4-2" data-anchor="sec-4-2">4.2 开一个网页房间（供 Java 玩家加入）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-4-3" data-anchor="sec-4-3">4.3 网页端看到 Java 版开的房间<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-4-4" data-anchor="sec-4-4">4.4 网页端论坛大厅<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-4-5" data-anchor="sec-4-5">4.5 网页端好友面板<\/a><\/li>
<li class="ttoc-li"><a href="#sec-5" data-anchor="sec-5">5. Java 模组安装与配置（逐字段）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-5-1" data-anchor="sec-5-1">5.1 安装<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-5-2" data-anchor="sec-5-2">5.2 从源码构建<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-5-3" data-anchor="sec-5-3">5.3 「设置」界面逐字段说明<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-5-4" data-anchor="sec-5-4">5.4 配置文件原文示例<\/a><\/li>
<li class="ttoc-li"><a href="#sec-6" data-anchor="sec-6">6. 论坛大厅<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-6-1" data-anchor="sec-6-1">6.1 Java 端操作<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-6-2" data-anchor="sec-6-2">6.2 论坛限制（forum.js 实测值）<\/a><\/li>
<li class="ttoc-li"><a href="#sec-7" data-anchor="sec-7">7. 好友系统：申请 / 同意 / 聊天 / 邀请<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-7-1" data-anchor="sec-7-1">7.1 Java 端界面结构<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-7-2" data-anchor="sec-7-2">7.2 好友申请完整流程（需对方同意）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-7-3" data-anchor="sec-7-3">7.3 聊天<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-7-4" data-anchor="sec-7-4">7.4 房间邀请（双向发起）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-7-5" data-anchor="sec-7-5">7.5 两种「加好友」的区别（重要）<\/a><\/li>
<li class="ttoc-li"><a href="#sec-8" data-anchor="sec-8">8. 双向房间：完整走通两条路<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-8-1" data-anchor="sec-8-1">8.1 方向 A：Java 局域网房间 → 网页端<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-8-2" data-anchor="sec-8-2">8.2 方向 B：网页房间 → Java 多人游戏<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-8-3" data-anchor="sec-8-3">8.3 手工验证门面（不启动 MC）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-8-4" data-anchor="sec-8-4">8.4 单房间门面（调试用，绕过控制面）<\/a><\/li>
<li class="ttoc-li"><a href="#sec-9" data-anchor="sec-9">9. 公网与集中式部署<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-9-1" data-anchor="sec-9-1">9.1 集中式门面（不让每个玩家装 Node）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-9-2" data-anchor="sec-9-2">9.2 内网穿透<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-9-3" data-anchor="sec-9-3">9.3 公网安全清单<\/a><\/li>
<li class="ttoc-li"><a href="#sec-10" data-anchor="sec-10">10. 全部接口与命令行速查<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-1" data-anchor="sec-10-1">10.1 服务端 API 一览<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-2" data-anchor="sec-10-2">10.2 房间目录接口返回示例<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-3" data-anchor="sec-10-3">10.3 门面控制面接口<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-4" data-anchor="sec-10-4">10.4 门面环境变量<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-5" data-anchor="sec-10-5">10.5 单房间 javagate 环境变量<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-10-6" data-anchor="sec-10-6">10.6 常用日志查询<\/a><\/li>
<li class="ttoc-li"><a href="#sec-11" data-anchor="sec-11">11. 故障排查手册（按症状索引）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-1" data-anchor="sec-11-1">11.1 Java 端看不到任何按钮<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-2" data-anchor="sec-11-2">11.2 「方域纪元房间」列表是空的<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-3" data-anchor="sec-11-3">11.3 点「加入」后一直转圈连不上<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-4" data-anchor="sec-11-4">11.4 Java 房间没出现在网页端<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-5" data-anchor="sec-11-5">11.5 网页端能看到房间但点「加入」失败<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-6" data-anchor="sec-11-6">11.6 好友申请弹窗没弹出来<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-7" data-anchor="sec-11-7">11.7 点了「申请」但对方没反应<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-8" data-anchor="sec-11-8">11.8 启动门面报 EADDRINUSE<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-9" data-anchor="sec-11-9">11.9 论坛消息两端不同步<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-10" data-anchor="sec-11-10">11.10 账号登录失败 / 反复要求登录<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-11-11" data-anchor="sec-11-11">11.11 导出的存档没有弹出下载<\/a><\/li>
<li class="ttoc-li"><a href="#sec-12" data-anchor="sec-12">12. 源码结构与二次开发<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-12-1" data-anchor="sec-12-1">12.1 文件索引<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-12-2" data-anchor="sec-12-2">12.2 模组类结构<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-12-3" data-anchor="sec-12-3">12.3 改 account.js 时的同步清单<\/a><\/li>
<li class="ttoc-li"><a href="#sec-13" data-anchor="sec-13">13. 测试与验收清单<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-13-1" data-anchor="sec-13-1">13.1 自动化测试<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-13-2" data-anchor="sec-13-2">13.2 端到端联调（需 GPU 环境）<\/a><\/li>
<li class="ttoc-li sub"><a href="#sec-13-3" data-anchor="sec-13-3">13.3 人工验收清单<\/a><\/li>
<li class="ttoc-li"><a href="#sec-14" data-anchor="sec-14">附：常见问题速查表<\/a><\/li>
<\/ul><\/nav>
  <\/aside>
  <main class="ttut-content"><h1 id="sec-0-1" data-title="方域纪元 ↔ Java 互联版 互通 · 详细版教程">方域纪元 ↔ Java 互联版 互通 · 详细版教程<\/h1>
<blockquote>
<p>本文是<strong>逐字段、逐步骤、带代码与命令<\/strong>的完整操作手册。所有界面文案、端口、接口路径、
限流规则均已对照当前源码核实（核实时间：2026-10-29）。<\/p>
<p>配套阅读：
- <a href="详细教程-Java版互通.md"><code>详细教程-Java版互通.md<\/code><\/a> —— 精简版（快速上手）
- <a href="Java版互通-反向桥接门面.md"><code>Java版互通-反向桥接门面.md<\/code><\/a> —— 反向桥接技术细节<\/p>
<p>目录
1. <a href="#1-这套东西到底是怎么跑通的">这套东西到底是怎么跑通的<\/a>
2. <a href="#2-环境准备与核对">环境准备与核对<\/a>
3. <a href="#3-部署中继服务端完整">部署中继服务端（完整）<\/a>
4. <a href="#4-网页端完整操作">网页端完整操作<\/a>
5. <a href="#5-java-模组安装与配置逐字段">Java 模组安装与配置（逐字段）<\/a>
6. <a href="#6-论坛大厅">论坛大厅<\/a>
7. <a href="#7-好友系统申请--同意--聊天--邀请">好友系统：申请 / 同意 / 聊天 / 邀请<\/a>
8. <a href="#8-双向房间完整走通两条路">双向房间：完整走通两条路<\/a>
9. <a href="#9-公网与集中式部署">公网与集中式部署<\/a>
10. <a href="#10-全部接口与命令行速查">全部接口与命令行速查<\/a>
11. <a href="#11-故障排查手册按症状索引">故障排查手册（按症状索引）<\/a>
12. <a href="#12-源码结构与二次开发">源码结构与二次开发<\/a>
13. <a href="#13-测试与验收清单">测试与验收清单<\/a><\/p>
<\/blockquote>
<hr />
<h2 id="sec-1" data-title="1. 这套东西到底是怎么跑通的">1. 这套东西到底是怎么跑通的<\/h2>
<h3 id="sec-1-1" data-title="1.1 三个角色">1.1 三个角色<\/h3>
<table>
<thead>
<tr>
<th>角色<\/th>
<th>是什么<\/th>
<th>代码位置<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><strong>网页版玩家<\/strong><\/td>
<td>浏览器里玩方域纪元<\/td>
<td><code>game/<\/code><\/td>
<\/tr>
<tr>
<td><strong>Java 版玩家<\/strong><\/td>
<td>Java 互联版 1.21.4 + Forge 模组<\/td>
<td><code>javamod/<\/code><\/td>
<\/tr>
<tr>
<td><strong>中继服务端<\/strong><\/td>
<td>一台 Node 进程，同时提供静态网页、WebSocket 中继、房间目录、账号/好友 API<\/td>
<td><code>server.js<\/code>（部署版 <code>build/win-app/server.js<\/code>）<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-1-2" data-title="1.2 关键组件">1.2 关键组件<\/h3>
<pre><code>┌────────────────────────── 网页玩家浏览器 ──────────────────────────┐
│  方域纪元（game/entry-v2.js）                                        │
│   标题屏按钮：单人游戏 / 多人游戏 / 论坛大厅 / 源代码… / 账号 / 好友   │
│   多人游戏界面里被 mp-ui.js 注入「Java 局域网房间」面板                │
└───────────────────────────────┬─────────────────────────────────────┘
                                │  WebSocket /__mp?role=host|guest|list|friend
                                ▼
              ┌──────────────────────────────────────┐
              │  server.js  中继 + 业务 API            │
              │  /__mp        实时帧中继（引擎私有协议）│
              │  /api/rooms   统一房间目录（web+java） │
              │  /api/forum   论坛大厅                 │
              │  /api/friends 好友 / 申请 / 聊天 / 邀请 │
              │  /api/account 注册 / 登录 / 会话        │
              └───────────────┬──────────────────────┘
                              │
        ┌─────────────────────┴─────────────────────┐
        │                                           │
┌───────┴─────────────────┐          ┌──────────────┴──────────────────┐
│ Java 版玩家              │          │ Java 版玩家（反向）             │
│ javamod/                 │          │ bridge/javagate-reverse.js      │
│  LanRoomPublisher        │          │  本地门面控制面 :8755           │
│   → POST /api/rooms/     │          │   → 为房间码拉起 JavaGate       │
│     java/register        │          │ bridge/javagate.js              │
│  RoomListScreen          │          │   → 假扮 MC 1.21.4 服务端        │
│   → 多人游戏界面注入      │          │   → 真实渲染引擎帧为 MC 协议包   │
│    「方域纪元房间」按钮   │          │   → MC 客户端连 localhost:28755 │
└──────────────────────────┘          └─────────────────────────────────┘
<\/code><\/pre>
<h3 id="sec-1-3" data-title="1.3 两个方向的完整链路">1.3 两个方向的完整链路<\/h3>
<p><strong>方向 A（Java → 网页）<\/strong>：Java 玩家开局域网房间 → 模组 <code>LanRoomPublisher<\/code> 每 20 秒向
<code>/api/rooms/java/register<\/code> 上报 → 服务端写入统一目录（TTL 90 秒）→ 网页端「多人游戏」界面
的「Java 局域网房间」面板每 5 秒拉一次 <code>/api/rooms<\/code> → 点「加入」直接走 MC 原版直连协议。<\/p>
<p><strong>方向 B（网页 → Java）<\/strong>：网页玩家开房 → relay 登记 <code>kind=web<\/code> 房间 → Java 端多人游戏界面
点「方域纪元房间」看到列表 → 点「加入」→ 模组向 <code>127.0.0.1:8755/gate/open<\/code> 请求 → 门面管理器
为该房间码起一个 <code>JavaGate<\/code> 实例监听 <code>127.0.0.1:28755+<\/code> → 模组用原版 <code>ConnectScreen<\/code> 连过去
→ 门面以 <code>role=guest<\/code> 接入 relay 并翻译帧 → <strong>玩家真的走进了网页版的世界<\/strong>。<\/p>
<h3 id="sec-1-4" data-title="1.4 为什么反向一定要在本地起门面">1.4 为什么反向一定要在本地起门面<\/h3>
<p>Java 互联客户端连的是<strong>裸 TCP<\/strong>，不是 HTTP/WebSocket。Java 玩家在<strong>自己的机器<\/strong>上玩，
所以翻译层（门面）必须跑在玩家本机：MC 连 <code>localhost:&lt;端口&gt;<\/code>，门面再以访客身份连出去。
这就是为什么 <code>RoomListScreen.join()<\/code> 的逻辑是「先问本地控制面要地址，拿不到才回退服务端下发的直连地址」。<\/p>
<hr />
<h2 id="sec-2" data-title="2. 环境准备与核对">2. 环境准备与核对<\/h2>
<h3 id="sec-2-1" data-title="2.1 必需组件">2.1 必需组件<\/h3>
<table>
<thead>
<tr>
<th>组件<\/th>
<th>版本要求<\/th>
<th>备注<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>Node.js<\/td>
<td><strong>≥ 18<\/strong>（实测 22.13 可用）<\/td>
<td>服务端 + 门面<\/td>
<\/tr>
<tr>
<td>npm<\/td>
<td>随 Node<\/td>
<td>首次 <code>npm install<\/code> 装 <code>ws<\/code><\/td>
<\/tr>
<tr>
<td>方域纪元<\/td>
<td><strong>必须是 1.21.4<\/strong><\/td>
<td>协议号 769<\/td>
<\/tr>
<tr>
<td>Forge<\/td>
<td><strong>1.21.4-54.1.22<\/strong> 或更高<\/td>
<td>模组基于此<\/td>
<\/tr>
<tr>
<td>JDK 21<\/td>
<td>仅从源码构建需要<\/td>
<td>用现成 jar 不需要<\/td>
<\/tr>
<tr>
<td>Gradle 8.10<\/td>
<td>仅从源码构建需要<\/td>
<td>⚠️ <strong>Gradle 9.x 不兼容 ForgeGradle<\/strong><\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-2-2" data-title="2.2 开服前自检">2.2 开服前自检<\/h3>
<pre><code class="language-bash">node -v          # 期望 v18 以上
npm -v
java -version    # 期望 21（只在构建模组时需要）
<\/code><\/pre>
<h3 id="sec-2-3" data-title="2.3 目录确认">2.3 目录确认<\/h3>
<pre><code class="language-bash">cd 方块世界-联机版
ls server.js game/index.html bridge/javagate.js javamod/build.gradle
<\/code><\/pre>
<hr />
<h2 id="sec-3" data-title="3. 部署中继服务端（完整）">3. 部署中继服务端（完整）<\/h2>
<h3 id="sec-3-1" data-title="3.1 安装依赖与启动">3.1 安装依赖与启动<\/h3>
<pre><code class="language-bash">cd 方块世界-联机版
npm install
npm start
<\/code><\/pre>
<p>启动后终端会打印监听地址，默认 <code>http://0.0.0.0:3000<\/code>（单端口同时提供 HTTP + WebSocket）。<\/p>
<h3 id="sec-3-2" data-title="3.2 环境变量完整表">3.2 环境变量完整表<\/h3>
<table>
<thead>
<tr>
<th>变量<\/th>
<th>默认值<\/th>
<th>生效范围<\/th>
<th>说明<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>PORT<\/code><\/td>
<td><code>3000<\/code><\/td>
<td>服务端<\/td>
<td>HTTP/WS 监听端口<\/td>
<\/tr>
<tr>
<td><code>ROOM_TOKEN<\/code><\/td>
<td>空<\/td>
<td>服务端<\/td>
<td><strong>房间上报口令<\/strong>。设了之后 <code>/api/rooms/java/register<\/code> 与 <code>/unregister<\/code> 必须带 <code>x-room-token<\/code> 头，否则 401。公网部署<strong>强烈建议设置<\/strong><\/td>
<\/tr>
<tr>
<td><code>WEB_GATE_HOST<\/code><\/td>
<td>空<\/td>
<td>服务端<\/td>
<td>网页房间对外暴露的门面地址（配合 <code>WEB_GATE_PORT<\/code>）。设了之后 Java 端房间列表里会直接显示可直连地址<\/td>
<\/tr>
<tr>
<td><code>WEB_GATE_PORT<\/code><\/td>
<td><code>25565<\/code><\/td>
<td>服务端<\/td>
<td>门面 TCP 端口<\/td>
<\/tr>
<tr>
<td><code>JAVA_ROOM_TTL<\/code><\/td>
<td><code>90<\/code>（秒）<\/td>
<td>服务端<\/td>
<td>Java 房间心跳超时，超时自动从目录移除<\/td>
<\/tr>
<tr>
<td><code>GATE_CTRL_PORT<\/code><\/td>
<td><code>8755<\/code><\/td>
<td>门面<\/td>
<td>门面控制面 HTTP 端口<\/td>
<\/tr>
<tr>
<td><code>GATE_BASE_PORT<\/code><\/td>
<td><code>28755<\/code><\/td>
<td>门面<\/td>
<td>门面 TCP 起始端口，每个房间 +1<\/td>
<\/tr>
<tr>
<td><code>GATE_MAX_PORTS<\/code><\/td>
<td><code>32<\/code><\/td>
<td>门面<\/td>
<td>最大并发门面数<\/td>
<\/tr>
<tr>
<td><code>GATE_IDLE_TTL<\/code><\/td>
<td><code>120000<\/code>（毫秒）<\/td>
<td>门面<\/td>
<td>空闲回收时间<\/td>
<\/tr>
<tr>
<td><code>RELAY<\/code><\/td>
<td><code>ws://localhost:3000<\/code><\/td>
<td>门面<\/td>
<td>中继地址。<strong>服务端不在本机时必须改<\/strong><\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-3-3" data-title="3.3 三种典型启动姿势">3.3 三种典型启动姿势<\/h3>
<p><strong>① 局域网自用（最简）<\/strong><\/p>
<pre><code class="language-bash">npm start
<\/code><\/pre>
<p>不设任何变量。此时网页房间没有「直连地址」字段，Java 端只能靠<strong>本地门面<\/strong>进入（这正是默认推荐路径）。<\/p>
<p><strong>② 局域网 + 口令保护<\/strong><\/p>
<pre><code class="language-bash">PORT=3000 ROOM_TOKEN=my-secret npm start
<\/code><\/pre>
<p>此时 Java 模组「设置」里的<strong>上报口令<\/strong>必须填 <code>my-secret<\/code>，否则 Java 房间不会出现在网页端。<\/p>
<p><strong>③ 公网 + 集中式门面<\/strong><\/p>
<pre><code class="language-bash">PORT=3000 \\
ROOM_TOKEN=my-secret \\
WEB_GATE_HOST=relay.example.com \\
WEB_GATE_PORT=28755 \\
npm start
<\/code><\/pre>
<p>并在服务端机器上跑门面控制面：<\/p>
<pre><code class="language-bash">cd bridge
GATE_CTRL_PORT=8755 GATE_BASE_PORT=28755 RELAY=ws://127.0.0.1:3000 bash launch-gate.sh
<\/code><\/pre>
<h3 id="sec-3-4" data-title="3.4 服务端就绪验证（4 条命令）">3.4 服务端就绪验证（4 条命令）<\/h3>
<pre><code class="language-bash"># 1) 房间目录（应返回 {&quot;ok&quot;:true,&quot;rooms&quot;:[...]}）
curl http://127.0.0.1:3000/api/rooms

# 2) 论坛（应返回消息数组）
curl http://127.0.0.1:3000/api/forum

# 3) 账号注册（应为 ok:true + token）
curl -X POST http://127.0.0.1:3000/api/account/register \\
  -H 'Content-Type: application/json' \\
  -d '{&quot;username&quot;:&quot;测试员&quot;,&quot;password&quot;:&quot;test1234&quot;}'

# 4) 房间目录只暴露 web 房间给网页端；用 Java 上报接口验证口令机制
curl -X POST http://127.0.0.1:3000/api/rooms/java/register \\
  -H 'Content-Type: application/json' \\
  -d '{&quot;code&quot;:&quot;TEST01&quot;,&quot;name&quot;:&quot;测试&quot;,&quot;host&quot;:&quot;Steve&quot;,&quot;addr&quot;:&quot;127.0.0.1&quot;,&quot;port&quot;:25565,&quot;players&quot;:1,&quot;max&quot;:8}'
# 若服务端设了 ROOM_TOKEN，上面这条会返回 401 —— 这是预期行为
<\/code><\/pre>
<blockquote>
<p>账号编号规则：服务端用 <code>crypto.randomInt(0, 1000000)<\/code> 生成后 <code>padStart(6,"0")<\/code>，
所以<strong>账号编号恒为 6 位数字<\/strong>（可能有前导 0），好友搜索时按此格式输入。<\/p>
<\/blockquote>
<hr />
<h2 id="sec-4" data-title="4. 网页端完整操作">4. 网页端完整操作<\/h2>
<p>浏览器打开 <code>http://&lt;服务器IP&gt;:3000<\/code>。<\/p>
<h3 id="sec-4-1" data-title="4.1 标题屏按钮一览">4.1 标题屏按钮一览<\/h3>
<p>标题屏主菜单上，模组网页端一共挂了这些按钮（自上而下）：<\/p>
<table>
<thead>
<tr>
<th>按钮<\/th>
<th>位置<\/th>
<th>作用<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>单人游戏<\/td>
<td>原有<\/td>
<td>本地存档<\/td>
<\/tr>
<tr>
<td>多人游戏<\/td>
<td>原有<\/td>
<td>开房 / 加入房间<\/td>
<\/tr>
<tr>
<td><strong>论坛大厅<\/strong><\/td>
<td>与上两者同列<\/td>
<td>论坛消息面板（<code>window.__openForum()<\/code>）<\/td>
<\/tr>
<tr>
<td>源代码…<\/td>
<td>同行右侧<\/td>
<td>打开项目源码页<\/td>
<\/tr>
<tr>
<td><strong>账号<\/strong><\/td>
<td>下一行左<\/td>
<td>账号面板（登录/注册）<code>window.__openAccount()<\/code><\/td>
<\/tr>
<tr>
<td><strong>好友<\/strong><\/td>
<td>下一行右<\/td>
<td>好友面板 <code>window.__openFriends()<\/code><\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-4-2" data-title="4.2 开一个网页房间（供 Java 玩家加入）">4.2 开一个网页房间（供 Java 玩家加入）<\/h3>
<ol>
<li>标题屏 →「多人游戏」。<\/li>
<li>选「开放房间」，可选生存 / 创造。<\/li>
<li>房间开启后<strong>记下邀请码<\/strong>（6 位大写字母数字，字符集去掉了易混淆的 <code>I O 0 1<\/code>）。<\/li>
<li>此时 Java 版玩家的多人游戏界面 →「方域纪元房间」→ 就能看到这个房间（标记 <code>[网页]<\/code> 青色）。<\/li>
<\/ol>
<blockquote>
<p>房间码由 relay 生成；同一房间码在服务端 <code>webEntry()<\/code> 里会被规范化：
<code>toUpperCase().replace(/[^0-9A-Z]/g,"").slice(0,32)<\/code>。<\/p>
<\/blockquote>
<h3 id="sec-4-3" data-title="4.3 网页端看到 Java 版开的房间">4.3 网页端看到 Java 版开的房间<\/h3>
<ol>
<li>Java 玩家在单人游戏里「开放到局域网」。<\/li>
<li>网页端 →「多人游戏」。<code>mp-ui.js<\/code> 通过 700ms 轻轮询检测到界面出现「加入服务器」按钮时，
   自动显示 <strong>「Java 局域网房间」<\/strong>面板，并每 5 秒刷新一次。<\/li>
<li>面板里每条显示：房间名、地址（<code>ip:port<\/code>）、人数/上限、邀请码，右侧「加入」和「复制地址」。<\/li>
<\/ol>
<blockquote>
<p>⚠️ 面板只显示 <code>kind === "java"<\/code> 的条目。Java 房间必须先在模组「设置」里开启
<strong>「上报局域网房间」<\/strong>（默认关闭），且上报成功。<\/p>
<\/blockquote>
<h3 id="sec-4-4" data-title="4.4 网页端论坛大厅">4.4 网页端论坛大厅<\/h3>
<p>标题屏 →「论坛大厅」→ 发言框输入内容发送（<strong>最多 160 字<\/strong>），或发「房间招募」卡片。
服务端 <code>forum.js<\/code> 会做内容审核与速率限制。房间里已开房时，「发布招募」按钮可用；
未开房会提示「请先在"多人游戏"里开房，再发布招募」。<\/p>
<h3 id="sec-4-5" data-title="4.5 网页端好友面板">4.5 网页端好友面板<\/h3>
<ol>
<li>标题屏 →「账号」→ 登录 / 注册（用户名 2–16 位中英文/数字/<code>_ . -<\/code>，密码 4–64 位）。
   - 账号<strong>完全可选<\/strong>，不登录也能玩单人/多人/论坛。<\/li>
<li>登录成功后面板显示<strong>我的编号<\/strong>（6 位数字），旁边有「复制」按钮。<\/li>
<li>点「打开好友面板」→ 好友面板。<\/li>
<li>搜索框输入<strong>用户名<\/strong>或<strong>6 位编号<\/strong> → 搜索结果右侧点「添加」。<blockquote>
<p>网页端走的是 <code>/api/friends/add<\/code>，<strong>立即生效<\/strong>（无申请确认），这是刻意的兼容设计，
保证网页端原有行为零回归。Java 端走申请流程（见第 7 章）。<\/p>
<\/blockquote>
<\/li>
<li>选中好友 → 右侧聊天区发消息；「邀请…」按钮发房间邀请。<\/li>
<\/ol>
<hr />
<h2 id="sec-5" data-title="5. Java 模组安装与配置（逐字段）">5. Java 模组安装与配置（逐字段）<\/h2>
<h3 id="sec-5-1" data-title="5.1 安装">5.1 安装<\/h3>
<p><strong>位置<\/strong>：
- Windows：<code>%appdata%\\.fangcraft\\mods\\<\/code>
- macOS：<code>~/Library/Application Support/FangCraft/mods/<\/code>
- Linux：<code>~/.fangcraft/mods/<\/code><\/p>
<p>放入两个东西：
1. <code>javamod/build/libs/fangyulinkbridge-1.0.0.jar<\/code>
2. 对应版本的 <strong>Forge 1.21.4<\/strong> 客户端<\/p>
<p>启动游戏 → 标题屏应出现三个按钮：<strong>论坛大厅<\/strong>、<strong>好友<\/strong>、<strong>设置<\/strong>（模组通过
<code>ScreenEvent.Init.Post<\/code> 注入，不改动原版 <code>TitleScreen<\/code> 本体）。<\/p>
<blockquote>
<p>注意：Forge 是<strong>客户端 + 服务端通用<\/strong>的 mods 系统。局域网房间功能需要玩家本人开房。<\/p>
<\/blockquote>
<h3 id="sec-5-2" data-title="5.2 从源码构建">5.2 从源码构建<\/h3>
<pre><code class="language-bash">cd javamod
export JAVA_HOME=/path/to/jdk21
export PATH=$JAVA_HOME/bin:$PATH
export PATH=/opt/gradle-8.10/bin:$PATH   # 必须 8.10
gradle build --offline
# 产物：build/libs/fangyulinkbridge-1.0.0.jar
<\/code><\/pre>
<p><strong>常见坑<\/strong>：
- <code>Gradle 9.x<\/code> 报 ForgeGradle 不兼容 → 用 8.10。
- <code>Unsupported class file major version<\/code> → <code>JAVA_HOME<\/code> 没指向 JDK 21。
- 拉不到依赖 → <code>maven { url = 'https://maven.fangcraft.dev/' }<\/code> 必须写在 <code>build.gradle<\/code> 的 <code>repositories<\/code> 里。<\/p>
<h3 id="sec-5-3" data-title="5.3 「设置」界面逐字段说明">5.3 「设置」界面逐字段说明<\/h3>
<p>标题屏 →「设置」。配置写入 <strong><code>config/fangyulinkbridge.json<\/code><\/strong>，点「保存」即时生效，重启游戏仍保留。<\/p>
<table>
<thead>
<tr>
<th>界面字段<\/th>
<th>配置键<\/th>
<th>默认值<\/th>
<th>说明与陷阱<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><strong>服务端地址<\/strong><\/td>
<td><code>server<\/code><\/td>
<td><code>http://127.0.0.1:3000<\/code><\/td>
<td>模组所有 API 的基址。<strong>多人必须和网页端指向同一个服务端<\/strong>，否则好友/论坛/房间三处全不同步。填 <code>http://<\/code> 前缀<\/td>
<\/tr>
<tr>
<td><strong>上报局域网房间<\/strong><\/td>
<td><code>publishLanRoom<\/code><\/td>
<td><code>false<\/code><\/td>
<td><strong>默认关闭<\/strong>。开启后本机局域网房间才会出现在网页端多人游戏面板<\/td>
<\/tr>
<tr>
<td><strong>对外地址<\/strong><\/td>
<td><code>advertiseAddr<\/code><\/td>
<td>空<\/td>
<td>留空自动探测局域网 IP；探测失败手动填（如 <code>192.168.1.5<\/code>）。<strong>不能填 <code>127.0.0.1<\/code><\/strong>——网页玩家访问不到<\/td>
<\/tr>
<tr>
<td><strong>房间名称<\/strong><\/td>
<td><code>lanRoomName<\/code><\/td>
<td>空<\/td>
<td>网页端显示的房间名。留空用「&lt;游戏名&gt; 的局域网房间」<\/td>
<\/tr>
<tr>
<td><strong>上报口令<\/strong><\/td>
<td><code>roomToken<\/code><\/td>
<td>空<\/td>
<td>服务端设了 <code>ROOM_TOKEN<\/code> 时<strong>必须填相同值<\/strong>，否则上报被 401 静默拒绝<\/td>
<\/tr>
<\/tbody>
<\/table>
<p>设置界面底部会显示<strong>当前探测到的局域网地址<\/strong>，方便核对是否正确。<\/p>
<blockquote>
<p><strong>关键顺序<\/strong>：<code>publishLanRoom<\/code> 开启后，必须<strong>重新开一次单人游戏并「开放到局域网」<\/strong>才会触发上报。
开关是"能力开关"，不是"立即上报"。<\/p>
<\/blockquote>
<h3 id="sec-5-4" data-title="5.4 配置文件原文示例">5.4 配置文件原文示例<\/h3>
<pre><code class="language-json">{
  &quot;server&quot;: &quot;http://192.168.1.10:3000&quot;,
  &quot;token&quot;: &quot;&quot;,
  &quot;accountId&quot;: &quot;&quot;,
  &quot;publishLanRoom&quot;: true,
  &quot;advertiseAddr&quot;: &quot;192.168.1.5&quot;,
  &quot;lanRoomName&quot;: &quot;方域纪元房间&quot;,
  &quot;roomToken&quot;: &quot;my-secret&quot;
}
<\/code><\/pre>
<table>
<thead>
<tr>
<th>键<\/th>
<th>由谁写入<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>server<\/code><\/td>
<td>设置界面「服务端地址」<\/td>
<\/tr>
<tr>
<td><code>token<\/code><\/td>
<td>登录成功后自动保存（网页端同一套账号，会话持久化在服务端 <code>accounts.json<\/code>）<\/td>
<\/tr>
<tr>
<td><code>accountId<\/code><\/td>
<td>登录后自动写入的 6 位账号编号<\/td>
<\/tr>
<tr>
<td>其余<\/td>
<td>见上表<\/td>
<\/tr>
<\/tbody>
<\/table>
<hr />
<h2 id="sec-6" data-title="6. 论坛大厅">6. 论坛大厅<\/h2>
<h3 id="sec-6-1" data-title="6.1 Java 端操作">6.1 Java 端操作<\/h3>
<p>标题屏 →「论坛大厅」→ 底部输入框输入内容 → <strong>Enter 发送<\/strong>。也可以发房间招募。<\/p>
<p>两端连的是<strong>同一个服务端、同一套接口<\/strong>，所以：<\/p>
<ul>
<li>网页端发的消息 → Java 端刷新后立刻可见；<\/li>
<li>Java 端发的消息 → 网页端论坛面板立刻可见；<\/li>
<li>Java 端发的<strong>招募卡片<\/strong>带邀请码，对方可直接点卡片加入房间。<\/li>
<\/ul>
<h3 id="sec-6-2" data-title="6.2 论坛限制（forum.js 实测值）">6.2 论坛限制（<code>forum.js<\/code> 实测值）<\/h3>
<table>
<thead>
<tr>
<th>限制<\/th>
<th>值<\/th>
<th>触发时的提示<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>单条消息最大长度<\/td>
<td><strong>160 字<\/strong><\/td>
<td>「内容过长（最多 160 字）」<\/td>
<\/tr>
<tr>
<td>两次发言最小间隔<\/td>
<td><strong>1.2 秒<\/strong><\/td>
<td>「发送太频繁，请稍后再试」<\/td>
<\/tr>
<tr>
<td>每分钟发言上限<\/td>
<td><strong>20 条<\/strong><\/td>
<td>「本分钟发言过多，请稍后再试」<\/td>
<\/tr>
<tr>
<td>重复内容<\/td>
<td>60 秒内相同文本<\/td>
<td>「请勿重复发送相同内容」<\/td>
<\/tr>
<tr>
<td>消息总量保留<\/td>
<td>最近 <strong>300<\/strong> 条<\/td>
<td>超出自动丢弃最旧的<\/td>
<\/tr>
<\/tbody>
<\/table>
<hr />
<h2 id="sec-7" data-title="7. 好友系统：申请 / 同意 / 聊天 / 邀请">7. 好友系统：申请 / 同意 / 聊天 / 邀请<\/h2>
<h3 id="sec-7-1" data-title="7.1 Java 端界面结构">7.1 Java 端界面结构<\/h3>
<p>标题屏 →「好友」。三个区域：<\/p>
<table>
<thead>
<tr>
<th>区域<\/th>
<th>内容<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><strong>搜索框 + 搜索按钮<\/strong><\/td>
<td>输入用户名或 6 位编号，回车/点「搜索」<\/td>
<\/tr>
<tr>
<td><strong>搜索结果<\/strong><\/td>
<td>每条右侧有「申请」按钮<\/td>
<\/tr>
<tr>
<td><strong>好友列表<\/strong><\/td>
<td>已建立好友，显示在线状态、最后一条聊天；每条右侧有「邀请进房间」<\/td>
<\/tr>
<tr>
<td><strong>聊天区<\/strong><\/td>
<td>选中好友后显示历史消息；底部输入框 + 「发送」<\/td>
<\/tr>
<\/tbody>
<\/table>
<p>未登录时点「好友」→ 自动先弹<strong>登录面板<\/strong>（与网页端同一套账号）。<\/p>
<h3 id="sec-7-2" data-title="7.2 好友申请完整流程（需对方同意）">7.2 好友申请完整流程（需对方同意）<\/h3>
<p>这是本次新增的流程，走<strong>新接口<\/strong>，不影响网页端：<\/p>
<pre><code>A（Java）                          服务端                     B（Java）
  │ 搜索 B 的编号/用户名              │                          │
  │ 点「申请」 POST /api/friends/    │                          │
  │ request {query} ───────────────►│ 创建 db.requests 记录    │
  │                                  │ 推 friend-request 事件 ────►│
  │ ◄── {ok:true} ───────────────────│                          │ 弹出【好友申请弹窗】
  │                                  │                          │ （模态，游戏暂停）
  │                                  │◄── POST /api/friends/ ───│ 点「同意」
  │                                  │    request-reply         │
  │                                  │    {msgId, accept:true}  │
  │                                  │── 建立双向好友关系 ──────►│
  │ ◄── 提示「已同意」聊天消息 ───────│                          │
<\/code><\/pre>
<table>
<thead>
<tr>
<th>步骤<\/th>
<th>说明<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>1<\/td>
<td>A 在「搜索添加」输入 B 的用户名或 6 位编号 → 点「<strong>申请<\/strong>」<\/td>
<\/tr>
<tr>
<td>2<\/td>
<td>B 立刻收到<strong>好友申请弹窗<\/strong>（模态，游戏暂停）→ 「同意」或「拒绝」<\/td>
<\/tr>
<tr>
<td>3<\/td>
<td><strong>30 秒<\/strong>不处理自动关闭并视为拒绝（与网页端 45 秒语义一致，避免申请悬挂）<\/td>
<\/tr>
<tr>
<td>4<\/td>
<td><strong>同意后双方才成为好友<\/strong>；拒绝或超时不建立任何关系<\/td>
<\/tr>
<tr>
<td>5<\/td>
<td>A 会收到「已同意 / 已拒绝」的聊天提示<\/td>
<\/tr>
<tr>
<td>6<\/td>
<td>同一对用户<strong>重复申请会被服务端拒绝<\/strong>（提示「已发送过申请，等待对方确认」）<\/td>
<\/tr>
<\/tbody>
<\/table>
<blockquote>
<p>实现要点：申请与「直接加好友」是<strong>两套独立接口<\/strong>。
- <code>/api/friends/add<\/code> —— 直接加，立即生效（网页端原有语义，保持不变）
- <code>/api/friends/request<\/code> / <code>/requests<\/code> / <code>/request-reply<\/code> —— 申请流程（Java 端用）
服务端 <code>db.requests<\/code> 数组存待处理申请，<code>accounts.json<\/code> 里持久化。<\/p>
<\/blockquote>
<h3 id="sec-7-3" data-title="7.3 聊天">7.3 聊天<\/h3>
<ul>
<li>选中好友 → 底部输入框 → Enter 或点「发送」。<\/li>
<li>对方在线时<strong>实时收到<\/strong>（服务端 WebSocket <code>role=friend<\/code> 通道推送 <code>friend-chat<\/code>）。<\/li>
<li>聊天记录从服务端拉取，<strong>重启客户端不丢<\/strong>。<\/li>
<li>限流：发言过于频繁会返回「发言太频繁」。<\/li>
<\/ul>
<h3 id="sec-7-4" data-title="7.4 房间邀请（双向发起）">7.4 房间邀请（双向发起）<\/h3>
<p><strong>Java 端发起<\/strong>：
1. 好友面板 → 选中好友 → 底部<strong>房间邀请码<\/strong>输入框填房间码 → 点「邀请进房间」。
2. 房间码留空时<strong>自动使用本机上报的局域网房间码<\/strong>（需已「开放到局域网」并开启上报）。
3. 对方收到<strong>房间邀请弹窗<\/strong>（带房间码与世界名）→ 接受即加入。<\/p>
<p><strong>网页端发起<\/strong>：好友面板 → 选中好友 →「邀请…」→ 对方 Java 端同样弹邀请确认框。<\/p>
<p><strong>前置条件（服务端校验）<\/strong>：
- 双方<strong>必须是好友<\/strong>；
- 对方<strong>必须在线<\/strong>（不在线返回「对方不在线」）；
- 房间码必须有效。<\/p>
<p>接口：<code>POST /api/friends/invite<\/code>（参数 <code>to<\/code> / <code>code<\/code> / <code>world<\/code>）、<code>POST /api/friends/invite-reply<\/code>。<\/p>
<h3 id="sec-7-5" data-title="7.5 两种「加好友」的区别（重要）">7.5 两种「加好友」的区别（重要）<\/h3>
<table>
<thead>
<tr>
<th>端<\/th>
<th>按钮<\/th>
<th>接口<\/th>
<th>是否需对方同意<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>网页端<\/td>
<td>「添加」<\/td>
<td><code>/api/friends/add<\/code><\/td>
<td><strong>否<\/strong>，立即生效<\/td>
<\/tr>
<tr>
<td>Java 端<\/td>
<td>「申请」<\/td>
<td><code>/api/friends/request<\/code><\/td>
<td><strong>是<\/strong>，走弹窗确认<\/td>
<\/tr>
<\/tbody>
<\/table>
<p>两者最终都会建立双向好友关系，只是确认环节不同。这是刻意设计：<strong>不改动网页端既有行为，零回归<\/strong>。<\/p>
<hr />
<h2 id="sec-8" data-title="8. 双向房间：完整走通两条路">8. 双向房间：完整走通两条路<\/h2>
<h3 id="sec-8-1" data-title="8.1 方向 A：Java 局域网房间 → 网页端">8.1 方向 A：Java 局域网房间 → 网页端<\/h3>
<p><strong>Java 玩家<\/strong>：<\/p>
<ol>
<li>标题屏 →「设置」→ 填<strong>服务端地址<\/strong>（和网页端同一个）→ 开启「<strong>上报局域网房间<\/strong>」→ 填<strong>对外地址<\/strong>（或留空自动探测）→ 保存。<\/li>
<li>进入单人游戏 → 「开放到局域网」（默认端口 25565）。<\/li>
<li>模组自动上报：<code>POST /api/rooms/java/register<\/code>，随后<strong>每 20 秒心跳续租<\/strong>一次
   （服务端 <code>JAVA_ROOM_TTL<\/code> 默认 90 秒，所以正常不会掉线）。<\/li>
<li>关闭游戏时自动 <code>POST /api/rooms/java/unregister<\/code> 注销。<\/li>
<\/ol>
<p><strong>网页玩家<\/strong>：<\/p>
<p>多人游戏 →「Java 局域网房间」面板 → 点「加入」（或「复制地址」贴到自己的 MC 客户端）。<\/p>
<p><strong>前提<\/strong>：双方在同一局域网且互通。不在同网段时，用第 9 章的内网穿透，
或让 Java 玩家在「对外地址」里填公网可达地址。<\/p>
<h3 id="sec-8-2" data-title="8.2 方向 B：网页房间 → Java 多人游戏">8.2 方向 B：网页房间 → Java 多人游戏<\/h3>
<p><strong>Java 玩家<\/strong>：<\/p>
<ol>
<li><strong>先启动本地门面控制面<\/strong>（另开一个终端，保持运行）：<\/li>
<\/ol>
<p><code>bash
   cd 方块世界-联机版/bridge
   bash launch-gate.sh<\/code>
   输出：
   <code>启动 JavaGate 门面控制面…
     控制面:  http://127.0.0.1:8755
     门面端口: 28755 起，每房间 +1
     中继:     ws://localhost:3000<\/code><\/p>
<ol start="2">
<li>启动 MC →「多人游戏」→ 点「<strong>方域纪元房间<\/strong>」按钮（多人游戏界面右下角注入）。<\/li>
<li>列表里每条显示：
   - <code>[网页]<\/code>（青色）或 <code>[局域网]<\/code>（橙色）标签 + 房间名
   - <code>邀请码 XXXXXX<\/code>
   - 若服务端配了 <code>WEB_GATE_HOST<\/code>，还会显示直连地址（绿色）
   - 右侧「加入」按钮<\/li>
<li>
<p>点「加入」，模组内部流程：
   - 先 <code>POST http://127.0.0.1:8755/gate/open {"code":"XXXXXX"}<\/code>；
   - 门面管理器为该房间码<strong>按需拉起<\/strong>一个 <code>JavaGate<\/code> 实例（监听 <code>127.0.0.1:28755<\/code> 起某端口）；
   - 拿到地址后用原版 <code>ConnectScreen.startConnecting(...)<\/code> 连接；
   - <strong>同一房间码重复加入会复用同一门面<\/strong>（不重复起进程）；
   - 门面连不上时回退到服务端下发的直连地址（若配置了 <code>WEB_GATE_HOST<\/code>）。<\/p>
<\/li>
<li>
<p><strong>门面空闲 120 秒<\/strong>且无会话会自动回收端口。<\/p>
<\/li>
<\/ol>
<p><strong>网页玩家<\/strong>：正常开房即可，不需要任何额外操作。<\/p>
<p><strong>找不到房间时<\/strong>：点右上角「刷新」。列表为空时页面会提示：<\/p>
<blockquote>
<p>暂无房间 / 在网页端「多人游戏」开房后，点右上角刷新 / 在 Java 版开「开放到局域网」后，也会出现在这里<\/p>
<\/blockquote>
<h3 id="sec-8-3" data-title="8.3 手工验证门面（不启动 MC）">8.3 手工验证门面（不启动 MC）<\/h3>
<pre><code class="language-bash"># 为房间码开一个门面
curl -X POST http://127.0.0.1:8755/gate/open \\
  -H 'Content-Type: application/json' -d '{&quot;code&quot;:&quot;TEST1234&quot;}'
# → {&quot;ok&quot;:true,&quot;addr&quot;:&quot;127.0.0.1:28755&quot;,&quot;port&quot;:28755,&quot;code&quot;:&quot;TEST1234&quot;}

# 确认端口在监听
node -e &quot;const net=require('net');const s=net.connect(28755,'127.0.0.1');\\
s.on('connect',()=&gt;{console.log('门面在监听');s.destroy();process.exit(0)});\\
s.on('error',e=&gt;{console.log('失败:',e.message);process.exit(1)})&quot;

# 关掉门面
curl -X POST http://127.0.0.1:8755/gate/close \\
  -H 'Content-Type: application/json' -d '{&quot;code&quot;:&quot;TEST1234&quot;}'

# 列出所有活跃门面
curl http://127.0.0.1:8755/gate/list
<\/code><\/pre>
<p>控制面日志出现这一行说明成功：<\/p>
<pre><code>[gate-mgr] 已为房间 TEST1234 打开门面 127.0.0.1:28755 → ws://localhost:3000
<\/code><\/pre>
<h3 id="sec-8-4" data-title="8.4 单房间门面（调试用，绕过控制面）">8.4 单房间门面（调试用，绕过控制面）<\/h3>
<pre><code class="language-bash">cd bridge
ROOM_CODE=TEST1234 RELAY=ws://localhost:3000 MC_PORT=25565 node javagate.js
<\/code><\/pre>
<p>然后 MC「添加服务器」填 <code>localhost:25565<\/code> 即可。<\/p>
<hr />
<h2 id="sec-9" data-title="9. 公网与集中式部署">9. 公网与集中式部署<\/h2>
<h3 id="sec-9-1" data-title="9.1 集中式门面（不让每个玩家装 Node）">9.1 集中式门面（不让每个玩家装 Node）<\/h3>
<p>服务端机器：<\/p>
<pre><code class="language-bash">cd bridge
GATE_CTRL_PORT=8755 GATE_BASE_PORT=28755 RELAY=ws://127.0.0.1:3000 bash launch-gate.sh
<\/code><\/pre>
<p>服务端：<\/p>
<pre><code class="language-bash">WEB_GATE_HOST=relay.example.com WEB_GATE_PORT=28755 npm start
<\/code><\/pre>
<p>此时 <code>RoomListScreen<\/code> 优先用服务端下发的直连地址，失败再回退本地门面。<\/p>
<h3 id="sec-9-2" data-title="9.2 内网穿透">9.2 内网穿透<\/h3>
<p>Java 互联端走<strong>裸 TCP<\/strong>，普通 HTTP/WS 网关无法转发。三种选择：<\/p>
<table>
<thead>
<tr>
<th>方案<\/th>
<th>适用场景<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>frp<\/code><\/td>
<td>有自己的 VPS，最灵活<\/td>
<\/tr>
<tr>
<td><code>ngrok<\/code><\/td>
<td>快速试用<\/td>
<\/tr>
<tr>
<td><code>playit.gg<\/code><\/td>
<td>免账号起步<\/td>
<\/tr>
<\/tbody>
<\/table>
<p><strong>需要转发的端口<\/strong>：
- <strong>3000<\/strong> —— 中继服务端（网页 + WS + API）
- <strong>28755<\/strong>（或你设的 <code>GATE_BASE_PORT<\/code>）—— 门面 TCP（MC 客户端直连）<\/p>
<h3 id="sec-9-3" data-title="9.3 公网安全清单">9.3 公网安全清单<\/h3>
<ul>
<li>✅ <strong>一定要设 <code>ROOM_TOKEN<\/code><\/strong>。不设的话，任何人都能往统一目录灌入假房间。<\/li>
<li>✅ 用防火墙限制 3000 端口来源。<\/li>
<li>✅ 论坛大厅有内容审核与速率限制，但仍建议配合 <code>ROOM_TOKEN<\/code>。<\/li>
<li>⚠️ <strong>中继房间没有密码机制，房间码即凭证<\/strong>。不要用有价值的存档开公网房间。<\/li>
<li>⚠️ <code>WEB_GATE_HOST<\/code> 若指向公网，等价于把 MC 门面暴露到公网，考虑用 frp 绑定 + 访问控制。<\/li>
<\/ul>
<hr />
<h2 id="sec-10" data-title="10. 全部接口与命令行速查">10. 全部接口与命令行速查<\/h2>
<h3 id="sec-10-1" data-title="10.1 服务端 API 一览">10.1 服务端 API 一览<\/h3>
<table>
<thead>
<tr>
<th>方法<\/th>
<th>路径<\/th>
<th>鉴权<\/th>
<th>说明<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>GET<\/td>
<td><code>/api/forum?since=N<\/code><\/td>
<td>否<\/td>
<td>论坛消息（增量拉取）<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/forum<\/code><\/td>
<td>否<\/td>
<td>发布消息（<code>kind<\/code>: <code>chat<\/code> / <code>recruit<\/code>），限长 160<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/account/register<\/code><\/td>
<td>否<\/td>
<td>注册，返回 <code>token<\/code><\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/account/login<\/code><\/td>
<td>否<\/td>
<td>登录，返回 <code>token<\/code><\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/account/logout<\/code><\/td>
<td>否<\/td>
<td>登出<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/account/me<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>当前账号（含 6 位编号）<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/friends<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>好友列表<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/friends/search?q=<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>搜索用户（用户名或编号）<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/add<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td><strong>直接<\/strong>加好友，立即生效（网页端语义）<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/request<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td><strong>发起好友申请<\/strong>（Java 端）<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/friends/requests<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>待处理的好友申请列表<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/request-reply<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>回应申请 <code>{msgId, accept}<\/code><\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/remove<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>删好友<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/friends/chat?with=&lt;id&gt;<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>拉聊天记录<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/chat<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>发好友消息<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/invite<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>房间邀请 <code>{to, code, world}<\/code><\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/friends/invite-reply<\/code><\/td>
<td><code>X-Token<\/code><\/td>
<td>邀请回应<\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/api/rooms<\/code><\/td>
<td>否<\/td>
<td><strong>统一房间目录<\/strong>（<code>kind=web<\/code> 与 <code>kind=java<\/code>）<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/rooms/java/register<\/code><\/td>
<td><code>x-room-token<\/code><\/td>
<td>上报 Java 房间（同 code 重复上报=更新）<\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/api/rooms/java/unregister<\/code><\/td>
<td><code>x-room-token<\/code><\/td>
<td>注销 Java 房间<\/td>
<\/tr>
<\/tbody>
<\/table>
<p><strong>鉴权约定<\/strong>：账号相关用请求头 <code>X-Token<\/code>；房间上报用请求头 <code>x-room-token<\/code>。<\/p>
<h3 id="sec-10-2" data-title="10.2 房间目录接口返回示例">10.2 房间目录接口返回示例<\/h3>
<pre><code class="language-json">{
  &quot;ok&quot;: true,
  &quot;rooms&quot;: [
    {
      &quot;kind&quot;: &quot;web&quot;,
      &quot;code&quot;: &quot;K3M7QP&quot;,
      &quot;name&quot;: &quot;生存小窝&quot;,
      &quot;host&quot;: &quot;Steve&quot;,
      &quot;addr&quot;: &quot;&quot;,
      &quot;port&quot;: 0,
      &quot;players&quot;: 2,
      &quot;max&quot;: 8,
      &quot;protocol&quot;: 769,
      &quot;build&quot;: &quot;2026.10.24.7&quot;
    },
    {
      &quot;kind&quot;: &quot;java&quot;,
      &quot;code&quot;: &quot;7F2D9A&quot;,
      &quot;name&quot;: &quot;方域纪元房间&quot;,
      &quot;host&quot;: &quot;Alex&quot;,
      &quot;addr&quot;: &quot;192.168.1.5&quot;,
      &quot;port&quot;: 25565,
      &quot;players&quot;: 1,
      &quot;max&quot;: 8,
      &quot;protocol&quot;: 769,
      &quot;build&quot;: &quot;1.21.4&quot;
    }
  ]
}
<\/code><\/pre>
<p><strong>排序规则<\/strong>：<code>kind=web<\/code> 的房间<strong>优先<\/strong>排在前面。<code>listPayload()<\/code> 有 16KB 体积上限保护，
超出时会截断，避免超出引擎接收限制。<\/p>
<h3 id="sec-10-3" data-title="10.3 门面控制面接口">10.3 门面控制面接口<\/h3>
<table>
<thead>
<tr>
<th>方法<\/th>
<th>路径<\/th>
<th>请求体<\/th>
<th>响应<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>POST<\/td>
<td><code>/gate/open<\/code><\/td>
<td><code>{"code":"XXXXXX","relay":"ws://..."}<\/code>（relay 可选）<\/td>
<td><code>{"ok":true,"addr":"127.0.0.1:28755","port":28755,"code":"XXXXXX","reused":false}<\/code><\/td>
<\/tr>
<tr>
<td>POST<\/td>
<td><code>/gate/close<\/code><\/td>
<td><code>{"code":"XXXXXX"}<\/code><\/td>
<td><code>{"ok":true}<\/code><\/td>
<\/tr>
<tr>
<td>GET<\/td>
<td><code>/gate/list<\/code><\/td>
<td>—<\/td>
<td>活跃门面列表<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-10-4" data-title="10.4 门面环境变量">10.4 门面环境变量<\/h3>
<table>
<thead>
<tr>
<th>变量<\/th>
<th>默认<\/th>
<th>说明<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>GATE_CTRL_PORT<\/code><\/td>
<td>8755<\/td>
<td>控制面端口<\/td>
<\/tr>
<tr>
<td><code>GATE_BASE_PORT<\/code><\/td>
<td>28755<\/td>
<td>门面起始端口，每房间 +1<\/td>
<\/tr>
<tr>
<td><code>GATE_MAX_PORTS<\/code><\/td>
<td>32<\/td>
<td>最大并发门面数<\/td>
<\/tr>
<tr>
<td><code>GATE_IDLE_TTL<\/code><\/td>
<td>120000<\/td>
<td>空闲回收毫秒<\/td>
<\/tr>
<tr>
<td><code>RELAY<\/code><\/td>
<td>ws://localhost:3000<\/td>
<td>中继地址<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-10-5" data-title="10.5 单房间 javagate 环境变量">10.5 单房间 javagate 环境变量<\/h3>
<table>
<thead>
<tr>
<th>变量<\/th>
<th>默认<\/th>
<th>说明<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>MC_HOST<\/code><\/td>
<td>127.0.0.1<\/td>
<td>监听地址<\/td>
<\/tr>
<tr>
<td><code>MC_PORT<\/code><\/td>
<td>25565<\/td>
<td>监听端口<\/td>
<\/tr>
<tr>
<td><code>ROOM_CODE<\/code><\/td>
<td>TEST1234<\/td>
<td>接入的房间码<\/td>
<\/tr>
<tr>
<td><code>RELAY<\/code><\/td>
<td>ws://localhost:3000<\/td>
<td>中继地址<\/td>
<\/tr>
<tr>
<td><code>VIEW_DIST<\/code><\/td>
<td>视距<\/td>
<td>视距（2–16）<\/td>
<\/tr>
<tr>
<td><code>MOTD<\/code><\/td>
<td>欢迎语<\/td>
<td>服务器 MOTD<\/td>
<\/tr>
<tr>
<td><code>DEBUG<\/code><\/td>
<td>未设<\/td>
<td>设 <code>1<\/code> 打开调试日志<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-10-6" data-title="10.6 常用日志查询">10.6 常用日志查询<\/h3>
<pre><code class="language-bash"># Java 端模组日志
tail -f ~/.fangcraft/logs/latest.log | grep -i fangyu
# Windows: %appdata%\\.fangcraft\\logs\\latest.log

# 门面控制面
cd bridge &amp;&amp; bash launch-gate.sh   # 观察 &quot;已为房间 XXX 打开门面&quot; 日志
<\/code><\/pre>
<hr />
<h2 id="sec-11" data-title="11. 故障排查手册（按症状索引）">11. 故障排查手册（按症状索引）<\/h2>
<h3 id="sec-11-1" data-title="11.1 Java 端看不到任何按钮">11.1 Java 端看不到任何按钮<\/h3>
<ul>
<li>确认装了 <strong>Forge 1.21.4<\/strong>，且 MC 版本<strong>完全一致<\/strong>（1.21.4，不是 1.21.1 / 1.21.3）。<\/li>
<li>看日志 <code>logs/latest.log<\/code> 搜 <code>fangyu<\/code>：<\/li>
<li><code>Mod file ... failed to load<\/code> → jar 损坏或与 Forge 版本不匹配。<\/li>
<li><code>Missing or unsupported mandatory dependencies<\/code> → 缺依赖。<\/li>
<li>确认 <code>mods<\/code> 目录里<strong>没有旧版本残留<\/strong>（两个版本同时存在会导致加载失败）。<\/li>
<\/ul>
<h3 id="sec-11-2" data-title="11.2 「方域纪元房间」列表是空的">11.2 「方域纪元房间」列表是空的<\/h3>
<p>按顺序排查：<\/p>
<ol>
<li>网页端<strong>确实开了房<\/strong>吗？（房主在线、房间未过期）<\/li>
<li>Java 端点右上角「<strong>刷新<\/strong>」。<\/li>
<li>模组「设置」里的<strong>服务端地址<\/strong>对吗？—— 必须和网页端<strong>同一个服务端<\/strong>。<\/li>
<li>网络通不通：在<strong>浏览器<\/strong>里打开 <code>http://&lt;模组设置里的地址&gt;/api/rooms<\/code>，
   能看到房间列表就说明网络通、房间存在。<\/li>
<li>若网页端房间在列表里但点加入失败 → 见 11.5。<\/li>
<\/ol>
<h3 id="sec-11-3" data-title="11.3 点「加入」后一直转圈连不上">11.3 点「加入」后一直转圈连不上<\/h3>
<ol>
<li><code>launch-gate.sh<\/code> 起了吗？控制面默认 <code>127.0.0.1:8755<\/code>。
   <code>bash
   curl http://127.0.0.1:8755/gate/list<\/code><\/li>
<li>控制面日志有没有 <code>[gate-mgr] 已为房间 XXX 打开门面<\/code>？
   - 没有 → 模组请求没到，或房间码不对。检查控制面是否监听了别的端口。<\/li>
<li>端口冲突：换 <code>GATE_BASE_PORT=28855<\/code>。<\/li>
<li>门面起来了但进不去世界 → <strong>relay 没通<\/strong>。确认 <code>RELAY<\/code> 和服务端一致：
   服务端不在本机时必须 <code>RELAY=ws://&lt;服务端IP&gt;:3000<\/code>。<\/li>
<li>门面日志出现 relay 连接失败 → 中继 URL 写错或服务端没启动。<\/li>
<\/ol>
<h3 id="sec-11-4" data-title="11.4 Java 房间没出现在网页端">11.4 Java 房间没出现在网页端<\/h3>
<ol>
<li>模组「设置」里<strong>「上报局域网房间」是否已开启<\/strong>（默认关闭）。<\/li>
<li>开启后要<strong>重新开一次单人游戏并「开放到局域网」<\/strong>才触发上报。<\/li>
<li>服务端设了 <code>ROOM_TOKEN<\/code>？模组「上报口令」必须填<strong>完全相同<\/strong>的值，否则 401 静默失败。<\/li>
<li>房间 90 秒无心跳会消失——模组每 20 秒心跳一次，正常不会掉。掉线多为游戏崩溃/退出。<\/li>
<li>网页端面板只显示 <code>kind=java<\/code>，记得点面板上的「刷新」。<\/li>
<\/ol>
<h3 id="sec-11-5" data-title="11.5 网页端能看到房间但点「加入」失败">11.5 网页端能看到房间但点「加入」失败<\/h3>
<ul>
<li><strong>不在同一局域网<\/strong>？内网 IP 不通。改用第 9 章的穿透方案。<\/li>
<li>Java 玩家「对外地址」填错了 —— 应填<strong>对方能访问到的 IP<\/strong>，不能填 <code>127.0.0.1<\/code>。<\/li>
<li>防火墙没放行 MC 端口（默认 <strong>25565<\/strong>）。<\/li>
<li>Java 玩家关掉了单人游戏 → 局域网房间已失效。<\/li>
<\/ul>
<h3 id="sec-11-6" data-title="11.6 好友申请弹窗没弹出来">11.6 好友申请弹窗没弹出来<\/h3>
<ul>
<li>双方都得<strong>登录<\/strong>（未登录点「好友」会先弹登录面板）。<\/li>
<li>必须用「搜索添加 → <strong>申请<\/strong>」按钮。<\/li>
<li>被申请方需<strong>在线且在游戏内<\/strong>（弹窗在主线程处理，游戏中也会弹）。<\/li>
<li>30 秒无操作自动视为拒绝。<\/li>
<li>服务端版本过老（没有 <code>/api/friends/request<\/code>）→ 返回「未找到」。更新服务端即可。<\/li>
<li>检查服务端 <code>accounts.json<\/code> 里 <code>requests<\/code> 数组是否被意外清空。<\/li>
<\/ul>
<h3 id="sec-11-7" data-title="11.7 点了「申请」但对方没反应">11.7 点了「申请」但对方没反应<\/h3>
<ul>
<li>确认对方在<strong>同一个服务端<\/strong>（模组「设置」的服务端地址 = 网页端地址）。<\/li>
<li>对方离线时申请<strong>仍会创建<\/strong>，但弹窗要等对方上线才会看到。<\/li>
<li>重复申请会被拒（提示「已发送过申请，等待对方确认」）——这是正常防刷。<\/li>
<\/ul>
<h3 id="sec-11-8" data-title="11.8 启动门面报 EADDRINUSE">11.8 启动门面报 <code>EADDRINUSE<\/code><\/h3>
<pre><code class="language-bash">lsof -i :28755              # macOS / Linux
netstat -ano | findstr 28755   # Windows
<\/code><\/pre>
<p>或直接换端口：<\/p>
<pre><code class="language-bash">GATE_BASE_PORT=28855 bash launch-gate.sh
<\/code><\/pre>
<p>注意：换端口后模组不需要改（它是通过控制面动态拿地址的）。<\/p>
<h3 id="sec-11-9" data-title="11.9 论坛消息两端不同步">11.9 论坛消息两端不同步<\/h3>
<ul>
<li>确认<strong>同一个服务端<\/strong>。<\/li>
<li>论坛有速率限制与内容审核：超过 160 字会被拒；1.2 秒内连发或一分钟超 20 条会被拒。<\/li>
<li>消息是<strong>增量拉取<\/strong>的（<code>/api/forum?since=N<\/code>），重新打开面板可拿到全量。<\/li>
<\/ul>
<h3 id="sec-11-10" data-title="11.10 账号登录失败 / 反复要求登录">11.10 账号登录失败 / 反复要求登录<\/h3>
<p><strong>账号规则<\/strong>（<code>account.js<\/code> 正则 <code>^[\\w\\u4e00-\\u9fa5.-]{2,16}$<\/code>）：
- 用户名 <strong>2–16 位<\/strong>，允许中英文 / 数字 / 下划线 <code>_<\/code> / 点 <code>.<\/code> / 连字符 <code>-<\/code>。
- 密码 <strong>4–64 位<\/strong>。<\/p>
<p><strong>限流<\/strong>（<code>account.js<\/code>）：
| 接口组 | 上限 | 窗口 | 提示 |
|---|---|---|---|
| 注册 / 登录 | 每 IP <strong>30<\/strong> 次 | <strong>10 秒<\/strong> | 「操作过于频繁，请稍后再试」 |
| 好友聊天 | 每账号 <strong>12<\/strong> 条 | <strong>10 秒<\/strong> | 「发言太频繁」 |<\/p>
<ul>
<li>服务端 <code>accounts.json<\/code> 损坏 → 会话读不出来。检查 <code>build/win-app/accounts.json<\/code> 是否合法 JSON。<\/li>
<li>退出登录是<strong>就地恢复表单<\/strong>，不刷新页面（刷新会中断正在进行的游戏/联机）。<\/li>
<\/ul>
<h3 id="sec-11-11" data-title="11.11 导出的存档没有弹出下载">11.11 导出的存档没有弹出下载<\/h3>
<p>这是历史问题，已修复，根因见 <a href="导出存档无下载-根因分析.md"><code>导出存档无下载-根因分析.md<\/code><\/a>。
两层原因：<\/p>
<ol>
<li>导出是<strong>异步<\/strong>完成的，旧代码在完成后检查 <code>navigator.userActivation<\/code>，
   此时用户手势早已失效 → 直接拒绝下载。已移除该检查。<\/li>
<li><code>game/base.js<\/code> 有个<strong>全局 anchor 点击代理<\/strong>会 <code>preventDefault()<\/code> 吞掉下载点击。
   已改为放行 Blob 下载链接。<\/li>
<\/ol>
<p>现在导出后浏览器会直接触发下载，部分受限环境（iOS Safari / iframe sandbox 缺
<code>allow-downloads<\/code>）还会额外显示一个可见的「点击保存存档：xxx」兜底链接。<\/p>
<hr />
<h2 id="sec-12" data-title="12. 源码结构与二次开发">12. 源码结构与二次开发<\/h2>
<h3 id="sec-12-1" data-title="12.1 文件索引">12.1 文件索引<\/h3>
<table>
<thead>
<tr>
<th>文件<\/th>
<th>作用<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>server.js<\/code><\/td>
<td>中继服务端（静态站 + <code>/__mp<\/code> + 统一房间目录 + API）<\/td>
<\/tr>
<tr>
<td><code>build/win-app/server.js<\/code><\/td>
<td>部署版服务端（与上<strong>行为一致<\/strong>，有 parity 测试守护）<\/td>
<\/tr>
<tr>
<td><code>build/win-app/account.js<\/code><\/td>
<td>账号 / 好友 / 申请 / 邀请逻辑<\/td>
<\/tr>
<tr>
<td><code>build/win-app/electron-pkg/resources/app/account.js<\/code><\/td>
<td>打包应用内的 account.js 副本（<strong>改动 account.js 后需同步<\/strong>）<\/td>
<\/tr>
<tr>
<td><code>forum.js<\/code><\/td>
<td>论坛消息存储、审核、限流<\/td>
<\/tr>
<tr>
<td><code>game/assets/entry-v2.js<\/code><\/td>
<td>引擎入口（含导出存档修复）<\/td>
<\/tr>
<tr>
<td><code>game/assets/mp-ui.js<\/code><\/td>
<td>网页端 UI 注入：论坛、账号/好友面板、Java 房间面板<\/td>
<\/tr>
<tr>
<td><code>bridge/javagate.js<\/code><\/td>
<td><strong>核心桥<\/strong>：假扮 MC 1.21.4 服务端，双向帧翻译<\/td>
<\/tr>
<tr>
<td><code>bridge/javagate-reverse.js<\/code><\/td>
<td><strong>动态门面管理器<\/strong>：按房间拉起门面 + HTTP 控制面<\/td>
<\/tr>
<tr>
<td><code>bridge/launch-gate.sh<\/code><\/td>
<td>本地门面控制面启动脚本<\/td>
<\/tr>
<tr>
<td><code>bridge/test-reverse.js<\/code><\/td>
<td>门面管理器回归测试<\/td>
<\/tr>
<tr>
<td><code>bridge/test-translate.js<\/code><\/td>
<td>协议翻译回归测试<\/td>
<\/tr>
<tr>
<td><code>javamod/<\/code><\/td>
<td>Forge 模组工程<\/td>
<\/tr>
<tr>
<td><code>tests/test_rooms_dir*.js<\/code><\/td>
<td>房间目录测试<\/td>
<\/tr>
<tr>
<td><code>tests/test-friend-request.js<\/code><\/td>
<td>好友申请流程测试<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-12-2" data-title="12.2 模组类结构">12.2 模组类结构<\/h3>
<table>
<thead>
<tr>
<th>类<\/th>
<th>职责<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td><code>LinkBridgeMod<\/code><\/td>
<td>模组入口。标题屏注入「论坛大厅」「好友」「设置」；多人游戏界面注入「方域纪元房间」<\/td>
<\/tr>
<tr>
<td><code>ModConfig<\/code><\/td>
<td>配置读写（<code>config/fangyulinkbridge.json<\/code>）<\/td>
<\/tr>
<tr>
<td><code>ClientEventHandler<\/code><\/td>
<td>WebSocket 实时事件 → UI 弹窗（好友申请、房间邀请、聊天、上下线）<\/td>
<\/tr>
<tr>
<td><code>net/ApiClient<\/code><\/td>
<td>HTTP 客户端（支持自定义头，如 <code>x-room-token<\/code>）<\/td>
<\/tr>
<tr>
<td><code>net/LinkBridgeService<\/code><\/td>
<td>业务封装：论坛、好友、房间列表、事件分发<\/td>
<\/tr>
<tr>
<td><code>net/FriendSocket<\/code><\/td>
<td>好友实时通道（WebSocket）<\/td>
<\/tr>
<tr>
<td><code>net/LanRoomPublisher<\/code><\/td>
<td>局域网上报/注销 + 20 秒心跳 + 本机 IP 探测<\/td>
<\/tr>
<tr>
<td><code>gui/ForumScreen<\/code><\/td>
<td>论坛大厅<\/td>
<\/tr>
<tr>
<td><code>gui/FriendsScreen<\/code><\/td>
<td>好友面板（列表/搜索/申请/聊天/邀请）<\/td>
<\/tr>
<tr>
<td><code>gui/FriendRequestPopup<\/code><\/td>
<td>好友申请 &amp; 房间邀请弹窗（模态）<\/td>
<\/tr>
<tr>
<td><code>gui/LoginScreen<\/code><\/td>
<td>登录面板<\/td>
<\/tr>
<tr>
<td><code>gui/RoomListScreen<\/code><\/td>
<td>「方域纪元房间」列表（多人游戏界面入口）<\/td>
<\/tr>
<tr>
<td><code>gui/SettingsScreen<\/code><\/td>
<td>设置界面（服务端地址/上报开关/对外地址/房间名/口令）<\/td>
<\/tr>
<\/tbody>
<\/table>
<h3 id="sec-12-3" data-title="12.3 改 account.js 时的同步清单">12.3 改 account.js 时的同步清单<\/h3>
<p><code>build/win-app/account.js<\/code> 有<strong>两个副本<\/strong>：<\/p>
<pre><code class="language-bash">cp build/win-app/account.js build/win-app/electron-pkg/resources/app/account.js
diff -q build/win-app/account.js build/win-app/electron-pkg/resources/app/account.js
<\/code><\/pre>
<p><code>server.js<\/code> 与 <code>build/win-app/server.js<\/code> 的房间目录逻辑必须一致，
由 <code>tests/test_rooms_dir_parity.js<\/code> 守护：<\/p>
<pre><code class="language-bash">node tests/test_rooms_dir_parity.js
<\/code><\/pre>
<hr />
<h2 id="sec-13" data-title="13. 测试与验收清单">13. 测试与验收清单<\/h2>
<h3 id="sec-13-1" data-title="13.1 自动化测试">13.1 自动化测试<\/h3>
<pre><code class="language-bash">cd 方块世界-联机版

node tests/test_rooms_dir.js            # 统一房间目录（web+java 上报/更新/注销/排序/非法输入）50 项
node tests/test_rooms_dir_parity.js     # 根目录 vs win-app 部署版行为一致性
node tests/test_rooms_dir_winapp.js     # win-app 部署版房间目录 50 项
node tests/test-friend-request.js       # 好友申请流程（申请→确认）16 项
node bridge/test-reverse.js             # 反向桥接门面管理器（端口隔离/复用/回收/HTTP 控制面）6 项

cd bridge
node test-translate.js                 # 协议翻译回归 64 项
cd ..

python3 tests/test_export_world.py     # 存档导出下载专项 61 项（含真实 Playwright download 事件）
python3 tests/test_account.py          # 账号/好友原有行为回归 33 项
python3 tests/test_java_rooms_ui.py    # 网页端「Java 局域网房间」面板 15 项
<\/code><\/pre>
<p><strong>当前全部通过<\/strong>，合计约 <strong>286 项<\/strong>。<\/p>
<h3 id="sec-13-2" data-title="13.2 端到端联调（需 GPU 环境）">13.2 端到端联调（需 GPU 环境）<\/h3>
<pre><code class="language-bash">cd bridge
./e2e.sh TEST1234 15
<\/code><\/pre>
<p>真实开一个网页房 + MC bot 接入，验证帧双向流动。<\/p>
<h3 id="sec-13-3" data-title="13.3 人工验收清单">13.3 人工验收清单<\/h3>
<ul>
<li>[ ] 网页端标题屏能看到「论坛大厅」「账号」「好友」三个按钮<\/li>
<li>[ ] Java 端标题屏能看到「论坛大厅」「好友」「设置」三个按钮<\/li>
<li>[ ] Java 端多人游戏界面有「方域纪元房间」按钮<\/li>
<li>[ ] 网页端多人游戏界面出现「Java 局域网房间」面板<\/li>
<li>[ ] 网页端开房 → Java 端「方域纪元房间」列表能看到（<code>[网页]<\/code> 标签）<\/li>
<li>[ ] Java 端开局域网 + 开启上报 → 网页端面板能看到<\/li>
<li>[ ] Java 端点「加入」网页房间 → 真正进入网页世界（能看到网页玩家、移动、方块变化）<\/li>
<li>[ ] 网页端点「加入」Java 房间 → 真正进入 Java 世界<\/li>
<li>[ ] 论坛消息两端互见<\/li>
<li>[ ] A 搜 B 编号 → 申请 → B 弹窗 → 同意 → 双方好友列表都有对方<\/li>
<li>[ ] 好友聊天实时到达<\/li>
<li>[ ] A 邀请 B 进房间 → B 弹窗 → 接受后进入<\/li>
<li>[ ] 网页端加好友仍然<strong>立即生效<\/strong>（零回归）<\/li>
<li>[ ] 导出的存档能正常下载<\/li>
<\/ul>
<hr />
<h2 id="sec-14" data-title="附：常见问题速查表">附：常见问题速查表<\/h2>
<table>
<thead>
<tr>
<th>症状<\/th>
<th>最可能原因<\/th>
<th>第一步该做什么<\/th>
<\/tr>
<\/thead>
<tbody>
<tr>
<td>Java 端没按钮<\/td>
<td>Forge/MC 版本不对<\/td>
<td>检查 <code>latest.log<\/code> 搜 <code>fangyu<\/code><\/td>
<\/tr>
<tr>
<td>Java 端房间列表空<\/td>
<td>服务端地址填错<\/td>
<td>浏览器打开 <code>http://&lt;地址&gt;/api/rooms<\/code><\/td>
<\/tr>
<tr>
<td>点加入一直转圈<\/td>
<td>门面控制面没起<\/td>
<td><code>curl http://127.0.0.1:8755/gate/list<\/code><\/td>
<\/tr>
<tr>
<td>进房间但看不到人<\/td>
<td>RELAY 配错<\/td>
<td>看门面日志 relay 连接情况<\/td>
<\/tr>
<tr>
<td>Java 房间不上网页<\/td>
<td>上报开关没开<\/td>
<td>设置里开「上报局域网房间」并重开局域网<\/td>
<\/tr>
<tr>
<td>网页加 Java 失败<\/td>
<td>不在同一局域网<\/td>
<td>查防火墙 25565 + 「对外地址」<\/td>
<\/tr>
<tr>
<td>好友申请没弹窗<\/td>
<td>对方离线 / 服务端太老<\/td>
<td>对方上线再试；<code>curl /api/friends/requests<\/code> 验证<\/td>
<\/tr>
<tr>
<td>论坛不同步<\/td>
<td>不同服务端<\/td>
<td>核对两边服务端地址<\/td>
<\/tr>
<tr>
<td>存档不下载<\/td>
<td>已修复<\/td>
<td>升级 <code>entry-v2.js<\/code> + <code>base.js<\/code><\/td>
<\/tr>
<tr>
<td>门面 <code>EADDRINUSE<\/code><\/td>
<td>端口被占<\/td>
<td><code>GATE_BASE_PORT=28855<\/code><\/td>
<\/tr>
<\/tbody>
<\/table><\/main>
<\/div>`;
