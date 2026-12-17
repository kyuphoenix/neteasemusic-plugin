import { getConfig, PLUGIN_NAME } from './config.js'
import { QUALITY_LABEL, qualityCandidates } from './quality.js'

export const API_TIMEOUT_SEC = 20
export const SHORT_LINK_TIMEOUT_SEC = 8
export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

export const SHORT_LINK_RE = /https?:\/\/[\w.-]*\.?163cn\.tv\/\S+/g
const ALLOWED_REDIRECT_SUFFIXES = ['163.com', '126.net']

export const ERR_MESSAGES = {
  301: '未登录或登录态已失效',
  400: '参数错误',
  402: '该曲需 VIP/会员才能播放',
  403: '请求被风控拒绝（403），可尝试给 API 服务配置 realIP 或随机中国 IP',
  404: '资源不存在或无版权',
  406: '需要登录，请先发送 #ncm登录',
  460: 'IP 被风控（460 cheating），请给 API 服务配置 realIP 或 randomCNIP',
  502: '网易接口调用失败，请稍后重试',
  503: '请求过于频繁，请稍后再试',
  1101: '登录已过期，请重新 #ncm登录',
}

export class ApiError extends Error {
  constructor(message, { code = null, payload = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.payload = payload
  }
}

export function asInt(v, def = 0) {
  if (v === null || v === undefined || v === '') return def
  const f = Number(v)
  return Number.isFinite(f) ? Math.trunc(f) : def
}

function optInt(v) {
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

function num(v) {
  if (v === null || v === undefined || typeof v === 'object') return 0
  const f = Number(v)
  return Number.isFinite(f) ? f : 0
}

function getBase() {
  return String(getConfig().apiBase || '').trim().replace(/\/+$/, '')
}

function getCookie() {
  return String(getConfig().defaultCookie || '').trim()
}

function mergeCookie(base, extra) {
  if (!base) return extra
  if (!extra) return base
  const merged = new Map()
  for (const raw of [base, extra]) {
    for (const part of raw.split(';')) {
      const p = part.trim()
      const idx = p.indexOf('=')
      if (idx > 0) {
        merged.set(p.slice(0, idx).trim(), p.slice(idx + 1).trim())
      }
    }
  }
  return Array.from(merged.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

function safeUrl(url) {
  return String(url || '').split('?')[0]
}

function errMsgFor(code, status = 0) {
  const codeNum = optInt(code)
  if (codeNum !== null && ERR_MESSAGES[codeNum]) {
    return ERR_MESSAGES[codeNum]
  }
  if (status >= 500) return `网易云 API 服务错误（HTTP ${status}），请检查 api-enhanced 服务`
  if (status === 401) return 'API 鉴权失败（401）'
  if (status >= 400) return `请求失败（HTTP ${status}）`
  return '请求失败'
}

export async function request(pathname, params = {}, method = 'get', userKey = '') {
  if (String(method).toLowerCase() !== 'get') {
    throw new ApiError(`不支持的请求方法: ${method}`)
  }
  const base = getBase()
  if (!base) {
    throw new ApiError('API 地址未配置，请先发送 #ncm api <地址> 或在配置文件中设置 apiBase')
  }

  const query = new URLSearchParams()
  const reqParams = { ...params }
  const globalCookie = getCookie()
  if (globalCookie) {
    reqParams.cookie = reqParams.cookie
      ? mergeCookie(globalCookie, String(reqParams.cookie))
      : globalCookie
  }

  for (const [k, v] of Object.entries(reqParams)) {
    if (v === null || v === undefined) continue
    if (typeof v === 'boolean') query.set(k, v ? '1' : '0')
    else query.set(k, String(v))
  }

  const qs = query.toString()
  const url = `${base}${pathname}${qs ? `?${qs}` : ''}`

  let res
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(API_TIMEOUT_SEC * 1000),
    })
  } catch (err) {
    const msg = err?.name === 'TimeoutError' ? '请求超时' : err?.message || String(err)
    throw new ApiError(`API 请求失败 (${safeUrl(url)}): ${msg}`)
  }

  let body = null
  try {
    body = await res.json()
  } catch {
    throw new ApiError(errMsgFor(null, res.status))
  }

  if (!res.ok) {
    const code = body?.code ?? res.status
    const msg = body?.message || body?.msg || errMsgFor(code, res.status)
    throw new ApiError(msg, { code, payload: body })
  }

  // 部分接口（如 /login/qr/check）用 code 800/801/802/803 表示业务状态
  const code = optInt(body?.code)
  if (code !== null && code !== 200 && !(code >= 800 && code <= 803) && pathname !== '/daily_signin') {
    const msg = body?.message || body?.msg || errMsgFor(code, res.status)
    throw new ApiError(msg, { code, payload: body })
  }

  return body || {}
}

// ──────────── 短链展开 ────────────

function hostAllowed(host) {
  return ALLOWED_REDIRECT_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))
}

async function followRedirect(url) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(SHORT_LINK_TIMEOUT_SEC * 1000),
    })
    const finalUrl = String(res.url || '')
    const host = new URL(finalUrl).hostname.toLowerCase()
    return hostAllowed(host) ? finalUrl : ''
  } catch {
    return ''
  }
}

export async function expandShortLinks(text) {
  const str = String(text || '')
  const links = str.match(SHORT_LINK_RE)
  if (!links || !links.length) return text
  let out = str
  for (const link of links) {
    const finalUrl = await followRedirect(link)
    if (finalUrl) {
      out = out.replace(link, finalUrl)
    }
  }
  return out
}

// ──────────── 归一化 ────────────

function collect(items, normalizer) {
  const out = []
  for (let i = 0; i < (items || []).length; i++) {
    const norm = normalizer(items[i], i)
    if (norm) out.push(norm)
  }
  return out
}

function normArtists(item) {
  const arr = item?.artists || item?.ar
  if (Array.isArray(arr)) {
    return arr
      .map((a) => a?.name || '')
      .filter(Boolean)
      .join(' / ')
  }
  const singer = item?.singer || item?.singers || ''
  return singer ? String(singer) : ''
}

function normAlbum(item) {
  const album = item?.album || item?.al
  if (!album || typeof album !== 'object') return ['', '']
  return [album.name || '', album.picUrl || '']
}

function normFee(item) {
  let fee = Math.trunc(num(item?.fee))
  const priv = item?.privilege
  if (priv && typeof priv === 'object' && priv.fee !== undefined && priv.fee !== null) {
    fee = Math.trunc(num(priv.fee))
  }
  return [fee, fee === 1 || fee === 4, fee === 8]
}

export function durationText(dtMs) {
  const sec = Math.trunc(dtMs / 1000)
  if (sec <= 0) return ''
  const m = String(Math.floor(sec / 60)).padStart(2, '0')
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}

export function normalizeSong(item, idx = 0) {
  if (!item || typeof item !== 'object') return null
  const name = item.name || item.title || ''
  if (!name) return null
  const [albumName, cover] = normAlbum(item)
  const dt = num(item.dt || item.duration || 0)
  const [fee, payplay, trial] = normFee(item)
  const mvid = item.mvid || item.mv || 0
  return {
    index: idx + 1,
    id: item.id || 0,
    name,
    artist: normArtists(item),
    album: albumName,
    cover: cover || '',
    duration: durationText(dt),
    dtMs: Math.trunc(dt),
    fee,
    payplay,
    trial,
    mvid: Math.trunc(num(mvid)),
  }
}

export function normalizePlaylist(item, idx = 0) {
  if (!item || typeof item !== 'object') return null
  const name = item.name || ''
  if (!name) return null
  const creator = item.creator && typeof item.creator === 'object' ? item.creator : {}
  return {
    index: idx + 1,
    id: item.id,
    name,
    cover: item.picUrl || item.coverImgUrl || '',
    playCount: Math.trunc(num(item.playCount)),
    trackCount: Math.trunc(num(item.trackCount)),
    creator: creator.nickname || '',
  }
}

// ──────────── 搜索 ────────────

export async function search(keyword, { type = 1, limit = 10, offset = 0, userKey = '' } = {}) {
  const body = await request('/cloudsearch', { keywords: keyword, type, limit, offset }, 'get', userKey)
  const songs = body?.result?.songs || []
  return collect(songs, normalizeSong)
}

export async function searchArtists(keyword, { limit = 5, userKey = '' } = {}) {
  const body = await request('/cloudsearch', { keywords: keyword, type: 100, limit }, 'get', userKey)
  const artists = body?.result?.artists || []
  return artists
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.img1v1Url || '',
    }))
}

export async function searchAlbums(keyword, { limit = 5, userKey = '' } = {}) {
  const body = await request('/cloudsearch', { keywords: keyword, type: 10, limit }, 'get', userKey)
  const albums = body?.result?.albums || []
  return albums
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.picUrl || '',
      artist: a.artist?.name || '',
    }))
}

export async function searchPlaylists(keyword, { limit = 5, userKey = '' } = {}) {
  const body = await request('/cloudsearch', { keywords: keyword, type: 1000, limit }, 'get', userKey)
  const pls = body?.result?.playlists || []
  return collect(pls, normalizePlaylist)
}

export async function searchSuggest(keyword, { userKey = '' } = {}) {
  const body = await request('/search/suggest', { keywords: keyword }, 'get', userKey)
  const result = body?.result || {}
  const out = []
  for (const key of ['artists', 'albums', 'songs']) {
    for (const item of result[key] || []) {
      if (item && typeof item === 'object' && item.name) {
        out.push(String(item.name))
      }
    }
  }
  return [...new Set(out)].slice(0, 10)
}

export async function hotSearch({ userKey = '' } = {}) {
  const body = await request('/search/hot/detail', {}, 'get', userKey)
  const data = (body?.data || []).slice(0, 15)
  return data
    .filter((h) => h && typeof h === 'object')
    .map((h, i) => ({
      index: i + 1,
      word: h.searchWord || '',
      score: Math.trunc(num(h.score)),
      content: h.content || '',
    }))
}

// ──────────── 账号与特权 ────────────

const PRIVILEGE_CACHE_TTL_MS = 600 * 1000
const PRIVILEGE_CACHE_MAX = 256
const _privilegeCache = new Map()

export function clearPrivilegeCache() {
  _privilegeCache.clear()
}

export async function vipInfo({ userKey = '' } = {}) {
  return request('/vip/info', {}, 'get', userKey)
}

export async function hasHighQualityPrivilege(userKey = '') {
  if (!getCookie()) return false
  const now = Date.now()
  const cached = _privilegeCache.get(userKey)
  if (cached && now - cached.ts < PRIVILEGE_CACHE_TTL_MS) {
    return cached.privileged
  }
  let privileged = false
  try {
    const body = await vipInfo({ userKey })
    const data = body?.data || {}
    for (const pkgKey of ['associator', 'musicPackage', 'redplus']) {
      const pkg = data[pkgKey]
      if (!pkg || typeof pkg !== 'object') continue
      const level = optInt(pkg.vipLevel) || optInt(pkg.vipCode) || 0
      const expire = optInt(pkg.expireTime) || 0
      if (level > 0 && expire > now) {
        privileged = true
        break
      }
    }
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 查询会员特权失败，本次按无特权处理: ${err.message}`)
  }
  _privilegeCache.set(userKey, { privileged, ts: now })
  if (_privilegeCache.size > PRIVILEGE_CACHE_MAX) {
    const oldestKey = [..._privilegeCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0]?.[0]
    if (oldestKey !== undefined) _privilegeCache.delete(oldestKey)
  }
  return privileged
}

export async function qrKey({ userKey = '' } = {}) {
  const body = await request('/login/qr/key', { timestamp: Date.now() }, 'get', userKey)
  return body?.data?.unikey || ''
}

export async function qrCreate(key, { userKey = '' } = {}) {
  const body = await request('/login/qr/create', { key, qrimg: 'true' }, 'get', userKey)
  const data = body?.data || {}
  return {
    qrurl: data.qrurl || '',
    qrimg: data.qrimg || '',
  }
}

export async function qrCheck(key, { userKey = '' } = {}) {
  return request('/login/qr/check', { key, timestamp: Date.now() }, 'get', userKey)
}

export async function logout({ userKey = '' } = {}) {
  return request('/logout', {}, 'get', userKey)
}

export async function loginStatus({ userKey = '' } = {}) {
  const body = await request('/login/status', {}, 'get', userKey)
  const data = body?.data || {}
  const profile = data.profile && typeof data.profile === 'object' ? data.profile : null
  const account = data.account && typeof data.account === 'object' ? data.account : null
  return {
    code: body?.code || data.code || null,
    profile,
    account,
  }
}

// ──────────── 歌曲 ────────────

export async function songUrlV1(songId, level = 'lossless', { unblock = false, userKey = '' } = {}) {
  const params = { id: songId, level }
  if (unblock) params.unblock = 'true'
  if (level === 'dolby') params.cookie = 'os=pc'
  const body = await request('/song/url/v1', params, 'get', userKey)
  const data = body?.data || []
  const d0 = Array.isArray(data) && data[0] && typeof data[0] === 'object' ? data[0] : {}
  return {
    url: d0.url || '',
    level: d0.level || level,
    fee: d0.fee,
    proxyUrl: d0.proxyUrl || '',
    code: d0.code,
    raw: d0,
  }
}

export async function songUrlBest(songId, { level = 'auto', userKey = '', unblockFallback = true } = {}) {
  const q = String(level || 'auto').toLowerCase()
  const fullLadder = (q === 'auto' || q === 'adaptive' || q === 'best') && (await hasHighQualityPrivilege(userKey))
  const levels = qualityCandidates(level, { fullLadder })
  let lastErr = null
  let lastCode = null

  for (const lv of levels) {
    try {
      const r = await songUrlV1(songId, lv, { unblock: false, userKey })
      if (r.url) return r
      const code = optInt(r.code)
      if (code !== null) lastCode = code
      lastErr = new ApiError(`无 ${QUALITY_LABEL[lv] || lv} 音质（${lv}）`)
    } catch (err) {
      lastErr = err
      lastCode = optInt(err.code) || lastCode
    }
  }

  if (unblockFallback) {
    try {
      const r = await songUrlV1(songId, 'lossless', { unblock: true, userKey })
      if (r.url) {
        r.unblocked = true
        return r
      }
      const code = optInt(r.code)
      if (code !== null) lastCode = code
    } catch (err) {
      lastErr = err
      lastCode = optInt(err.code) || lastCode
    }
  }

  if (lastCode !== null && ERR_MESSAGES[lastCode]) {
    throw new ApiError(ERR_MESSAGES[lastCode], { code: lastCode })
  }
  if (lastErr) throw lastErr
  throw new ApiError('无法获取播放链接（可能无版权或需要 VIP）')
}

export async function songDetail(ids, { userKey = '' } = {}) {
  const idStr = (Array.isArray(ids) ? ids : [ids]).join(',')
  const body = await request('/song/detail', { ids: idStr }, 'get', userKey)
  return collect(body?.songs || [], normalizeSong)
}

export async function lyric(songId, { userKey = '' } = {}) {
  const body = await request('/lyric', { id: songId }, 'get', userKey)
  return {
    lrc: body?.lrc?.lyric || '',
    tlyric: body?.tlyric?.lyric || '',
  }
}

export async function lyricNew(songId, { userKey = '' } = {}) {
  const body = await request('/lyric/new', { id: songId }, 'get', userKey)
  return {
    lrc: body?.lrc?.lyric || '',
    yrc: body?.yrc?.lyric || '',
  }
}

export async function simiSongs(songId, { limit = 10, userKey = '' } = {}) {
  const body = await request('/simi/song', { id: songId, limit }, 'get', userKey)
  return collect(body?.songs || [], normalizeSong)
}

export async function relatedPlaylists(playlistId, { limit = 10, userKey = '' } = {}) {
  const body = await request('/playlist/detail/rcmd/get', { id: playlistId }, 'get', userKey)
  const recs = body?.data?.recPlaylist || []
  const out = []
  for (let i = 0; i < Math.min(recs.length, limit); i++) {
    const rec = recs[i]
    if (!rec || typeof rec !== 'object') continue
    const norm = normalizePlaylist(rec.playlist, i)
    if (norm) out.push(norm)
  }
  return out
}

// ──────────── 评论 ────────────

function normalizeComment(item, idx = 0, hot = false) {
  if (!item || typeof item !== 'object') return null
  const user = item.user && typeof item.user === 'object' ? item.user : {}
  return {
    index: idx + 1,
    nick: user.nickname || '',
    avatar: user.avatarUrl || '',
    time: Math.trunc(num(item.time)),
    likes: Math.trunc(num(item.likedCount)),
    content: item.content || '',
    hot,
  }
}

function commentsFromBody(body) {
  const out = []
  const hot = body?.hotComments || []
  const normal = body?.comments || []
  hot.forEach((c, i) => {
    const norm = normalizeComment(c, i, true)
    if (norm) out.push(norm)
  })
  normal.forEach((c, i) => {
    const norm = normalizeComment(c, hot.length + i, false)
    if (norm) out.push(norm)
  })
  return out
}

export async function comment(songId, { limit = 20, userKey = '' } = {}) {
  const body = await request('/comment/music', { id: songId, limit }, 'get', userKey)
  return commentsFromBody(body)
}

export async function commentPlaylist(playlistId, { limit = 20, userKey = '' } = {}) {
  const body = await request('/comment/playlist', { id: playlistId, limit }, 'get', userKey)
  return commentsFromBody(body)
}

export async function commentAlbum(albumId, { limit = 20, userKey = '' } = {}) {
  const body = await request('/comment/album', { id: albumId, limit }, 'get', userKey)
  return commentsFromBody(body)
}

// ──────────── 歌单 / 榜单 / 新碟 / 电台 ────────────

export async function playlistDetail(playlistId, { userKey = '' } = {}) {
  const body = await request('/playlist/detail', { id: playlistId }, 'get', userKey)
  const pl = body?.playlist
  if (!pl || typeof pl !== 'object' || !pl.name) return null
  return {
    id: pl.id || playlistId,
    name: pl.name || '',
    cover: pl.coverImgUrl || pl.picUrl || '',
    playCount: Math.trunc(num(pl.playCount)),
    trackCount: Math.trunc(num(pl.trackCount)),
    creator: pl.creator?.nickname || '',
  }
}

export async function playlistTracks(playlistId, { limit = 1000, userKey = '' } = {}) {
  const body = await request('/playlist/track/all', { id: playlistId, limit, offset: 0 }, 'get', userKey)
  return collect(body?.songs || [], normalizeSong)
}

export async function toplist({ userKey = '' } = {}) {
  const body = await request('/toplist', {}, 'get', userKey)
  return (body?.list || [])
    .filter((t) => t && typeof t === 'object')
    .map((t, i) => ({
      index: i + 1,
      id: t.id,
      name: t.name || '',
      updateFrequency: t.updateFrequency || '',
      cover: t.coverImgUrl || '',
    }))
}

export async function topDetail(chartId, { limit = 60, userKey = '' } = {}) {
  const body = await request('/playlist/track/all', { id: chartId, limit, offset: 0 }, 'get', userKey)
  return collect(body?.songs || [], normalizeSong)
}

export async function newSongs({ area = 0, limit = 30, userKey = '' } = {}) {
  const body = await request('/top/song', { type: area, limit }, 'get', userKey)
  return collect(body?.data || [], normalizeSong)
}

export async function highqualityPlaylists({ cat = '', limit = 20, userKey = '' } = {}) {
  const params = { limit }
  if (cat) params.cat = cat
  const body = await request('/top/playlist/highquality', params, 'get', userKey)
  return collect(body?.playlists || [], normalizePlaylist)
}

export async function playlistCats({ userKey = '' } = {}) {
  const body = await request('/playlist/catlist', {}, 'get', userKey)
  return (body?.sub || [])
    .filter((s) => s && typeof s === 'object' && s.name)
    .map((s) => ({ name: s.name, count: Math.trunc(num(s.count)) }))
}

export async function banner({ userKey = '' } = {}) {
  const body = await request('/banner', {}, 'get', userKey)
  return (body?.banners || [])
    .slice(0, 10)
    .filter((b) => b && typeof b === 'object')
    .map((b, i) => ({
      index: i + 1,
      title: b.title || b.typeTitle || '',
      typeTitle: b.typeTitle || '',
      url: b.url || '',
      image: b.imageUrl || b.pic || '',
    }))
}

export async function simiPlaylists(songId, { limit = 10, userKey = '' } = {}) {
  const body = await request('/simi/playlist', { id: songId, limit }, 'get', userKey)
  return collect((body?.playlists || []).slice(0, limit), normalizePlaylist)
}

export async function toplistArtist({ userKey = '' } = {}) {
  const body = await request('/toplist/artist', {}, 'get', userKey)
  let lst = body?.list || []
  if (lst && !Array.isArray(lst) && typeof lst === 'object') {
    lst = lst.artists || []
  }
  return (lst || [])
    .slice(0, 20)
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.img1v1Url || '',
    }))
}

export async function albumNewest({ limit = 10, userKey = '' } = {}) {
  const body = await request('/album/newest', { limit }, 'get', userKey)
  return (body?.albums || [])
    .slice(0, limit)
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.picUrl || '',
      artist: a.artist?.name || a.artistName || '',
      publishTime: Math.trunc(num(a.publishTime)),
      size: Math.trunc(num(a.size)),
    }))
}

export async function topArtists({ limit = 20, userKey = '' } = {}) {
  const body = await request('/top/artists', { limit }, 'get', userKey)
  return (body?.artists || [])
    .slice(0, limit)
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.img1v1Url || '',
    }))
}

export async function topAlbum({ area = 'ALL', limit = 10, userKey = '' } = {}) {
  const body = await request('/top/album', { area, type: 'new', limit }, 'get', userKey)
  const data = body?.data || body?.weekData || []
  return (data || [])
    .slice(0, limit)
    .filter((a) => a && typeof a === 'object')
    .map((a, i) => ({
      index: i + 1,
      id: a.id || 0,
      name: a.name || '',
      cover: a.picUrl || a.cover || '',
      artist: a.artist?.name || a.artistName || '',
      publishTime: Math.trunc(num(a.publishTime)),
    }))
}

export async function topMv({ limit = 10, userKey = '' } = {}) {
  const body = await request('/top/mv', { limit }, 'get', userKey)
  return (body?.data || [])
    .slice(0, limit)
    .filter((m) => m && typeof m === 'object')
    .map((m, i) => ({
      index: i + 1,
      id: m.id || 0,
      name: m.name || '',
      artist: m.artistName || '',
      cover: m.cover || '',
      playCount: Math.trunc(num(m.playCount)),
    }))
}

export async function djRecommend({ limit = 10, userKey = '' } = {}) {
  const body = await request('/dj/recommend', {}, 'get', userKey)
  const lst = body?.djRadios || []
  return lst
    .slice(0, limit)
    .filter((r) => r && typeof r === 'object')
    .map((r, i) => ({
      index: i + 1,
      id: r.id || 0,
      name: r.name || '',
      desc: r.rcmdtext || r.desc || '',
      cover: r.picUrl || '',
      subCount: Math.trunc(num(r.subCount)),
    }))
}

export async function topPlaylists({ cat = '全部', limit = 20, userKey = '' } = {}) {
  const body = await request('/top/playlist', { cat, limit, order: 'hot' }, 'get', userKey)
  return collect(body?.playlists || [], normalizePlaylist)
}

export async function playlistHotTags({ userKey = '' } = {}) {
  const body = await request('/playlist/hot', {}, 'get', userKey)
  return (body?.tags || [])
    .filter((t) => t && typeof t === 'object' && t.name)
    .map((t) => ({
      name: t.name,
      usedCount: Math.trunc(num(t.usedCount)),
    }))
}

// ──────────── 歌手 / 专辑 / MV ────────────

export async function artistTopSongs(artistId, { limit = 30, userKey = '' } = {}) {
  const body = await request('/artist/top/song', { id: artistId, limit }, 'get', userKey)
  return collect(body?.songs || [], normalizeSong)
}

export async function albumDetail(albumId, { userKey = '' } = {}) {
  const body = await request('/album', { id: albumId }, 'get', userKey)
  const album = body?.album
  let albumInfo = null
  if (album && typeof album === 'object' && album.name) {
    albumInfo = {
      id: album.id || 0,
      name: album.name || '',
      cover: album.picUrl || '',
      artist: album.artist?.name || '',
      publishTime: Math.trunc(num(album.publishTime)),
    }
  }
  return [albumInfo, collect(body?.songs || [], normalizeSong)]
}

export async function searchMv(keyword, { limit = 5, userKey = '' } = {}) {
  const body = await request('/cloudsearch', { keywords: keyword, type: 1004, limit }, 'get', userKey)
  const mvs = body?.result?.mvs || []
  return mvs
    .filter((m) => m && typeof m === 'object')
    .map((m, i) => ({
      index: i + 1,
      id: m.id || 0,
      name: m.name || '',
      artist: m.artistName || '',
      cover: m.cover || '',
      duration: durationText(num(m.duration)),
      playCount: Math.trunc(num(m.playCount)),
    }))
}

export async function mvDetail(mvid, { userKey = '' } = {}) {
  const body = await request('/mv/detail', { mvid }, 'get', userKey)
  const mp = (body?.data && typeof body.data === 'object' ? body.data : null) ||
    (body?.mp && typeof body.mp === 'object' ? body.mp : null)
  if (!mp) return {}
  return {
    id: mp.id || mvid,
    name: mp.name || '',
    artist: mp.artistName || '',
    cover: mp.cover || mp.imgurl || '',
    duration: durationText(num(mp.duration)),
    playCount: Math.trunc(num(mp.playCount)),
    desc: String(mp.briefDesc || mp.desc || '').slice(0, 200),
  }
}

export async function mvUrl(mvid, { r = 1080, userKey = '' } = {}) {
  const body = await request('/mv/url', { id: mvid, r }, 'get', userKey)
  return body?.data?.url || ''
}

// ──────────── 推荐 / 用户（需登录） ────────────

export async function recommendPlaylists({ limit = 15, userKey = '' } = {}) {
  const body = await request('/personalized', { limit }, 'get', userKey)
  return collect(body?.result || [], normalizePlaylist)
}

export async function dailySongs({ userKey = '' } = {}) {
  const body = await request('/recommend/songs', {}, 'get', userKey)
  return collect(body?.data?.dailySongs || [], normalizeSong)
}

export async function recommendNewsong({ limit = 15, userKey = '' } = {}) {
  const body = await request('/personalized/newsong', { limit }, 'get', userKey)
  const out = []
  const lst = body?.result || []
  for (let i = 0; i < lst.length; i++) {
    const item = lst[i]
    if (!item || typeof item !== 'object') continue
    const s = item.song && typeof item.song === 'object' ? item.song : item
    const norm = normalizeSong(s, i)
    if (norm) out.push(norm)
  }
  return out
}

export async function personalFm({ userKey = '' } = {}) {
  const body = await request('/personal_fm', {}, 'get', userKey)
  return collect(body?.data || [], normalizeSong)
}

export async function likelist(uid, { limit = 30, userKey = '' } = {}) {
  const body = await request('/likelist', { uid }, 'get', userKey)
  const ids = body?.ids || []
  if (!ids.length) return []
  return songDetail(ids.slice(0, limit), { userKey })
}

export async function userRecord(uid, { type = 1, limit = 30, userKey = '' } = {}) {
  const body = await request('/user/record', { uid, type }, 'get', userKey)
  const key = type === 1 ? 'weekData' : 'allData'
  const data = (body?.[key] || []).slice(0, limit)
  const out = []
  for (let i = 0; i < data.length; i++) {
    const item = data[i]
    if (!item || typeof item !== 'object') continue
    const s = item.song && typeof item.song === 'object' ? item.song : null
    const norm = s ? normalizeSong(s, i) : null
    if (norm) {
      norm.playCount = Math.trunc(num(item.playCount || item.playedNum))
      out.push(norm)
    }
  }
  return out
}

export async function dailySignin({ type = 0, userKey = '' } = {}) {
  return request('/daily_signin', { type }, 'get', userKey)
}

export async function userCloud({ limit = 30, userKey = '' } = {}) {
  const body = await request('/user/cloud', { limit, offset: 0 }, 'get', userKey)
  const data = body?.data
  let songs = []
  if (Array.isArray(data)) songs = data
  else if (data && typeof data === 'object') songs = data.songs || []
  return songs
    .filter((s) => s && typeof s === 'object')
    .map((s, i) => {
      let artist = s.artist || ''
      if (Array.isArray(artist)) {
        artist = artist.map((a) => a?.name || '').filter(Boolean).join(' / ')
      }
      const dt = num(s.songTime || s.duration)
      return {
        index: i + 1,
        id: s.songId || s.id || 0,
        name: s.songName || s.name || '',
        artist: String(artist),
        album: s.album || '',
        cover: s.cover || s.albumPic || '',
        duration: durationText(dt),
        dtMs: Math.trunc(dt),
        fee: 0,
        payplay: false,
        trial: false,
        mvid: 0,
      }
    })
}

export async function recordRecentSong({ limit = 30, userKey = '' } = {}) {
  const body = await request('/record/recent/song', { limit }, 'get', userKey)
  const lst = body?.data?.list || []
  const out = []
  for (let i = 0; i < lst.length; i++) {
    const item = lst[i]
    if (!item || typeof item !== 'object') continue
    const s =
      item.data && typeof item.data === 'object'
        ? item.data
        : item.resource && typeof item.resource === 'object'
          ? item.resource
          : null
    const norm = s ? normalizeSong(s, i) : null
    if (norm) {
      norm.playTime = Math.trunc(num(item.playTime))
      out.push(norm)
    }
  }
  return out
}

export async function historyRecommendSongs({ userKey = '' } = {}) {
  const body = await request('/history/recommend/songs', {}, 'get', userKey)
  const data = body?.data
  if (!data || typeof data !== 'object') return []
  let songs = data.songs || []
  if (!songs.length) {
    const dates = data.dates || []
    if (!dates.length) return []
    const body2 = await request('/history/recommend/songs/detail', { date: dates[0] }, 'get', userKey)
    songs = body2?.data?.songs || []
  }
  return collect(songs, normalizeSong)
}

export async function userPlaylist(uid, { limit = 30, userKey = '' } = {}) {
  const body = await request('/user/playlist', { uid, limit, offset: 0 }, 'get', userKey)
  return collect(body?.playlist || [], normalizePlaylist)
}

export async function like(songId, { isLike = true, userKey = '' } = {}) {
  return request('/like', { id: songId, like: isLike ? 'true' : 'false' }, 'get', userKey)
}

export async function songLikeCheck(ids, { userKey = '' } = {}) {
  const idList = Array.isArray(ids) ? ids : [ids]
  const body = await request('/song/like/check', { ids: JSON.stringify(idList) }, 'get', userKey)
  const likedIds = new Set((body?.ids || []).map((x) => String(x)))
  const out = {}
  for (const id of idList) {
    out[String(id)] = likedIds.has(String(id))
  }
  return out
}
