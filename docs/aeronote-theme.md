# Aeronote / 晴空航志

## 项目

独立的航空博客：关于飞机、飞行原理与云端观察。发布地址：https://sunny-0501.github.io/aeronote-blog/。该项目只包含航空文章、Aeronote 主题、主题所需的本地图片与字体，不包含其他个人博客的主题、文章或相册。

## 视觉方向

- 云白 `#F3F7F9`、航空蓝 `#17344B`、晴空蓝 `#7DAAC2`、信号橙 `#E66B45`；夜航背景 `#102331`。
- 英文使用本地 Outfit（SIL Open Font License）；中文使用系统中文无衬线字体。
- 宽屏内容宽度 1280px，阅读正文不超过 760px；左对齐，文章阅读优先。

```text
[标志]      [首页 / 航空日志 / 机型档案 / 关于]   [搜索 / 昼夜 / 动效]
[介绍与阅读入口]                     [三维飞机 + 云层]
[精选航文 / 分类筛选]
[机型档案 / 俯视轮廓]
[舷窗风景 / 云端手记]
[关于 / RSS / 页脚]
```

## 航空场景

程序化 787 与 A350 使用本地 Three.js 0.160.1。交互包括昼夜灯光、有限指针滚转、拖动观察、飞掠和页面航迹。遵循系统减少动态效果偏好；动效可暂停；切换机型或主题不会把代码或素材加载到其他站点。场景失效时展示静态飞机插画。

照片来源和授权见 [`image-sources.md`](image-sources.md)。飞机与机型轮廓为视觉示意，不用于工程或飞行操作。飞机长度与翼展参考 Boeing 官方 787 产品资料及 Airbus A350-900 产品资料。

## 本地运行

```sh
npm ci
npm run server
npm run build
```

## Pages 部署

该仓库通过 `.github/workflows/deploy.yml` 独立部署至 GitHub Pages，Hexo `root` 配置为 `/aeronote-blog/`。仓库：`sunny-0501/aeronote-blog`；网址：https://sunny-0501.github.io/aeronote-blog/。

## 参考设计与验收

[xiaoku2300.github.io](https://xiaoku2300.github.io/) 用于三维视觉和动效质量参考；本主题与飞机模型为独立设计。
- GitHub Pages 项目子路径下的导航归属与 RSS 地址已适配；本地构建产物写在 `public/`，部署时 Pages 自动通过 `/aeronote-blog/` 服务。
- 独立构建生成 24 个 HTML 页面，544 处内部资源与链接引用全部解析，搜索索引仅包含 4 篇航空文章；归档无原博客内容。
- 桌面、平板、手机、昼夜模式、三维模型切换、搜索、分类、航迹、飞掠、键盘操作、无 WebGL 降级及 320px 窄屏均通过 Chromium / Playwright 检查。
- `sunny-0501/aeronote-blog` 为单独 public 仓库；Pages 构建通过 `npm ci` + `npm run build`。发布子路径 `/aeronote-blog/` 与原主页的 `/` 相互独立。
