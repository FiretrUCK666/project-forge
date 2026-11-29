/**
 * cdp-helper.mjs —— 纯 Node 18+ 零依赖无头 Chrome/Edge CDP 实证连接器（仅 scripts/dev 自用）。
 */

import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function findChromeBinary() {
  const envBin = process.env.PF_CHROME_BIN || process.env.CHROME_PATH
  if (envBin && existsSync(envBin)) return envBin
  const cands = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  return cands.find((p) => existsSync(p)) ?? null
}

function httpGetJson(url) {
  return new Promise((resolveDone, rejectDone) => {
    http.get(url, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => {
        try { resolveDone(JSON.parse(body)) } catch (e) { rejectDone(e) }
      })
    }).on('error', rejectDone)
  })
}

function connectCdpWs(wsUrl) {
  return new Promise((resolveDone, rejectDone) => {
    const u = new URL(wsUrl)
    const key = randomBytes(16).toString('base64')
    const sock = net.connect(Number(u.port), u.hostname)
    let handshaked = false
    let buf = Buffer.alloc(0)
    let nextId = 1
    const pending = new Map()
    const events = []

    const sendFrame = (text) => {
      const payload = Buffer.from(text, 'utf8')
      const mask = randomBytes(4)
      let hdr
      if (payload.length < 126) {
        hdr = Buffer.from([0x81, 0x80 | payload.length])
      } else if (payload.length < 65536) {
        hdr = Buffer.alloc(4)
        hdr[0] = 0x81; hdr[1] = 0x80 | 126; hdr.writeUInt16BE(payload.length, 2)
      } else {
        hdr = Buffer.alloc(10)
        hdr[0] = 0x81; hdr[1] = 0x80 | 127; hdr.writeBigUInt64BE(BigInt(payload.length), 2)
      }
      const masked = Buffer.allocUnsafe(payload.length)
      for (let i = 0; i < payload.length; i += 1) masked[i] = payload[i] ^ mask[i & 3]
      sock.write(Buffer.concat([hdr, mask, masked]))
    }

    const drainFrames = () => {
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f
        const masked = (buf[1] & 0x80) !== 0
        let len = buf[1] & 0x7f
        let off = 2
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4 }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10 }
        const maskLen = masked ? 4 : 0
        if (buf.length < off + maskLen + len) return
        const body = buf.subarray(off + maskLen, off + maskLen + len)
        buf = buf.subarray(off + maskLen + len)
        if (opcode === 0x08) { sock.end(); return }
        if (opcode === 0x01) {
          try {
            const msg = JSON.parse(body.toString('utf8'))
            if (msg.id && pending.has(msg.id)) {
              const p = pending.get(msg.id)
              pending.delete(msg.id)
              if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)))
              else p.resolve(msg.result)
            } else if (msg.method) {
              events.push(msg)
            }
          } catch { /* ignore */ }
        }
      }
    }

    sock.on('connect', () => {
      sock.write(
        `GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      )
    })
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (!handshaked) {
        const idx = buf.indexOf('\r\n\r\n')
        if (idx < 0) return
        const hdr = buf.subarray(0, idx).toString('utf8')
        const expected = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
        if (!hdr.includes('101') || !hdr.includes(expected)) {
          sock.destroy()
          return rejectDone(new Error(`CDP WS handshake failed: ${hdr.slice(0, 120)}`))
        }
        buf = buf.subarray(idx + 4)
        handshaked = true
        const send = (method, params = {}) => new Promise((res, rej) => {
          const id = nextId++
          pending.set(id, { resolve: res, reject: rej })
          sendFrame(JSON.stringify({ id, method, params }))
        })
        resolveDone({ send, events, close: () => { try { sock.destroy() } catch { /* ignore */ } } })
      }
      drainFrames()
    })
    sock.on('error', rejectDone)
  })
}

export async function withHeadlessChromeCdp(fn) {
  const chromeBin = findChromeBinary()
  if (!chromeBin) return { skipped: true, reason: 'no-chrome-binary' }
  const userDataDir = join(tmpdir(), `pf-cdp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(userDataDir, { recursive: true })
  const child = spawn(chromeBin, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const waitPort = new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('Chrome CDP port timeout')), 12000)
    const onData = (chunk) => {
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//i.exec(chunk.toString('utf8'))
      if (m) { clearTimeout(timer); res(Number(m[1])) }
    }
    child.stderr?.on('data', onData)
    child.stdout?.on('data', onData)
    child.on('exit', (code) => { clearTimeout(timer); rej(new Error(`Chrome exited early (${code})`)) })
  })
  try {
    const port = await waitPort
    const targets = await httpGetJson(`http://127.0.0.1:${port}/json/list`)
    const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    if (!page) throw new Error('No CDP page target found')
    const cdp = await connectCdpWs(page.webSocketDebuggerUrl)
    try {
      await cdp.send('Page.enable')
      await cdp.send('Runtime.enable')
      return await fn(cdp)
    } finally {
      cdp.close()
    }
  } finally {
    try { child.kill() } catch { /* ignore */ }
    setTimeout(() => { try { rmSync(userDataDir, { recursive: true, force: true }) } catch { /* ignore */ } }, 300).unref?.()
  }
}
