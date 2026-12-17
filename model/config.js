import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const PLUGIN_NAME = 'neteasemusic-plugin'
export const PLUGIN_DIR = path.resolve(__dirname, '..')
const DEFAULT_CONFIG_PATH = path.join(PLUGIN_DIR, 'config', 'default_config.yaml')
const USER_CONFIG_PATH = path.join(PLUGIN_DIR, 'data', 'config.yaml')

let _cache = null

function readYamlSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {}
    const raw = fs.readFileSync(filePath, 'utf-8')
    return YAML.parse(raw) || {}
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 读取配置文件失败 (${filePath}): ${err.message}`)
    return {}
  }
}

export function getConfig() {
  if (_cache) return _cache
  const defaults = readYamlSafe(DEFAULT_CONFIG_PATH)
  const userCfg = readYamlSafe(USER_CONFIG_PATH)
  _cache = { ...defaults, ...userCfg }
  return _cache
}

export function reloadConfig() {
  _cache = null
  return getConfig()
}

export function setConfigValue(key, value) {
  const cfg = getConfig()
  cfg[key] = value
  return saveConfig(cfg)
}

export function saveConfig(nextCfg = null) {
  try {
    const cfg = nextCfg ? { ...getConfig(), ...nextCfg } : getConfig()
    _cache = cfg
    const dir = path.dirname(USER_CONFIG_PATH)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.writeFileSync(USER_CONFIG_PATH, YAML.stringify(cfg), 'utf-8')
    return true
  } catch (err) {
    logger.warn(`[${PLUGIN_NAME}] 保存配置失败: ${err.message}`)
    return false
  }
}

export function getPluginVersion() {
  try {
    const pkgPath = path.join(PLUGIN_DIR, 'package.json')
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    return String(pkg.version || '?').replace(/^v/, '')
  } catch {
    return '?'
  }
}
