# 起飞许可 · 素材清单

模板路径以 `themes/aeronote/` 为根，图片与运行库路径以 `themes/aeronote/source/` 为根。首页静态场景使用本地资源，点击「模拟起飞」才请求 Three.js、GLB 和环境贴图。

## 首页主视觉与矢量示意

| 文件 | 来源与使用 |
| --- | --- |
| `images/wing-clouds.jpg` | 第二幅场景，机翼与云层的 Unsplash 授权素材。原图 ID、使用边界和授权入口见下方“航空摄影与文章图片”。不是作者实拍。 |
| `images/aeronote-mark.svg`、主题内 `layout/_partial/icons.ejs` | 本地品牌标记和界面图标，交互颜色使用主题语义色。 |
| 主题内 `layout/_partial/aircraft-collection.ejs` | 七种机型的原创侧影简图，按外形特征区分；不是照片或工程比例图。 |
| 主题内 `layout/_partial/aircraft-page.ejs`、`tower-notes.ejs` | 本地 SVG 俯视图与塔台图解，展示尺寸关系、热点和一般概念，不用于测量或运行。 |
| 主题内 `layout/_partial/route-map.ejs` | `images/coasts.svg` 由 [world-atlas 2.0.2](https://unpkg.com/world-atlas@2.0.2/land-110m.json) 的 [Natural Earth 公共领域](https://www.naturalearthdata.com/about/terms-of-use/) 陆地轮廓投影生成。机场点和弧线用于阅读推荐。 |

## 航空摄影与文章图片

| 本地文件与尺寸 | 原始图片 | 内容与使用边界 |
| --- | --- | --- |
| `images/wing-clouds.jpg`，1200 × 797 | [Unsplash photo-1436491865332-7a61a109cc05](https://images.unsplash.com/photo-1436491865332-7a61a109cc05) | 机翼与云层；用于首页、相册、阅读封面、关于和机场主题配图。 |
| `images/cloud-window.jpg`，1100 × 731 | [同一素材](https://images.unsplash.com/photo-1436491865332-7a61a109cc05) | 同一原图的另一尺寸，不代表两次独立拍摄。 |
| `images/aircraft-runway.jpg`，1000 × 667 | [Unsplash photo-1569154941061-e231b4725ef1](https://images.unsplash.com/photo-1569154941061-e231b4725ef1) | 地面飞机与机场环境，作为航空主题配图。不能据此确认机型、机场或具体航班。 |
| `images/wing-sunset.jpg`，1000 × 639 | [Unsplash photo-1474302770737-173ee21bab63](https://images.unsplash.com/photo-1474302770737-173ee21bab63) | 实际画面为日落地面上的后置双发公务机，不是飞行中的机翼照片。文件名保留以兼容旧文章映射。 |

新增本地 WebP 图像的原图 ID 记录在 [covers.yml](../source/_data/covers.yml)。原图入口为 `https://images.unsplash.com/photo-<ID>`。其中 `ramp.webp` 同时用于首页第三幅场景。机型入口使用 [overhead.webp 原图](https://images.unsplash.com/photo-1570710891163-6d3b5c47248b)。日常日志沿用本地插图 `morning-stilllife.svg`、`rainy-street.svg`。

这些是授权摄影素材，非 Sunny 实拍。使用条件参照 [Unsplash License](https://unsplash.com/license)。原摄影师姓名和原照片页署名尚未完成核实；保留图片 ID 与来源入口，不编造姓名。机场、机型、日期、拍摄位置未知时写“未核实”或“未提供”。地图面板中的照片不声称在对应机场拍摄。

图片像素有限，查看器放大不产生额外细节。没有把各张图库素材说成同一航班的连续镜头，也未添加来源不明的 DC-3 历史照片。

## 三维与视觉资产

| 文件 | 来源 / 许可 | 保留信息 |
| --- | --- | --- |
| `models/b789-realistic.glb`、`models/b789.glb` | [FR24 模型仓库](https://github.com/Flightradar24/fr24-3d-models)，GPL-2.0；项目内有 `models/FLIGHTRADAR24-GPL-2.0.txt` | 既有 787-9 转换产物约 1.32 MB，14,114 三角面、146 个 primitive。几何并非本站原创。 |
| `models/a359-realistic.glb`、`models/a359.glb` | 同一上游与许可 | 既有 A350-900 转换产物约 5.14 MB，42,554 三角面、100 个 primitive。 |
| `models/B787_nologo.glb`、`models/A350_nologo.glb` | 保留 `AMVLAB-CC-BY-4.0.txt`；本轮未重新核实上游 | 未作为当前页面素材。 |
| `images/flight-cover.png` | 旧版原创 AI 图像；1672 × 940、1,695,378 字节 | 分离为飞机透明图层 `images/approach.webp` 和补全背景 `images/runway-dusk.webp`，用于首页第一幅场景，已注明 AI 插画。 |
| `images/aircraft-fallback.svg` | 旧版本地静态示意 | 当前首页封面不使用该备用图。 |
| `js/flight-scene.js`、`js/simulator.js` | 既有程序场景与交互 | `simulator.js` 调用 `flight-scene.js` 渲染起飞过程，模型使用两个 `-realistic.glb` 文件。当前首页不会自动加载这些模型。 |
| `images/departure/airport-panorama.jpg`，6144 × 3072 | [Poly Haven / Derelict Airfield 02](https://polyhaven.com/a/derelict_airfield_02)，CC0 | 模拟场景的缩放与调色全景。 |
| `images/departure/asphalt-color.jpg`，1536 × 1536；`asphalt-normal.jpg`，1024 × 1024 | [Poly Haven / Asphalt 04](https://polyhaven.com/a/asphalt_04)，CC0 | 模拟跑道贴图。 |
| `images/departure/grass-color.jpg`，1536 × 1536 | [Poly Haven / Grass Ground](https://polyhaven.com/a/grass_ground)，CC0 | 模拟草地贴图。 |

[Poly Haven 许可](https://polyhaven.com/license)保留。模型复杂度是既有静态解析值，不是当前每帧渲染测量；模型不作为工程、维修或训练资产。

## 字体与运行库

Outfit 的四个 TTF 位于 `fonts/outfit-*.ttf`，单文件约 48 KB，使用 `font-display: swap`；许可为 SIL OFL，作者 Rodrigo Fuenzalida，见 `fonts/OFL.txt`。标题字 `fonts/display-sc.ttf` 为 [Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc) 900 字重子集，授权见 `fonts/OFL-NotoSansSC.txt`。中文正文使用系统回退。

Three.js 0.160.1 与加载器仍保留，许可证在 `js/vendor/THREE-LICENSE.txt`，由模拟器按需加载。没有新增 npm 依赖。

更换素材时同步检查图注、alt、原图链接、文章 `covers.yml` 映射与本记录；更换模型时还需检查旧场景文件，不能沿用不匹配的机型名称或署名。
