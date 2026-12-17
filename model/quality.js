export const NCM_QUALITY_LIST = [
  { label: '自动（按账号权限自适配）', value: 'auto' },
  { label: '超清母带 jymaster', value: 'jymaster' },
  { label: '杜比全景声 dolby', value: 'dolby' },
  { label: '沉浸环绕声 sky', value: 'sky' },
  { label: '臻音全景声 vivid', value: 'vivid' },
  { label: '高清环绕声 jyeffect', value: 'jyeffect' },
  { label: 'Hi-Res', value: 'hires' },
  { label: '无损 FLAC', value: 'lossless' },
  { label: '极高', value: 'exhigh' },
  { label: '较高', value: 'higher' },
  { label: '标准', value: 'standard' },
]

export const QUALITY_LADDER = [
  'jymaster',
  'dolby',
  'sky',
  'vivid',
  'jyeffect',
  'hires',
  'lossless',
  'exhigh',
  'higher',
  'standard',
]

export const QUALITY_LABEL = {
  auto: '自动适配',
  ...Object.fromEntries(
    NCM_QUALITY_LIST.filter((item) => item.value !== 'auto').map((item) => [item.value, item.label])
  ),
}

export const AUTO_START_NO_PRIVILEGE = 'lossless'

export function qualityCandidates(preferred = 'auto', { fullLadder = false } = {}) {
  const q = String(preferred || 'auto').toLowerCase()
  if (q === 'auto' || q === 'adaptive' || q === 'best') {
    const start = fullLadder ? 0 : QUALITY_LADDER.indexOf(AUTO_START_NO_PRIVILEGE)
    return QUALITY_LADDER.slice(start)
  }
  const idx = QUALITY_LADDER.includes(q)
    ? QUALITY_LADDER.indexOf(q)
    : QUALITY_LADDER.indexOf(AUTO_START_NO_PRIVILEGE)
  return QUALITY_LADDER.slice(idx)
}
