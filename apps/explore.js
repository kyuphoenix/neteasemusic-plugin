import plugin from '../../../lib/plugins/plugin.js'
import * as ncmapi from '../model/api.js'
import * as cardlib from '../model/cards.js'
import { getConfig, PLUGIN_NAME } from '../model/config.js'
import {
  fmtAlbumShowTip,
  fmtAlbumTracksTip,
  fmtPlaylistShowTip,
  fmtPlaylistTitle,
  MSG_PLAYLIST_FAIL,
  msgNoAlbum,
  msgNoPlaylist,
  TIP_ALBUM_SEARCH,
  TIP_ARTIST_SONGS,
  TIP_PLAYLIST_TRACKS,
} from '../model/messages.js'
import { replyCardOrText } from '../model/render.js'
import * as svc from '../model/service.js'

async function replyGeneric(e, title, items, { subtitle = '', tip = '', textTip = '' } = {}) {
  const data = cardlib.buildGenericCardData(title, items, { subtitle, tip, cfg: getConfig() })
  return replyCardOrText(e, {
    tplName: 'ncm-generic',
    data,
    formatText: () => cardlib.formatGenericText(title, items, textTip || tip),
  })
}

export class NcmExplore extends plugin {
  constructor() {
    super({
      name: '网易云音乐-发现音乐',
      dsc: '排行榜、歌手、专辑、歌单、新歌、推荐、电台、MV 等',
      event: 'message',
      priority: 500,
      rule: [
        { reg: /^#?(?:ncm|NCM)\s*排行\s*(.*)$/i, fnc: 'chart' },
        { reg: /^#?(?:ncm|NCM)\s*歌手榜$/i, fnc: 'toplistArtist' },
        { reg: /^#?(?:ncm|NCM)\s*热门歌手$/i, fnc: 'topArtists' },
        { reg: /^#?(?:ncm|NCM)\s*歌手\s+(.+)$/i, fnc: 'artist' },
        { reg: /^#?(?:ncm|NCM)\s*专辑\s+(.+)$/i, fnc: 'album' },
        { reg: /^#?(?:ncm|NCM)\s*歌单榜\s*(.*)$/i, fnc: 'topPlaylist' },
        { reg: /^#?(?:ncm|NCM)\s*歌单分类$/i, fnc: 'catlist' },
        { reg: /^#?(?:ncm|NCM)\s*热门分类$/i, fnc: 'playlistHotTags' },
        { reg: /^#?(?:ncm|NCM)\s*精品歌单\s*(.*)$/i, fnc: 'highquality' },
        { reg: /^#?(?:ncm|NCM)\s*相似歌单\s+(.+)$/i, fnc: 'simiPlaylist' },
        { reg: /^#?(?:ncm|NCM)\s*相关歌单\s+(.+)$/i, fnc: 'relatedPlaylistsCmd' },
        { reg: /^#?(?:ncm|NCM)\s*歌单\s+(.+)$/i, fnc: 'playlist' },
        { reg: /^#?(?:ncm|NCM)\s*新歌\s*(.*)$/i, fnc: 'newSong' },
        { reg: /^#?(?:ncm|NCM)\s*搜索建议\s+(.+)$/i, fnc: 'suggest' },
        { reg: /^#?(?:ncm|NCM)\s*banner$/i, fnc: 'banner' },
        { reg: /^#?(?:ncm|NCM)\s*MV榜$/i, fnc: 'topMv' },
        { reg: /^#?(?:ncm|NCM)\s*MV\s*(.*)$/i, fnc: 'mv' },
        { reg: /^#?(?:ncm|NCM)\s*新碟榜\s*(.*)$/i, fnc: 'topAlbum' },
        { reg: /^#?(?:ncm|NCM)\s*新碟$/i, fnc: 'albumNewest' },
        { reg: /^#?(?:ncm|NCM)\s*电台$/i, fnc: 'djRecommend' },
        { reg: /^#?(?:ncm|NCM)\s*推荐新歌$/i, fnc: 'newsongRecommend' },
        { reg: /^#?(?:ncm|NCM)\s*推荐$/i, fnc: 'recommend' },
        { reg: /^#?(?:ncm|NCM)\s*(?:来首歌|随机|放一首|来一首)$/i, fnc: 'randomSong' },
        { reg: /^#?(?:ncm|NCM)\s*(?:日推|每日推荐)$/i, fnc: 'daily' },
      ],
    })
  }

  async chart(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*排行\s*(.*)$/i)
    const name = m?.[1]?.trim() || ''
    try {
      const tops = await ncmapi.toplist({ userKey })
      if (!tops.length) {
        await e.reply('暂无榜单数据')
        return true
      }
      if (!name) {
        const items = tops.map((t) => ({
          name: t.name || '',
          sub: t.updateFrequency || '未知更新频率',
        }))
        await replyGeneric(e, '网易云排行榜', items, {
          subtitle: `共 ${tops.length} 个榜单`,
          tip: '发送 #ncm排行 榜单名 查看（如 #ncm排行 飙升榜）',
        })
        return true
      }
      let target = tops.find((t) => name === String(t.id))
      if (!target) {
        target = tops.find((t) => t.name && (t.name.includes(name) || name.includes(t.name)))
      }
      if (!target) {
        await e.reply(`未找到榜单「${name}」，发送 #ncm排行 查看全部榜单`)
        return true
      }
      const songs = await ncmapi.topDetail(target.id, { limit: svc.LIST_PREVIEW_LIMIT, userKey })
      if (!songs.length) {
        await e.reply(`榜单「${target.name}」暂无数据`)
        return true
      }
      await svc.listToSession(e, `排行榜 · ${target.name}`, songs)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 排行失败: ${err.message}`)
      await e.reply(`获取排行榜失败：${err.message}`)
    }
    return true
  }

  async artist(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*歌手\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const artists = await ncmapi.searchArtists(kw, { limit: 5, userKey })
      if (!artists.length) {
        await e.reply(`没有搜到歌手「${kw}」`)
        return true
      }
      const a = artists[0]
      const songs = await ncmapi.artistTopSongs(a.id, { limit: 30, userKey })
      if (!songs.length) {
        await e.reply(`歌手「${a.name}」暂无热门歌曲`)
        return true
      }
      await svc.listToSession(e, `歌手 · ${a.name}`, songs, {
        tip: `歌手：${a.name} 的热门歌曲（共 ${songs.length} 首）`,
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌手失败: ${err.message}`)
      await e.reply(`获取歌手歌曲失败：${err.message}`)
    }
    return true
  }

  async album(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*专辑\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const albums = await ncmapi.searchAlbums(kw, { limit: 8, userKey })
      if (!albums.length) {
        await e.reply(msgNoAlbum(kw))
        return true
      }
      if (albums.length === 1) {
        const a = albums[0]
        const [info, songs] = await ncmapi.albumDetail(a.id, { userKey })
        if (songs.length) {
          const shown = songs.slice(0, svc.LIST_PREVIEW_LIMIT)
          const artistName = info?.artist || ''
          const tip =
            shown.length < songs.length
              ? fmtAlbumShowTip(artistName, songs.length, shown.length)
              : fmtAlbumTracksTip(artistName, songs.length)
          await svc.listToSession(e, `专辑 · ${info?.name || a.name}`, shown, { tip })
          return true
        }
      }
      await svc.albumListToSession(e, `「${kw}」的专辑候选`, albums)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 专辑失败: ${err.message}`)
      await e.reply(`获取专辑失败：${err.message}`)
    }
    return true
  }

  async playlist(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*歌单\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const pls = await ncmapi.searchPlaylists(kw, { limit: 10, userKey })
      if (!pls.length) {
        await e.reply(msgNoPlaylist(kw))
        return true
      }
      if (pls.length === 1) {
        const p = pls[0]
        const songs = await ncmapi.playlistTracks(p.id, { userKey })
        if (songs.length) {
          const shown = songs.slice(0, svc.LIST_PREVIEW_LIMIT)
          await svc.listToSession(e, fmtPlaylistTitle(p.name), shown, {
            tip: fmtPlaylistShowTip(songs.length, shown.length),
          })
          return true
        }
      }
      await svc.playlistListToSession(e, `「${kw}」的歌单候选`, pls, {
        subtitle: '同名/相似歌单较多时在此挑选',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌单失败: ${err.message}`)
      await e.reply(MSG_PLAYLIST_FAIL(err.message))
    }
    return true
  }

  async newSong(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*新歌\s*(.*)$/i)
    const area = m?.[1]?.trim() || ''
    const areaId = svc.NEW_SONG_AREAS[area] ?? 0
    const label = area || '全部'
    try {
      const songs = await ncmapi.newSongs({ area: areaId, limit: 30, userKey: svc.getUserKey(e) })
      if (!songs.length) {
        await e.reply('暂无新歌数据')
        return true
      }
      await svc.listToSession(e, `新歌速递 · ${label}`, songs.slice(0, svc.LIST_SHOW_LIMIT))
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 新歌失败: ${err.message}`)
      await e.reply(`获取新歌失败：${err.message}`)
    }
    return true
  }

  async highquality(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*精品歌单\s*(.*)$/i)
    const cat = m?.[1]?.trim() || ''
    try {
      const pls = await ncmapi.highqualityPlaylists({ cat, limit: 20, userKey: svc.getUserKey(e) })
      if (!pls.length) {
        await e.reply('暂无精品歌单数据')
        return true
      }
      await svc.playlistListToSession(e, `精品歌单${cat ? ` · ${cat}` : ''}`, pls, {
        subtitle: '精选歌单推荐',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 精品歌单失败: ${err.message}`)
      await e.reply(`获取精品歌单失败：${err.message}`)
    }
    return true
  }

  async suggest(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*搜索建议\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    try {
      const suggests = await ncmapi.searchSuggest(kw, { userKey: svc.getUserKey(e) })
      if (!suggests.length) {
        await e.reply('暂无补全建议')
      } else {
        await replyGeneric(
          e,
          `「${kw}」的搜索建议`,
          suggests.map((w) => ({ name: w })),
          { subtitle: '关键词补全' }
        )
      }
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 搜索建议失败: ${err.message}`)
      await e.reply(`获取搜索建议失败：${err.message}`)
    }
    return true
  }

  async banner(e) {
    if (!getConfig().enable) return false
    try {
      const banners = await ncmapi.banner({ userKey: svc.getUserKey(e) })
      if (!banners.length) {
        await e.reply('暂无轮播数据')
        return true
      }
      const items = banners.map((b) => ({
        name: b.title || b.typeTitle || '(无标题)',
        sub: b.url || '',
      }))
      await replyGeneric(e, '网易云首页轮播', items, {
        subtitle: 'App 首页 Banner（活动/专辑/歌单推广位）',
        tip: '这是网易云 App 首页的轮播推广图；点击对应条目的链接即可在网页打开查看',
        textTip: '首页轮播推广位：复制条目链接到浏览器打开查看',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] banner 失败: ${err.message}`)
      await e.reply(`获取轮播失败：${err.message}`)
    }
    return true
  }

  async catlist(e) {
    if (!getConfig().enable) return false
    try {
      const cats = await ncmapi.playlistCats({ userKey: svc.getUserKey(e) })
      if (!cats.length) {
        await e.reply('暂无歌单分类数据')
        return true
      }
      const items = cats.slice(0, 60).map((c) => ({
        name: c.name || '',
        tag: cardlib.fmtCount(c.count),
      }))
      await replyGeneric(e, '歌单分类', items, {
        subtitle: '歌单标签分类',
        tip: '发送 #ncm精品歌单 分类名 查看该分类精品歌单',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌单分类失败: ${err.message}`)
      await e.reply(`获取歌单分类失败：${err.message}`)
    }
    return true
  }

  async mv(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*MV\s*(.*)$/i)
    await svc.startSelect(e, 'mv', m?.[1]?.trim() || '', {
      label: 'MV',
      verb: '查看MV',
      userKey: svc.getUserKey(e),
    })
    return true
  }

  async simiPlaylist(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*相似歌单\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const pls = /^\d+$/.test(kw)
        ? await ncmapi.simiPlaylists(Number(kw), { limit: 10, userKey })
        : await ncmapi.searchPlaylists(kw, { limit: 10, userKey })
      if (!pls.length) {
        await e.reply(`没有搜到与「${kw}」相关的歌单`)
        return true
      }
      await svc.playlistListToSession(e, `与「${kw}」相似的歌单`, pls, {
        subtitle: TIP_PLAYLIST_TRACKS,
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 相似歌单失败: ${err.message}`)
      await e.reply(`获取相似歌单失败：${err.message}`)
    }
    return true
  }

  async relatedPlaylistsCmd(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*相关歌单\s+(.+)$/i)
    if (!m) return false
    const kw = m[1].trim()
    const userKey = svc.getUserKey(e)
    try {
      const pl = await svc.resolvePlaylist(kw, userKey)
      if (!pl) {
        await e.reply(`没有搜到「${kw}」对应的歌单`)
        return true
      }
      const title = pl.name || kw
      const pls = await ncmapi.relatedPlaylists(pl.id, { limit: 10, userKey })
      if (!pls.length) {
        await e.reply(`「${title}」暂无相关歌单推荐`)
        return true
      }
      await svc.playlistListToSession(e, `与「${title}」相关的歌单`, pls, {
        subtitle: TIP_PLAYLIST_TRACKS,
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 相关歌单失败: ${err.message}`)
      await e.reply(`获取相关歌单失败：${err.message}`)
    }
    return true
  }

  async toplistArtist(e) {
    if (!getConfig().enable) return false
    try {
      const artists = await ncmapi.toplistArtist({ userKey: svc.getUserKey(e) })
      if (!artists.length) {
        await e.reply('暂无歌手榜数据')
        return true
      }
      const items = artists.slice(0, 15).map((a) => ({ name: a.name || '', cover: a.cover || '' }))
      await replyGeneric(e, '网易云歌手榜', items, { subtitle: '歌手排行榜', tip: TIP_ARTIST_SONGS })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌手榜失败: ${err.message}`)
      await e.reply(`获取歌手榜失败：${err.message}`)
    }
    return true
  }

  async albumNewest(e) {
    if (!getConfig().enable) return false
    try {
      const albums = await ncmapi.albumNewest({ limit: 10, userKey: svc.getUserKey(e) })
      if (!albums.length) {
        await e.reply('暂无新碟数据')
        return true
      }
      const items = albums.map((a) => ({
        name: a.name || '',
        sub: a.artist || '',
        tag: `${cardlib.fmtCount(a.size)}首`,
        cover: a.cover || '',
      }))
      await replyGeneric(e, '新碟上架', items, { subtitle: '最新专辑', tip: TIP_ALBUM_SEARCH })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 新碟失败: ${err.message}`)
      await e.reply(`获取新碟失败：${err.message}`)
    }
    return true
  }

  async topArtists(e) {
    if (!getConfig().enable) return false
    try {
      const artists = await ncmapi.topArtists({ limit: 20, userKey: svc.getUserKey(e) })
      if (!artists.length) {
        await e.reply('暂无热门歌手数据')
        return true
      }
      const items = artists.map((a) => ({ name: a.name || '', cover: a.cover || '' }))
      await replyGeneric(e, '热门歌手', items, { subtitle: '热门歌手', tip: TIP_ARTIST_SONGS })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 热门歌手失败: ${err.message}`)
      await e.reply(`获取热门歌手失败：${err.message}`)
    }
    return true
  }

  async topAlbum(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*新碟榜\s*(.*)$/i)
    const area = m?.[1]?.trim() || 'ALL'
    const areaMap = { 华语: 'ZH', 欧美: 'EA', 韩国: 'KR', 日本: 'JP', all: 'ALL' }
    const areaId = areaMap[area] || area
    try {
      const albums = await ncmapi.topAlbum({ area: areaId, limit: 10, userKey: svc.getUserKey(e) })
      if (!albums.length) {
        await e.reply('暂无新碟榜数据')
        return true
      }
      const items = albums.map((a) => ({
        name: a.name || '',
        sub: a.artist || '',
        cover: a.cover || '',
      }))
      await replyGeneric(e, `新碟榜 · ${area !== 'ALL' ? area : '全部'}`, items, {
        subtitle: '新碟排行榜',
        tip: TIP_ALBUM_SEARCH,
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 新碟榜失败: ${err.message}`)
      await e.reply(`获取新碟榜失败：${err.message}`)
    }
    return true
  }

  async topMv(e) {
    if (!getConfig().enable) return false
    try {
      const mvs = await ncmapi.topMv({ limit: 10, userKey: svc.getUserKey(e) })
      if (!mvs.length) {
        await e.reply('暂无 MV 榜数据')
        return true
      }
      const items = mvs.map((mv) => ({
        name: mv.name || '',
        sub: mv.artist || '',
        tag: `${cardlib.fmtCount(mv.playCount)}播放`,
        cover: mv.cover || '',
      }))
      await replyGeneric(e, 'MV 排行', items, {
        subtitle: 'MV 排行榜',
        tip: '发送 #ncmMV 关键词 查看 MV 详情与链接',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] MV榜失败: ${err.message}`)
      await e.reply(`获取 MV 榜失败：${err.message}`)
    }
    return true
  }

  async djRecommend(e) {
    if (!getConfig().enable) return false
    try {
      const radios = await ncmapi.djRecommend({ limit: 10, userKey: svc.getUserKey(e) })
      if (!radios.length) {
        await e.reply('暂无电台推荐数据')
        return true
      }
      const items = radios.map((r) => ({
        name: r.name || '',
        sub: r.desc || '',
        tag: r.subCount ? `${cardlib.fmtCount(r.subCount)}订阅` : '',
        cover: r.cover || '',
      }))
      await replyGeneric(e, '电台推荐', items, { subtitle: '推荐电台' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 电台失败: ${err.message}`)
      await e.reply(`获取电台推荐失败：${err.message}`)
    }
    return true
  }

  async topPlaylist(e) {
    if (!getConfig().enable) return false
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*歌单榜\s*(.*)$/i)
    const cat = m?.[1]?.trim() || '全部'
    try {
      const pls = await ncmapi.topPlaylists({ cat, limit: 20, userKey: svc.getUserKey(e) })
      if (!pls.length) {
        await e.reply(`分类「${cat}」暂无歌单数据`)
        return true
      }
      await svc.playlistListToSession(e, `歌单榜 · ${cat}`, pls, { subtitle: '分类歌单排行榜' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 歌单榜失败: ${err.message}`)
      await e.reply(`获取歌单榜失败：${err.message}`)
    }
    return true
  }

  async playlistHotTags(e) {
    if (!getConfig().enable) return false
    try {
      const tags = await ncmapi.playlistHotTags({ userKey: svc.getUserKey(e) })
      if (!tags.length) {
        await e.reply('暂无热门分类数据')
        return true
      }
      const items = tags.map((t) => ({
        name: t.name || '',
        tag: `${cardlib.fmtCount(t.usedCount)}个歌单`,
      }))
      await replyGeneric(e, '热门歌单分类', items, {
        subtitle: '热门标签',
        tip: '发送 #ncm歌单榜 分类名 查看该分类歌单',
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 热门分类失败: ${err.message}`)
      await e.reply(`获取热门分类失败：${err.message}`)
    }
    return true
  }

  async recommend(e) {
    if (!getConfig().enable) return false
    try {
      const pls = await ncmapi.recommendPlaylists({ limit: 15, userKey: svc.getUserKey(e) })
      if (!pls.length) {
        await e.reply('暂无推荐歌单')
        return true
      }
      await svc.playlistListToSession(e, '推荐歌单', pls, { subtitle: '猜你喜欢 · 每日推荐歌单' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 推荐失败: ${err.message}`)
      await e.reply(`获取推荐失败：${err.message}\n可能需要 #ncm登录`)
    }
    return true
  }

  async randomSong(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    try {
      let songs
      try {
        songs = await ncmapi.personalFm({ userKey })
      } catch {
        songs = await ncmapi.recommendNewsong({ limit: 20, userKey })
      }
      if (!songs?.length) {
        await e.reply('没有拿到推荐歌曲，请稍后再试')
        return true
      }
      const song = songs[Math.floor(Math.random() * songs.length)]
      await svc.playSong(e, song, { userKey, source: '推荐' })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 来首歌失败: ${err.message}`)
      await e.reply(`随机点歌失败：${err.message}`)
    }
    return true
  }

  async daily(e) {
    if (!getConfig().enable) return false
    const userKey = svc.getUserKey(e)
    try {
      const songs = await ncmapi.dailySongs({ userKey })
      if (!songs.length) {
        await e.reply('今日暂无推荐（可能已获取过或没有听歌记录）')
        return true
      }
      await svc.listToSession(e, '每日推荐', songs.slice(0, svc.LIST_SHOW_LIMIT))
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 日推失败: ${err.message}`)
      await e.reply(`获取每日推荐失败：${err.message}\n可能需要 #ncm登录`)
    }
    return true
  }

  async newsongRecommend(e) {
    if (!getConfig().enable) return false
    try {
      const songs = await ncmapi.recommendNewsong({ limit: 15, userKey: svc.getUserKey(e) })
      if (!songs.length) {
        await e.reply('暂无推荐新歌')
        return true
      }
      await svc.listToSession(e, '推荐新歌', songs)
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 推荐新歌失败: ${err.message}`)
      await e.reply(`获取推荐新歌失败：${err.message}`)
    }
    return true
  }
}
