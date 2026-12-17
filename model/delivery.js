import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { PLUGIN_DIR, PLUGIN_NAME } from './config.js'
import { embedTags, getSongMeta, headersFor, tryHttps } from './download.js'
import { LABEL_QUALITY_PREFIX } from './messages.js'
import { QUALITY_LABEL } from './quality.js'

const execFileAsync = promisify(execFile)

export const MIN_KEEP_SEC = 5

export function getTempDir() {
  const dir = path.join(PLUGIN_DIR, 'data', 'temp')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

export function scheduleCleanup(filePath, keepSec = 60) {
  if (!filePath) return
  const delayMs = Math.max(Number(keepSec) || 0, MIN_KEEP_SEC) * 1000
  const timer = setTimeout(() => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
    } catch {
      // ignore
    }
  }, delayMs)
  if (typeof timer.unref === 'function') timer.unref()
}

function sanitizeFileName(name) {
  return String(name || 'audio')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

function detectExt(buf, url, contentType = '', level = '') {
  if (buf && buf.length >= 12) {
    const head4 = buf.subarray(0, 4).toString('ascii')
    const head3 = buf.subarray(0, 3).toString('ascii')
    if (head4 === 'fLaC') return 'flac'
    if (head3 === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3'
    if (head4 === 'OggS') return 'ogg'
    if (head4 === 'RIFF') return 'wav'
    if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a'
  }
  const ct = String(contentType || '').toLowerCase()
  if (ct.includes('flac')) return 'flac'
  if (ct.includes('mp4') || ct.includes('m4a') || ct.includes('aac')) return 'm4a'
  if (ct.includes('ogg')) return 'ogg'
  if (ct.includes('wav')) return 'wav'
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3'
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    const m = pathname.match(/\.(flac|mp3|m4a|aac|ogg|wav)$/)
    if (m) return m[1]
  } catch {
    // ignore
  }
  if (['lossless', 'hires', 'jymaster', 'sky', 'vivid', 'jyeffect'].includes(String(level).toLowerCase())) {
    return 'flac'
  }
  return 'mp3'
}

async function downloadFile(url, basePath, timeoutMs = 90000, level = '') {
  const finalUrl = await tryHttps(url)
  const res = await fetch(finalUrl, {
    method: 'GET',
    headers: headersFor(finalUrl),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) throw new Error('下载内容为空')
  const ext = detectExt(buf, res.url || finalUrl, res.headers.get('content-type') || '', level)
  const filePath = `${basePath}.${ext}`
  fs.writeFileSync(filePath, buf)
  return { filePath, ext, size: buf.length }
}

async function fetchCoverBuffer(coverUrl) {
  if (!coverUrl) return null
  try {
    const res = await fetch(coverUrl, {
      method: 'GET',
      headers: headersFor(coverUrl),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

async function compressToMp3(srcPath, destPath, bitrateKbps = 128) {
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    srcPath,
    '-vn',
    '-acodec',
    'libmp3lame',
    '-b:a',
    `${bitrateKbps}k`,
    destPath,
  ], { timeout: 60000 })
  return destPath
}

export async function deliverSong(e, song, play, cfg = {}, options = {}) {
  const url = play?.url
  if (!url) return { ok: false, reason: '无可用播放链接' }

  const keepSec = Number(cfg.keepFileSec ?? 60)
  const timeoutMs = Math.max(10000, Number(cfg.downloadTimeout ?? 90000))
  const sendVocal = cfg.sendVocal !== false
  const uploadFile = cfg.uploadFile !== false
  const sendTextInfo = cfg.sendTextInfo !== false && !options.skipTextInfo
  const sendNativeCard = Boolean(cfg.sendNativeCard) && !options.skipNativeCard

  // 1. 可选：发送 OneBot 原生音乐卡片（仅支持的协议端有效，失败静默跳过）
  if (sendNativeCard && song?.id) {
    try {
      if (typeof segment?.music === 'function') {
        await e.reply(segment.music('163', song.id))
      } else {
        await e.reply({ type: 'music', data: { type: '163', id: String(song.id) } })
      }
    } catch (err) {
      logger.debug(`[${PLUGIN_NAME}] 原生音乐卡片发送跳过: ${err.message}`)
    }
  }

  // 2. 发送文本信息（提前发送，直链模式下无需等待服务器下载）
  if (sendTextInfo) {
    const qualityLabel = play.qualityLabel || QUALITY_LABEL[play.level] || play.level || ''
    const infoLines = [
      `♪ ${song.name || '未知'} - ${song.artist || '未知'}`,
      song.album ? `专辑：${song.album}` : '',
      qualityLabel ? `${LABEL_QUALITY_PREFIX}${qualityLabel}` : '',
    ].filter(Boolean)
    if (infoLines.length) {
      try {
        await e.reply(infoLines.join('\n'))
      } catch {
        // ignore
      }
    }
  }

  const sendViaOneBotMsg = async (fileArg, name) => {
    if (typeof e.bot?.sendApi !== 'function') return false
    const seg = { type: 'file', data: { file: fileArg, name } }
    if (e.isGroup && e.group_id) {
      await e.bot.sendApi('send_group_msg', { group_id: Number(e.group_id), message: [seg] })
      return true
    }
    if (e.user_id) {
      await e.bot.sendApi('send_private_msg', { user_id: Number(e.user_id), message: [seg] })
      return true
    }
    return false
  }

  const tempDir = getTempDir()
  const baseName = `${sanitizeFileName(song.name)}-${sanitizeFileName(song.artist)}`
  const uniquePrefix = path.join(tempDir, `ncm_${song.id || Date.now()}_${Date.now()}`)

  let vocalOk = false
  let fileOk = false

  // 3. 优先直链投递：不经过服务器中转下载，直接把 https:// 直链交给协议端拉取
  if (cfg.directUrlDelivery !== false && /^https?:\/\//i.test(url)) {
    const directUrl = await tryHttps(url)
    const guessedExt = detectExt(null, directUrl, '', play.level || cfg.quality)
    const directName = `${baseName}.${guessedExt}`

    if (sendVocal) {
      try {
        await e.reply(segment.record(directUrl))
        vocalOk = true
      } catch (err) {
        logger.warn(`[${PLUGIN_NAME}] 直链语音发送失败，将回退服务器下载: ${err.message}`)
      }
    }

    if (uploadFile) {
      try {
        if (await sendViaOneBotMsg(directUrl, directName)) {
          fileOk = true
        }
      } catch (err) {
        logger.warn(`[${PLUGIN_NAME}] 直链文件发送失败，将回退服务器下载: ${err.message}`)
      }
    }

    if ((!sendVocal || vocalOk) && (!uploadFile || fileOk)) {
      return { ok: true, vocalOk, fileOk, reason: '' }
    }
  }

  // 4. 回退路径：直链关闭或协议端拉取直链失败时，由服务器下载并按需压缩后投递
  let downloaded = null
  let currentUrl = url
  const maxRetries = Math.max(1, Number(cfg.downloadMaxRetries || 3))

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      downloaded = await downloadFile(currentUrl, uniquePrefix, timeoutMs, play.level || cfg.quality)
      break
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 音频下载失败 (${attempt}/${maxRetries}): ${err.message}`)
      if (attempt < maxRetries && play.fromDownloadApi && song.id) {
        const refreshed = await getSongMeta(song.id, play.level || cfg.quality, cfg)
        if (refreshed?.url) currentUrl = refreshed.url
      }
    }
  }

  if (!downloaded) {
    const ok = vocalOk || fileOk
    return { ok, vocalOk, fileOk, reason: ok ? '' : '音频下载失败' }
  }

  const { filePath, ext, size } = downloaded
  let compressedPath = null

  try {
    // 写入音频标签与封面
    if (cfg.embedAudioTags !== false && ext === 'mp3') {
      const coverBuf = await fetchCoverBuffer(song.cover)
      await embedTags(filePath, ext, {
        name: song.name,
        artist: song.artist,
        album: song.album,
        imgBuffer: coverBuf,
      })
    }

    const toBase64Uri = (p) => `base64://${fs.readFileSync(p).toString('base64')}`
    const BASE64_COMPRESS_THRESHOLD = 8 * 1024 * 1024

    // 若原文件超过 8MB（如 25MB+ 无损 FLAC），先用 ffmpeg 压成紧凑 MP3，避免 30MB+ base64 阻塞 WebSocket 导致 60 秒超时断连
    const ensureCompactMp3 = async () => {
      if (compressedPath && fs.existsSync(compressedPath)) return compressedPath
      const outPath = `${uniquePrefix}_compact.mp3`
      await compressToMp3(filePath, outPath, Number(cfg.compressBitrate || 128))
      compressedPath = outPath
      return compressedPath
    }

    // 5. 语音通道兜底投递
    if (sendVocal && !vocalOk) {
      try {
        let voicePath = filePath
        if (cfg.ffmpegCompress !== false && (ext !== 'mp3' || size > BASE64_COMPRESS_THRESHOLD)) {
          try {
            voicePath = await ensureCompactMp3()
          } catch {
            voicePath = filePath
          }
        }
        await e.reply(segment.record(toBase64Uri(voicePath)))
        vocalOk = true
      } catch (err) {
        logger.warn(`[${PLUGIN_NAME}] 语音发送失败: ${err.message}`)
        if (cfg.ffmpegCompress !== false && !compressedPath) {
          try {
            const compact = await ensureCompactMp3()
            await e.reply(segment.record(toBase64Uri(compact)))
            vocalOk = true
          } catch (err2) {
            logger.warn(`[${PLUGIN_NAME}] 压缩语音兜底失败: ${err2.message}`)
          }
        }
      }
    }

    // 6. 群/好友文件通道兜底投递
    if (uploadFile && !fileOk) {
      const sendTargetFile = async (p, name) => {
        const payload = toBase64Uri(p)
        const trySendFileApi = async (fileArg) => {
          if (e.isGroup && typeof e.group?.sendFile === 'function') {
            await e.group.sendFile(fileArg, name)
            return true
          }
          if (typeof e.friend?.sendFile === 'function') {
            await e.friend.sendFile(fileArg, name)
            return true
          }
          if (typeof segment?.file === 'function') {
            await e.reply(segment.file(fileArg, name))
            return true
          }
          return false
        }
        try {
          if (await sendViaOneBotMsg(payload, name)) return true
        } catch (msgErr) {
          logger.warn(`[${PLUGIN_NAME}] OneBot file 段直发失败 (${(fs.statSync(p).size / 1048576).toFixed(1)}MB): ${msgErr.message}`)
        }
        try {
          return await trySendFileApi(payload)
        } catch (b64Err) {
          logger.warn(`[${PLUGIN_NAME}] base64 sendFile 失败 (${(fs.statSync(p).size / 1048576).toFixed(1)}MB): ${b64Err.message}`)
          return await trySendFileApi(p)
        }
      }

      let sendPath = filePath
      let targetName = `${baseName}.${ext}`

      if (cfg.ffmpegCompress !== false && size > BASE64_COMPRESS_THRESHOLD) {
        try {
          sendPath = await ensureCompactMp3()
          targetName = `${baseName}.mp3`
          logger.info(`[${PLUGIN_NAME}] 文件较大 (${(size / 1048576).toFixed(1)}MB)，已压缩为 MP3 发送`)
        } catch (compErr) {
          logger.warn(`[${PLUGIN_NAME}] 预压缩失败，尝试发送原文件: ${compErr.message}`)
        }
      }

      try {
        fileOk = await sendTargetFile(sendPath, targetName)
      } catch (err) {
        logger.warn(`[${PLUGIN_NAME}] 文件发送失败: ${err.message}`)
        if (cfg.ffmpegCompress !== false && sendPath === filePath) {
          try {
            const compact = await ensureCompactMp3()
            fileOk = await sendTargetFile(compact, `${baseName}.mp3`)
          } catch (err2) {
            logger.warn(`[${PLUGIN_NAME}] 压缩文件兜底失败: ${err2.message}`)
          }
        }
      }
    }

    const ok = vocalOk || fileOk
    return {
      ok,
      vocalOk,
      fileOk,
      reason: ok ? '' : '语音与文件通道均发送失败',
    }
  } finally {
    scheduleCleanup(filePath, keepSec)
    if (compressedPath && compressedPath !== filePath) {
      scheduleCleanup(compressedPath, keepSec)
    }
  }
}
