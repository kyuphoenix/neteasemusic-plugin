import { clearPrivilegeCache } from './model/api.js'
import { getConfig, saveConfig } from './model/config.js'
import { NCM_QUALITY_LIST } from './model/quality.js'

export function supportGuoba() {
  return {
    pluginInfo: {
      name: 'neteasemusic-plugin',
      title: '网易云音乐点歌/解析插件',
      author: '@kyuphoenix',
      authorLink: 'https://github.com/kyuphoenix',
      link: 'https://github.com/kyuphoenix/neteasemusic-plugin',
      description: '基于 api-enhanced 与 Puppeteer 渲染的 TRSS-Yunzai 网易云音乐插件',
      isV3: true,
      isV2: false,
      showInMenu: 'auto',
      icon: 'mdi:music-circle',
      iconColor: '#ec4141',
    },
    configInfo: {
      schemas: [
        {
          label: '基础与账号配置',
          component: 'Divider',
        },
        {
          field: 'enable',
          label: '启用插件',
          bottomHelpMessage: '关闭后点歌、播放、歌词、榜单、解析、登录/状态等指令不再响应（#ncm帮助、#ncm热搜 及管理指令保留）',
          component: 'Switch',
        },
        {
          field: 'apiBase',
          label: 'API 服务地址',
          bottomHelpMessage: 'api-enhanced 服务地址，如 http://127.0.0.1:3000',
          component: 'Input',
          componentProps: { placeholder: 'http://127.0.0.1:3000' },
        },
        {
          field: 'defaultCookie',
          label: '网易云 Cookie',
          bottomHelpMessage: '网易云登录 Cookie（MUSIC_U=...），也可通过 #ncm登录 扫码自动写入',
          component: 'InputPassword',
          componentProps: { placeholder: 'MUSIC_U=...' },
        },
        {
          field: 'defaultUid',
          label: '账号 UID',
          bottomHelpMessage: '扫码登录后自动写入；手动填 Cookie 时留空，首次使用会自动反查补全',
          component: 'Input',
          componentProps: { placeholder: '留空自动获取' },
        },
        {
          field: 'qrLoginEnable',
          label: '允许扫码登录',
          bottomHelpMessage: '是否允许主人使用 #ncm登录 扫码获取 Cookie',
          component: 'Switch',
        },
        {
          label: '点歌与音质设置',
          component: 'Divider',
        },
        {
          field: 'enableSongRequest',
          label: '点歌功能开关',
          bottomHelpMessage: '是否允许使用 #ncm点歌、#ncm播放、#ncm听N 等点歌指令',
          component: 'Switch',
        },
        {
          field: 'enableResolve',
          label: '链接自动解析',
          bottomHelpMessage: '自动识别并解析群/私聊中的网易云分享卡片与链接（含 163cn.tv 短链）',
          component: 'Switch',
        },
        {
          field: 'maxList',
          label: '列表最大显示条数',
          bottomHelpMessage: '点歌搜索结果列表最大显示条数（1-20）',
          component: 'InputNumber',
          componentProps: { min: 1, max: 20, step: 1 },
        },
        {
          field: 'quality',
          label: '最高播放音质',
          bottomHelpMessage: 'auto 按账号权限自适配（会员走全阶梯，否则从无损档起逐级降级）',
          component: 'Select',
          componentProps: { options: NCM_QUALITY_LIST },
        },
        {
          field: 'qualityUnblock',
          label: 'VIP/灰歌解灰兜底',
          bottomHelpMessage: '获取播放链接失败时尝试 unblock=true 解灰兜底',
          component: 'Switch',
        },
        {
          label: '渲染与音频投递',
          component: 'Divider',
        },
        {
          field: 'renderListCard',
          label: '列表渲染为图片卡片',
          bottomHelpMessage: '开启则使用 Puppeteer 渲染卡片图片，关闭则发送纯文本',
          component: 'Switch',
        },
        {
          field: 'sendVocal',
          label: '以语音消息发送',
          bottomHelpMessage: '开启后点歌时会发送语音条（segment.record）',
          component: 'Switch',
        },
        {
          field: 'uploadFile',
          label: '以群/好友文件发送',
          bottomHelpMessage: '开启后点歌时会发送原始音频文件',
          component: 'Switch',
        },
        {
          field: 'sendNativeCard',
          label: '发送原生音乐卡片',
          bottomHelpMessage: '发送 OneBot 原生网易云音乐卡片（type=163），部分协议端可能不支持',
          component: 'Switch',
        },
        {
          field: 'sendTextInfo',
          label: '附带歌曲信息文案',
          bottomHelpMessage: '投递音频前附带歌名、歌手、专辑与音质文本提示',
          component: 'Switch',
        },
        {
          field: 'directUrlDelivery',
          label: '优先直链投递（免服务器中转）',
          bottomHelpMessage: '开启后直接把音频直链交给协议端下载，不经本机中转；失败时自动回退服务器下载与压缩',
          component: 'Switch',
        },
        {
          field: 'identifyPrefix',
          label: '识别提示前缀',
          component: 'Input',
          componentProps: { placeholder: '识别：' },
        },
        {
          label: '专用下载 API 与高级设置',
          component: 'Divider',
        },
        {
          field: 'enableDownloadApi',
          label: '启用专用下载 API',
          bottomHelpMessage: '优先使用专用下载 API 获取高音质直链，失败自动回退本地 api-enhanced',
          component: 'Switch',
        },
        {
          field: 'downloadApi',
          label: '专用下载 API 地址',
          component: 'Input',
          componentProps: { placeholder: 'https://api.chksz.com/api' },
        },
        {
          field: 'downloadApiKey',
          label: '专用下载 API Key',
          component: 'InputPassword',
        },
        {
          field: 'downloadMaxRetries',
          label: '下载重试次数',
          component: 'InputNumber',
          componentProps: { min: 1, max: 10, step: 1 },
        },
        {
          field: 'downloadTimeout',
          label: '音频下载超时（毫秒）',
          component: 'InputNumber',
          componentProps: { min: 10000, max: 300000, step: 5000 },
        },
        {
          field: 'keepFileSec',
          label: '临时文件保留秒数',
          bottomHelpMessage: '音频等临时文件发出后的延时清理时间（实际不低于 5 秒）',
          component: 'InputNumber',
          componentProps: { min: 5, max: 3600, step: 5 },
        },
        {
          field: 'embedAudioTags',
          label: '写入 MP3 标签与封面',
          bottomHelpMessage: '需安装可选依赖 node-id3，为下载的 MP3 写入歌名/歌手/专辑与封面',
          component: 'Switch',
        },
        {
          field: 'ffmpegCompress',
          label: 'ffmpeg 压缩兜底',
          bottomHelpMessage: 'FLAC/大文件语音或文件发送失败时，调用 ffmpeg 转为紧凑 MP3 重试',
          component: 'Switch',
        },
        {
          field: 'compressBitrate',
          label: '压缩兜底码率（kbps）',
          component: 'InputNumber',
          componentProps: { min: 64, max: 320, step: 32 },
        },
      ],
      getConfigData() {
        return getConfig()
      },
      setConfigData(data, { Result }) {
        const prev = getConfig()
        const next = { ...data }
        if (typeof next.apiBase === 'string') {
          next.apiBase = next.apiBase.trim().replace(/\/+$/, '')
        }
        if (typeof next.downloadApi === 'string') {
          next.downloadApi = next.downloadApi.trim().replace(/\/+$/, '')
        }
        if (next.defaultCookie !== prev.defaultCookie) {
          clearPrivilegeCache()
        }
        if (!saveConfig(next)) {
          return Result.error('配置保存失败，请检查文件权限')
        }
        return Result.ok({}, '保存成功')
      },
    },
  }
}
