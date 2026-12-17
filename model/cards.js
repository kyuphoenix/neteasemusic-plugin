import { asInt } from './api.js'
import { getConfig } from './config.js'
import { DEFAULT_DOWNLOAD_CONFIG } from './download.js'
import { HELP_PLAIN_FOOTER, HELP_SECTIONS, PLAIN_HELP_COL } from './helpData.js'
import { LABEL_QUALITY_PREFIX, MSG_LYRIC_TIP, TIP_HELP, TIP_PLAYLIST_SEARCH } from './messages.js'
import { QUALITY_LABEL } from './quality.js'

// ──────────── 会话存储（Redis 优先 + 内存兜底） ────────────

const SESSION_TTL_SEC = 600
const MAX_MEM = 512
const _mem = new Map()

function evictIfNeeded() {
  if (_mem.size <= MAX_MEM) return
  const overflow = _mem.size - MAX_MEM
  const oldest = [..._mem.entries()]
    .sort((a, b) => (a[1]?.updatedAt || 0) - (b[1]?.updatedAt || 0))
    .slice(0, overflow)
  for (const [k] of oldest) _mem.delete(k)
}

export const SessionStore = {
  TTL: SESSION_TTL_SEC,

  _key(scope, kind = 'songs') {
    return kind === 'songs' ? `ncm:song:${scope}` : `ncm:sess:${kind}:${scope}`
  },

  async get(scope, kind = 'songs') {
    const k = this._key(scope, kind)
    const memVal = _mem.get(k)
    if (memVal) {
      if (Date.now() - (memVal.updatedAt || 0) < SESSION_TTL_SEC * 1000) {
        return memVal
      }
      _mem.delete(k)
    }
    try {
      if (typeof redis !== 'undefined' && redis?.get) {
        const raw = await redis.get(k)
        if (raw) {
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
          if (Date.now() - (parsed?.updatedAt || 0) < SESSION_TTL_SEC * 1000) {
            _mem.set(k, parsed)
            evictIfNeeded()
            return parsed
          }
          await redis.del?.(k)
        }
      }
    } catch {
      // ignore redis errors, fallback to memory
    }
    return null
  },

  async set(scope, session, kind = 'songs') {
    const k = this._key(scope, kind)
    const data = { group_id: scope, ...session, updatedAt: Date.now() }
    _mem.set(k, data)
    evictIfNeeded()
    try {
      if (typeof redis !== 'undefined' && redis?.set) {
        await redis.set(k, JSON.stringify(data), { EX: SESSION_TTL_SEC })
      }
    } catch {
      // ignore
    }
    return data
  },
}

// ──────────── 隐私脱敏与格式化工具 ────────────

export function maskApiBase(url) {
  const u = String(url || '').trim()
  if (!u) return '****'
  try {
    const parsed = new URL(u)
    const host = parsed.hostname || ''
    let maskedHost
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
      maskedHost = '***'
    } else {
      const lastDot = host.lastIndexOf('.')
      maskedHost = `***${lastDot > 0 ? host.slice(lastDot) : ''}`
    }
    const port = parsed.port ? `:${parsed.port}` : ''
    const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
    return `${parsed.protocol}//${maskedHost}${port}${pathPart}`
  } catch {
    return '****'
  }
}

export function maskKey(key) {
  const k = String(key || '').trim()
  if (!k) return '未配置'
  if (k.length <= 8) return '****'
  return `${k.slice(0, 4)}***${k.slice(-4)}`
}

export function apiHintFor(cfg = null) {
  const c = cfg || getConfig()
  if (!c.apiBase) return 'API 未配置'
  return `API · ${maskApiBase(c.apiBase).replace(/^https?:\/\//, '')}`
}

export function fmtCount(n) {
  const num = asInt(n, 0)
  if (num >= 10000) return `${(num / 10000).toFixed(1)}万`
  return String(num)
}

export function fmtTimeAgo(tsMs, nowMs = null) {
  if (!tsMs) return ''
  const now = nowMs ?? Date.now()
  const sec = Math.floor((now - Number(tsMs)) / 1000)
  if (sec < 3600) return '刚刚'
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时前`
  if (sec < 86400 * 30) return `${Math.floor(sec / 86400)} 天前`
  return `${Math.floor(sec / (86400 * 30))} 个月前`
}

function cleanName(s) {
  return String(s || '').replace(/<[^>]+>/g, '').trim()
}

function payTag(s) {
  if (s?.payplay) return ' [VIP/付费]'
  if (s?.trial) return ' [试听]'
  return ''
}

// ──────────── 纯文本格式化（兜底） ────────────

export function formatSongList(lst, title, tip = '') {
  if (!Array.isArray(lst) || !lst.length) {
    return `♫ ${title}\n\n📭 暂无数据\n可能原因：\n1. API 未启动或网络异常\n2. 账号未登录（需要 #ncm登录）\n3. 请求超时，请稍后重试`
  }
  const lines = [`♫ ${title}`]
  lst.forEach((s, i) => {
    const dur = s.duration ? ` (${s.duration})` : ''
    lines.push(`${i + 1}. ${s.name || '未知'} - ${s.artist || '未知'}${payTag(s)}${dur}`)
  })
  lines.push(`\n发送 #ncm听序号 播放（共${lst.length}首）`)
  if (tip) lines.push(tip)
  return lines.join('\n')
}

export function formatHotText(lst) {
  const lines = (lst || []).map((h, i) => {
    const score = h.score ? `  ${fmtCount(h.score)}` : ''
    return `${i + 1}. ${h.word || ''}${score}`
  })
  return lines.join('\n') || '📭 暂无热搜数据'
}

export function formatLyricText(song, lines) {
  const head = `♪ ${song?.name || ''} - ${song?.artist || ''}`
  if (!lines || !lines.length) return `${head}\n\n（暂无歌词）`
  return `${head}\n${lines.join('\n')}`
}

export function formatDetailText(song, play = null, tip = '') {
  let qualityLabel = ''
  if (play && (play.qualityLabel || play.level)) {
    qualityLabel = play.qualityLabel || QUALITY_LABEL[play.level] || play.level || ''
  }
  const lines = [
    `♪ ${song?.name || '未知'} - ${song?.artist || '未知'}${payTag(song)}`,
    song?.album ? `专辑：${song.album}` : '',
    qualityLabel ? `${LABEL_QUALITY_PREFIX}${qualityLabel}` : '',
    tip || '',
  ].filter(Boolean)
  return lines.join('\n')
}

export function formatCommentText(song, comments) {
  const lines = [`♪ ${song?.name || ''} - ${song?.artist || ''} 热评`]
  for (const c of (comments || []).slice(0, 15)) {
    lines.push(`${c.index}. ${c.nick || '匿名'}（${fmtCount(c.likes || 0)}赞）：${String(c.content || '').slice(0, 80)}`)
  }
  return lines.join('\n') || '📭 暂无评论'
}

function vipLabel(vipType, vipExpire = 0) {
  const t = asInt(vipType, 0)
  if (t === 11 || t === 110) {
    const exp = asInt(vipExpire, 0)
    return exp && exp > Date.now() ? '黑胶SVIP' : '黑胶VIP'
  }
  if (t > 0) return '会员'
  return ''
}

export function formatStatusText(status) {
  const lines = []
  if (status?.loggedIn) {
    lines.push(`✅ 已登录：${status.nickname || ''}`)
    if (status.uin) lines.push(`账号：${status.uin}`)
    const lv = asInt(status.level, 0)
    if (lv) lines.push(`等级：${lv}`)
    const vip = vipLabel(status.vipType, status.vipExpire)
    if (vip) {
      const vlv = asInt(status.vipLevel, 0)
      lines.push(`会员：${vip}${vlv ? ` Lv.${vlv}` : ''}`)
    }
  } else {
    lines.push('❌ 未登录')
    lines.push('发送 #ncm登录 扫码登录')
  }
  if (status?.apiBase) lines.push(`API：${maskApiBase(status.apiBase)}`)
  if (status?.quality) lines.push(`音质：${status.quality}`)
  if (status?.keyStatus) lines.push(status.keyStatus)
  return lines.join('\n')
}

function displayWidth(s) {
  let w = 0
  for (const ch of String(s || '')) {
    w += ch.charCodeAt(0) > 0x7f ? 2 : 1
  }
  return w
}

function plainHelpLine(item, col) {
  if (item.plain !== undefined) return item.plain
  const name = item.plain_name || item.name || ''
  const desc = item.plain_desc || item.desc || ''
  const targetCol = item.plain_col || col
  const pad = ' '.repeat(Math.max(1, targetCol - displayWidth(name)))
  return `${name}${pad}${desc}`
}

export function formatHelpText(cfg, version = '') {
  const apiHint = cfg?.apiBase ? apiHintFor(cfg) : '⚠ API 未配置'
  const lines = [
    version ? `🎵 网易云音乐插件 v${version}` : '🎵 网易云音乐插件',
    `「${apiHint}」`,
  ]
  for (const sec of HELP_SECTIONS) {
    if (!sec.plain_no_head) {
      lines.push('')
      lines.push(`── ${sec.plain_title || sec.title} ──`)
    }
    const col = sec.plain_col || PLAIN_HELP_COL
    for (const item of sec.items) {
      if (item.plain_skip) continue
      lines.push(plainHelpLine(item, col))
    }
  }
  lines.push(...HELP_PLAIN_FOOTER)
  return lines.join('\n')
}

export function formatPlaylistText(title, playlists, tip = '') {
  const lines = [`♫ ${title}`]
  for (const p of playlists || []) {
    lines.push(`${p.index || 0}. ${p.name || '未知'}（${fmtCount(p.playCount || 0)}播放 · ${p.trackCount || 0}首）`)
  }
  lines.push('')
  lines.push(tip || TIP_PLAYLIST_SEARCH)
  return lines.join('\n')
}

export function formatGenericText(title, items, tip = '') {
  const lines = [`♫ ${title}`]
  ;(items || []).forEach((it, i) => {
    const name = it.name || it.main || ''
    const sub = [it.sub, it.tag].filter(Boolean).join(' · ')
    lines.push(`${i + 1}. ${name}${sub ? `（${sub}）` : ''}`)
  })
  lines.push('')
  lines.push(tip || TIP_HELP)
  return lines.join('\n')
}

export function formatSettingsText(cfg, uid = '') {
  const defaultCookie = String(cfg?.defaultCookie || '')
  const cookieTail = defaultCookie.length >= 4 ? defaultCookie.slice(-4) : '****'
  const q = String(cfg?.quality || 'auto')
  const dlApi = cfg?.downloadApi || DEFAULT_DOWNLOAD_CONFIG.api
  const dlKey = cfg?.downloadApiKey || DEFAULT_DOWNLOAD_CONFIG.apikey
  return [
    '🎵 网易云音乐插件设置',
    `API 服务：${cfg?.apiBase ? maskApiBase(cfg.apiBase) : '未配置'}`,
    `下载 API：${maskApiBase(dlApi)} (${cfg?.enableDownloadApi !== false ? '开' : '关'})`,
    `下载 Key：${maskKey(dlKey)}`,
    `默认Cookie：${defaultCookie ? `已配置（***${cookieTail}）` : '未配置'}`,
    `点歌：${cfg?.enableSongRequest !== false ? '开' : '关'}　自动解析：${cfg?.enableResolve !== false ? '开' : '关'}`,
    `音质：${QUALITY_LABEL[q] || q}`,
    `解灰兜底：${cfg?.qualityUnblock !== false ? '开' : '关'}　标签写入：${cfg?.embedAudioTags !== false ? '开' : '关'}`,
    `语音：${cfg?.sendVocal !== false ? '开' : '关'}　文件：${cfg?.uploadFile !== false ? '开' : '关'}`,
    `卡片渲染：${cfg?.renderListCard !== false ? '开' : '关'}`,
    `列表上限：${cfg?.maxList ?? 10}　扫码登录：${cfg?.qrLoginEnable !== false ? '开' : '关'}`,
    `登录：${uid ? `有 Cookie · uid=${uid}` : defaultCookie ? '默认账号' : '未登录'}`,
    '',
    '可修改指令：',
    '• #ncm音质 <档位>',
    '• #ncm api <API服务地址>',
    '• #ncm dlapi <下载API地址>',
    '• #ncm apikey <下载Key>',
    '• #ncm开启点歌 / #ncm关闭解析 / #ncm开启下载api / #ncm关闭下载api',
  ].join('\n')
}

// ──────────── 卡片数据构造 ────────────

export function buildListCardData(keyword, songs, options = {}, cfg = null) {
  const c = cfg || getConfig()
  return {
    keyword: keyword || '歌曲列表',
    total: (songs || []).length,
    quality: String(c.quality || 'auto').toUpperCase(),
    apiHint: apiHintFor(c),
    songs: (songs || []).map((s, i) => ({
      index: i + 1,
      songName: cleanName(s.name),
      singerName: cleanName(s.artist),
      albumName: cleanName(s.album),
      cover: s.cover || '',
      duration: s.duration || '',
      payplay: Boolean(s.payplay),
    })),
    tip: options.tip || '发送 #ncm听序号 播放（会话内也可 #听序号）；列表约 10 分钟内有效',
  }
}

export function buildDetailCardData(song, qualityLabel = '', source = '', tip = '') {
  return {
    songName: cleanName(song?.name),
    singerName: cleanName(song?.artist),
    albumName: cleanName(song?.album),
    cover: song?.cover || '',
    songId: song?.id || 0,
    duration: song?.duration || '',
    qualityLabel: qualityLabel || '',
    payplay: Boolean(song?.payplay),
    source: source || '',
    tip: tip || '',
  }
}

export function buildPlaylistCardData(title, playlists, { subtitle = '', tip = '', tipTitle = '提示', cfg = null } = {}) {
  const c = cfg || getConfig()
  const items = (playlists || []).map((p) => ({
    index: p.index || 0,
    name: cleanName(p.name),
    creator: cleanName(p.creator),
    cover: p.cover || '',
    trackCount: asInt(p.trackCount, 0),
    playCountText: `${fmtCount(p.playCount || 0)}播放`,
  }))
  const totalPlay = (playlists || []).reduce((acc, p) => acc + asInt(p.playCount, 0), 0)
  return {
    title: title || '歌单列表',
    subtitle: subtitle || '网易云音乐歌单',
    total: items.length,
    totalPlay: fmtCount(totalPlay),
    items,
    tip: tip || TIP_PLAYLIST_SEARCH,
    tipTitle,
    apiHint: apiHintFor(c),
  }
}

export function buildGenericCardData(title, items, { subtitle = '', tip = '', tipTitle = '提示', statMid = '', statMidLabel = '', cfg = null } = {}) {
  const c = cfg || getConfig()
  const out = (items || []).map((it, i) => ({
    index: i + 1,
    name: cleanName(it.name || it.main || ''),
    sub: cleanName(it.sub || ''),
    tag: cleanName(it.tag || ''),
    cover: it.cover || '',
  }))
  return {
    title: title || '列表',
    subtitle: subtitle || '网易云音乐',
    total: out.length,
    statMid: statMid || String(out.length),
    statMidLabel: statMidLabel || '条',
    items: out,
    tip: tip || TIP_HELP,
    tipTitle,
    apiHint: apiHintFor(c),
  }
}

export function buildLyricCardData(song, lines, lineCount = 0) {
  return {
    songName: cleanName(song?.name),
    singerName: cleanName(song?.artist),
    cover: song?.cover || '',
    lines: lines || [],
    lineCount,
    tip: MSG_LYRIC_TIP,
  }
}

export function buildHotCardData(items, title = '热搜榜') {
  return {
    title,
    subtitle: '网易云音乐热搜',
    total: (items || []).length,
    items: (items || []).map((h, i) => ({
      index: i + 1,
      word: h.word || '',
      hot: fmtCount(h.score || 0),
    })),
    tip: '发送 #ncm搜索建议 关键词 获取补全建议',
  }
}

function cleanCommentText(s) {
  if (!s) return ''
  return String(s)
    .replace(/\[em\]e\d+\[\/em\]/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\r\\n|\\n|\r\n|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatCommentTime(tsMs) {
  try {
    const d = new Date(Number(tsMs))
    if (Number.isNaN(d.getTime())) return ''
    return d.toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

export function buildCommentCardData(song, comments, total = 0) {
  const items = (comments || []).slice(0, 20).map((c) => {
    const nick = c.nick || ''
    return {
      nick,
      avatar: c.avatar || '',
      avatarPh: nick ? nick.slice(0, 1) : '♪',
      time: formatCommentTime(c.time || 0),
      likes: fmtCount(c.likes || 0),
      content: cleanCommentText(c.content),
      hot: Boolean(c.hot),
    }
  })
  return {
    songName: cleanName(song?.name),
    singerName: cleanName(song?.artist),
    cover: song?.cover || '',
    comments: items,
    total: total || (comments || []).length,
    tip: '评论来自网易云音乐',
  }
}

export function buildHelpCardData(version = '', cfg = null, { statCommands = '' } = {}) {
  const c = cfg || getConfig()
  return {
    version: version || '?',
    statCommands,
    statQuality: String(c.quality || 'auto'),
    apiHint: apiHintFor(c),
    tip: '发送网易云分享卡片/链接自动解析；VIP 歌曲自动解灰；语音/文件投递可配置。',
    sections: HELP_SECTIONS.map((sec) => ({
      title: sec.title,
      tag: sec.tag,
      items: sec.items.map((item) => ({
        name: item.name,
        desc: item.desc,
        example: item.example,
      })),
    })),
  }
}

export function buildStatusCardData(status) {
  const nickname = status?.nickname || ''
  const vipType = asInt(status?.vipType, 0)
  const vipExpire = asInt(status?.vipExpire, 0)
  const label = vipLabel(vipType, vipExpire)
  const rawLevel = asInt(status?.level, 0)
  return {
    title: '网易云音乐 · 登录状态',
    loggedIn: Boolean(status?.loggedIn),
    badge: status?.badge || (status?.loggedIn ? '已登录' : '未登录'),
    nickname,
    avatar: status?.avatar || '',
    avatarPh: nickname ? nickname.slice(0, 1) : '♪',
    uin: status?.uin || '',
    level: rawLevel ? String(rawLevel) : '',
    vipLabel: label,
    vipGold: label === '黑胶SVIP',
    vipLevel: asInt(status?.vipLevel, 0),
    apiBase: maskApiBase(status?.apiBase || ''),
    keyStatus: status?.keyStatus || '',
    quality: status?.quality || '',
    tip: '发送 #ncm登录 扫码登录；#ncm音质 <档位> 修改音质',
  }
}

export function buildSettingsCardData(cfg, uid = '') {
  const defaultCookie = String(cfg?.defaultCookie || '')
  const cookieTail = defaultCookie.length >= 4 ? defaultCookie.slice(-4) : '****'
  const q = String(cfg?.quality || 'auto')
  const dlApi = cfg?.downloadApi || DEFAULT_DOWNLOAD_CONFIG.api
  const dlKey = cfg?.downloadApiKey || DEFAULT_DOWNLOAD_CONFIG.apikey
  return {
    title: '网易云音乐 · 插件设置',
    apiBase: cfg?.apiBase ? maskApiBase(cfg.apiBase) : '未配置',
    apiHint: apiHintFor(cfg),
    downloadApi: maskApiBase(dlApi),
    downloadApiKey: maskKey(dlKey),
    cookieStatus: defaultCookie ? `已配置（***${cookieTail}）` : '未配置',
    quality: QUALITY_LABEL[q] || q,
    maxList: asInt(cfg?.maxList ?? 10, 10),
    loginStatus: uid ? `有 Cookie · uid=${uid}` : defaultCookie ? '默认账号' : '未登录',
    toggles: [
      { name: '点歌', on: cfg?.enableSongRequest !== false },
      { name: '自动解析', on: cfg?.enableResolve !== false },
      { name: '解灰兜底', on: cfg?.qualityUnblock !== false },
      { name: '下载API', on: cfg?.enableDownloadApi !== false },
      { name: '标签写入', on: cfg?.embedAudioTags !== false },
      { name: '语音', on: cfg?.sendVocal !== false },
      { name: '文件', on: cfg?.uploadFile !== false },
      { name: '卡片渲染', on: cfg?.renderListCard !== false },
      { name: '扫码登录', on: cfg?.qrLoginEnable !== false },
    ],
    commands: [
      { cmd: '#ncm音质 <档位>', desc: '修改音质' },
      { cmd: '#ncm api <地址>', desc: '修改 API 服务地址' },
      { cmd: '#ncm dlapi <地址>', desc: '修改专用下载 API 地址' },
      { cmd: '#ncm apikey <密钥>', desc: '修改下载 API 密钥' },
      { cmd: '#ncm开启点歌 / #ncm关闭解析', desc: '功能开关' },
    ],
  }
}
