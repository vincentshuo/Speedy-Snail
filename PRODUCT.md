# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Speedy Snail 面向所有想快进网页视频的观众，覆盖各种观看场景和视频类型。课程、访谈和录屏是使用示例。

## Product Purpose

让观众用一个键控制网页视频的短跳和临时加速。观众可以更快扫过片段，松手后继续以原来的倍率观看。

## Positioning

同一个可配置的触发键兼顾短跳和临时加速。短按前进 5 秒，按住达到 250 毫秒后以设定倍率播放，松开恢复按键前的倍率。

## Operating Context

- Speedy Snail 是 Chromium、Firefox 和 Zen 的浏览器扩展。用户在网页的视频播放器里使用快捷键，在浏览器工具栏的扩展弹窗里管理设置。
- 扩展默认在 YouTube、百度网盘、MasterClass 和小红书启用。小红书支持打开后的视频笔记和「RED」视频播放器。用户可在弹窗里停用当前内置站点，也可逐个授权其他使用 HTML5 视频的站点。
- 工具栏弹窗显示当前站点及其启用状态，提供倍率选择、触发键设置和用量统计。临时加速期间，视频上会显示当前加速倍率。
- 仓库提供 Chromium 和 Firefox 两套构建。Zen 使用 Firefox 构建，永久安装需要经过 Mozilla 签名的扩展包。

## Capabilities and Constraints

- 加速倍率可选 1.5×、2×、3×，默认为 3×。触发键默认为右方向键，可自定义或恢复默认。
- 快捷键避开输入框、文本编辑区和带修饰键的组合键。
- YouTube 的自动画质选项默认开启，可在 YouTube 标签页对应的扩展弹窗中关闭。扩展按当前显示屏为每段视频尝试选择一次合适的画质。
- 播放设置使用浏览器同步存储。站点授权记录和可清零的临时加速统计保留在本地。累计节省时间按实际播放进度和倍率计算。

## Brand Commitments

现有产品名为 Speedy Snail。弹窗采用简体中文，副标题为「临时加速器」，沿用项目的蜗牛图标。[图标源文件](assets/icons/icon-source.png)

## Evidence on Hand

- 使用场景、按键行为和各浏览器的安装方式见 [README](README.md)。
- 内置站点与可选站点权限见[扩展清单](manifest.json)。
- 仓库提供视频测试页和弹窗模拟脚本。弹窗模拟脚本里的统计是测试数据。[视频测试页](test/fixtures/video.html) · [弹窗模拟脚本](test/fixtures/mock-popup.js)

## Product Principles

- 保持短按、长按和松手的行为可预测，让观众在观看时形成稳定的按键习惯。
- 把加速作为临时操作，结束时恢复观众原有的播放倍率。
- 让当前站点的启用状态清晰可见，并由用户决定扩展何时可以在其他站点运行。
- 让常用操作留在键盘上，把设置和统计放在工具栏弹窗里。
