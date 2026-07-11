# Speedy Snail

Speedy Snail 是一个专注于网页视频临时加速的浏览器扩展。短按触发键前进 5 秒，按住
250ms 后以选定倍率播放，松开时恢复原倍率。

## 功能

- 默认支持 YouTube、百度网盘视频预览和 MasterClass。
- 可为其他使用 HTML5 Video 的网站单独授权，不申请所有网站的常驻访问权限。
- 支持 `1.5x`、`2x`、`3x` 临时加速和自定义触发键。
- YouTube 可根据当前显示屏自动选择最高适合画质。
- 本地记录累计节省时间；设置通过浏览器同步存储。
- 同一份源码生成 Chromium 与 Firefox/Zen 两种扩展。

## 在 Zen 中永久安装

Zen 使用 Firefox 扩展机制。正式版 Zen 只允许永久安装经过 Mozilla 签名的 `.xpi`，
因此不能像 Chromium 那样直接选择项目文件夹。

### 1. 安装构建工具

```bash
npm install
```

### 2. 获取 Mozilla API 凭据

1. 登录 [Mozilla Add-ons 开发者中心](https://addons.mozilla.org/developers/)。
2. 打开 [API 凭据页面](https://addons.mozilla.org/developers/addon/api/key/)。
3. 创建 JWT issuer 和 JWT secret。

凭据只用于向 Mozilla 提交非公开签名，不要写入仓库。

### 3. 提交非公开签名

```bash
npm run sign:firefox
```

脚本会在本地终端询问 JWT issuer 和 JWT secret，其中 secret 输入不会显示。也可以预先设置
`WEB_EXT_API_KEY` 和 `WEB_EXT_API_SECRET` 环境变量用于自动化签名。

命令会构建并提交 `dist/firefox`，签名完成后的 `.xpi` 会下载到 `artifacts/`。提交渠道是
`unlisted`，扩展不会公开出现在 Firefox 扩展商店。

### 4. 安装签名包

1. 在 Zen 地址栏打开 `about:addons`。
2. 点击右上角齿轮按钮。
3. 选择“从文件安装附加组件”。
4. 选择 `artifacts/` 中 Mozilla 返回的已签名 `.xpi`。
5. 确认权限后完成安装。扩展在重启 Zen 后仍会保留。

`npm run package:firefox` 生成的是未签名测试包，正式版 Zen 不会把它当作永久扩展安装。

## 临时调试

不需要 Mozilla 凭据即可临时加载：

```bash
npm run build
```

1. 在 Zen 打开 `about:debugging#/runtime/this-firefox`。
2. 点击“临时载入附加组件”。
3. 选择 `dist/firefox/manifest.json`，不是选择文件夹。

临时扩展会在 Zen 重启后消失，只适合调试。

## 日常使用

1. 在 Zen 扩展菜单中打开 Speedy Snail。
2. 内置支持的网站默认启用；其他视频网站可用“当前网站”开关单独授权。
3. 选择加速倍率；点击触发键按钮可直接录入新的全局快捷键。
4. YouTube 页面会额外显示自动画质开关。
5. 展开“累计节省”可查看或清零详细统计。

扩展会避开输入框、文本编辑区和带修饰键的快捷操作。网站停用状态按域名保存，倍率和
触发键保持全局一致。

## Chromium

```bash
npm run build
```

在 `chrome://extensions` 或 `brave://extensions` 启用开发者模式，点击“加载已解压的扩展
程序”，选择 `dist/chromium`。

## 开发

```bash
npm test             # 构建并运行核心与 Manifest 测试
npm run lint         # Firefox 官方严格校验
npm run build        # 生成 dist/chromium 和 dist/firefox
npm run package:firefox
```

所有偏好和统计均保存在浏览器的扩展存储中。扩展不发送遥测数据，也不包含第三方分析脚本。
