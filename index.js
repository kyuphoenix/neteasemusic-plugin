import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const apps = {}

const appsDir = path.join(__dirname, 'apps')
const files = fs.readdirSync(appsDir).filter((f) => f.endsWith('.js'))

for (const file of files) {
  const name = file.replace(/\.js$/, '')
  try {
    const mod = await import(`./apps/${file}`)
    for (const [expName, expVal] of Object.entries(mod)) {
      if (typeof expVal === 'function') {
        apps[`${name}_${expName}`] = expVal
      }
    }
  } catch (err) {
    logger.error(`[neteasemusic-plugin] 加载 ${file} 失败:`, err)
  }
}

logger.info(`[neteasemusic-plugin] 插件已加载，共注册 ${Object.keys(apps).length} 个应用模块`)

export { apps }
