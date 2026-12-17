import { PLUGIN_NAME } from './config.js'

/**
 * 使用 TRSS-Yunzai 的 e.runtime.render（Puppeteer）渲染卡片，失败时自动回退纯文本。
 */
export async function replyCardOrText(e, { tplName, data, formatText }) {
  try {
    if (typeof e?.runtime?.render === 'function') {
      const img = await e.runtime.render(
        PLUGIN_NAME,
        `html/${tplName}/${tplName}`,
        { data, saveId: tplName },
        { retType: 'base64', imgType: 'png' }
      )
      if (img) {
        const msg =
          typeof img === 'string'
            ? segment.image(img.startsWith('base64://') ? img : `base64://${img}`)
            : img
        await e.reply(msg)
        return true
      }
    }
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] ${tplName} Puppeteer 渲染失败，回退文本: ${err.message}`)
  }

  try {
    const text = typeof formatText === 'function' ? formatText(data) : String(formatText || '')
    if (text) {
      await e.reply(text)
      return true
    }
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] ${tplName} 文本兜底发送失败: ${err.message}`)
  }
  return false
}
