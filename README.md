# 虚拟机房网络配置教学系统（3D）

> 一个可以在浏览器里“走进”的 3D 虚拟网络实训室：学生动手拉网线、配 IP/掩码/网关、划 VLAN、写静态路由，然后 ping 一下——**配对了就通，配错了不但不通，还会明确告诉你“错在哪一层、为什么、怎么改”**。

本作品是《VR 教育小应用》课程作业的 **Web 3D 可演示版本**。受条件所限不做 VR 头显适配，改用 Web 3D + 写实机房场景，把作业要求的“可演示、可交互、能体现教学设计”做扎实；单文件离线运行，双击即可演示。

> **在线访问**：[https://tracer-vr.wwyl-room.cn](https://tracer-vr.wwyl-room.cn/) （已部署 HTTPS，电脑与手机 / 平板浏览器均可直接打开；移动端已做触屏适配）

![主界面](docs/images/01-main.png)

## ✨ 亮点

- **写实 3D 虚拟机房**：架空地板、三面墙 + 自动隐藏天花、灯盘、窗户百叶、白板、墙贴海报、挂钟、门、绿植、灭火器、会闪烁的服务器机柜、木纹工作台与办公椅；PC / 交换机 / 路由器均为程序化建模，带端口、丝印面板、指示灯与会实时变化的 PC 桌面屏幕。
- **真实可交互的 3D 操作**：选择、悬停提示、聚焦特写、全景/俯视、**点击两个端口连网线**、点击线缆查看并断开；断线/重连都会实时反映到 PC 屏幕与标签。
- **可解释的 Ping 引擎**：分层判定（源/目标地址 → 物理链路与 VLAN → 默认网关 → 路由 → 回程），内置 30+ 原因码；任何“不通”都会给出 **失效方向 + 原因 + 建议 + 逐步诊断过程**，并估算时延/TTL。
- **VLAN 与静态路由**：同一交换机/跨交换机 VLAN 一致性检查、去程与回程双向校验、最长前缀匹配、下一跳有效性、路由环路保护。
- **报文动画**：ICMP 请求（青色）与回复（绿色）沿真实路径在跳线与交换机内部飞行；丢包 / 回程失败以红色 ✕ 标出位置。
- **6 个教学任务 + 自由实训**：同网段直连 → 经交换机联通 → VLAN 隔离排查 → 跨网段路由 → 静态路由互联 → 综合排障三连击；任务由系统自动检测，左栏实时打勾、记录诊断统计。
- **类 Cisco IOS 终端**：`ipconfig`、`ping`、`show vlan brief`、`show ip interface brief`、`show ip route`、`show interfaces status`、`help`、`clear`，支持上下键翻历史。
- **课后测验**：6 道形成性评价题（子网、VLAN、网关、最长前缀匹配、掩码误配、网络安全规范），自动判分与逐题解析。
- **移动端可用**：手机 / 平板竖屏与横屏均已适配——顶栏紧凑化（任务 / 终端 / 更多 三个按钮）、“更多”菜单收纳测验/帮助/重置/全屏；任务面板为左侧抽屉；点按设备后从底部弹出配置面板（面板顶部有设备快速切换条，可一键在 PC / 交换机 / 路由器间切换）；连线改为“点设备 → 端口选择器”的大触控按钮，避免手指点不中小端口；单指旋转、双指缩放平移；移动端自动降低像素比与阴影分辨率，并为旧版 Safari 补了 Canvas `roundRect` 兼容。内置测试直接在 390×844 触屏模拟下通关任务 3。
- **零依赖素材**：所有贴图（地板/木纹/面板丝印/白板/海报/机柜/天空/屏幕内容）均由 Canvas 程序化绘制；不依赖任何外部图片、字体文件或网络；构建产物为单个 `dist/index.html`（约 0.76 MB，离线可用）。
- **可测试**：`node:test` 50 项单元测试全部通过；核心引擎（`src/core/`）纯函数、不依赖 DOM/three.js。

| 失败诊断 | 连通验证 |
| --- | --- |
| ![VLAN 隔离诊断](docs/images/02-ping-fail.png) | ![连通成功](docs/images/03-ping-success.png) |

| 双路由器静态路由场景 | PC 近距特写（可读的实时屏幕） |
| --- | --- |
| ![静态路由](docs/images/05-task5-router.png) | ![PC 特写](docs/images/08-focus-pc.png) |

| 终端 | 课后测验 |
| --- | --- |
| ![终端](docs/images/06-terminal.png) | ![测验](docs/images/07-quiz.png) |

| 移动端主界面（竖屏） | 移动端：配置底部面板 / 触屏端口选择器 |
| --- | --- |
| ![移动端主界面](docs/images/10-mobile-main.png) | ![移动端端口选择器](docs/images/12-mobile-picker.png) |

## 🚀 快速开始

### 方式零：在线访问（手机 / 电脑均可）

直接打开 [https://tracer-vr.wwyl-room.cn/](https://tracer-vr.wwyl-room.cn/)（HTTPS 已配置，HTTP 自动跳转 HTTPS）。手机端操作：点设备改配置；点左上“连线”后**点设备 → 在弹出的端口列表里选端口**；右上“⋯”菜单里有测验 / 帮助 / 重置 / 全屏。可将页面“添加到主屏幕”当作独立应用打开。

### 方式一：直接运行（推荐，零安装）

1. 找到 `dist/index.html`（或发布副本 `release/虚拟机房网络配置教学系统-3D.html`）；
2. 双击用 **Edge / Chrome** 打开；
3. 默认进入“任务 3 · VLAN 隔离排查”演示：选中 PC0 → 点 **Ping**，看诊断报告 → 选中 SW1 把 Fa0/2 的 VLAN 改为 10 → 再 ping，通关！

> 需要浏览器支持 WebGL（Edge/Chrome 90+）。若策略禁止本地文件运行，请用下面的本地服务器方式。

### 方式二：本地开发 / 服务

要求：Node.js 18+（开发时使用 Node 24）。

```bash
npm install          # 如网络慢可切换镜像：npm config set registry https://registry.npmmirror.com
npm run dev          # 开发服务器：http://127.0.0.1:5173
npm run build        # 生成单文件 dist/index.html
npm run preview      # 预览构建产物
npm test             # 50 项单元测试（node:test）
npm run lint         # ESLint 9 检查
```

## 🗂 目录结构

```
tracer-vr/
├─ index.html                 # 页面骨架（UI 容器，含移动端按钮与 meta）
├─ dist/index.html            # 构建产物：单文件，离线双击运行（约 0.76 MB）
├─ release/虚拟机房网络配置教学系统-3D.html   # 发布副本（中文文件名）
├─ src/
│  ├─ main.js                 # 启动入口
│  ├─ polyfills.js            # 旧版移动浏览器 Canvas roundRect 兼容补丁
│  ├─ app.js                  # 应用控制器（状态/校验/持久化/任务检测/测验/触屏连线）
│  ├─ styles.css              # 深色科技风 UI 样式（含 ≤900px 移动端布局）
│  ├─ core/                   # 纯逻辑层（无 DOM/three 依赖，可单测）
│  │  ├─ ip.js                # IPv4/掩码解析、同网段判断
│  │  ├─ topology.js          # Device/Port/Link 数据模型与工具
│  │  ├─ engine.js            # 可解释 Ping 引擎（L2/L3/回程/原因码）
│  │  ├─ scenarios.js         # 场景预设（设备摆放、初始配置、故障注入）
│  │  ├─ lessons.js           # 任务、检测原语、知识卡片、测验
│  │  └─ commands.js          # 类 Cisco IOS 终端命令
│  ├─ scene/                  # Three.js 3D 层
│  │  ├─ scene.js             # 渲染器/相机/灯光/拾取/相机/报文/选择
│  │  ├─ room.js              # 机房环境与装饰
│  │  ├─ models.js            # PC / 交换机 / 路由器模型
│  │  ├─ cables.js            # 跳线曲线、水晶头与高亮
│  │  ├─ packets.js           # 报文动画
│  │  ├─ screens.js           # PC 显示器实时画面
│  │  └─ textures.js          # 程序化 Canvas 贴图
│  └─ ui/ui.js                # 任务面板 / 检查器 / 终端 / 弹窗
├─ deploy/                    # 服务器部署资料：Nginx 站点配置、一键部署脚本
├─ scripts/build_docx.py      # 由 Markdown 生成综合版 Word 作品文档（含截图）
├─ tests/                     # node:test 单元测试（ip / engine / commands）
├─ docs/                      # 教学设计、开发文档、部署说明、AI 声明、分工、演示流程与答辩脚本、图片与 Word 文档
├─ vite.config.js             # 单文件构建配置
└─ eslint.config.js
```

## 📚 文档

- [教学设计](docs/教学设计.md)
- [开发文档](docs/开发文档.md)
- [部署与运行说明](docs/部署与运行说明.md)
- [AI 声明](docs/AI声明.md)
- [小组分工与贡献比例（模板）](docs/小组分工与贡献比例.md)
- 综合版 Word 文档：`docs/虚拟机房网络配置教学系统-作品文档.docx`

## 🧭 设计与实现说明（摘要）

- **目标来源**：《网络连通性判定逻辑设计文档》V1.0（模块定位、分层判定、原因可解释、拓扑即无向图、T1–T7 测试用例）。本实现完整覆盖 T1–T7，并在其基础上补充了：
  - **回程校验**（去程通不等于回程通，跨网段要求双方网关与回程路由正确）；
  - **30+ 个明确原因码与排错建议**，并分类统计到教学面板；
  - **真实操作验证**（ping 步骤要求真的执行过一次成功的 ping，而不是只看配置）；
  - 交换机跨级联链路 VLAN 一致性、静态路由无效下一跳/下一跳非路由器/路由环路等诊断；
  - 3D 路径与报文动画、任务关卡与测验。
- **技术栈**：Three.js r180（MIT）、Vite 6 + vite-plugin-singlefile、原生 JS + CSS、ESLint 9、Node 内置 `node:test`。
- **素材与版权**：全部贴图/模型由代码生成；设备品牌使用虚构的 “NETLAB”，不使用 Cisco 商标与图片；仅依赖开源 three.js，无其他第三方素材。
- **AI 参与**：代码、测试与文档初稿由 AI 编程助手（DeepSeek）大量辅助生成，人工负责目标设定、教学设计定稿、验收与答辩；详见 [AI 声明](docs/AI声明.md)。**提交前请按实际情况补全小组成员姓名、分工与贡献比例。**

## 📄 许可

仅用于课程学习与教学演示。第三方依赖 three.js 遵循 MIT 许可证。
