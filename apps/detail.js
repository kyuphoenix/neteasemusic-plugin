import plugin from '../../../lib/plugins/plugin.js'
import * as ncmapi from '../model/api.js'
import * as cardlib from '../model/cards.js'
import { getConfig, PLUGIN_NAME } from '../model/config.js'
import {
  MSG_CLOUD_FAIL,
  MSG_NEED_LOGIN,
  MSG_PLAYLIST_FAIL,
  msgNoAlbum,
  msgNoPlaylist,
} from '../model/messages.js'
import { replyCardOrText } from '../model/render.js'
import * as svc from '../model/service.js'

const RECENT_FETCH_LIMIT = 300
const RECENT_SHOW_LIMIT = 30
const CLOUD_FETCH_LIMIT = 30
const LIBRARY_FETCH_LIMIT = 30

async function uidOrReply(e, userKey) {
  let uid
  try {
    uid = await svc.getUid(userKey)
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 获取账号信息失败: ${err.message}`)
    await e.reply(`获取账号信息失败：${err.message}`)
    return null
  }
  if (!uid) {
    await e.reply(MSG_NEED_LOGIN)
    return null
  }
  return uid
}

export class NcmDetail extends plugin {
  constructor() {
    super({
      name: '网易云音乐-详情与账号数据',
      dsc: '歌词、评论、相似歌曲、喜欢、听歌排行、签到、云盘、最近播放、红心等',
      event: 'message',
      priority: 500,
      rule: [
        { reg: /^#?(?:ncm|NCM)\s*歌词\s*(.*)$/i, fnc: 'getLyric' },
        { reg: /^#?(?:ncm|NCM)\s*逐字歌词\s*(.*)$/i, fnc: 'lyricWord' },
        { reg: /^#?(?:ncm|NCM)\s*评论\s*(.*)$/i, fnc: 'getComment' },
        { reg: /^#?(?:ncm|NCM)\s*专辑评论\s+(.+)$/i, fnc: 'albumComment' },
        { reg: /^#?(?:ncm|NCM)\s*歌单评论\s+(.+)$/i, fnc: 'playlistComment' },
        { reg: /^#?(?:ncm|NCM)\s*相似\s*(.*)$/i, fnc: 'simi' },
        { reg: /^#?(?:ncm|NCM)\s*喜欢$/i, fnc: 'likeList' },
        { reg: /^#?(?:ncm|NCM)\s*听歌排行$/i, fnc: 'userRecord' },
        { reg: /^#?(?:ncm|NCM)\s*签到$/i, fnc: 'dailySignin', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*云盘$/i, fnc: 'userCloud', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*最近$/i, fnc: 'recentSong', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*我的歌单$/i, fnc: 'myPlaylist', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*红心\s*(.*)$/i, fnc: 'likeToggle', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*取消红心\s*(.*)$/i, fnc: 'unlike', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*历史日推$/i, fnc: 'historyDaily', permission: 'master' },
      ],
    })
  }

  async _select(e, regex, action, label, verb) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(regex)
    if (!m) return false
    await svc.startSelect(e, action, (m[1] || '').trim(), {
      label,
      verb,
      userKey: svc.getUserKey(e),
    })
    return true
  }

  async getLyric(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*歌词\s*(.*)$/i, 'lyric', '歌词', '查看歌词')
  }

  async lyricWord(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*逐字歌词\s*(.*)$/i, 'lyric_word', '逐字歌词', '查看逐字歌词')
  }

  async getComment(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*评论\s*(.*)$/i, 'comment', '评论', '查看评论')
  }

  async simi(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*相似\s*(.*)$/i, 'simi', '相似', '查看相似歌曲')
  }

  async likeToggle(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*红心\s*(.*)$/i, 'like', '红心', '红心')
  }

  async unlike(e) {
    return this._select(e, /^#?(?:ncm|NCM)\s*取消红心\s*(.*)$/i, 'unlike', '取消红心', '取消红心')
  }

  async albumComment(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*专辑评论\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const album = await svc.resolveAlbum(kw, userKey)
      if (!album) {
        await e.reply(msgNoAlbum(kw))
        return true
      }
      const comments = await ncmapi.commentAlbum(album.id, { limit: 20, userKey })
      if (!comments.length) {
        await e.reply('该专辑暂无评论')
        return true
      }
      const data = cardlib.buildCommentCardData(album, comments, comments.length)
      await replyCardOrText(e, {
        tplName: 'ncm-comment',
        data,
        formatText: () => cardlib.formatCommentText(album, comments),
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 专辑评论失败: ${err.message}`)
      await e.reply(`获取专辑评论失败：${err.message}`)
    }
    return true
  }

  async playlistComment(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*歌单评论\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const pl = await svc.resolvePlaylist(kw, userKey)
      if (!pl) {
        await e.reply(msgNoPlaylist(kw))
        return true
      }
      const comments = await ncmapi.commentPlaylist(pl.id, { limit: 20, userKey })
      if (!comments.length) {
        await e.reply('该歌单暂无评论')
        return true
      }
      const data = cardlib.buildCommentCardData(pl, comments, comments.length)
      await replyCardOrText(e, {
        tplName: 'ncm-comment',
        data,
        formatText: () => cardlib.formatCommentText(pl, comments),
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌单评论失败: ${err.message}`)
      await e.reply(`获取歌单评论失败：${err.message}`)
    }
    return true
  }

  async likeList(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    const uid = await uidOrReply(e, userKey)
    if (!uid) return true
    try {
      const songs = await ncmapi.likelist(uid, { limit: LIBRARY_FETCH_LIMIT, userKey })
      if (!songs.length) {
        await e.reply('我喜欢的音乐为空')
        return true
      }
      await svc.listToSession(e, '我喜欢的音乐', songs)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 喜欢列表失败: ${err.message}`)
      await e.reply(`获取喜欢列表失败：${err.message}`)
    }
    return true
  }

  async userRecord(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    const uid = await uidOrReply(e, userKey)
    if (!uid) return true
    try {
      const songs = await ncmapi.userRecord(uid, { type: 1, limit: LIBRARY_FETCH_LIMIT, userKey })
      if (!songs.length) {
        await e.reply('本周暂无听歌记录')
        return true
      }
      const shown = songs.map((s) => ({
        ...s,
        duration: s.playCount ? `${s.duration} · 听${s.playCount}次` : s.duration,
      }))
      await svc.listToSession(e, '本周听歌排行', shown)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 听歌排行失败: ${err.message}`)
      await e.reply(`获取听歌排行失败：${err.message}`)
    }
    return true
  }

  async dailySignin(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    try {
      const body = await ncmapi.dailySignin({ type: 0, userKey })
      const d = body?.android && typeof body.android === 'object' ? body.android : body
      const code = d?.code
      if (code === 200) {
        const point = d?.point
        await e.reply(`✅ 签到成功${point ? `，+${point} 经验` : ''}`)
      } else if (code === -2) {
        await e.reply('今日已签到过啦')
      } else {
        await e.reply(`签到失败：${d?.message || '未知错误'}`)
      }
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 签到失败: ${err.message}`)
      await e.reply(`签到失败：${err.message}\n需要先 #ncm登录`)
    }
    return true
  }

  async userCloud(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    try {
      const songs = await ncmapi.userCloud({ limit: CLOUD_FETCH_LIMIT, userKey })
      if (!songs.length) {
        await e.reply('云盘暂无歌曲（或账号未开通云盘）')
        return true
      }
      await svc.listToSession(e, '我的云盘', songs.slice(0, svc.LIST_SHOW_LIMIT))
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 云盘失败: ${err.message}`)
      await e.reply(MSG_CLOUD_FAIL(err.message))
    }
    return true
  }

  async recentSong(e) {
    if (!getConfig().enable) return false
    if (!svc.hasCookie()) {
      await e.reply(MSG_NEED_LOGIN)
      return true
    }
    const userKey = svc.getUserKey(e)
    try {
      const songs = await ncmapi.recordRecentSong({ limit: RECENT_FETCH_LIMIT, userKey })
      if (!songs.length) {
        await e.reply('暂无最近播放记录')
        return true
      }
      songs.sort((a, b) => (b.playTime || 0) - (a.playTime || 0))
      const shown = songs.slice(0, RECENT_SHOW_LIMIT).map((s) => ({
        ...s,
        duration: s.playTime ? `${s.duration} · ${cardlib.fmtTimeAgo(s.playTime)}` : s.duration,
      }))
      await svc.listToSession(e, '最近播放', shown)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 最近播放失败: ${err.message}`)
      await e.reply(`获取最近播放失败：${err.message}\n需要先 #ncm登录`)
    }
    return true
  }

  async myPlaylist(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    const uid = await uidOrReply(e, userKey)
    if (!uid) return true
    try {
      const pls = await ncmapi.userPlaylist(uid, { limit: LIBRARY_FETCH_LIMIT, userKey })
      if (!pls.length) {
        await e.reply('暂无歌单')
        return true
      }
      await svc.playlistListToSession(e, '我的歌单', pls, { subtitle: '我创建/收藏的歌单' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 我的歌单失败: ${err.message}`)
      await e.reply(MSG_PLAYLIST_FAIL(err.message))
    }
    return true
  }

  async historyDaily(e) {
    if (!getConfig().enable) return false
    if (!svc.hasCookie()) {
      await e.reply(MSG_NEED_LOGIN)
      return true
    }
    const userKey = svc.getUserKey(e)
    try {
      const songs = await ncmapi.historyRecommendSongs({ userKey })
      if (!songs.length) {
        await e.reply('暂无历史推荐记录')
        return true
      }
      await svc.listToSession(e, '历史每日推荐', songs.slice(0, svc.LIST_SHOW_LIMIT))
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 历史日推失败: ${err.message}`)
      await e.reply(`获取历史日推失败：${err.message}\n需要先 #ncm登录`)
    }
    return true
  }
}
