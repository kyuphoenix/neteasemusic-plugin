import plugin from '../../../lib/plugins/plugin.js'
import * as ncmapi from '../model/api.js'
import * as cardlib from '../model/cards.js'
import { getConfig, getPluginVersion, PLUGIN_NAME, saveConfig } from '../model/config.js'
import { DEFAULT_DOWNLOAD_CONFIG } from '../model/download.js'
import { MSG_SAVE_CONFIG_FAIL } from '../model/messages.js'
import { QUALITY_LABEL } from '../model/quality.js'
import { replyCardOrText } from '../model/render.js'
import * as svc from '../model/service.js'

const TOTAL_COMMAND_COUNT = 55

export class NcmSystem extends plugin {
  constructor() {
    super({
      name: '网易云音乐-系统与设置',
      dsc: '热搜、帮助、设置、音质、API 配置与连通性测试',
      event: 'message',
      priority: 450,
      rule: [
        { reg: /^#?(?:ncm|NCM)\s*热搜$/i, fnc: 'hotSearch' },
        { reg: /^#?(?:ncm|NCM)\s*(?:help|帮助|菜单)$/i, fnc: 'helpCmd' },
        { reg: /^#?(?:ncm设置|ncm配置|网易云设置)$/i, fnc: 'settings', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*音质(?:\s*(.+))?$/i, fnc: 'qualityCmd', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*api\s*(https?:\/\/\S+)$/i, fnc: 'apiCmd', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*(?:dlapi|下载api)(?:\s*(https?:\/\/\S+))?$/i, fnc: 'downloadApiCmd', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*(?:apikey|下载key|dlkey)(?:\s*(\S+))?$/i, fnc: 'downloadApikeyCmd', permission: 'master' },
        { reg: /^#?(?:ncm|NCM)\s*(开启|关闭)(点歌|解析|下载api|标签)$/i, fnc: 'toggleCmd', permission: 'master' },
        { reg: /^#?(?:ncm测试|网易云测试)$/i, fnc: 'apiTest', permission: 'master' },
      ],
    })
  }

  async hotSearch(e) {
    try {
      const items = await ncmapi.hotSearch({ userKey: svc.getUserKey(e) })
      if (!items.length) {
        await e.reply('暂无热搜数据')
        return true
      }
      const data = cardlib.buildHotCardData(items)
      await replyCardOrText(e, {
        tplName: 'ncm-hot',
        data,
        formatText: () => cardlib.formatHotText(items),
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 热搜失败: ${err.message}`)
      await e.reply(`获取热搜失败：${err.message}`)
    }
    return true
  }

  async helpCmd(e) {
    const cfg = getConfig()
    const version = getPluginVersion()
    try {
      const data = cardlib.buildHelpCardData(version, cfg, { statCommands: String(TOTAL_COMMAND_COUNT) })
      await replyCardOrText(e, {
        tplName: 'ncm-help',
        data,
        formatText: () => cardlib.formatHelpText(cfg, version),
      })
    } catch (err) {
      logger.warn(`[${PLUGIN_NAME}] 帮助失败: ${err.message}`)
      await e.reply(cardlib.formatHelpText(cfg, version))
    }
    return true
  }

  async settings(e) {
    const cfg = getConfig()
    let uid = ''
    try {
      uid = await svc.getUid(svc.getUserKey(e))
    } catch {
      uid = ''
    }
    const data = cardlib.buildSettingsCardData(cfg, uid)
    await replyCardOrText(e, {
      tplName: 'ncm-settings',
      data,
      formatText: () => cardlib.formatSettingsText(cfg, uid),
    })
    return true
  }

  async qualityCmd(e) {
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*音质(?:\s*(.+))?$/i)
    const q = m?.[1] ? m[1].trim().toLowerCase() : ''
    if (!q) {
      const cur = String(getConfig().quality || 'auto')
      await e.reply(
        `当前音质档位：${QUALITY_LABEL[cur] || cur}\n用法：#ncm音质 <档位>，可选：${Object.keys(QUALITY_LABEL).join(' / ')}`
      )
      return true
    }
    if (!QUALITY_LABEL[q]) {
      await e.reply(`音质档位无效。可选：${Object.keys(QUALITY_LABEL).join(' / ')}`)
      return true
    }
    if (!saveConfig({ quality: q })) {
      await e.reply(MSG_SAVE_CONFIG_FAIL)
      return true
    }
    await e.reply(`已设置音质：${QUALITY_LABEL[q] || q}`)
    return true
  }

  async apiCmd(e) {
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*api\s*(https?:\/\/\S+)$/i)
    const url = m ? m[1].trim().replace(/\/+$/, '') : ''
    if (!saveConfig({ apiBase: url })) {
      await e.reply(MSG_SAVE_CONFIG_FAIL)
      return true
    }
    await e.reply(`已设置 API 地址：${url}`)
    return true
  }

  async downloadApiCmd(e) {
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*(?:dlapi|下载api)(?:\s*(https?:\/\/\S+))?$/i)
    const url = m?.[1] ? m[1].trim().replace(/\/+$/, '') : ''
    if (!url) {
      const cur = getConfig().downloadApi || DEFAULT_DOWNLOAD_CONFIG.api
      await e.reply(`当前专用下载 API 地址：${cur}\n用法：#ncm dlapi <地址>`)
      return true
    }
    if (!saveConfig({ downloadApi: url })) {
      await e.reply(MSG_SAVE_CONFIG_FAIL)
      return true
    }
    await e.reply(`已设置专用下载 API 地址：${url}`)
    return true
  }

  async downloadApikeyCmd(e) {
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*(?:apikey|下载key|dlkey)(?:\s*(\S+))?$/i)
    const key = m?.[1] ? m[1].trim() : ''
    if (!key) {
      const cur = getConfig().downloadApiKey || DEFAULT_DOWNLOAD_CONFIG.apikey
      await e.reply(`当前专用下载 API Key：${cardlib.maskKey(cur)}\n用法：#ncm apikey <密钥>`)
      return true
    }
    if (!saveConfig({ downloadApiKey: key })) {
      await e.reply(MSG_SAVE_CONFIG_FAIL)
      return true
    }
    await e.reply('已更新专用下载 API Key')
    return true
  }

  async toggleCmd(e) {
    const m = String(e.msg || '').trim().match(/^#?(?:ncm|NCM)\s*(开启|关闭)(点歌|解析|下载api|标签)$/i)
    if (!m) return false
    const on = m[1] === '开启'
    const what = m[2]
    const patch = {}
    if (what === '点歌') patch.enableSongRequest = on
    else if (what === '解析') patch.enableResolve = on
    else if (what.toLowerCase() === '下载api') patch.enableDownloadApi = on
    else if (what === '标签') patch.embedAudioTags = on

    if (!saveConfig(patch)) {
      await e.reply(MSG_SAVE_CONFIG_FAIL)
      return true
    }
    await e.reply(`已${on ? '开启' : '关闭'}${what}功能`)
    return true
  }

  async apiTest(e) {
    const base = String(getConfig().apiBase || '')
    if (!base) {
      await e.reply('⚠ API 未配置，请使用 #ncm api <地址> 配置')
      return true
    }
    try {
      const lst = await ncmapi.search('测试', { type: 1, limit: 1 })
      await e.reply(`✅ API 连通正常：${cardlib.maskApiBase(base)}\n搜索结果 ${lst.length} 条`)
    } catch (err) {
      await e.reply(`❌ API 连接失败：${err.message}`)
    }
    return true
  }
}
