import * as ncmapi from './api.js'
import { ApiError, asInt } from './api.js'
import * as cardlib from './cards.js'
import { getConfig, PLUGIN_NAME, saveConfig } from './config.js'
import { deliverSong } from './delivery.js'
import { getSongMeta } from './download.js'
import {
  fmtAlbumShowTip,
  fmtAlbumTracksTip,
  fmtPlaylistShowTip,
  fmtPlaylistTitle,
  MSG_LYRIC_TIP,
  TIP_ALBUM_TRACKS,
  TIP_PLAYLIST_TRACKS,
  unblockLabel,
} from './messages.js'
import { QUALITY_LABEL } from './quality.js'
import { replyCardOrText } from './render.js'

export const NEW_SONG_AREAS = { 华语: 7, 欧美: 96, 日本: 8, 韩国: 16 }
export const PLAY_ALL_LIMIT = 30
export const LIST_PREVIEW_LIMIT = 30
export const LIST_SHOW_LIMIT = 20
export const LYRIC_PAGE_LINES = 36
export const TRANSLATION_MAX_LINES = 12
export const YRC_MAX_LINES = 72
export const QR_IMAGE_KEEP_SEC = 120

export function getScope(e) {
  const platform = e.adapter_name || e.bot?.adapter?.name || 'yunzai'
  return `${platform}:${e.group_id || e.user_id}`
}

export function getUserKey(e) {
  const platform = e.adapter_name || e.bot?.adapter?.name || 'yunzai'
  return `${platform}:${e.user_id}`
}

export function hasCookie() {
  return Boolean(getConfig().defaultCookie)
}

export async function getUid(userKey) {
  const cfg = getConfig()
  if (cfg.defaultUid) return String(cfg.defaultUid)
  const st = await ncmapi.loginStatus({ userKey })
  const uid = st?.profile?.userId
  if (uid) {
    saveConfig({ defaultUid: String(uid) })
    return String(uid)
  }
  return ''
}

export async function resolvePlay(song, cfg, userKey = '') {
  const quality = cfg.quality || 'auto'
  const unblock = cfg.qualityUnblock !== false
  const enableDlApi = cfg.enableDownloadApi !== false

  if (enableDlApi && song?.id) {
    try {
      const meta = await getSongMeta(song.id, quality, cfg)
      if (meta && meta.url) {
        const actualLevel = meta.level || quality
        return {
          url: meta.url,
          level: actualLevel,
          qualityLabel: QUALITY_LABEL[actualLevel] || actualLevel,
          unblocked: false,
          raw: meta,
          fromDownloadApi: true,
        }
      }
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 专用下载 API 取链失败，回退本地 API: ${err.message}`)
    }
  }

  try {
    const play = await ncmapi.songUrlBest(song?.id, {
      level: quality,
      userKey,
      unblockFallback: unblock,
    })
    return {
      url: play.url || '',
      level: play.level,
      qualityLabel: QUALITY_LABEL[play.level] || play.level || '',
      unblocked: Boolean(play.unblocked),
      raw: play,
    }
  } catch (err) {
    return { url: '', error: err.message || String(err), raw: err.payload || null }
  }
}

export async function playSong(e, song, { userKey = '', source = '' } = {}) {
  const cfg = getConfig()
  const play = await resolvePlay(song, cfg, userKey)
  let qualityLabel = play.qualityLabel || ''
  if (play.unblocked) {
    qualityLabel = unblockLabel(qualityLabel)
  }
  let tip
  if (play.url) {
    tip = '正在下载并发送语音/文件…'
  } else if (play.error) {
    tip = play.error
  } else {
    tip = '⚠ 未获取到播放链接，可尝试 #ncm登录 或换个音质'
  }

  const data = cardlib.buildDetailCardData(song, qualityLabel, source, tip)
  await replyCardOrText(e, {
    tplName: 'ncm-detail',
    data,
    formatText: () => cardlib.formatDetailText(song, play, tip),
  })

  if (play.url) {
    await deliverSong(e, song, play, cfg)
  }
}

export async function listToSession(e, keyword, songs, { tip = '' } = {}) {
  const scope = getScope(e)
  await cardlib.SessionStore.set(scope, { type: 'songs', keyword, data: songs })
  const cfg = getConfig()
  const formatText = () => cardlib.formatSongList(songs, keyword, tip)
  if (cfg.renderListCard !== false) {
    const data = cardlib.buildListCardData(keyword, songs, { tip }, cfg)
    await replyCardOrText(e, { tplName: 'ncm-list', data, formatText })
  } else {
    await e.reply(formatText())
  }
  return true
}

export async function playlistListToSession(e, title, pls, { subtitle = '' } = {}) {
  const scope = getScope(e)
  await cardlib.SessionStore.set(scope, { type: 'playlistList', keyword: title, data: pls })
  const tip = TIP_PLAYLIST_TRACKS
  const cfg = getConfig()
  const data = cardlib.buildPlaylistCardData(title, pls, { subtitle, tip, cfg })
  return replyCardOrText(e, {
    tplName: 'ncm-playlist',
    data,
    formatText: () => cardlib.formatPlaylistText(title, pls, tip),
  })
}

export async function albumListToSession(e, title, albums) {
  const scope = getScope(e)
  await cardlib.SessionStore.set(scope, { type: 'albumList', keyword: title, data: albums })
  const tip = TIP_ALBUM_TRACKS
  const cfg = getConfig()
  const items = albums.map((a) => ({
    name: a.name || '',
    sub: a.artist || '',
    tag: a.size || a.trackCount ? `${a.size || a.trackCount}首` : '',
    cover: a.cover || '',
  }))
  const data = cardlib.buildGenericCardData(title, items, { subtitle: '专辑候选', tip, cfg })
  return replyCardOrText(e, {
    tplName: 'ncm-generic',
    data,
    formatText: () => cardlib.formatGenericText(title, items, tip),
  })
}

export async function expandPlaylist(e, session, n) {
  const pls = session.data || []
  if (n < 1 || n > pls.length) {
    await e.reply(`序号超出范围（1-${pls.length}）`)
    return
  }
  const p = pls[n - 1]
  try {
    const songs = await ncmapi.playlistTracks(p.id, { userKey: getUserKey(e) })
    if (!songs.length) {
      await e.reply(`歌单「${p.name}」暂无曲目`)
      return
    }
    const shown = songs.slice(0, LIST_PREVIEW_LIMIT)
    await listToSession(e, fmtPlaylistTitle(p.name), shown, {
      tip: fmtPlaylistShowTip(songs.length, shown.length),
    })
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 歌单展开失败: ${err.message}`)
    await e.reply(`歌单展开失败：${err.message}`)
  }
}

export async function expandAlbum(e, session, n) {
  const albums = session.data || []
  if (n < 1 || n > albums.length) {
    await e.reply(`序号超出范围（1-${albums.length}）`)
    return
  }
  const a = albums[n - 1]
  try {
    const [info, songs] = await ncmapi.albumDetail(a.id, { userKey: getUserKey(e) })
    const name = info?.name || a.name || '专辑'
    if (!songs.length) {
      await e.reply(`专辑「${name}」暂无曲目`)
      return
    }
    const shown = songs.slice(0, LIST_PREVIEW_LIMIT)
    const artist = info?.artist || ''
    const tip =
      shown.length < songs.length
        ? fmtAlbumShowTip(artist, songs.length, shown.length)
        : fmtAlbumTracksTip(artist, songs.length)
    await listToSession(e, `专辑 · ${name}`, shown, { tip })
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 专辑展开失败: ${err.message}`)
    await e.reply(`专辑展开失败：${err.message}`)
  }
}

async function searchSongs(kw, pageSize, userKey) {
  if (/^\d+$/.test(kw)) {
    const lst = await ncmapi.songDetail([Number(kw)], { userKey })
    if (lst.length) return lst
  }
  return ncmapi.search(kw, { type: 1, limit: pageSize, userKey })
}

export async function startSelect(e, action, kw, { label, verb, userKey }) {
  const scope = getScope(e)
  const session = await cardlib.SessionStore.get(scope)
  const cfg = getConfig()
  let lst
  let keyword

  if (String(kw || '').trim()) {
    const pageSize = Math.max(1, Math.min(asInt(cfg.maxList ?? 10, 10), 20))
    try {
      lst = await searchSongs(kw.trim(), pageSize, userKey)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 选歌失败: ${err.message}`)
      await e.reply(`获取歌曲失败：${err.message}`)
      return
    }
    if (!lst.length) {
      await e.reply(`没有搜到「${kw.trim()}」`)
      return
    }
    keyword = kw.trim()
  } else {
    lst = session?.data || []
    if (!lst.length) {
      await e.reply(`用法：先 #ncm点歌 关键词 选中歌曲，再发 #ncm${label}；或直接 #ncm${label} 关键词 选择`)
      return
    }
    if (session?.type !== 'songs') {
      await e.reply('请先 #ncm点歌 关键词 生成歌曲列表')
      return
    }
    keyword = session.keyword || '当前会话'
  }

  await cardlib.SessionStore.set(scope, { ...(session || {}), type: 'songs', keyword, data: lst, action })
  const tip = `回复 #ncm听N 即可${verb}`
  const formatText = () => cardlib.formatSongList(lst, keyword, tip)
  if (cfg.renderListCard !== false) {
    const data = cardlib.buildListCardData(keyword, lst, { tip }, cfg)
    await replyCardOrText(e, { tplName: 'ncm-list', data, formatText })
  } else {
    await e.reply(formatText())
  }
}

// ──────────── 歌词解析与展示 ────────────

export function extractLyricLines(lrc, tlyric = '') {
  const parseLine = (line) => {
    const s = line.trim()
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        const obj = JSON.parse(s)
        return (obj.c || [])
          .filter((c) => c && typeof c === 'object')
          .map((c) => String(c.tx || ''))
          .join('')
          .trim()
      } catch {
        return ''
      }
    }
    return s.replace(/^\[[^\]]*\]/, '').trim()
  }

  const clean = (raw) => {
    const out = []
    for (const line of String(raw || '').split(/\r?\n/)) {
      const t = parseLine(line)
      if (t && !/^\s*\[(ti|ar|al|by|offset|total):/i.test(line)) {
        out.push(t)
      }
    }
    return out
  }

  const out = clean(lrc)
  if (tlyric) {
    const tr = []
    for (const line of String(tlyric).split(/\r?\n/)) {
      const t = parseLine(line)
      if (t) tr.push(t)
      if (tr.length >= TRANSLATION_MAX_LINES) break
    }
    if (tr.length) {
      out.push('', '── 翻译 ──', ...tr)
    }
  }
  return out
}

export function extractYrcLines(yrc, maxLines = YRC_MAX_LINES) {
  const out = []
  for (const rawLine of String(yrc || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    let text = ''
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const obj = JSON.parse(line)
        text = (obj.c || [])
          .filter((c) => c && typeof c === 'object')
          .map((c) => String(c.tx || ''))
          .join('')
          .trim()
      } catch {
        text = ''
      }
    } else {
      text = line.replace(/^\[[^\]]*\]/, '').replace(/\([^)]*\)/g, '').trim()
    }
    if (text) out.push(text)
    if (out.length >= maxLines) break
  }
  return out
}

async function sendLyricPages(e, song, lines, { baseTip }) {
  const pages = []
  for (let i = 0; i < lines.length; i += LYRIC_PAGE_LINES) {
    pages.push(lines.slice(i, i + LYRIC_PAGE_LINES))
  }
  const total = lines.length
  for (let pi = 0; pi < pages.length; pi++) {
    const pageLines = pages[pi]
    const data = cardlib.buildLyricCardData(song, pageLines, total)
    data.tip = pages.length > 1 ? `${baseTip} · 第 ${pi + 1}/${pages.length} 页` : baseTip
    const ok = await replyCardOrText(e, {
      tplName: 'ncm-lyric',
      data,
      formatText: () => cardlib.formatLyricText(song, pageLines),
    })
    if (!ok) break
  }
}

export async function showLyric(e, song, userKey) {
  const lr = await ncmapi.lyric(song.id, { userKey })
  const lines = extractLyricLines(lr.lrc, lr.tlyric)
  if (!lines.length) {
    await e.reply('暂无歌词')
    return
  }
  await sendLyricPages(e, song, lines, { baseTip: MSG_LYRIC_TIP })
}

export async function showLyricWord(e, song, userKey) {
  const lr = await ncmapi.lyricNew(song.id, { userKey })
  const lines = extractYrcLines(lr.yrc)
  if (!lines.length) {
    await e.reply('该歌曲暂无逐字歌词，已改为显示普通歌词')
    await showLyric(e, song, userKey)
    return
  }
  await sendLyricPages(e, song, lines, { baseTip: '逐字歌词来自网易云音乐' })
}

export async function showComment(e, song, userKey) {
  const comments = await ncmapi.comment(song.id, { limit: 20, userKey })
  if (!comments.length) {
    await e.reply('该歌曲暂无评论')
    return
  }
  const data = cardlib.buildCommentCardData(song, comments, comments.length)
  await replyCardOrText(e, {
    tplName: 'ncm-comment',
    data,
    formatText: () => cardlib.formatCommentText(song, comments),
  })
}

export async function showSimi(e, song, userKey) {
  const songs = await ncmapi.simiSongs(song.id, { limit: 10, userKey })
  if (!songs.length) {
    await e.reply('暂无相似歌曲')
    return
  }
  await listToSession(e, `相似歌曲 · ${song.name || ''}`, songs)
}

function mvNameKey(text) {
  return String(text || '').replace(/[\s\-_·（）()《》\[\]【】]/g, '').toLowerCase()
}

function matchSongMv(candidates, name, artist) {
  if (!candidates?.length || !name) return []
  const target = mvNameKey(name)
  if (!target) return []
  const hits = candidates.filter((item) => {
    const cand = mvNameKey(item.name || '')
    return cand && (cand === target || target.includes(cand) || cand.includes(target))
  })
  if (artist && hits.length > 1) {
    hits.sort((a, b) => (a.artist?.includes(artist) ? 0 : 1) - (b.artist?.includes(artist) ? 0 : 1))
  }
  return hits
}

export async function showMv(e, song, userKey) {
  const mvid = song.mvid || 0
  let mvs
  if (mvid) {
    mvs = [{ id: mvid, name: song.name || '', artist: song.artist || '', duration: '', playCount: 0 }]
  } else {
    const name = song.name || ''
    const artist = song.artist || ''
    const candidates = await ncmapi.searchMv(`${name} ${artist}`.trim(), { limit: 5, userKey })
    mvs = matchSongMv(candidates, name, artist)
  }
  if (!mvs.length) {
    await e.reply('该歌曲暂无 MV')
    return
  }
  const mvItem = mvs[0]
  const detail = await ncmapi.mvDetail(mvItem.id, { userKey })
  const url = await ncmapi.mvUrl(mvItem.id, { userKey })
  const lines = [
    `🎬 MV：${detail.name || mvItem.name} - ${detail.artist || mvItem.artist}`,
    `时长：${detail.duration || mvItem.duration} · 播放：${cardlib.fmtCount(detail.playCount || mvItem.playCount)}`,
  ]
  if (detail.desc) lines.push(`简介：${detail.desc}`)
  lines.push(`详情：https://music.163.com/#/mv?id=${mvItem.id}`)
  lines.push(url ? `播放：${url}` : '⚠ 未获取到 MV 播放地址（可能需登录）')
  await e.reply(lines.join('\n'))
}

export async function showLike(e, song, userKey, { unlike = false } = {}) {
  const unlikedText = `💔 已取消红心：${song.name} - ${song.artist}`
  if (unlike) {
    await ncmapi.like(song.id, { isLike: false, userKey })
    await e.reply(unlikedText)
    return
  }
  let liked = false
  try {
    const checked = await ncmapi.songLikeCheck([song.id], { userKey })
    liked = Boolean(checked[String(song.id)])
  } catch {
    liked = false
  }
  await ncmapi.like(song.id, { isLike: !liked, userKey })
  await e.reply(liked ? unlikedText : `❤️ 已红心：${song.name} - ${song.artist}`)
}

export async function resolvePlaylist(kw, userKey) {
  if (!String(kw || '').trim()) return null
  let pl
  if (/^\d+$/.test(kw.trim())) {
    pl = await ncmapi.playlistDetail(Number(kw.trim()), { userKey })
  } else {
    const pls = await ncmapi.searchPlaylists(kw.trim(), { limit: 3, userKey })
    pl = pls[0] || null
  }
  if (!pl) return null
  return { ...pl, artist: pl.creator || pl.artist || '' }
}

export async function resolveAlbum(kw, userKey) {
  if (!String(kw || '').trim()) return null
  if (/^\d+$/.test(kw.trim())) {
    const [info] = await ncmapi.albumDetail(Number(kw.trim()), { userKey })
    return info || { id: Number(kw.trim()), name: '', artist: '', cover: '' }
  }
  const albums = await ncmapi.searchAlbums(kw.trim(), { limit: 3, userKey })
  return albums[0] || null
}

// ──────────── 状态卡片 ────────────

export async function buildStatus(userKey, { statusData = null } = {}) {
  const cfg = getConfig()
  const defaultCookie = String(cfg.defaultCookie || '')
  const status = {
    loggedIn: false,
    nickname: '',
    avatar: '',
    uin: '',
    level: '',
    vipType: 0,
    vipLevel: 0,
    vipExpire: 0,
    apiBase: cfg.apiBase || '',
    keyStatus: defaultCookie ? '默认 Cookie' : '无 Cookie',
    quality: String(cfg.quality || 'auto'),
  }
  let st
  if (statusData) {
    st = statusData
  } else {
    try {
      st = await ncmapi.loginStatus({ userKey })
    } catch (err) {
      status.keyStatus = `查询失败：${err.message}`
      return status
    }
  }
  const profile = st?.profile || {}
  const account = st?.account || {}
  if (profile.userId) {
    status.loggedIn = true
    status.nickname = profile.nickname || ''
    status.avatar = profile.avatarUrl || ''
    status.uin = String(profile.userId)
    status.level = profile.level ? String(profile.level) : ''
    status.vipType = asInt(profile.vipType || account.vipType, 0)
    try {
      const vip = await ncmapi.vipInfo({ userKey })
      const vd = vip?.data || {}
      let level = asInt(vd.redVipLevel, 0)
      let expire = asInt(vd.redplus?.expireTime, 0)
      if (!level) {
        for (const pkgKey of ['redplus', 'associator', 'musicPackage']) {
          const pkg = vd[pkgKey]
          if (!pkg || typeof pkg !== 'object') continue
          const pkgLevel = asInt(pkg.vipLevel, 0)
          if (pkgLevel > level) {
            level = pkgLevel
            expire = asInt(pkg.expireTime, 0)
          }
        }
      }
      status.vipLevel = level
      status.vipExpire = expire
    } catch {
      // ignore
    }
  } else if (defaultCookie) {
    status.keyStatus = 'Cookie 已失效或未写入（登录态 301）'
  }
  return status
}

export async function sendStatus(e, userKey, { statusData = null } = {}) {
  try {
    const status = await buildStatus(userKey, { statusData })
    const data = cardlib.buildStatusCardData(status)
    await replyCardOrText(e, {
      tplName: 'ncm-status',
      data,
      formatText: () => cardlib.formatStatusText(status),
    })
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 状态卡片失败: ${err.message}`)
    await e.reply(
      cardlib.formatStatusText({
        loggedIn: false,
        apiBase: getConfig().apiBase || '',
        quality: String(getConfig().quality || 'auto'),
        keyStatus: err.message,
      })
    )
  }
}

// ──────────── 链接自动解析 ────────────

const NCM_LINK_RE = /music\.163\.com|163music\.com|163cn\.tv|y\.music\.163\.com/i

export async function handleResolve(e, rawText) {
  const userKey = getUserKey(e)
  try {
    const expanded = await ncmapi.expandShortLinks(rawText)
    const shortLinkUnexpanded = /https?:\/\/[\w.-]*\.?163cn\.tv\/\S+/i.test(String(expanded || ''))
    const text = String(expanded || '')

    const pm = text.match(/playlist\?(?:[^&\s]*&)*id=(\d+)|playlist\/(\d+)/)
    if (pm) {
      const pid = Number(pm[1] || pm[2])
      const songs = await ncmapi.playlistTracks(pid, { userKey })
      if (!songs.length) {
        await e.reply('歌单暂无曲目或不存在')
        return true
      }
      const shown = songs.slice(0, LIST_PREVIEW_LIMIT)
      await listToSession(e, '链接解析 · 歌单', shown, {
        tip: `歌单共 ${songs.length} 首，显示前 ${shown.length} 首`,
      })
      return true
    }

    const am = text.match(/album\?(?:[^&\s]*&)*id=(\d+)|album\/(\d+)/)
    if (am) {
      const aid = Number(am[1] || am[2])
      const [info, songs] = await ncmapi.albumDetail(aid, { userKey })
      if (!songs.length) {
        await e.reply('专辑暂无曲目或不存在')
        return true
      }
      await listToSession(e, `链接解析 · ${info?.name || '专辑'}`, songs.slice(0, LIST_PREVIEW_LIMIT))
      return true
    }

    const sm = text.match(/song\?(?:[^&\s]*&)*id=(\d+)|song\/(\d+)/)
    if (sm) {
      const sid = Number(sm[1] || sm[2])
      const lst = await ncmapi.songDetail([sid], { userKey })
      if (!lst.length) {
        await e.reply('歌曲不存在或无版权')
        return true
      }
      await playSong(e, lst[0], { userKey, source: '链接解析' })
      return true
    }

    if (NCM_LINK_RE.test(text)) {
      let kw = text
        .replace(/https?:\/\/\S+|\[CQ:[^\]]*\]/g, '')
        .replace(/music\.163\.com|163music\.com|网易云音乐|分享|歌曲|链接/gi, '')
        .trim()
      if (kw.length >= 2) {
        const lst = await ncmapi.search(kw, { type: 1, limit: 1, userKey })
        if (lst.length) {
          await playSong(e, lst[0], { userKey, source: '链接解析' })
          return true
        }
      }
    }

    if (shortLinkUnexpanded) {
      logger.warn(`[${PLUGIN_NAME}] 短链解析失败: ${text.slice(0, 120)}`)
      await e.reply('短链解析失败，请发完整链接')
      return true
    }
    return false
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 解析失败: ${err.message}`)
    await e.reply(`解析失败：${err.message}`)
    return true
  }
}
