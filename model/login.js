import * as ncmapi from './api.js'
import { PLUGIN_NAME, saveConfig } from './config.js'
import { MSG_SAVE_CONFIG_FAIL } from './messages.js'

const POLL_INTERVAL_MS = 2000
const POLL_BUSY_INTERVAL_MS = 800

const activeLogins = new Map()

function abandonPoll(userKey, task) {
  task.stopped = true
  activeLogins.delete(userKey)
  if (task.timer) {
    clearTimeout(task.timer)
    task.timer = null
  }
}

export function stopPoll(userKey) {
  const task = activeLogins.get(userKey)
  if (!task) return
  abandonPoll(userKey, task)
}

async function finishLogin(e, body, userKey, task, sendStatusFn) {
  abandonPoll(userKey, task)
  const cookie = body?.cookie || ''
  const nickname = body?.nickname || ''
  if (!cookie) {
    await e.reply('登录成功但未获取到 Cookie（可能登录状态异常），请重新 #ncm登录')
    return
  }

  ncmapi.clearPrivilegeCache()
  if (saveConfig({ defaultCookie: cookie })) {
    logger.info(`[${PLUGIN_NAME}] 扫码登录成功，Cookie 已写入配置`)
    await e.reply(`✅ 登录成功：${nickname || '已写入 Cookie'}\nCookie 已存入插件配置，全群默认使用该账号`)
  } else {
    await e.reply(
      `✅ 登录成功：${nickname || '已获取 Cookie'}\n⚠ Cookie 未能写入配置：${MSG_SAVE_CONFIG_FAIL}`
    )
  }

  let st = null
  try {
    st = await ncmapi.loginStatus({ userKey })
    const uid = st?.profile?.userId
    if (uid) {
      saveConfig({ defaultUid: String(uid) })
    }
  } catch {
    // ignore
  }
  if (typeof sendStatusFn === 'function') {
    await sendStatusFn(e, userKey, { statusData: st })
  }
}

export function startPoll(e, key, userKey, { maxSec = 300, sendStatusFn = null } = {}) {
  stopPoll(userKey)
  const started = Date.now()
  const task = {
    key,
    stopped: false,
    busy: false,
    notifiedScan: false,
    failStreak: 0,
    timer: null,
  }
  activeLogins.set(userKey, task)

  const schedule = (delayMs) => {
    if (task.stopped || activeLogins.get(userKey)?.key !== key) return
    task.timer = setTimeout(tick, delayMs)
  }

  const tick = async () => {
    if (task.stopped) return
    if (task.busy) {
      schedule(POLL_BUSY_INTERVAL_MS)
      return
    }
    if (Date.now() - started > maxSec * 1000) {
      abandonPoll(userKey, task)
      await e.reply('二维码已过期，请重新 #ncm登录')
      return
    }
    task.busy = true
    try {
      const body = await ncmapi.qrCheck(key, { userKey })
      const code = body?.code
      if (code === 800) {
        abandonPoll(userKey, task)
        await e.reply('二维码已失效，请重新 #ncm登录')
        return
      }
      if (code === 802 && !task.notifiedScan) {
        task.notifiedScan = true
        await e.reply('已扫码，请在手机上确认登录')
      } else if (code === 803) {
        await finishLogin(e, body, userKey, task, sendStatusFn)
        return
      }
      task.failStreak = 0
    } catch (err) {
      task.failStreak += 1
      if (task.failStreak === 5) {
        await e.reply(`轮询暂时失败：${err.message}（继续重试）`)
      }
      if (task.failStreak >= 25) {
        abandonPoll(userKey, task)
        await e.reply('轮询失败过多，请检查 API 服务或重新 #ncm登录')
        return
      }
    } finally {
      task.busy = false
    }

    if (!task.stopped && activeLogins.get(userKey)?.key === key) {
      schedule(POLL_INTERVAL_MS)
    }
  }

  schedule(POLL_INTERVAL_MS)
}
