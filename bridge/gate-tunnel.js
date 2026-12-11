/* gate-tunnel.js —— 把 MC 客户端的 TCP 字节流经 WebSocket 隧道送到服务器门面
 *
 *   Java 客户端 ──TCP──> 模组本地端口 ──wss──> 本模块 ──TCP──> gate-runner 里的门面
 *
 * 为什么这么绕：
 *   javagate 门面需要吃「Minecraft 协议字节流」，而云端没有公网 TCP 端口给玩家连。
 *   模组在玩家机器上开一个本地端口（127.0.0.1:25566），把字节流原样搬进 WebSocket，
 *   服务器落地成到门面端口的普通 TCP 连接。中间不做任何解析，纯搬运。
 *
 * 注意「开门面要几秒」：MC 客户端连上就会立刻发握手包，此时门面还没起来。
 * 所以 incoming 数据必须在 await 期间先入队，等 TCP 建立后再补发，否则必丢握手包。
 */

'use strict'

const net = require('net')
const http = require('http')

const CTRL = process.env.GATE_CTRL_URL || 'http://127.0.0.1:8766'
// 区块包可能有几 MB，超过这个值就先暂停 TCP 读，等 WS 把缓冲吐出去
const HIGH_WATER = 4 * 1024 * 1024
const LOW_WATER = 512 * 1024
const CONNECT_TIMEOUT = 20000
const MAX_QUEUE = 4 * 1024 * 1024

function ctrlPost (pathname, body) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body))
    const url = new URL(CTRL + pathname)
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
      timeout: CONNECT_TIMEOUT
    }, (res) => {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { buf += c })
      res.on('end', () => {
        try { resolve(JSON.parse(buf || '{}')) } catch (e) { reject(new Error('门面引擎返回非 JSON')) }
      })
    })
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('门面引擎响应超时')))
    req.write(payload)
    req.end()
  })
}

function ctrlGet (pathname) {
  return new Promise((resolve, reject) => {
    const url = new URL(CTRL + pathname)
    const req = http.get({ hostname: url.hostname, port: url.port, path: url.pathname, timeout: 4000 }, (res) => {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { buf += c })
      res.on('end', () => { try { resolve(JSON.parse(buf || '{}')) } catch { resolve({}) } })
    })
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('门面引擎响应超时')))
  })
}

/**
 * 一条隧道 = 一个 Java 玩家的一次连接。
 * @param {import('ws').WebSocket} ws 已升级的 WebSocket
 * @param {string} code 网页房间邀请码
 */
async function attachGateTunnel (ws, code) {
  const queue = []
  let queuedBytes = 0
  let sock = null
  let alive = true

  const closeAll = (why) => {
    if (!alive) return
    alive = false
    queue.length = 0
    try { sock && sock.destroy() } catch {}
    try { ws.close(1000, why ? String(why).slice(0, 100) : 'closed') } catch {}
  }

  const writeToSock = (buf) => {
    if (!sock || !alive) return
    let ok = true
    try { ok = sock.write(buf) } catch { return }
    if (!ok) {
      try { ws.pause() } catch {}
      sock.once('drain', () => { try { ws.resume() } catch {} })
    }
  }

  // 关键：先挂监听，门面起来之前到达的字节先入队
  ws.on('message', (data, isBinary) => {
    if (!isBinary || !alive) return
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data)
    if (!sock) {
      if (queuedBytes + buf.length > MAX_QUEUE) { closeAll('握手缓冲溢出'); return }
      queue.push(buf)
      queuedBytes += buf.length
      return
    }
    writeToSock(buf)
  })
  ws.on('close', () => closeAll('玩家断开'))
  ws.on('error', () => closeAll('隧道异常'))

  let opened
  try {
    opened = await ctrlPost('/gate/open', { code })
  } catch (e) {
    try { ws.close(4002, '门面引擎不可用') } catch {}
    console.log(`[gate-tunnel] ${code} 打开门面失败：${e.message}`)
    return
  }
  if (!opened || !opened.ok) {
    try { ws.close(4003, (opened && opened.error) || '房间门面启动失败') } catch {}
    return
  }
  if (!alive) return // 等待期间玩家已经断开

  sock = net.connect({ host: '127.0.0.1', port: opened.port })
  sock.setNoDelay(true)

  sock.on('connect', () => {
    console.log(`[gate-tunnel] ${code} 隧道打通 → 门面 ${opened.port}（补发 ${queue.length} 包 / ${queuedBytes}B）`)
    try { ws.send(JSON.stringify({ t: 'ready', code, port: opened.port })) } catch {}
    for (const buf of queue) writeToSock(buf)
    queue.length = 0
    queuedBytes = 0
  })
  sock.on('data', (buf) => {
    if (!alive) return
    try { ws.send(buf) } catch { return }
    // WS 发不出去时先憋住 TCP，别把服务器内存吃光
    if (ws.bufferedAmount > HIGH_WATER) {
      sock.pause()
      const timer = setInterval(() => {
        if (!alive) { clearInterval(timer); return }
        if (ws.bufferedAmount < LOW_WATER) { clearInterval(timer); try { sock.resume() } catch {} }
      }, 20)
    }
  })
  sock.on('close', () => closeAll('门面连接关闭'))
  sock.on('error', (e) => {
    console.log(`[gate-tunnel] ${code} 门面连接异常：${e.message}`)
    closeAll('门面连接异常')
  })
}

/** 引擎存活探测，供 /api/gate/status 用 */
async function gateHealth () {
  try {
    return await ctrlGet('/gate/health')
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

module.exports = { attachGateTunnel, gateHealth }
