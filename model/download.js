import fs from 'node:fs'
import { PLUGIN_NAME } from './config.js'

export const DEFAULT_DOWNLOAD_CONFIG = {
  api: 'https://api.chksz.com/api',
  apikey: '',
  default_level: 'lossless',
  max_retries: 3,
}

const CHROME_VERSIONS = [
  '128.0.6613.137',
  '128.0.6613.138',
  '129.0.6668.58',
  '129.0.6668.70',
  '130.0.6723.58',
  '131.0.6778.85',
  '132.0.6834.110',
]

const PLATFORMS = [
  'Windows NT 10.0; Win64; x64',
  'Macintosh; Intel Mac OS X 14_6_1',
  'X11; Linux x86_64',
]

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function randomUa() {
  const chrome = pick(CHROME_VERSIONS)
  const plat = pick(PLATFORMS)
  return `Mozilla/5.0 (${plat}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
}

export function headersFor(url, extra = {}) {
  let host = ''
  let origin = ''
  try {
    const parsed = new URL(url)
    host = parsed.hostname || ''
    origin = `${parsed.protocol}//${parsed.hostname}`
  } catch {
    // ignore
  }
  const chromeVer = pick(CHROME_VERSIONS)
  const majorVer = chromeVer.split('.')[0]
  const ua = randomUa()
  const platformName = ua.includes('Windows') ? 'Windows' : 'macOS'

  return {
    'User-Agent': ua,
    Accept: '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Accept-Encoding': 'identity',
    ...(host ? { Host: host } : {}),
    ...(origin ? { Origin: origin, Referer: `${origin}/` } : { Referer: 'https://music.163.com/' }),
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Ch-Ua': `"Chromium";v="${majorVer}", "Not/A)Brand";v="99"`,
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': `"${platformName}"`,
    ...extra,
  }
}

export async function tryHttps(url) {
  if (!url || !url.startsWith('http://')) return url
  const httpsUrl = url.replace('http://', 'https://', 1)
  try {
    const res = await fetch(httpsUrl, {
      method: 'HEAD',
      headers: headersFor(httpsUrl),
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
    })
    if (res.status < 500) return httpsUrl
  } catch {
    // fallback to original http
  }
  return url
}

export async function apiGet(path, params = {}, { timeout = 12000, cfg = {} } = {}) {
  const baseApi = String(cfg.downloadApi || DEFAULT_DOWNLOAD_CONFIG.api).replace(/\/+$/, '')
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null) query.set(k, String(v))
  }
  const url = `${baseApi}${path}${query.toString() ? `?${query}` : ''}`
  const headers = headersFor(baseApi, { Accept: 'application/json' })
  const retries = Math.max(1, Number(cfg.downloadMaxRetries || DEFAULT_DOWNLOAD_CONFIG.max_retries) || 3)

  let lastErr = null
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(timeout),
      })
      if (res.ok) {
        return await res.json()
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * attempt))
      }
    } catch (err) {
      lastErr = err
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * attempt))
      } else {
        throw lastErr
      }
    }
  }
  return null
}

export async function getSongMeta(sid, level = null, cfg = {}) {
  let lvl = level || cfg.quality || DEFAULT_DOWNLOAD_CONFIG.default_level
  if (lvl === 'auto') lvl = DEFAULT_DOWNLOAD_CONFIG.default_level
  const apikey = String(cfg.downloadApiKey || DEFAULT_DOWNLOAD_CONFIG.apikey || '').trim()
  if (!apikey) return {}
  try {
    const body = await apiGet('/163_music', { id: String(sid), level: lvl, apikey }, { timeout: 12000, cfg })
    if (!body || body.code !== 200) return {}
    let raw = body.data
    if (Array.isArray(raw)) raw = raw[0] || {}
    return raw && typeof raw === 'object' ? raw : {}
  } catch (err) {
    logger.debug(`[${PLUGIN_NAME}] getSongMeta 失败: ${err.message}`)
    return {}
  }
}

let _nodeId3 = undefined
async function getNodeId3() {
  if (_nodeId3 !== undefined) return _nodeId3
  try {
    const mod = await import('node-id3')
    _nodeId3 = mod.default || mod
  } catch {
    _nodeId3 = null
  }
  return _nodeId3
}

export async function embedTags(filePath, ext, { name = '', artist = '', album = '', imgBuffer = null } = {}) {
  if (!filePath || !fs.existsSync(filePath)) return
  const cleanExt = String(ext || '').replace(/^\./, '').toLowerCase()
  if (cleanExt !== 'mp3') return
  const NodeID3 = await getNodeId3()
  if (!NodeID3) return
  try {
    const tags = {
      title: name || undefined,
      artist: artist || undefined,
      album: album || undefined,
    }
    if (imgBuffer && imgBuffer.length > 0) {
      tags.image = {
        mime: 'image/jpeg',
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: imgBuffer,
      }
    }
    NodeID3.update(tags, filePath)
  } catch (err) {
    logger.debug(`[${PLUGIN_NAME}] 写入 ID3 标签失败: ${err.message}`)
  }
}
