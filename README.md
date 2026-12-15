# MAYX//LINUX · 桌面架构观测站

> 把一台跑在浏览器里的 Linux，摆上深夜书房的书桌。

这是对 [Mabbs/linux](https://github.com/Mabbs/linux)（Mayx's Blog Terminal，`main @ 37325d9`）的全面架构分析 + three.js 交互式可视化。它不是又一个文档站：**十件桌面物品，各自对应项目里一组真实的文件与运行机制**。拖动视角环顾书桌，点击显示器、机箱、路由器、手账、硬盘、对讲机、传送门、状态屏、台灯或咖啡杯，右侧面板会一层层拆给你看。

![总览](screenshots/01-overview-1440x900.png)

**在线站点**：[mabbs.github.io/linux-atlas](https://mabbs.github.io/linux-atlas/) · **真实启动（上游原版线上终端）**：[mabbs.github.io/linux](https://mabbs.github.io/linux/) · **源码**：[github.com/Mabbs/linux-atlas](https://github.com/Mabbs/linux-atlas)

## 立即打开

在线站点（GitHub Pages）：**<https://mabbs.github.io/linux-atlas/>**。`main` 分支每次 push 都会由 GitHub Actions 自动构建并发布，工作流见 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)。

本地运行：

```bash
cd mabbs-linux-atlas
npm install            # 首次（Node 22+）
npm run build          # 生成 dist/（不入库，由 CI 每次构建）
npm start              # 零依赖本地预览 → http://127.0.0.1:4173
```

开发时：

```bash
npm run dev            # Vite dev → http://127.0.0.1:5173
npm run build          # 重新生成 dist/
npm run preview        # 用 Vite preview 查看构建产物（4173）
PORT=8080 npm start    # 改端口；HOST=0.0.0.0 可供局域网访问
```

> 部署说明：`vite.config.js` 使用相对 `base: './'`，构建产物可直接部署到 `https://mabbs.github.io/linux-atlas/` 这样的项目子路径；全站为静态文件 + hash 路由，不需要服务端改写。`server.mjs` 仅用于本地预览，GitHub Pages 直接托管 `dist/`。

> 浏览器建议：近两年的 Chrome / Edge / Safari 桌面版（支持 WebGL2）；移动端推荐 ≥390 px 宽度视口。首次进入会有数秒的 loader（three.js 着色器编译与场景首帧；本机无头 Chrome 实测约 3–10 秒，冷启/负载不同会有波动），3.2 秒后有兜底隐藏。
>
> **画质与性能**：默认 `auto` 模式会识别弱 GPU（本机 Intel 核显）从 0.62× 内部渲染分辨率起步，并在启动 3 秒后按实测帧率自动降到最低 0.5×（UI 与文字始终原生分辨率），同时关闭毛玻璃等最贵的合成效果（全屏颗粒层已移除）；帧率回升也会慢慢恢复。想锁定全画质可打开 `http://127.0.0.1:4173/?quality=high`（截图与 QA 即此模式）。本机 1440×900 无头 Chrome + Metal 实测（随机器负载波动较大）：全画质约 10–11 fps；auto 稳定后总览约 40 fps、旋转后约 28 fps。独立显卡 / Apple Silicon 预期更快，但本环境未测。
> 想直接跑源码也可用任意静态服务器托管 `dist/`；构建时已把字体、样式、脚本全部本地化，页面不依赖运行时 CDN。

## 三个主要入口

| 入口 | 位置 | 说明 |
|---|---|---|
| **桌面总览** | `/` | 左侧是导语与规模数字，右侧是完整 3D 书桌；底部胶囊 dock 可直达十个机关；带编号的 3D 锚点跟随物件投影 |
| **真实启动 · 原版线上终端** | 顶栏「真实启动 ↗」/ 图谱页脚 → **[mabbs.github.io/linux/](https://mabbs.github.io/linux/)** | 新标签打开上游的线上原版终端：真的 WASM Linux 7.1.5、真的 initramfs/BusyBox、可真实输入命令。**它是独立部署的上游站点；本仓库与本站 GitHub Pages 不打包、不上传、不代理 `live` 副本**（没有 `public/live/`，构建产物 `dist/` 里也不包含任何原版运行时） |
| **架构图谱** | 顶栏「架构图谱」 | 六章长篇图解：运行栈、网络与出网、十件机关、initramfs 逐文件清单、工程演进与风险；可从卡片直接跳回桌面打开对应机关 |

## 交互速查

- **拖拽**画面：环绕书桌（受角度/俯仰限制）；**滚轮**：靠近细看；`自己逛逛` 会轻微推镜并给提示。
- **自由视角**：一旦拖拽/滚轮离开导览构图，左侧标题与文案会自动淡出，只留完整场景与左上「自由视角」提示（不会再出现文字压着光束、光束糊在物件上的情况）；点击底部「全景」——或把镜头拖回原位——hero 会淡入回来。`自己逛逛` 的小幅推镜不会隐藏文案。
- **点击物件**或 3D 编号圆点：镜头飞向该物件，右侧滑出详情面板，并自动隐藏标注避免遮挡特写。
- **底部 dock**：全景 / 01 终端 / 02 内核 / 03 网关 / 04 博客 / 05 挂载 / 06 直连 / 07 隧道 / 08 状态 / 09 隔离 / 10 熵源；移动端可横向滑动。
- **面板内**：标题、一段导语、四个关键指标、一个可操作的交互演示、拆解细节、对应真实文件；滚动阅读，底部「上一站 / 下一站 →」可完成十站导览，最后一站变成「完成导览 ✓」回到总览。
- **键盘**：`Esc` 关闭图谱或面板回总览；面板打开时 `←` / `→` 切换机关（在输入框内打字时不劫持方向键）。
- **深链**：`/#terminal`、`/#kernel`、`/#gateway`、`/#blog`、`/#hostfs`、`/#p2p`、`/#vless`、`/#status`、`/#isolation`、`/#entropy` 直接打开对应机关；浏览器前进/后退可用。
- **图谱**：顶部章节按钮平滑滚动并随滚动高亮；`返回桌面`、右上 `×` 或 `Esc` 关闭；机关卡片的「回到桌面拆解 →」会关闭图谱并打开面板。
- **右下/左下工具**：`数据流` 开关粒子流；`标注` 开关 3D 锚点；提示「拖拽旋转 · 滚轮缩放 · 点击物件」（移动端隐藏）。
- 顶栏时钟为本地实时时间；`SYSTEM ONLINE` 是氛围装饰，不表示探测了任何服务。

### 面板里能玩什么（均为本地演示）

| 机关 | 演示 | 边界 |
|---|---|---|
| 01 终端之窗 | 输入 `blog` / `list [N]` / `show N` / `open N` / `comment N` / `about` / `ls /bin` / `clear`，或点快捷按钮 | 本地静态模拟 shell；帮助结构、命令名、文章标题/行号样式来自真实脚本与 2026-12-15 的 `search.json` 快照；**不连接真实 VM** |
| 03 互联网网关 | 逐步播放一次请求的旅程；切换 VLESS 时面板显示路径改为 GUEST → LwipNat → VLESS PROXY | 播放计时与路由图为示意；不发起真实 WSS |
| 05 本地挂载盘 | 「模拟解绑 umount_host / 模拟挂载 mount_host」切换 3D LED、fs 粒子流与状态 | 不调用 File System Access API，不读写你的文件夹 |
| 07 秘密隧道 | 「接通 VLESS · WSS」开关：紫色漩涡变亮、粒子流切换到隧道路径、状态文案变化 | 纯视觉演示；不调用 `switchToVless`、不建立连接、不改任何宿主网络设置 |
| 10 熵源咖啡 | 从 `crypto.getRandomValues` 实时收集字节，显示收集进度/行数；点击再收集 | 这些随机字节只是演示可视化，**不会喂给任何真实内核 CRNG** |
| 其他 | 终端、机箱接线板、博客手账 markdown 摘录、P2P token 流程、状态 HUD、COOP/COEP 清单 | 数据与机制说明来自研究；HUD 的 uptime/流量曲线等为氛围示意值 |

> 想要"真的"？点顶栏「真实启动 ↗」跳到上游线上终端 [mabbs.github.io/linux/](https://mabbs.github.io/linux/)：那是独立部署、未改运行时的原版终端；需要加载约 6 MB 运行时（含 4.3 MB vmlinux.wasm），首次启动通常数秒。

## 十件物品与源码映射（速览）

| # | 物件 | 机关 | 真实文件 / 机制 |
|---:|---|---|---|
| 01 | CRT 显示器 | 终端之窗 | `index.html`、xterm 5.5.0、virtio-console、`/dev/hvc0` |
| 02 | 玻璃机箱 | 内核机箱 | `vmlinux.wasm` Linux 7.1.5、`@tombl/linux`、BusyBox 1.23 MB、virtio,wasm ×6 |
| 03 | 复古路由器 | 互联网网关 | `fetch-network.js`、lwIP `tcpip.wasm`、llhttp `http_parser.wasm`、forge TLS、tapA/tapB |
| 04 | 摊开手账 | 博客手账 | `/bin/{blog,list,show,open,comment,about}`、`mdhl` AWK 261 行 |
| 05 | 玉色移动 SSD | 本地挂载盘 | `hostfs.js`、virtio-fs、`mount_host`/`umount_host`、File System Access API |
| 06 | 两只对讲机 | 局域对讲机 | `webrtc-p2p.js`、`/bin/connector`、无 STUN/TURN 的 DataChannel 二层桥 |
| 07 | 紫色漩涡传送门 | 秘密隧道 | `vless-gateway.js`（LwipNat）、`tcpip-wire.js`、WSS、DNAT 20000–60000 |
| 08 | 竖立状态屏 | 状态仪表 | `/var/www/html/index.html`、`cgi-bin/status.cgi`、`sw.js`、`gw._http.fetch` |
| 09 | 黄铜台灯 | 隔离电源 | `coi-serviceworker.min.js`、COOP/COEP/CORP、`crossOriginIsolated` |
| 10 | 咖啡杯 | 熵源咖啡 | virtio-entropy、`crng init done`、启动随机性 |

完整的逐文件分析、initramfs 25 文件清单、数据流、风险清单与验证记录见 **[docs/architecture-report.md](docs/architecture-report.md)**；逐行证据见 [`research/`](research/)。

## 项目结构

```
mabbs-linux-atlas/
├── index.html                 页面骨架：loader / 氛围层 / 顶栏 / hero / pins / 面板 / dock / atlas
├── .github/workflows/deploy.yml  GitHub Actions：npm ci → npm run build → 发布 dist/ 到 GitHub Pages
├── server.mjs                 零依赖本地预览静态服务器（MIME、SPA fallback）
├── vite.config.js             Vite 配置：相对 base './'（适配 Pages 子路径）、显式 optimizeDeps
├── src/
│   ├── main.js                启动、字体就绪、镜头与面板状态、hash 路由、拾取、移动端抽屉、图谱
│   ├── style.css              全部 UI 样式（HUD / hero / dock / pins / panel / widgets / atlas / 响应式）
│   ├── data/stations.js       十站文案、指标、文件、镜头位姿与强调色（单一数据源）
│   ├── data/initramfs-files.js 25 个常规文件的名字、字节、权限、哈希前缀、角色
│   ├── data-demo.js           演示终端用的真实帮助文本 / 文章快照 / humans.txt 摘录（2026-12-15）
│   ├── ui/atlas.js            六章架构图谱的 HTML 生成器与章节数据
│   ├── ui/widgets.js          十种面板内交互演示（纯 DOM/JS，无外部依赖）
│   └── three/
│       ├── stage.js           WebGLRenderer、OrbitControls、EffectComposer+Bloom、镜头飞行/平移/拾取
│       ├── world.js           组装桌面、锚点世界坐标、环境状态（vlessMode/hostfsMounted/flowsVisible）
│       ├── screen.js          显示器动态 CanvasTexture（blog / list 1 / show 5 三幕）
│       ├── paint.js           程序化胡桃木纹、蓝图鼠标垫、纸张纹理等
│       ├── utils.js           圆角盒、canvas 纹理、发光 Sprite、光池等
│       └── objects/           room, monitor, tower, notebook, lamp, mug, gateway, hostfs,
│                              walkies, portal, statuspod, flows
├── research/                  三份研究底稿 + JSON（~3,460 行 / 434 KB）：initramfs、runtime、network-host
├── docs/architecture-report.md 综合中文分析报告
└── screenshots/               最终成品截图（桌面/机关 18 张、斜视角检查 2 张、自由视角 1 张、上线实拍 1 张、移动 4 张、上游线上终端 1 张 = 27 张）+ qa-report.json
```

### 数据从哪里来

- **仓库文件与字节数**：克隆 `Mabbs/linux` 后 `git ls-files` + `stat`；所有 53 个 tracked 文件与 6,622,918 B 合计可复核。
- **initramfs**：独立脚本解 gzip → 解析 newc CPIO，记录 36 条真实条目、权限、inode、SHA-256、gzip mtime 等；另在 Node 22 与真实浏览器中启动原件验证。
- **运行时**：下载 npm `@tombl/linux` 0.0.0-5220715e；解析 `vmlinux.wasm` 段、imports/exports、函数计数；阅读 `dist/` 驱动与 `binfmt_wasm` 相关代码；与 `research/runtime.md` 交叉核对。
- **网络与宿主**：逐行阅读 `fetch-network.js`、`hostfs.js`、`vless-gateway.js`、`webrtc-p2p.js`、`sw.js`、`coi-serviceworker.min.js`；结合 `git log -p` 复盘 65 个提交的演进。
- **快照**：文章列表、`humans.txt` 等为 2026-12-15 的线上/仓库快照；文章总数（184 篇）会随时间变化，站点不宣称实时。
- **原版运行时**：分析时在工作区临时克隆了 `Mabbs/linux` 并解包 initramfs；该克隆与原版运行时**不随本站仓库上传**，`public/live` 已删除。研究与站点中不保留任何明文凭据。

### 视觉与技术备注

- three.js r180；`RoomEnvironment` 未使用，光照全部手调（半球光 + 冷补光 + 背轮廓 + 台灯 SpotLight + 机箱/传送门/状态屏点光）。
- **台灯光束与桌面高光（第一轮）**：台灯光柱由硬边加法圆柱改为自定义 `ShaderMaterial`——按视空间法线与视线夹角把轮廓柔化到 0，并在桌面平面收尾；聚光 19→13.5、反弹光降至 .55、桌面清漆 .34→.12 / 粗糙度 .44→.56，消除近景烧白高光；自由视角时 hero 淡出（见交互速查）。
- **组件上的"噪点光"根因修复（第二轮反馈）**：真正让每个组件像蒙了一层带噪点光晕、并在旋转时出现交界线的，是两样东西——① 全屏 `.atm-grain` 动画胶片颗粒（SVG fractalNoise + `mix-blend-mode: overlay`，叠在所有受光/发光表面上，屏幕与 vmlinux 芯片等亮处最明显）；② 组件上一批 `addGlow()` 生成的**面向相机的加法 Sprite 光晕**（billboard）：屏幕的大光晕、vmlinux 芯片的 0.95 光晕、散热鼓、传送门、状态屏光环等。相机一动，billboard 平面便与模型平面相交，深度测试切出一条硬边"交界线"，大面积柔光还会把文字糊掉。
- **修复方式**：① 移除胶片颗粒层（`index.html` 删 `.atm-grain`，`src/style.css` 删规则/关键帧与 lowfx 例外）；② 在 `src/three/utils.js` 新增 `glowPlane(color, w, h, opacity, stops)`——朝向固定、与表面共面的加法渐变四边形，永远不会转向切过模型。已替换：显示器 3.6 屏后光晕→4.3×3.5 固定平面 + 摄像头/状态灯小光斑平面；vmlinux 芯片 0.95 光晕→贴芯片平面的暖色背光 `chipAura`（在标签之后，不再漂在字上或切过 IHS）；侧板散热鼓光晕→与拉丝面板共面；四路模块 LED 与电源灯→固定小平面；传送门前后双光晕→与漩涡面平行的固定平面；状态屏光环与两颗 LED→固定平面。仍保留的自由粒子/咖啡蒸汽/传送门微光，以及灯具、天线尖与极小指示点的加法亮点，不贴在大面积模型上。结果是旋转到任何角度，屏幕都不再出现对角亮带/硬边，vmlinux 标签与屏幕正文更清晰；灯、屏幕、传送门、散热鼓的氛围光仍在。
- **机箱侧面装甲**：左右新增拉丝服务面板（`WASM Rig 01` 字样、黄铜环、机加工轮毂、散热鼓、四角螺丝、virtio 设备标签），旋转到侧面/后侧时不再是整块黑板；右侧面板在默认总览里也能看到，作为机箱的"第二张脸"。
- **挂载盘线缆**：挂载盘左移并加模压 USB-C 接头；薄荷色线缆从压线套出发，绕行后接入机箱下前板新增的实体插座（黄铜环 + 薄荷 LED），插头壳体/青绿指示灯/管身一路收进机箱内部；机箱同时预留紫色 VLESS 插座，两条线都有真实插头与插孔，不再是悬空线头。机箱下前板铭牌与电源键为两个插头让出了位置。
- **其他观感**：路由器天线端光晕、状态屏 LED 光晕收小；咖啡蒸汽由 26 个大团加法雾片改为 20 个更小、更淡的细缕，旋转到低角度不再出现灰色"鬼影"雾柱。
- 后期：`RenderPass → UnrealBloomPass (strength .46, radius .62, threshold .8) → OutputPass`，ACES exposure 1.04；阴影首帧烘焙后不再更新（`shadowMap.autoUpdate=false`）。
- 基础 DPR 上限 1.5；自适应内部渲染倍率 0.5–1（`?quality=high` 锁定 1），`body.is-lowfx` 下关闭部分 backdrop-filter；移动端相机为场景另设拉远位姿，面板以底部抽屉 + 视图偏移（view offset）给物件留出顶部舞台。
- 钉在 3D 物件上的编号锚点用 `translate3d` 合成层而不是每帧改 `left/top`；相机静止时缓存坐标、不重复写 DOM；脉冲环只在 hover/active 时播放，减少 WebGL 上方的合成开销。
- 字体全部由 `@fontsource` 打进 bundle：Space Grotesk Variable、JetBrains Mono Variable、Instrument Serif；无运行时外部字体请求。
- 没有分析/遥测脚本、没有运行时 CDN；除顶栏「真实启动」/ GitHub 等外链外，页面不访问公网。
- 入口 `index.html` 首屏 loader 由首帧或 3.2 s 兜底收起（`body.is-ready`）。

## 验证摘要

| 项目 | 结果 |
|---|---|
| `npm run build` | 成功；JS 792 kB（gzip 223.5 kB）、CSS 77.4 kB（gzip 18.1 kB，移除颗粒层后更小）、字体资源约 213 kB；`dist/` 仅约 1.1 MB，只含本站构建产物（不含任何原版运行时 / live） |
| **GitHub Pages 部署** | `main` push 触发 Actions：`npm ci` → `npm run build` → 产物校验 → `upload-pages-artifact` → `deploy-pages`。首次上线 run [#49517754613](https://github.com/Mabbs/linux-atlas/actions/runs/49517754613)、验证记录 run [#49518440417](https://github.com/Mabbs/linux-atlas/actions/runs/49518440417)、第二轮修整 run [#49527244661](https://github.com/Mabbs/linux-atlas/actions/runs/49527244661)、**第三轮（组件噪点光晕/交界线根因）run [#49533545281](https://github.com/Mabbs/linux-atlas/actions/runs/49533545281)** 的 Build 与 Deploy 均 success；当前 <https://mabbs.github.io/linux-atlas/> 返回 200，最新资源为 `index-Cw0ovrvw.js` / `index-Zqh2FNVH.css` |
| **上线后全量回归** | 对 `https://mabbs.github.io/linux-atlas/` 重新跑完整 QA：桌面十站、试驾终端、hostfs/VLESS 开关、图谱→P2P 跳转、`Esc` 回总览全部通过；移动端 390×844 正常；**0 console/page error**。线上另验证：DOM 中 `.atm-grain` 为 0、新资源已加载；自由视角拖拽后 `exploring=true / heroOpacity=0 / hintOpacity=1`，点「全景」后恢复 `false / 1 / 0`；`terminal` 斜视角线上实拍屏幕无对角亮带（与 `26-terminal-oblique.png` 一致）；上游真实终端 `ready / crossOriginIsolated=true / 0 errors`。访问 `/linux-atlas/live/`、`vmlinux.wasm`、`initramfs.cpio`、`vendor/linux/vmlinux.wasm` 均为 **404**（上游运行时未上传）；`screenshots/qa-report.json` 即最新上线回归记录（`tested_at=2026-12-15T11:52:40+00:00`） |
| 桌面 1440×900（Chrome + Metal，`?quality=high`） | 总览 + 十站面板 + 图谱六节截图全部完成；**0 console error / 0 pageerror**；面板滚动正常；终端演示 `list 1` / `show 5` / `ls /bin` 输出正确；hostfs 切换、VLESS 切换、熵滴计数、图谱→机关跳转、`Esc` 回总览均通过 |
| 性能自适应（同一 1440×900 无头环境） | 默认 auto：识别 Intel KBL 核显 → 0.62× 起步 → 稳定 0.5× / `is-lowfx=true`；移除颗粒层与多数 billboard 光晕后本次实测：auto 总览约 40 fps、旋转后约 28 fps；全画质约 10–11 fps（机器负载会波动）；无报错 |
| 本轮视觉修复回归（第二轮反馈，本地生产构建） | 颗粒层已不在 DOM；`glowPlane` 替换各组件光晕；对 `terminal` 左前斜视、`kernel` 右前斜视（拖拽后截图 `26-terminal-oblique.png`、`27-kernel-oblique.png`）检查：屏幕无对角亮带/硬边，vmlinux 芯片与标签无光晕切线与噪点，标签清晰；自由视角 `is-exploring`、hero/hint、回全景、`自己逛逛` 均通过；十站面板、终端演示、VLESS/hostfs 开关、图谱跳转、移动端 390×844 全部再次通过，0 报错 |
| 深链 `/#vless`（生产构建） | 自动打开 07 秘密隧道；`transform:none`、`right=1416`、hash 保持；关闭后清空 hash |
| 移动端 390×844 DPR2（触摸） | 总览、机关面板、图谱无横向溢出；隐藏 dock 不再拦截抽屉按钮；「下一站」02→03→04 正确；关闭回总览；0 错误 |
| 真实启动外链 | 顶栏与图谱页脚均指向 `https://mabbs.github.io/linux/`（`target=_blank`）；2026-12-15 用 headless Chrome 实测该线上地址返回 200、`crossOriginIsolated=true`、`#status-text=ready`，并显示真实内核启动日志、彩色 `blog` 帮助与 `root@Mayx-Blog` 提示符，无 console/page error；截图 `screenshots/23-live-online.png`。上线回归中再次打开上游线上终端：ready、isolated、0 errors |
| 产物 | `screenshots/qa-report.json` 为对线上 Pages 的最终回归记录（`base = https://mabbs.github.io/linux-atlas/`，含 `upstream_live` 实测）；上线实拍见 `screenshots/24-pages-deployed.png`。`dist/` 由 CI 每次构建，不入库 |

完整数据见 [`docs/architecture-report.md`](docs/architecture-report.md) §9 与 [`screenshots/qa-report.json`](screenshots/qa-report.json)。`qa-report.json` 记录的是**已上线站点**的回归结果；最新工作流运行记录见 [Actions #49533545281](https://github.com/Mabbs/linux-atlas/actions/runs/49533545281)。

## 截图索引

| 桌面 | 机关 | 图谱 / 其他 |
|---|---|---|
| `01-overview-1440x900.png` | `02-terminal.png` | `13-atlas-overview.png` |
| | `03-kernel.png` | `14-atlas-runtime.png` |
| | `04-gateway.png` | `15-atlas-network.png` |
| | `05-blog.png` | `16-atlas-stations.png` |
| | `06-hostfs.png` | `17-atlas-initramfs.png` |
| | `07-p2p.png` | `18-atlas-engineering.png` |
| | `08-vless-standby.png` / `12-vless-active.png` | `19-mobile-overview.png` |
| | `09-status.png` | `20-mobile-kernel.png` |
| | `10-isolation.png` | `21-mobile-gateway.png` |
| | `11-entropy.png` | `22-mobile-atlas.png` · `23-live-online.png` · `24-pages-deployed.png` · `25-free-orbit.png` · `26-terminal-oblique.png` · `27-kernel-oblique.png` |

## 边界与诚实声明

- 这是一个**独立的第三方分析与可视化作品**，不是 Mabbs/linux 的官方页面，也没有修改原仓库；分析时的原仓库克隆保持干净，且**不在本仓库/Pages 产物中**。
- 3D 场景中的物件、光线、粒子、HUD、镜头运动是为叙事服务的艺术化呈现；物件相对位置不是硬件拓扑，粒子不是抓包，HUD 的 uptime/流量曲线是示意。
- 面板里的终端、VLESS、hostfs 等演示都是本地静态交互，**不会**建立真实网络/文件访问；每个相关面板都有显式标注。
- 唯一真实运行原版的是顶栏外链指向的上游线上终端；本站自身不包含、不部署、不代理原版代码或运行时。原版缺陷与安全注意（`comment` 硬编码凭据、`jsexec` 任意 `eval`、`open` URL 拼接、`stopTlsAccept` 未定义等）属于上游并在报告中标明。**若要二次开发原项目，请先阅读报告 §6.1 并轮换已公开的凭据。**
- 研究中的推断性结论（如 `peerMac` 污染、`stopTlsAccept` 后果）已在报告与研究底稿中标注为静态推断；未验证项包括跨 NAT WebRTC 连通性、真实公网 VLESS 服务端行为、Safari/Firefox 下 hostfs（后者仅 Chromium 支持）。
- 本仓库只包含本站自有代码、分析文档、截图与字体依赖，不包含原仓库代码/运行时；原仓库及其 vendor 各自保留原许可证（项目 MIT；内核 GPL-2.0-only WITH Linux-syscall-note）。本站自有代码以 MIT 发布（见 [LICENSE](LICENSE)）；字体经 `@fontsource` 以 OFL 发布，three.js 为 MIT。
