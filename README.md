# neteasemusic-plugin (TRSS-Yunzai)

基于 [api-enhanced](https://github.com/neteasecloudmusicapienhanced/api-enhanced) 的 **TRSS-Yunzai** 网易云音乐点歌/解析/探索/账号管理插件，使用 Yunzai 内置 `e.runtime.render`（Puppeteer + art-template）渲染 10 套网易云红主题卡片，并支持自动回退纯文本。

## 安装方式

1. 将整个 `neteasemusic-plugin` 目录放入 `TRSS-Yunzai/plugins/` 下：
   ```text
   TRSS-Yunzai/plugins/neteasemusic-plugin/
   ```
2. 在插件目录或 Yunzai 根目录安装依赖（`yaml` 通常已在 Yunzai 根目录安装；如需为 MP3 写入 ID3 封面与标签，可额外安装 `node-id3`）：
   ```bash
   cd TRSS-Yunzai/plugins/neteasemusic-plugin
   pnpm install
   ```
3. 启动 `api-enhanced` 服务（默认 `http://127.0.0.1:3000`），然后向机器人发送：
   ```text
   #ncm api http://127.0.0.1:3000
   #ncm测试
   ```
   如果安装了锅巴插件（`Guoba-Plugin`），也可以直接在网页后台可视化修改所有配置。

## 主要功能

- **点歌播放**：`#ncm点歌`、`#ncm听N` / `#听N`、`#ncm听所有` / `#听所有`、`#ncm播放`、`#ncm来首歌`
- **歌词与评论**：`#ncm歌词`、`#ncm逐字歌词`、`#ncm评论`、`#ncm专辑评论`、`#ncm歌单评论`
- **发现音乐**：`#ncm排行`、`#ncm歌手`、`#ncm专辑`、`#ncm歌单`、`#ncm新歌`、`#ncm精品歌单`、`#ncm搜索建议`、`#ncmbanner`、`#ncm歌单分类`、`#ncm热门分类`、`#ncmMV`、`#ncmMV榜`、`#ncm相似`、`#ncm相似歌单`、`#ncm相关歌单`、`#ncm歌手榜`、`#ncm热门歌手`、`#ncm新碟`、`#ncm新碟榜`、`#ncm电台`、`#ncm歌单榜`、`#ncm热搜`
- **推荐与账号**：`#ncm推荐`、`#ncm日推`、`#ncm推荐新歌`、`#ncm喜欢`、`#ncm听歌排行`、`#ncm历史日推`、`#ncm签到`、`#ncm云盘`、`#ncm最近`、`#ncm我的歌单`、`#ncm红心`、`#ncm取消红心`
- **扫码登录**：`#ncm登录`、`#ncm状态` / `#ncms`、`#ncm登出`
- **链接自动解析**：发送 `music.163.com` / `163music.com` / `163cn.tv` 分享卡片或链接自动解析单曲、歌单、专辑
- **Puppeteer 卡片渲染**：复用 TRSS-Yunzai 原生 `e.runtime.render`，渲染失败自动回退纯文本
