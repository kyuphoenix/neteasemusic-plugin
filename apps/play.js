import plugin from '../../../lib/plugins/plugin.js'
import * as ncmapi from '../model/api.js'
import { asInt } from '../model/api.js'
import { SessionStore } from '../model/cards.js'
import { getConfig, PLUGIN_NAME } from '../model/config.js'
import { deliverSong } from '../model/delivery.js'
import * as svc from '../model/service.js'

export class NcmPlay extends plugin {
  constructor() {
    super({
      name: '网易云音乐-点歌播放',
      dsc: '网易云点歌、选歌、连播与直接播放',
      event: 'message',
      priority: 500,
      rule: [
        { reg: /^#?(?:ncm|NCM)\s*点歌\s*(.+)$/i, fnc: 'pickSong' },
        { reg: /^#?(?:ncm|NCM)\s*听\s*([1-9][0-9]?)$|^#听\s*([1-9][0-9]?)$/i, fnc: 'chooseSong' },
        { reg: /^#?(?:ncm|NCM)\s*听\s*所有$|^#\s*听\s*所有$/i, fnc: 'playAll' },
        { reg: /^#?(?:ncm|NCM)\s*播放\s*(.+)$/i, fnc: 'playDirect' },
      ],
    })
  }

  async pickSong(e) {
    const cfg = getConfig()
    if (!cfg.enable || cfg.enableSongRequest === false) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*点歌\s*(.+)$/i)
    if (!m) return false
    const keyword = m[1].trim()
    try {
      await e.reply(`正在搜索：${keyword}`)
      const pageSize = Math.max(1, Math.min(asInt(cfg.maxList ?? 10, 10), 20))
      const lst = await ncmapi.search(keyword, { type: 1, limit: pageSize, userKey: svc.getUserKey(e) })
      if (!lst.length) {
        await e.reply('没有搜到相关歌曲')
        return true
      }
      await svc.listToSession(e, keyword, lst)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 点歌失败: ${err.message}`)
      await e.reply(`点歌失败：${err.message}`)
    }
    return true
  }

  async chooseSong(e) {
    const cfg = getConfig()
    if (!cfg.enable || cfg.enableSongRequest === false) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*听\s*([1-9][0-9]?)$|^#听\s*([1-9][0-9]?)$/i)
    if (!m) return false
    const n = Number(m[1] || m[2] || 0)
    const hasNcmPrefix = Boolean(m[1])

    const scope = svc.getScope(e)
    const session = await SessionStore.get(scope)
    if (!session || !session.data?.length) {
      if (hasNcmPrefix) {
        await e.reply('列表已过期，请重新 #ncm点歌')
        return true
      }
      return false
    }

    if (session.type === 'albumList') {
      await svc.expandAlbum(e, session, n)
      return true
    }
    if (session.type === 'playlistList') {
      await svc.expandPlaylist(e, session, n)
      return true
    }
    if (session.type !== 'songs') return false

    const songs = session.data || []
    if (n < 1 || n > songs.length) {
      await e.reply(`序号超出范围（1-${songs.length}）`)
      return true
    }

    const song = songs[n - 1]
    const action = session.action || 'play'
    if (action !== 'play') {
      await SessionStore.set(scope, { ...session, action: 'play' })
    }

    const userKey = svc.getUserKey(e)
    try {
      if (action === 'lyric') await svc.showLyric(e, song, userKey)
      else if (action === 'lyric_word') await svc.showLyricWord(e, song, userKey)
      else if (action === 'comment') await svc.showComment(e, song, userKey)
      else if (action === 'simi') await svc.showSimi(e, song, userKey)
      else if (action === 'mv') await svc.showMv(e, song, userKey)
      else if (action === 'like') await svc.showLike(e, song, userKey, { unlike: false })
      else if (action === 'unlike') await svc.showLike(e, song, userKey, { unlike: true })
      else await svc.playSong(e, song, { userKey, source: '点歌' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 执行失败: ${err.message}`)
      await e.reply(`操作失败：${err.message}`)
    }
    return true
  }

  async playAll(e) {
    const cfg = getConfig()
    if (!cfg.enable || cfg.enableSongRequest === false) return false
    const msg = String(e.msg || '').trim()
    if (!/^#?(?:ncm|NCM)\s*听\s*所有$|^#\s*听\s*所有$/i.test(msg)) return false
    const hasPrefix = /^#?(?:ncm|NCM)/i.test(msg)

    const scope = svc.getScope(e)
    const session = await SessionStore.get(scope)
    if (!session || !session.data?.length) {
      if (hasPrefix) {
        await e.reply('列表已过期，请重新 #ncm点歌')
        return true
      }
      return false
    }
    if (session.type !== 'songs') return false

    const songs = session.data || []
    const batch = songs.slice(0, svc.PLAY_ALL_LIMIT)
    const title = session.keyword || '当前列表'
    const limitNote = songs.length > batch.length ? `（列表共 ${songs.length} 首，仅连播前 ${svc.PLAY_ALL_LIMIT} 首）` : ''
    await e.reply(`▶ 开始连播「${title}」共 ${batch.length} 首${limitNote}，逐首下载发送需要一些时间…`)

    let ok = 0
    let fail = 0
    const userKey = svc.getUserKey(e)
    for (let i = 0; i < batch.length; i++) {
      const song = batch[i]
      try {
        const play = await svc.resolvePlay(song, cfg, userKey)
        if (!play.url) {
          fail += 1
          continue
        }
        const res = await deliverSong(e, song, play, cfg, { skipTextInfo: true, skipNativeCard: true })
        if (res.ok) ok += 1
        else fail += 1
      } catch {
        fail += 1
      }
      if (i < batch.length - 1) {
        await new Promise((r) => setTimeout(r, 1000))
      }
    }
    await e.reply(`连播完成：成功 ${ok} 首，失败 ${fail} 首`)
    return true
  }

  async playDirect(e) {
    const cfg = getConfig()
    if (!cfg.enable || cfg.enableSongRequest === false) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*播放\s*(.+)$/i)
    if (!m) return false
    const keyword = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const lst = await ncmapi.search(keyword, { type: 1, limit: 1, userKey })
      if (!lst.length) {
        await e.reply(`没有搜到「${keyword}」`)
        return true
      }
      await svc.playSong(e, lst[0], { userKey, source: '搜索' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 播放失败: ${err.message}`)
      await e.reply(`播放失败：${err.message}`)
    }
    return true
  }
}
