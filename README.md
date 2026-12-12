# ParticleAgent

浏览器内的 ParticleDrawing 特效工作台。用对话修改当前 `.mcfunction`，在同一页面查看 ParticleViewer 实时预览和手动编辑代码。生产环境只需静态文件。

[打开工作台 · Open ParticleAgent](https://nekows.github.io/ParticleAgent/)

## 语言与编辑器

首次访问时，英语浏览器使用 English，其他浏览器使用简体中文。右上角地球按钮可随时切换，选择保存在当前浏览器。切换时沿用 ParticleViewer 的 `mountParticleEditor` 实例，同步更新预览、诊断、提示与技能库。现有代码、聊天原文和模型别名保持不变。

Use the globe menu to switch between English and Simplified Chinese. Your preference is saved in this browser. The workspace keeps your code, selection, undo history, chat and preview in place. Open **Model settings** to connect an OpenAI-compatible API. The static site does not supply an API key.

界面与工具文案在 `src/locales/` 按键保存，词条顺序为简体中文、English。翻译中的参数名须一致。技能指南按原始路径匹配英文文档，示例按文件 ID 匹配英文注释，中文内容来自原始压缩包。`npm test` 核对语言键、插值、指南和示例命令，`npm run test:e2e` 还会验证双语切换、手机布局和内嵌编辑器的撤销行为。

## 本地运行

使用 Node.js 22.18 或更高版本。

```sh
npm ci
npm run dev
```

打开 [本地工作台](http://127.0.0.1:4173/)。默认的流光星环可以直接播放、编辑和下载，使用 Agent 才需要连接模型。

在「模型设置」输入 OpenAI 兼容 API 地址和 API Key，选择「获取模型」或输入 ID 手动添加。只填域名时自动加 `/v1`，已带路径时保留路径。模型需要支持 Chat Completions 和函数工具调用。每行模型 ID 旁可独立填写别名，添加模型时也能同时填写。点击 ID 选中该模型，并配置图片输入、上下文、最大输出长度和思考参数。别名仅用于界面显示。

- 新模型默认发送 `reasoning_effort=high`。可从下拉菜单选择预设，也能直接输入或留空跟随服务默认值。旧版标准字段的空值统一视为 `high`，已有 `low` 等显式选择和自定义字段不变。新版再次留空保存后不会再改回 `high`。字段可填 `reasoning.effort` 等嵌套路径，值支持字符串、数字、布尔值和 JSON 对象。
- 新增模型默认使用 256K 上下文、192K 最大输出，并启用图片输入。已保存的模型保留原配置。长度可填正整数、`192K` 或 `1.5M` 等，后缀不区分大小写，1K 等于 1024，1M 等于 1048576。最大输出须小于上下文。请根据服务实际支持的上限调整，纯文本模型请取消图片输入。
- 图片输入开启后，可以粘贴、拖放或选择参考图，模型也能通过工具读取当前预览截图。每次最多 3 张，每张最多 4 MB。
- 自定义 API 由浏览器直接访问。密钥以明文存储于当前来源的 localStorage，同源页面可以访问。请只在信任的设备和站点上保存密钥。模型收到本次任务需要的对话、代码、工具结果及图片。
- 本地开发可复制 `.env.example` 为 `.env.local`，填入 `API_BASE_URL`、`API_KEY` 和 `MODEL`。Vite 开发服务器只向固定上游转发模型列表和对话请求。此模式只允许本机连接，密钥留在开发服务器。构建和静态预览均不提供该代理。

## 使用工作台

- 左侧标题栏支持拖动。拖至边缘停靠，拖到中间悬浮。也能用布局菜单选位置，拖动分隔线或悬浮窗边缘调整尺寸。
- Enter 发送，Shift + Enter 换行。工作中继续发送会打断旧请求并加入新要求，已有修改会保留。点击停止按钮或在输入框按 Escape 也能停止。
- 每轮模型请求开始时即可点击「展开思维链」。工具调用结束后，下一轮会沿用展开状态并单独显示新内容。服务通过 `reasoning_content` 或 `reasoning` 流式返回文本时，限高的内容区会跟随最新内容滚动，上翻暂停跟随，滚回底部恢复。顶部可随时收起。服务未提供思考文本时，历史对话不保留空面板。思考文本只在本机保存，不作为历史消息发回模型。
- 每轮操作默认只显示一行当前或最后的动作。点击这一行可展开本轮全部操作，单项详情也能独立收起。对话标题栏的「展开全部操作」和「收起全部操作」可批量切换，浏览器会保存这个偏好。模型回复、思维链和提交状态独立显示。
- 「代码」会在预览下方打开 ParticleViewer 的 CodeMirror 编辑器。支持补全、撤销和 Alt + Shift + F 格式化。工作区菜单可以导入本地文件，下载按钮将可解析命令整理成每行一条的 `.mcfunction`。
- 点击预览工具栏的「分享图」可预览、复制或保存 PNG。图片包含完整源码、相机和播放时刻，发送前请检查源码及注释。可自定义分辨率，也可勾选抗压缩视觉码边框。若边框容量不足，仍可用 PNG 原图导入。
- 「分享图」和工作区菜单均可导入 ParticleViewer 或 ParticleAgent 生成的分享图，也可以拖到预览区或在预览区粘贴。导入会保存旧代码版本，并在图片记录的时刻暂停。聊天框中粘贴的图片仍作为参考图。图片解码在本地完成。
- 「技能库」支持全文检索和载入示例。内置 [Design-Particle-VFX v5.2](assets/Design-Particle-VFX-v5.2.zip) 是基于原附件的 ParticleAgent 修订版，含 59 个示例、8 篇文档和 6 张预览。中文原文随压缩包提供，英文文档和注释由工作台按语言加载。依据 [ParticleDrawing 1.0.36-ALPHA](https://github.com/NekoWs/ParticleDrawing/releases/tag/v1.0.36-ALPHA) 与内置 ParticleViewer 更新采样、公式、材质及验证说明。可搜索「极光丝带」查看 `bezier`、`max_gap`、`hsv` 和动态 `scale` 的完整用法。Agent 按需查找相关片段，每次最多 2,000 字符。创作时根据题材从 Skill 提炼构图、材质和运动建议。用户明确指定的质感、维度、颜色和简洁程度优先。
- 对话、参考图、草稿、代码版本和用量保存到 IndexedDB。配置和布局保存在 localStorage。点击「已保存」查看历史版本。清除站点数据会清除这些内容，重要作品请下载保留。
- 每次代码修改先保存为本地草稿。ParticleViewer 检查解析、资源加载和从 0 到结尾的每个整数 tick。校验使用独立模拟，允许淡入、淡出和延迟出场。遇到 NaN、无穷值或浮点溢出会将时刻、图层和字段返回模型。模拟限时 20 秒，预览响应限时 30 秒。只有通过校验且文档版本仍一致才会显示「已提交修改」。校验不保证画面符合设计，也不覆盖所有小数时刻或游戏端表现。
- 创作校验还会抽查时间轴 15%、40%、65%、88% 的输出，给出粒子数、平均透明度、近似亮度、颜色和空间跨度。全程零输出或完全透明会记录警告，展开本轮操作可查看详情。启用图片输入后，模型可用 `snapshot()` 读取当前画面，或用 `snapshot({timeline:true})` 查看完整胶片条。每个模型可以单独设置默认帧数，默认为 8 帧，支持 1–30 帧。`snapshot({frames:18,start:2,end:8})` 会按秒截取局部。采用 ParticleViewer 的等分取样，包含起点、不包含终点，保留有意的空帧。每页最多 6 帧，标注全局帧号和秒数。展开「查看胶片条」即可查看或下载模型收到的各页。独立模拟不会移动播放位置，插话或切换版本会取消截图。大图可能增加模型输入用量。
- 未通过的版本保留在历史中，模型可继续修复。输入框为空且没有运行中的请求时，可点击预览报错旁的「让 Agent 修复」，将当前错误交给所选模型。解析失败时保留上一幅可用画面供比对。

## 上下文与用量

空文档允许 `write` 创建。已有文档先用 `read` 分页读取，每页最多 3,600 字符。收到读取结果后，模型可用 `edit` 一次提交多个 `{ old, replacement }` 片段。原文必须在当前版本已读范围内全局唯一，各片段不能重叠，任何一处不匹配则整批拒绝。版本变化后须重新读取。长文件可通过 `read(find)` 定位包含标识符的原文，`edit` 可选 `through` 作为含末尾的第二个唯一锚点，中间范围也必须读过。同一回复的多次 `edit` 合并执行。已有文档还可用 `validate` 主动校验。同一版本的成功结果可复用。所有模型可用 `skill`，视觉模型可用 `snapshot`。

系统提示在 `src/agent.ts` 中。初始请求携带文档行数和已有报错，不附完整代码。工具列表按授权追加，文档未变化时尽量保持请求前缀一致。

浏览器按用户轮次整理历史，短对话保留原文。历史文本预算通常为 12K 以内，优先保留最近 3 轮的完整问答，必要时降低本次输出上限。更早的对话按批次提取目标、更正、约束和结果。窗口特别小时，最近的超长轮次也会被摘录，优先保留用户要求。摘录可能遗漏细节，原始记录仍保存在浏览器中，压缩不会额外请求模型。

本次任务的工具记录接近预算时，成组移除早期调用和对应结果，保留近期操作摘要。被移除的 `read` 失效，需要重新读取才能编辑。历史图片与思考文本不回传，工具截图只发给紧接着的模型请求。写入后移除旧版本的工具记录，长写入只回传简短记录。单次任务没有固定轮数上限，模型可以继续调用工具直到完成。同一版本连续 3 次重复相同操作序列或连续 4 次未能应用修改时会停止空转。长任务会持续消耗模型用量，可随时停止或插话。

对话框右下角的累计用量用 K、M 表示千和百万，悬停可看完整数字。点击打开「用量统计」，按对话和全局汇总输入、输出、缓存、思考、首字延迟和速度。发生压缩时，请求明细会显示压缩的历史对话和工具轮数。优先采用服务端 usage，缺失或中断时使用估算并标注。缓存和思考分别属于输入和输出的子项。缓存命中率按有统计数据的请求计算，用命中 Token 总量除以对应的输入 Token 总量。服务未上报时显示「—」。命中仍取决于模型服务的缓存策略。上下文限制按估算留出余量，实际分词和计费由服务端决定。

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
npm run test:examples
npm run build
npx playwright install chromium
npm run test:e2e
```

端到端测试使用临时静态站点和模拟 OpenAI 服务，覆盖项目子路径、对话停靠、编辑与回滚、Skill 载入、模型别名、图片输入、插话、思维链折叠、用量和存储。包括首帧 NaN 修复及只在 tick 2 出错的回归用例。额外的 `npm run test:live` 会在隔离的浏览器上下文中使用本机开发连接、获取模型并发送圆环创建和错误修复两个任务，可能产生 API 费用。

### 可选实测

`npm run test:examples` 离线检查内置语法示例、手册中的完整命令和 59 个 Skill 示例的整段时间轴。`npm run test:benchmark` 通过开发连接在新浏览器上下文运行 7 个真实模型任务，可能产生 API 费用。可用 `npm run test:benchmark -- . art sculpture vanilla` 单独测立体造型和原版质感。参数依次是工作树目录、结果目录名和任务名。单任务的 100 秒超时只用于基准测试。报告和生成的命令保存在 `test-results/<目录名>/`，请勿把报告或连接配置发布到 Pages。

`npm run test:render -- test-results/art/sculpture.mcfunction` 可用 ParticleViewer 重新校验和导出四帧 JPEG，图片放在命令文件旁边。加上 `--frames=30`（放在文件名前）可输出 5 页胶片条。基准测试的通过条件只覆盖提交与部分代码特征，风格、构图和节奏仍需查看实际画面。

## ParticleViewer

使用 [ParticleViewer](https://github.com/NekoWs/ParticleViewer) 的解析器、渲染器、编辑器、时间轴和布局算法。代码抽屉通过 `particle-viewer/src/editor.ts` 的 `mountParticleEditor` 挂载，支持同步内容、更新语言、读取诊断和销毁。提交 `0feeff7` 的源码依赖打包在 `vendor/particle-viewer-0feeff7.tgz`，包含上游 `src`、`package.json`、`LICENSE` 和字体许可，可独立安装。相关许可见 [ParticleViewer](public/particle-viewer-license.txt) 和 [GNU Unifont](public/unifont-license.txt)。更新时从上游指定提交用 `git archive --prefix=package/ --format=tar.gz` 重新归档这些路径，同步依赖文件名和锁文件并重新验证。
