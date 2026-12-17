import plugin from '../../../lib/plugins/plugin.js'
import { getConfig } from '../model/config.js'
import { handleResolve } from '../model/service.js'

const NCM_TEXT_HINTS = ['music.163.com', '163music.com', '163cn.tv', '网易云音乐', 'cloudmusic']

function collectMessageText(e) {
  const parts = []
  if (e.msg) parts.push(String(e.msg))
  if (e.raw_message) parts.push(String(e.raw_message))
  if (Array.isArray(e.message)) {
    for (const seg of e.message) {
      if (!seg) continue
      if (seg.type === 'text' && seg.text) parts.push(String(seg.text))
      else if (seg.type === 'json' && seg.data) {
        parts.push(typeof seg.data === 'string' ? seg.data : JSON.stringify(seg.data))
      }
    }
  }
  return parts.filter(Boolean).join('\n')
}

function isNcmMessage(text) {
  if (!text) return false
  return (
    /music\.163\.com|163music\.com|y\.music\.163\.com|163cn\.tv/i.test(text) ||
    /网易云音乐|com\.netease\.cloudmusic/i.test(text)
  )
}

function isPluginCommandMsg(msg) {
  return /^#?(?:ncm)(?:[^\x00-\x7F]|\b)|^#听\s*[1-9]/i.test(String(msg || '').trim())
}

export class NcmResolve extends plugin {
  constructor() {
    super({
      name: '网易云音乐-链接解析',
      dsc: '自动识别网易云音乐分享链接与卡片',
      event: 'message',
      priority: 5000,
    })
  }

  async accept(e) {
    const cfg = getConfig()
    if (!cfg.enable || cfg.enableResolve === false) return false

    const msgStr = String(e.msg || '')
    const lower = msgStr.toLowerCase()
    const hasHint = NCM_TEXT_HINTS.some((h) => lower.includes(h))
    const hasJsonSeg = Array.isArray(e.message) && e.message.some((seg) => seg?.type === 'json')
    if (!hasHint && !hasJsonSeg) return false

    const text = collectMessageText(e)
    if (!isNcmMessage(text)) return false
    if (isPluginCommandMsg(msgStr)) return false

    const handled = await handleResolve(e, text)
    return handled ? 'return' : false
  }
}
