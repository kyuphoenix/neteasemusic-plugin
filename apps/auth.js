import fs from 'node:fs'
import path from 'node:path'
import plugin from '../../../lib/plugins/plugin.js'
import * as ncmapi from '../model/api.js'
import { getConfig, saveConfig } from '../model/config.js'
import { getTempDir, scheduleCleanup } from '../model/delivery.js'
import * as loginlib from '../model/login.js'
import { MSG_SAVE_CONFIG_FAIL } from '../model/messages.js'
import * as svc from '../model/service.js'

export class NcmAuth extends plugin {
  constructor() {
    super({
      name: '网易云音乐-账号管理',
      dsc: '网易云扫码登录、登录状态查询与登出',
      event: 'message',
      priority: 450,
      rule: [
        { reg: /^#?(?:ncm登录|ncm扫码登录|网易云登录|网易云扫码登录)$/i, fnc: 'startQrLogin', permission: 'master' },
        { reg: /^#?(?:ncm状态|ncm登录状态|ncms)$/i, fnc: 'loginStatusCmd' },
        { reg: /^#?(?:ncm登出|ncm注销|ncm解绑)$/i, fnc: 'logout', permission: 'master' },
      ],
    })
  }

  async startQrLogin(e) {
    const cfg = getConfig()
    if (!cfg.enable) return false
    if (cfg.qrLoginEnable === false) {
      await e.reply('扫码登录已在配置中关闭')
      return true
    }
    const userKey = svc.getUserKey(e)
    loginlib.stopPoll(userKey)
    try {
      await e.reply('正在获取网易云登录二维码…')
      const key = await ncmapi.qrKey({ userKey })
      if (!key) {
        await e.reply('获取二维码失败：无法获取 unikey，请检查 API 服务')
        return true
      }
      const info = await ncmapi.qrCreate(key, { userKey })
      const qrurl = info.qrurl || ''
      const qrimg = info.qrimg || ''
      const tipText = '请使用网易云音乐 App 扫码登录\n二维码约 5 分钟内有效'

      let imgSent = false
      if (qrimg) {
        try {
          const rawB64 = qrimg.includes(',') ? qrimg.split(',', 2)[1] : qrimg
          const qrPath = path.join(getTempDir(), `qr_${Date.now()}.png`)
          fs.writeFileSync(qrPath, Buffer.from(rawB64, 'base64'))
          scheduleCleanup(qrPath, svc.QR_IMAGE_KEEP_SEC)
          await e.reply([segment.image(qrPath), tipText])
          imgSent = true
        } catch {
          imgSent = false
        }
      }
      if (!imgSent) {
        await e.reply(tipText + (qrurl ? `\n或打开链接扫码：${qrurl}` : ''))
      }
      loginlib.startPoll(e, key, userKey, {
        maxSec: 300,
        sendStatusFn: svc.sendStatus,
      })
    } catch (err) {
      await e.reply(`扫码登录失败：${err.message}`)
    }
    return true
  }

  async loginStatusCmd(e) {
    if (!getConfig().enable) return false
    await svc.sendStatus(e, svc.getUserKey(e))
    return true
  }

  async logout(e) {
    const cfg = getConfig()
    const userKey = svc.getUserKey(e)
    try {
      try {
        await ncmapi.logout({ userKey })
      } catch {
        // ignore api logout error
      }
      if (cfg.defaultCookie) {
        ncmapi.clearPrivilegeCache()
        if (!saveConfig({ defaultCookie: '', defaultUid: '' })) {
          await e.reply(MSG_SAVE_CONFIG_FAIL)
          return true
        }
        await e.reply('已登出网易云账号，并清除插件配置中的默认 Cookie')
      } else {
        await e.reply('已登出网易云账号')
      }
    } catch (err) {
      await e.reply(`登出失败：${err.message}`)
    }
    return true
  }
}
