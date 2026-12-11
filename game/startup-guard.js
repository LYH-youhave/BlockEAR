/* Independent classic-script guard: still runs if the React module cannot load/parse. */
(function () {
  var report = { build: 'v11-startup-compatibility', stage: '应用入口尚未显示', events: [] };
  window.__GAME_BOOT_GUARD_REPORT__ = report;
  var root = document.getElementById('root');
  if (!root) return;
  var elapsed = 0;
  var stopped = false;
  function capture(event) {
    var target = event.target;
    report.events.push({
      message: event.message || '入口资源加载失败',
      source: event.filename || (target && target.getAttribute && (target.getAttribute('src') || target.getAttribute('href'))) || '',
      stack: (event.error && event.error.stack) || '',
      line: event.lineno || 0,
      column: event.colno || 0,
    });
    if (report.events.length > 20) report.events.shift();
  }
  window.addEventListener('error', capture, true);
  var timer = window.setInterval(function () {
    if (root.querySelector('#container') || root.querySelector('[data-testid="startup-error-message"]')) {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('error', capture, true);
      return;
    }
    if (!document.hidden) elapsed += 1000;
    if (elapsed < 60000 || stopped) return;
    stopped = true;
    window.clearInterval(timer);
    if (root.childNodes.length) return;
    var box = document.createElement('div');
    box.className = 'boot-guard';
    var title = document.createElement('h1');
    title.textContent = '应用入口加载较慢或发生错误';
    var message = document.createElement('p');
    message.textContent = '可以重新加载，也可以复制入口报告继续定位。';
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '重新加载';
    retry.setAttribute('data-testid', 'guard-retry');
    retry.onclick = function () {
      window.location.reload();
    };
    var copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = '复制入口报告';
    copy.setAttribute('data-testid', 'guard-copy-report');
    var text = document.createElement('textarea');
    text.readOnly = true;
    text.setAttribute('aria-label', '入口报告');
    text.setAttribute('data-testid', 'guard-report');
    text.value = JSON.stringify({ report: report, userAgent: navigator.userAgent, protocol: window.location.protocol }, null, 2);
    copy.onclick = function () {
      text.focus();
      text.select();
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') navigator.clipboard.writeText(text.value).catch(function () {});
    };
    box.appendChild(title);
    box.appendChild(message);
    box.appendChild(retry);
    box.appendChild(copy);
    box.appendChild(text);
    root.appendChild(box);
  }, 1000);
})();
