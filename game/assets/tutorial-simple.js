/* 简洁教程内容：只有文字 + 图片，释义「怎样联机」
 * 载入方：mp-ui.js 的 openTutorialSimple()（教程选择页 → 简洁教程）
 * 图片放在 assets/tutorial-img/ 下（相对 index.html 的路径）。
 */
window.__TUTORIAL_SIMPLE_HTML = `
<div class="tsimple">
  <h1>怎样联机</h1>
  <p class="lead">两种联机方式：<b>网页版之间</b>，以及<b>网页版 ↔ Java 互联版</b>。看完这一页就能连上。</p>

  <h2>一、网页版之间联机</h2>
  <ol>
    <li><b>房主</b>：主界面点「多人游戏」→「开房间」，取到 6 位<b>邀请码</b>。</li>
    <li><b>访客</b>：同一界面把邀请码填进「代码」框 → 加入服务器；也可以在下方房间列表里直接点房间。</li>
    <li>房主页面在后台时，访客点「加入」会自动把房主拉回前台。</li>
  </ol>
  <figure>
    <img src="./assets/tutorial-img/t2-multiplayer.png" alt="多人游戏界面：公开房间列表" loading="lazy">
    <figcaption>「多人游戏」界面下方的「公开房间」列表：房主、世界名、邀请码、当前人数</figcaption>
  </figure>
  <p>同一屏幕里用<b>名称</b>和<b>代码</b>两个输入框加入：名称是你在游戏里的名字（保留物品要用同一个名字），代码就是房主的邀请码。</p>

  <h2>二、网页版 ↔ Java 版联机</h2>
  <p>Java 版玩家装上模组后，两端共用同一套<b>论坛</b>、<b>好友</b>和<b>房间目录</b>——这是跨端互通的基础。</p>

  <h3>1. Java 版开放房间</h3>
  <p>Java 版单人游戏里点「开放到局域网」，模组会自动把房间上报到服务器，不需要手动填任何东西。</p>

  <h3>2. 网页端看到 Java 房间</h3>
  <p>网页端主界面点「<b>Java 联机房间</b>」按钮（位于「退出游戏」正下方），就能看到所有 Java 版开着的局域网房间：房主、人数、版本、地址、邀请码。</p>
  <figure>
    <img src="./assets/tutorial-img/t3-javarooms.png" alt="Java 局域网房间列表" loading="lazy">
    <figcaption>Java 局域网房间列表：点「复制地址」或「复制邀请码」即可在 Java 客户端使用</figcaption>
  </figure>

  <h3>3. Java 版加入网页房间</h3>
  <p>Java 版多人游戏里进「<b>方域纪元房间</b>」，列表会同时列出网页房间和 Java 局域网房间，点「加入」直连（本地会自动拉起桥接门面）。</p>

  <h3>4. 论坛与好友互通</h3>
  <p>两端主界面都有「论坛大厅」和「好友」。Java 版在论坛里发的消息，网页端刷新后立刻能看到，反之亦然。</p>
  <figure>
    <img src="./assets/tutorial-img/t6-java-forum.png" alt="Java 版论坛大厅：网页端消息同步到 Java 版" loading="lazy">
    <figcaption>Java 版的论坛大厅——网页端发的消息，Java 版同样能实时看到</figcaption>
  </figure>
  <figure>
    <img src="./assets/tutorial-img/t4-title.png" alt="主界面：教程与 Java 联机房间入口" loading="lazy">
    <figcaption>主界面：「教程」「Java 联机房间」「论坛大厅」都在同一层，Java 联机房间在「退出游戏」下方</figcaption>
  </figure>

  <h2>三、常见问题</h2>
  <table>
    <tr><th>现象</th><th>怎么办</th></tr>
    <tr><td>Java 房间不出现在网页端</td><td>确认已装模组、已在游戏里「开放到局域网」，并检查模组「设置」里的服务器地址是否为本站点</td></tr>
    <tr><td>加入时提示「版本不兼容」</td><td>网页房间与 Java 房间协议不同。Java 版请进「方域纪元房间」列表加入，不要把地址填进网页端的邀请码框</td></tr>
    <tr><td>论坛一直加载不出来</td><td>确认服务器地址正确（浏览器能打开该地址即为正常）</td></tr>
    <tr><td>Java 版启动失败</td><td>需要 JDK 21 + Forge 1.21.4，并确认已安装对应 Java 版本</td></tr>
    <tr><td>房间列表一直是「正在刷新」</td><td>点下方「Refresh」手动刷新；仍为空说明服务端没收到房主上报</td></tr>
  </table>

  <p class="tsimple-more"><button type="button" class="tsimple-fullbtn" onclick="if(window.__openTutorialFull)window.__openTutorialFull()">查看完整教程（门面部署 / 协议 / 排错）›</button></p>
</div>
`;
