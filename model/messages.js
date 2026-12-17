export const MSG_NEED_LOGIN = '需要登录后使用，请先 #ncm登录'
export const MSG_SAVE_CONFIG_FAIL = '⚠ 配置写入失败，请检查文件权限或手动编辑 data/config.yaml'
export const MSG_PLAYLIST_FAIL = (err) => `获取歌单失败：${err}`
export const MSG_CLOUD_FAIL = (err) => `获取云盘失败：${err}\n需要先 #ncm登录`

export const TIP_ALBUM_SEARCH = '发送 #ncm专辑 专辑名 查看曲目'
export const TIP_PLAYLIST_TRACKS = '回复 #ncm听N 查看该歌单曲目'
export const TIP_ALBUM_TRACKS = '回复 #ncm听N 查看该专辑曲目'
export const TIP_PLAYLIST_SEARCH = '发送 #ncm歌单 歌单名 查看曲目'
export const TIP_ARTIST_SONGS = '发送 #ncm歌手 歌手名 查看热门歌曲'
export const TIP_HELP = '发送 #ncm帮助 查看全部指令'

export const LABEL_UNBLOCK_SUFFIX = '（解灰）'
export const LABEL_UNBLOCK_FALLBACK = '解灰音源'
export const LABEL_QUALITY_PREFIX = '音质：'
export const MSG_LYRIC_TIP = '歌词来自网易云音乐'

export function msgNoAlbum(kw) {
  return `没有搜到专辑「${kw}」`
}

export function msgNoPlaylist(kw) {
  return `没有搜到歌单「${kw}」`
}

export function fmtPlaylistTitle(name) {
  return `歌单 · ${name}`
}

export function fmtPlaylistShowTip(total, shown) {
  return `歌单共 ${total} 首，显示前 ${shown} 首；回复 #ncm听N 播放，#ncm听所有 连播`
}

export function fmtAlbumTracksTip(artist, total) {
  return `歌手：${artist} · 共 ${total} 首；回复 #ncm听N 播放，#ncm听所有 连播整张专辑`
}

export function fmtAlbumShowTip(artist, total, shown) {
  return `歌手：${artist} · 专辑共 ${total} 首，显示前 ${shown} 首；回复 #ncm听N 播放，#ncm听所有 连播`
}

export function unblockLabel(qualityLabel) {
  return qualityLabel ? `${qualityLabel}${LABEL_UNBLOCK_SUFFIX}` : LABEL_UNBLOCK_FALLBACK
}
