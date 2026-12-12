# ParticleAgent

浏览器内的 ParticleDrawing 特效工作台。用对话修改当前 `.mcfunction`，在同一页面查看 ParticleViewer 实时预览和手动编辑代码。生产环境只需静态文件。

## 本地运行

使用 Node.js 22.18 或更高版本。

```sh
npm ci
npm run dev
```

打开 [本地工作台](http://127.0.0.1:4173/)。默认的流光星环可以直接播放、编辑和下载，使用 Agent 才需要连接模型。

在「模型设置」输入 OpenAI 兼容 API 地址和 API Key，选择「获取模型」或输入 ID 手动添加。只填域名时自动加 `/v1`，已带路径时保留路径。模型需要支持 Chat Completions 和函数工具调用。每行模型 ID 旁可独立填写别名，添加模型时也能同时填写。点击 ID 选中该模型，并配置图片输入、上下文、最大输出长度和思考参数。别名仅用于界面显示。

- 默认思考字段为 `reasoning_effort`。值留空就不发送。字段可填 `reasoning.effort` 等嵌套路径，值支持字符串、数字、布尔值和 JSON 对象。
- 图片输入开启后，可以粘贴、拖放或选择参考图，模型也能通过工具读取当前预览截图。每次最多 3 张，每张最多 4 MB。
- 自定义 API 由浏览器直接访问。密钥以明文存储于当前来源的 localStorage，同源页面可以访问。请只在信任的设备和站点上保存密钥。模型收到本次任务需要的对话、代码、工具结果及图片。
- 本地开发可复制 `.env.example` 为 `.env.local`，填入 `API_BASE_URL`、`API_KEY` 和 `MODEL`。Vite 开发服务器只向固定上游转发模型列表和对话请求。此模式只允许本机连接，密钥留在开发服务器。构建和静态预览均不提供该代理。

## 使用工作台

- 左侧标题栏支持拖动。拖至边缘停靠，拖到中间悬浮。也能用布局菜单选位置，拖动分隔线或悬浮窗边缘调整尺寸。
- Enter 发送，Shift + Enter 换行。工作中继续发送会打断旧请求并加入新要求，已有修改会保留。点击停止按钮或在输入框按 Escape 也能停止。
- 服务返回 `reasoning_content` 或 `reasoning` 文本时，点击「展开思维链」查看。展开区限制高度并独立滚动，顶部可随时收起。文本随对话保存在本机，不会作为历史消息发回模型。
- 「代码」会在预览下方打开 ParticleViewer 的 CodeMirror 编辑器。支持补全、撤销和 Alt + Shift + F 格式化。工作区菜单可以导入本地文件，下载按钮将可解析命令整理成每行一条的 `.mcfunction`。
- 「技能库」支持全文检索和载入示例。附件 `assets/Design-Particle-VFX-v5.1.zip` 原样保存，含 58 个示例、8 篇文档和 5 张预览。Agent 按需查找相关片段，每次最多 2,000 字符。
- 对话、参考图、草稿、代码版本和用量保存到 IndexedDB。配置和布局保存在 localStorage。点击「已保存」查看历史版本。清除站点数据会清除这些内容，重要作品请下载保留。
- 每次代码修改先保存为本地草稿。ParticleViewer 检查解析、资源加载和从 0 到结尾的每个整数 tick。校验使用独立模拟，允许淡入、淡出和延迟出场。遇到 NaN、无穷值或浮点溢出会将时刻、图层和字段返回模型。模拟限时 20 秒，预览响应限时 30 秒。只有通过校验且文档版本仍一致才会显示「已提交修改」。校验不保证画面符合设计，也不覆盖所有小数时刻或游戏端表现。
- 未通过的版本保留在历史中，模型可继续修复。输入框为空且没有运行中的请求时，可点击预览报错旁的「让 Agent 修复」，将当前错误交给所选模型。解析失败时保留上一幅可用画面供比对。

## 上下文与用量

空文档允许 `write` 创建。已有文档先用 `read` 分页读取，每页最多 3,600 字符。收到读取结果后，模型可用 `edit` 一次提交多个 `{ old, replacement }` 片段。原文必须在当前版本已读范围内全局唯一，各片段不能重叠，任何一处不匹配则整批拒绝。版本变化后须重新读取。已有文档还可用 `validate` 主动校验。所有模型可用 `skill`，视觉模型可用 `snapshot`。

系统提示在 `src/agent.ts` 中，保留最近 6 条对话摘要，每条最多 480 字符，不重传历史图片。初始请求只带行数与已有报错。写入后移除旧工具轮次，长写入只回传简短记录。单次任务最多 12 轮，连续 3 次相同调用会停止。

「用量统计」按对话和全局汇总输入、输出、缓存、思考、首字延迟和速度。优先采用服务端 usage，缺失或中断时使用估算并标注。缓存和思考属于输入和输出的子项。上下文限制按估算留出余量，实际分词和计费由服务端决定。

## 静态构建和 GitHub Pages

```sh
npm run build
npm run preview
```

发布 `dist/` 的全部内容。入口和资源使用相对路径，支持 `/ParticleAgent/` 子目录。仓库已提供 `.github/workflows/pages.yml`，在仓库 Pages 设置中选择 GitHub Actions 后，推送 main 或手动触发工作流即可构建发布。无需向仓库或 Pages 注入 API 密钥。

GitHub Pages 使用 HTTPS。模型服务应提供浏览器可访问的 HTTPS 地址，并允许站点来源的跨域 GET、POST 和预检请求，包括 Authorization 与 Content-Type 请求头。开发时能通过本机转发访问的服务，仍需单独确认线上直连条件。

## 验证

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

端到端测试使用临时静态站点和模拟 OpenAI 服务，覆盖项目子路径、对话停靠、编辑与回滚、Skill 载入、模型别名、图片输入、插话、思维链折叠、用量和存储。包括首帧 NaN 修复及只在 tick 2 出错的回归用例。额外的 `npm run test:live` 会在隔离的浏览器上下文中使用本机开发连接、获取模型并发送圆环创建和错误修复两个任务，可能产生 API 费用。

## ParticleViewer

使用 [ParticleViewer](https://github.com/NekoWs/ParticleViewer) 的解析器、渲染器、编辑器、时间轴和布局算法。代码抽屉通过 `particle-viewer/src/editor.ts` 的 `mountParticleEditor` 挂载，支持程序化同步内容、诊断和销毁。提交 `a926b55` 的源码依赖打包在 `vendor/particle-viewer-a926b55.tgz`，包含上游 `src`、`package.json`、`LICENSE` 和字体许可，可独立安装。相关许可见 [ParticleViewer](public/particle-viewer-license.txt) 和 [GNU Unifont](public/unifont-license.txt)。更新时从上游指定提交用 `git archive --prefix=package/ --format=tar.gz` 重新归档这些路径，同步依赖文件名和锁文件并重新验证。
