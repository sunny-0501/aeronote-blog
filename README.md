# 起飞许可 · CLEARED FOR TAKEOFF

基于现有 Hexo 的中文航空个人博客。使用统一导航切换独立栏目，各页面按文章、机型、地图、笔记或相册内容分别组织布局，保留全部 12 篇文章、原有发布日期和固定链接。[访问起飞许可](https://sunny-0501.github.io/aeronote-blog/)。推送到 `main` 后由 GitHub Actions 构建并部署到 GitHub Pages。

## 本地运行

已有依赖时直接运行：

```sh
npm run server -- --port 4010
```

访问 `http://localhost:4010/aeronote-blog/`。Windows PowerShell 可用 `npm.cmd`。新机器缺少依赖时先执行 `npm ci`；本次没有增加依赖。

```sh
npm run build
```

构建产物在 `public/`。保留 `_config.yml` 的站点地址、`root: /aeronote-blog/` 和 `permalink: :year/:month/:day/:title/`。

## 页面与交互

- 首页有暮色跑道、云海之上、机坪蓝调三幅场景。用左右按钮、焦点范围内的方向键或手机横划切换。下方是近期 3 篇航空文章和专题入口。
- 点击「模拟起飞」后加载 Three.js 模型。可选 787-9 或 A350-900，拖动或聚焦画布后用方向键调整视角，Home 复位，点击「开始滑跑」观看起飞，Esc 关闭。需要 WebGL，关闭动效或系统开启减少动态效果时隐藏该入口。
- `/journal/`：完整的 12 篇文章、主题筛选、列表／网格切换和偏好保存。
- `/aircraft/`：七种机型的侧影、年份、参数、资料与关联文章，787-9 / A350-900 俯视档案与部件说明。
- `/routes/`：五个机场的示意地图、相关文章与配图；不代表作者足迹。
- `/notes/`：五条可展开的塔台笔记，含简图与公开资料入口。
- `/gallery/`：横向相册和图片查看器；`/about/` 保留作者档案，`/archives/` 保留年度文章归档。
- 本地全文搜索、桌面和手机目录、阅读进度、返回列表状态恢复、日夜主题、动效开关与减少动态效果支持。

默认夜航；已保存的日间主题继续生效。全站提供首页、日志、机型、地图、笔记、相册、作者和归档八个导航入口并标记当前栏目。窄屏使用可展开的两列导航菜单，菜单、搜索和阅读设置均支持键盘 Escape 关闭；跨页使用浏览器原生链接，并可在支持的浏览器中按动效偏好启用 View Transitions，不延迟点击。无脚本时保留导航链接、全部文章、原生机型展开与全部机场详情。

## 修改入口

| 内容 | 位置（相对于项目根） |
| --- | --- |
| 首页介绍、近期文章与专题入口 | `themes/aeronote/layout/index.ejs`、`themes/aeronote/layout/_partial/flight-home.ejs` |
| 独立栏目入口 | `source/journal/`、`source/aircraft/`、`source/routes/`、`source/notes/`、`source/gallery/` |
| 栏目布局、日志、机型、地图、笔记与相册 | `themes/aeronote/layout/flight-section.ejs`、`themes/aeronote/layout/_partial/` |
| 全站导航、分栏目排版与响应式细节 | `themes/aeronote/layout/_partial/header.ejs`、`themes/aeronote/source/css/terminal.css`、`horizon.css`、`departures.css` |
| 日志筛选、视图偏好与机型档案联动 | `themes/aeronote/source/js/page-layout.js` |
| 全站主题、动效、搜索、窄屏菜单、阅读设置与机型／机场／相册交互 | `themes/aeronote/source/js/aeronote.js` |
| 视口进入反馈与动效清理 | `themes/aeronote/source/js/airflow.js` |
| 阅读目录、查看器与列表恢复 | `themes/aeronote/source/js/reading-tools.js` |
| 文章、个人介绍 | `source/_posts/`、`source/about/index.md`、`themes/aeronote/layout/page.ejs` |
| 航空配图与来源 | `source/_data/covers.yml`、`themes/aeronote/source/images/` |
| 三维起飞场景 | `themes/aeronote/layout/_partial/simulator.ejs`、`themes/aeronote/source/js/simulator.js`、`flight-scene.js` |

当前模板通过 `layout.ejs` 加载各页所需样式和脚本。

## 资料与验收

- [设计与维护说明](docs/aeronote-theme.md)
- [素材与授权记录](docs/image-sources.md)
- [内容与机型来源](docs/content-sources.md)
- [GitHub Pages 发布流程](.github/workflows/deploy.yml)

此前的 `docs/skyward-validation.md`、`takeoff-validation.md`、`ui-polish-validation.md` 和 `notebook-layout-validation.md` 对应历史版本，其数字与截图不能代表现行布局。新版的本地检查记录和截图位于已忽略的 `output/playwright/cabin/`。

首页暮色跑道由项目原有 AI 封面分层制作。其余摄影配图来自 Unsplash，非作者实拍。9 篇航空文章仍为待专业审校样稿，3 篇日常记录继续保留。RSS 已可使用，没有接入邮件订阅。
