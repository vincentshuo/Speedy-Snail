<div align="center">

<img src="assets/icons/icon-128.png" alt="从《极速蜗牛》官方剧照提取的 Turbo 透明背景图标" width="96" height="96">

# Speedy Snail

**把视频快进变成一个自然的按键动作。**

[![License: MIT](https://img.shields.io/badge/License-MIT-9d7a45.svg)](./LICENSE)

</div>

Speedy Snail 是一个 Chromium、Firefox 和 Zen 浏览器扩展，用一个可配置的按键处理网页视频：轻按跳过 5 秒；按住 250 毫秒后以设定倍率播放；松开后立即回到原来的速度。

它适合需要快速扫过课程、访谈和录屏的人。扩展默认支持 YouTube、百度网盘视频预览、MasterClass 和小红书。小红书支持打开后的视频笔记和「RED」视频播放器。在其他 HTML5 视频网站上，为当前网站打开开关即可使用。

## 你会得到什么

- **单一、可预测的控制方式**：短按、长按和松开分别对应跳过、加速和恢复，不改写你平时的播放器习惯。
- **可控的站点权限**：内置站点开箱即用；其他站点由你逐个授权，扩展不会常驻访问所有网页。
- **跟得上观看节奏的细节**：支持 `1.5x`、`2x`、`3x` 和自定义触发键，保留累计节省时间；YouTube 可按当前显示屏为每段视频静默选择一次合适的最高画质。

## 快速开始

```bash
npm install
npm run build
```

构建完成后，根据浏览器加载对应目录：

| 浏览器 | 操作 |
| --- | --- |
| Chrome / Chromium / Brave | 打开 `chrome://extensions` 或 `brave://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，然后选择 `dist/chromium`。 |
| Firefox / Zen（临时调试） | 打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”，然后选择 `dist/firefox/manifest.json`。 |

打开扩展后，选择加速倍率和触发键即可使用。对于非内置视频站点，在弹窗中开启“当前网站”开关；设置会通过浏览器同步存储，使用统计保留在本地扩展存储中。

## 使用方式

| 动作 | 结果 |
| --- | --- |
| 短按触发键 | 前进 5 秒 |
| 按住触发键超过 250ms | 以选定倍率临时播放 |
| 松开触发键 | 恢复视频原有倍率 |

Speedy Snail 会避开输入框、文本编辑区和带修饰键的快捷键，减少对网页原有操作的干扰。

## Zen 的永久安装

Zen 采用 Firefox 扩展机制。正式版要求经过 Mozilla 签名的 `.xpi` 才能在重启后保留；未签名构建只能用于临时调试。

1. 在 [Mozilla Add-ons 开发者中心](https://addons.mozilla.org/developers/) 创建 JWT issuer 和 JWT secret。
2. 在本地终端执行：

   ```bash
   npm run sign:firefox
   ```

3. 从 `artifacts/` 选择 Mozilla 返回的已签名 `.xpi`，然后在 `about:addons` 的齿轮菜单中选择“从文件安装附加组件”。

脚本会交互式读取凭据；也支持通过 `WEB_EXT_API_KEY` 和 `WEB_EXT_API_SECRET` 环境变量用于自动化。签名以 `unlisted` 渠道提交，不会发布到 Firefox 扩展商店。

## 开发

```bash
npm test             # 构建并运行测试
npm run lint         # 用 Firefox 官方规则校验构建产物
npm run build        # 生成 dist/chromium 和 dist/firefox
npm run package:firefox
```

## 许可证

项目采用 [MIT 许可证](./LICENSE)。

插件图标从梦工厂电影《极速蜗牛》（Turbo）的官方剧照中提取角色，使用透明背景。图像权利归原权利方所有。[官方剧照原图](https://www.dreamworks.com/storage/movies/turbo/gallery/turbo-gallery-2.jpg)
