/**
 * tar.mjs —— 纯 JS POSIX USTAR / PAX tar 编解码、流式分块 tar.gz 与安全路径校验（供 backup.mjs 使用）。
 */

import { randomBytes } from 'node:crypto'
import {
  closeSync, createReadStream, createWriteStream, fstatSync, openSync,
  readSync, renameSync, unlinkSync, writeSync,
} from 'node:fs'
import { basename } from 'node:path'
import { createGunzip, createGzip, gunzipSync, gzipSync } from 'node:zlib'

import { COMMON_SKIP_DIRS } from './protocol.mjs'
import { posixPath } from './text.mjs'

const BLOCK_SIZE = 512
const DEFAULT_STREAM_CHUNK_BYTES = 4 * 1024 * 1024
const MAX_PAX_HEADER_BYTES = 1024 * 1024
const PF_FEXTRA_SI1 = 0x50
const PF_FEXTRA_SI2 = 0x46

/** 按 UTF-8 字节长度安全截断字符串，绝不在多字节字符中间劈裂。 */
export function truncateUtf8Bytes(str, maxBytes) {
  const buf = Buffer.from(String(str ?? ''), 'utf8')
  if (buf.length <= maxBytes) return buf
  let end = Math.max(0, maxBytes)
  if (end < buf.length && (buf[end] & 0xC0) === 0x80) {
    while (end > 0 && (buf[end] & 0xC0) === 0x80) end -= 1
  }
  return buf.subarray(0, end)
}

export function assertSafeRelPath(rel) {
  const clean = posixPath(rel).replace(/^(?:\.\/)+/, '')
  if (!clean || clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.includes('\0')) {
    throw new Error(`快照条目路径不安全：${rel}`)
  }
  const parts = clean.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) {
    throw new Error(`快照条目包含越界路径段：${rel}`)
  }
  if (parts.slice(0, -1).some((p) => COMMON_SKIP_DIRS.has(p))) {
    throw new Error(`快照条目命中保留跳过目录：${rel}`)
  }
  return clean
}

function writeOctal(buf, offset, length, value) {
  const oct = Math.max(0, Math.floor(value)).toString(8)
  const maxDigits = length - 1
  if (oct.length > maxDigits) {
    throw new Error(`数值超出 USTAR 八进制字段上限：${value}`)
  }
  const padded = `${oct.padStart(maxDigits, '0')}\0`
  buf.write(padded, offset, length, 'ascii')
}

function splitUstarPath(relPath) {
  const full = Buffer.from(relPath, 'utf8')
  if (full.length <= 100) {
    return { nameBuf: full, prefixBuf: Buffer.alloc(0), needsPax: false }
  }
  let searchFrom = relPath.indexOf('/')
  while (searchFrom !== -1) {
    const candidatePrefix = relPath.slice(0, searchFrom)
    const candidateName = relPath.slice(searchFrom + 1)
    const prefixBuf = Buffer.from(candidatePrefix, 'utf8')
    const nameBuf = Buffer.from(candidateName, 'utf8')
    if (prefixBuf.length <= 155 && nameBuf.length > 0 && nameBuf.length <= 100) {
      return { nameBuf, prefixBuf, needsPax: false }
    }
    searchFrom = relPath.indexOf('/', searchFrom + 1)
  }
  return {
    nameBuf: truncateUtf8Bytes(relPath, 100),
    prefixBuf: Buffer.alloc(0),
    needsPax: true,
  }
}

function buildPaxRecord(key, value) {
  const body = ` ${key}=${value}\n`
  const bodyBytes = Buffer.byteLength(body, 'utf8')
  let total = String(bodyBytes).length + bodyBytes
  while (String(total).length + bodyBytes !== total) {
    total = String(total).length + bodyBytes
  }
  return Buffer.from(`${total}${body}`, 'utf8')
}

function buildUstarHeader({ nameBuf, prefixBuf, mode, size, mtimeSec, typeflag }) {
  const hdr = Buffer.alloc(BLOCK_SIZE, 0)
  nameBuf.copy(hdr, 0, 0, Math.min(nameBuf.length, 100))
  writeOctal(hdr, 100, 8, mode & 0o7777)
  writeOctal(hdr, 108, 8, 0)
  writeOctal(hdr, 116, 8, 0)
  writeOctal(hdr, 124, 12, size)
  writeOctal(hdr, 136, 12, mtimeSec)
  hdr.fill(0x20, 148, 156)
  hdr.write(typeflag, 156, 1, 'ascii')
  hdr.write('ustar\0', 257, 6, 'ascii')
  hdr.write('00', 263, 2, 'ascii')
  writeOctal(hdr, 329, 8, 0)
  writeOctal(hdr, 337, 8, 0)
  if (prefixBuf.length > 0) {
    prefixBuf.copy(hdr, 345, 0, Math.min(prefixBuf.length, 155))
  }

  let checksum = 0
  for (let i = 0; i < BLOCK_SIZE; i++) checksum += hdr[i]
  const chkStr = `${checksum.toString(8).padStart(6, '0')}\0 `
  hdr.write(chkStr, 148, 8, 'ascii')
  return hdr
}

function padBlockChunk(buf) {
  const rem = buf.length % BLOCK_SIZE
  if (rem === 0) return buf
  return Buffer.concat([buf, Buffer.alloc(BLOCK_SIZE - rem, 0)])
}

/** 单源编码单个文件条目为 512 字节对齐的 USTAR/PAX Buffer 切片数组。 */
export function encodeTarEntryChunks(entry) {
  const rel = assertSafeRelPath(entry.relPath)
  const data = typeof entry.readData === 'function'
    ? entry.readData()
    : (Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? ''))
  const mode = typeof entry.mode === 'number' ? (entry.mode & 0o777) : 0o644
  const mtimeSec = typeof entry.mtimeMs === 'number' ? Math.floor(entry.mtimeMs / 1000) : Math.floor(Date.now() / 1000)
  const chunks = []

  const split = splitUstarPath(rel)
  if (split.needsPax) {
    const paxPayload = buildPaxRecord('path', rel)
    const paxName = truncateUtf8Bytes(`PaxHeaders/${basename(rel)}`, 95)
    chunks.push(buildUstarHeader({
      nameBuf: paxName,
      prefixBuf: Buffer.alloc(0),
      mode: 0o644,
      size: paxPayload.length,
      mtimeSec,
      typeflag: 'x',
    }))
    chunks.push(padBlockChunk(paxPayload))
  }

  chunks.push(buildUstarHeader({
    nameBuf: split.nameBuf,
    prefixBuf: split.prefixBuf,
    mode,
    size: data.length,
    mtimeSec,
    typeflag: '0',
  }))
  if (data.length > 0) {
    chunks.push(padBlockChunk(data))
  }
  return chunks
}

/** 将文件数组编码为标准 POSIX USTAR tar Buffer（兼容 `--format tar.gz` 与恢复）。 */
export function packTar(entries) {
  const chunks = []
  for (const entry of entries) {
    for (const c of encodeTarEntryChunks(entry)) chunks.push(c)
  }
  chunks.push(Buffer.alloc(BLOCK_SIZE * 2, 0))
  return Buffer.concat(chunks)
}

function readZeroTermAscii(buf, start, length) {
  const slice = buf.subarray(start, start + length)
  const nul = slice.indexOf(0)
  return slice.subarray(0, nul === -1 ? slice.length : nul).toString('utf8')
}

function verifyHeaderChecksum(hdr) {
  const expectedStr = readZeroTermAscii(hdr, 148, 8).trim()
  const expected = Number.parseInt(expectedStr, 8)
  if (!Number.isFinite(expected)) return false
  let actual = 0
  for (let i = 0; i < BLOCK_SIZE; i++) {
    actual += i >= 148 && i < 156 ? 0x20 : hdr[i]
  }
  return actual === expected
}

function isZeroBlock(buf) {
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0) return false
  }
  return true
}

function parsePaxRecords(buf) {
  const attrs = {}
  const text = buf.toString('utf8')
  let idx = 0
  while (idx < text.length) {
    const sp = text.indexOf(' ', idx)
    const nl = text.indexOf('\n', idx)
    if (sp === -1 || nl === -1) break
    const line = text.slice(sp + 1, nl)
    const eq = line.indexOf('=')
    if (eq > 0) {
      attrs[line.slice(0, eq)] = line.slice(eq + 1)
    }
    idx = nl + 1
  }
  return attrs
}

/**
 * 增量 512B POSIX USTAR/PAX 流式解析状态机：
 * 逐块校验头校验和、单文件上限与路径安全性，完成后立即回调 `onEntry` 并释放内存引用。
 */
export function createTarStreamParser({ onEntry, maxEntryBytes = Infinity } = {}) {
  let state = 'header'
  let hdrBuf = Buffer.alloc(0)
  let nextPax = {}
  let curMeta = null
  let dataChunks = []
  let dataRemaining = 0
  let padRemaining = 0
  let totalBytesFed = 0

  const emitEntry = () => {
    const data = curMeta.size === 0
      ? Buffer.alloc(0)
      : (dataChunks.length === 1 ? dataChunks[0] : Buffer.concat(dataChunks, curMeta.size))
    dataChunks = []
    const { typeflag, name, prefix, rawMode, mtimeSec } = curMeta
    curMeta = null

    if (typeflag === 'x') {
      nextPax = { ...nextPax, ...parsePaxRecords(data) }
      return
    }
    if (typeflag === '5') {
      nextPax = {}
      return
    }
    if (typeflag === '0' || typeflag === '\0') {
      const combined = nextPax.path || (prefix ? `${prefix}/${name}` : name)
      nextPax = {}
      const relPath = assertSafeRelPath(combined)
      if (typeof onEntry === 'function') {
        onEntry({
          relPath,
          data,
          mode: Number.isFinite(rawMode) ? (rawMode & 0o777) : 0o644,
          mtimeMs: mtimeSec * 1000,
        })
      }
    } else {
      nextPax = {}
    }
  }

  const processHeader = (hdr) => {
    if (isZeroBlock(hdr)) {
      state = 'eof'
      return
    }
    if (!verifyHeaderChecksum(hdr)) {
      throw new Error('tar 归档校验和失败，快照文件可能已损坏')
    }
    const name = readZeroTermAscii(hdr, 0, 100)
    const prefix = readZeroTermAscii(hdr, 345, 155)
    const rawMode = Number.parseInt(readZeroTermAscii(hdr, 100, 8).trim(), 8)
    const size = Number.parseInt(readZeroTermAscii(hdr, 124, 12).trim(), 8) || 0
    const mtimeSec = Number.parseInt(readZeroTermAscii(hdr, 136, 12).trim(), 8) || 0
    const typeflag = String.fromCharCode(hdr[156])

    if ((typeflag === '0' || typeflag === '\0') && size > maxEntryBytes) {
      const combined = nextPax.path || (prefix ? `${prefix}/${name}` : name)
      throw new Error(`快照条目 ${combined} 超过单文件上限（${maxEntryBytes} 字节）`)
    }
    if (typeflag === 'x' && size > MAX_PAX_HEADER_BYTES) {
      throw new Error('tar PAX 扩展头体积超出安全上限')
    }

    curMeta = { typeflag, name, prefix, rawMode, size, mtimeSec }
    dataChunks = []
    dataRemaining = size
    padRemaining = (BLOCK_SIZE - (size % BLOCK_SIZE)) % BLOCK_SIZE
    if (dataRemaining === 0) {
      emitEntry()
      state = padRemaining > 0 ? 'pad' : 'header'
    } else {
      state = 'data'
    }
  }

  return {
    write(chunk) {
      if (!chunk || chunk.length === 0) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytesFed += buf.length
      let off = 0

      while (off < buf.length) {
        if (state === 'eof') return
        if (state === 'header') {
          const need = BLOCK_SIZE - hdrBuf.length
          const take = Math.min(need, buf.length - off)
          if (hdrBuf.length === 0 && take === BLOCK_SIZE) {
            const hdr = buf.subarray(off, off + BLOCK_SIZE)
            off += BLOCK_SIZE
            processHeader(hdr)
          } else {
            hdrBuf = hdrBuf.length === 0
              ? Buffer.from(buf.subarray(off, off + take))
              : Buffer.concat([hdrBuf, buf.subarray(off, off + take)])
            off += take
            if (hdrBuf.length === BLOCK_SIZE) {
              const hdr = hdrBuf
              hdrBuf = Buffer.alloc(0)
              processHeader(hdr)
            }
          }
          continue
        }
        if (state === 'data') {
          const take = Math.min(dataRemaining, buf.length - off)
          dataChunks.push(Buffer.from(buf.subarray(off, off + take)))
          off += take
          dataRemaining -= take
          if (dataRemaining === 0) {
            emitEntry()
            state = padRemaining > 0 ? 'pad' : 'header'
          }
          continue
        }
        if (state === 'pad') {
          const take = Math.min(padRemaining, buf.length - off)
          off += take
          padRemaining -= take
          if (padRemaining === 0) state = 'header'
        }
      }
    },
    finish() {
      if (totalBytesFed % BLOCK_SIZE !== 0) {
        throw new Error('tar 归档格式无效（非 512 字节对齐）')
      }
      if (state === 'data' || state === 'pad' || hdrBuf.length > 0) {
        throw new Error('tar 归档提前截断')
      }
    },
  }
}

/** 解析标准 POSIX USTAR tar Buffer 为文件列表，校验校验和与路径安全性。 */
export function unpackTar(tarBuf, { maxEntryBytes = Infinity } = {}) {
  if (!Buffer.isBuffer(tarBuf) || tarBuf.length % BLOCK_SIZE !== 0) {
    throw new Error('tar 归档格式无效（非 512 字节对齐）')
  }
  const files = []
  const parser = createTarStreamParser({
    maxEntryBytes,
    onEntry: (entry) => files.push(entry),
  })
  parser.write(tarBuf)
  parser.finish()
  return files
}

/** 为 RFC 1952 标准 gzip member 注入 `PF` FEXTRA 4 字节成员长度标签，供同步流式 O(1) 内存跳转。 */
function wrapGzipMemberWithLength(gzBuf) {
  if (!Buffer.isBuffer(gzBuf) || gzBuf.length < 18 || gzBuf[0] !== 0x1f || gzBuf[1] !== 0x8b || gzBuf[2] !== 0x08 || (gzBuf[3] & 0xfe) !== 0) {
    return gzBuf
  }
  const totalLen = gzBuf.length + 10
  if (totalLen > 0xffffffff) return gzBuf
  const header = Buffer.allocUnsafe(20)
  gzBuf.copy(header, 0, 0, 10)
  header[3] = gzBuf[3] | 0x04
  header.writeUInt16LE(8, 10)
  header[12] = PF_FEXTRA_SI1
  header[13] = PF_FEXTRA_SI2
  header.writeUInt16LE(4, 14)
  header.writeUInt32LE(totalLen, 16)
  return Buffer.concat([header, gzBuf.subarray(10)], totalLen)
}

function readExactSync(fd, buf, offset, length, filePos) {
  let done = 0
  while (done < length) {
    const n = readSync(fd, buf, offset + done, length - done, filePos + done)
    if (n <= 0) break
    done += n
  }
  return done
}

/**
 * 同步流式分块打包 `.tar.gz`（RFC 1952 multi-member gzip + `PF` FEXTRA 长度标签），
 * 先写临时文件再原子 rename，峰值内存受 `chunkTargetBytes`（默认 4MB）有界控制。
 */
export function packTarGzipToFileSync(entries, destPath, {
  level = 6,
  chunkTargetBytes = DEFAULT_STREAM_CHUNK_BYTES,
} = {}) {
  const limit = Math.max(64 * 1024, Number(chunkTargetBytes) || DEFAULT_STREAM_CHUNK_BYTES)
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  let fd
  let pending = []
  let pendingBytes = 0

  const flushMember = () => {
    if (pendingBytes === 0) return
    const tarBlock = pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingBytes)
    pending = []
    pendingBytes = 0
    const gz = wrapGzipMemberWithLength(gzipSync(tarBlock, { level }))
    writeSync(fd, gz, 0, gz.length)
  }

  try {
    fd = openSync(tmpPath, 'w')
    for (const entry of entries) {
      for (const chunk of encodeTarEntryChunks(entry)) {
        pending.push(chunk)
        pendingBytes += chunk.length
        if (pendingBytes >= limit) flushMember()
      }
    }
    const eofBlocks = Buffer.alloc(BLOCK_SIZE * 2, 0)
    pending.push(eofBlocks)
    pendingBytes += eofBlocks.length
    flushMember()
    closeSync(fd)
    fd = undefined
    renameSync(tmpPath, destPath)
  } catch (err) {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
    try { unlinkSync(tmpPath) } catch { /* ignore */ }
    throw err
  }
}

/**
 * 同步 O(1) 内存流式解包 `.tar.gz`（按 `PF` FEXTRA 逐 member 解压并兼容历史单-member `.tar.gz`），
 * 逐条目校验单文件上限与安全路径并通过 `onEntry` 回调交付。
 */
export function unpackTarGzipFileSync(archivePath, onEntry, { maxEntryBytes = Infinity } = {}) {
  let fd
  const parser = createTarStreamParser({ onEntry, maxEntryBytes })
  try {
    fd = openSync(archivePath, 'r')
    const fileSize = fstatSync(fd).size
    let offset = 0
    const probe = Buffer.allocUnsafe(20)

    while (offset < fileSize) {
      const rem = fileSize - offset
      const probeLen = Math.min(20, rem)
      const n = readExactSync(fd, probe, 0, probeLen, offset)
      if (n < probeLen) throw new Error('tar.gz 归档读取提前截断')

      const hasPfTag = n === 20
        && probe[0] === 0x1f && probe[1] === 0x8b && probe[2] === 0x08
        && (probe[3] & 0x04) !== 0
        && probe.readUInt16LE(10) >= 8
        && probe[12] === PF_FEXTRA_SI1 && probe[13] === PF_FEXTRA_SI2
        && probe.readUInt16LE(14) === 4

      if (hasPfTag) {
        const memberLen = probe.readUInt32LE(16)
        if (memberLen >= 20 && offset + memberLen <= fileSize) {
          const memberBuf = Buffer.allocUnsafe(memberLen)
          const got = readExactSync(fd, memberBuf, 0, memberLen, offset)
          if (got !== memberLen) throw new Error('tar.gz 分块成员提前截断')
          const tarChunk = gunzipSync(memberBuf)
          parser.write(tarChunk)
          offset += memberLen
          continue
        }
      }

      const tailBuf = Buffer.allocUnsafe(rem)
      const got = readExactSync(fd, tailBuf, 0, rem, offset)
      if (got !== rem) throw new Error('tar.gz 归档提前截断')
      const tarBuf = gunzipSync(tailBuf)
      parser.write(tarBuf)
      offset = fileSize
    }
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
  parser.finish()
}

/** 异步流式打包 `.tar.gz`（基于 `node:zlib` `createGzip`，先写临时文件后原子 rename）。 */
export async function packTarGzipStream(entries, destPath, { level = 6 } = {}) {
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  const gzip = createGzip({ level })
  const out = createWriteStream(tmpPath)
  const done = new Promise((resolve, reject) => {
    out.on('finish', resolve)
    out.on('error', reject)
    gzip.on('error', reject)
  })
  gzip.pipe(out)
  const writeChunk = (buf) => (gzip.write(buf)
    ? Promise.resolve()
    : new Promise((resolve, reject) => {
        const onDrain = () => { gzip.off('error', onErr); resolve() }
        const onErr = (e) => { gzip.off('drain', onDrain); reject(e) }
        gzip.once('drain', onDrain)
        gzip.once('error', onErr)
      }))
  try {
    for (const entry of entries) {
      for (const chunk of encodeTarEntryChunks(entry)) {
        await writeChunk(chunk)
      }
    }
    await writeChunk(Buffer.alloc(BLOCK_SIZE * 2, 0))
    gzip.end()
    await done
    renameSync(tmpPath, destPath)
  } catch (err) {
    gzip.destroy()
    out.destroy()
    try { unlinkSync(tmpPath) } catch { /* ignore */ }
    throw err
  }
}

/** 异步流式解包 `.tar.gz`（基于 `node:zlib` `createGunzip` + `createTarStreamParser`）。 */
export async function unpackTarGzipStream(archivePath, onEntry, { maxEntryBytes = Infinity } = {}) {
  const parser = createTarStreamParser({ onEntry, maxEntryBytes })
  const src = createReadStream(archivePath)
  const gunzip = createGunzip()
  await new Promise((resolve, reject) => {
    let settled = false
    const fail = (err) => {
      if (settled) return
      settled = true
      src.destroy()
      gunzip.destroy()
      reject(err)
    }
    src.on('error', fail)
    gunzip.on('error', fail)
    gunzip.on('data', (chunk) => {
      try { parser.write(chunk) } catch (err) { fail(err) }
    })
    gunzip.on('end', () => {
      if (settled) return
      try {
        parser.finish()
        settled = true
        resolve()
      } catch (err) {
        fail(err)
      }
    })
    src.pipe(gunzip)
  })
}
