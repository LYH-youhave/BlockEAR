(function(){"use strict";let e=null;self.onmessage=l=>{e!==null&&clearInterval(e),e=null;const t=l.data;typeof t=="number"&&t>0&&(e=setInterval(()=>postMessage(0),t))}})();
