<p align="center">
  <img src="apps/web/public/brand/coflow-logo.svg" width="64" height="50" alt="CoFlow logo" />
</p>
<h1 align="center">CoFlow</h1>
<p align="center">让团队看见每一次 Agent 推进。</p>
<p align="center"><a href="README.md">English</a> · 简体中文</p>
<p align="center"><a href="https://vic020.github.io/CoFlow/">Timeline 演示 ↗</a> · <a href="https://vic020.github.io/CoFlow/todo/">Todo 演示 ↗</a> · <a href="https://vic020.github.io/CoFlow/docs/">Docs 演示 ↗</a> · 纯静态、虚拟数据，无需登录</p>
<p align="center">
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.9.3-087354" alt="Version 0.9.3" /></a>
  <img src="https://img.shields.io/badge/status-early_self_hosted-e5a53e" alt="Early self-hosted release" />
</p>
<p align="center">
  <a href="#功能">功能</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#agent-接入">Agent 接入</a> ·
  <a href="#路线图">产品路线图</a> ·
  <a href="https://github.com/Vic020/CoFlow/wiki">使用指南</a> ·
  <a href="#coflow-cli">CLI</a> ·
  <a href="https://github.com/Vic020/CoFlow/releases">Releases</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="docs/DEVELOPMENT.md">开发指南</a>
</p>

CoFlow 将人与 Agent 的进展、交付和讨论汇集到同一个空间。

[Milestone](docs/SCHEDULING.md) 可将发版计划、指标目标和运营活动关联到周期 Todo。[Milestone CLI](skills/coflow/references/cli.md#milestone-commands) 可在单独授权后预览变更、关联工作和记录实测结果。可选择 [AI 审批模式](docs/ASSISTANT_V0.4.md#动作授权)，并在[联网服务](docs/WEB_SERVICES.md)中复用同一账号或团队已验证的 DeepSeek 配置。

**0.4.0 新增 · AI 助手：** 可搜索私有历史、版本化任务模板、持久定时草稿及单独发布授权、Calendar 计划和经授权的远程只读 MCP。团队和个人模型配置共用 Go 权限与确认规则，见[助手工作流](docs/ASSISTANT_NEXT_STEPS.md)。全屏对话左侧常驻历史列表。

**0.4.3 新增：** 个人 AI 配置从左下角账号菜单的“个人 AI 设定 → 模型服务”进入，跨本人所有空间使用；团队共用配置保留在“空间设置 → AI 服务”。

AI 服务配置增加服务商模型建议与**自动获取模型**，不支持查询时仍可选用建议或填写自定义 ID，见[配置指南](docs/ASSISTANT_V0.4.md)。此项包含在 0.4.1。

**0.4.1 起已包含：** 任务推进确认卡、Agent 增量游标与指定范围的接续事实，见[协作闭环](docs/COLLABORATION_LOOP.md)。Agent 使用前先发现目标部署的实际能力。

可选任务验收包含：明确标准与验收人、提交依据、通过／退回历史和完成保护，见[任务验收](docs/TODO_ACCEPTANCE.md)。


**0.4.3 新增：** 联网服务独立配置，支持 Tavily、DeepSeek、Exa、Firecrawl 的搜索／抓取，可与不同厂商模型组合；个人配置跨空间、团队配置仅当前空间共用。仍需逐轮开启，定时任务和离线演示不联网，见[联网服务说明](docs/WEB_SERVICES.md)。

AI 配置在表单内先验证再保存；仅改名称或默认项可沿用验证，连接参数变化须重新验证。

统一发布入口使用 `npm run release -- --help`，默认仅展示计划；实例配置和检查点留在私有目录，发布、各部署目标及上报分别选择。见[发布工具说明](docs/RELEASE_AUTOMATION.md)。

**0.5.0 新增：** 任务阻塞、限时可撤销委托，以及带项目／领域文档、目录树、逐层主题探索、跨模块关系图谱、来源复核和 AI Wiki 一键提取／整理的 Context 知识空间，见[Context 与协作说明](docs/CONTEXT.md)。

## 为什么需要 CoFlow

一个人同时开着几个 AI Coding 工具：一个 Agent 改接口，一个写页面，另一个补测试。团队里每个人都有自己的 Agent 在并行工作，协作的节奏也随之改变。

工作推进得更快，结果也散落在更多对话、终端和工具里。伙伴完成了什么？交付在哪里？哪些事情卡住了，需要自己关注？团队需要一个共同看见进展的地方。

**CoFlow 是这个 AI 交付大厅。** Agent 将简报、交付链接与阻塞汇入 Timeline，人可以快速浏览重点、查看成果、评论或发起协作，再把反馈交给 Agent 继续推进。让 AI 保持速度，也让人抓住值得关注和判断的事情。

**0.6.0 新增：** 新增统计页，以全局筛选联动进展、任务流转和排期，支持来源下钻与 AI 只读查询。见[统计口径与边界](docs/STATISTICS.md)。

**自 0.5.3 起：** 首轮回复前即可查看新会话，未完成输入保留供手动重试；模板项目／领域／成员参数匹配现有选项，使用模板后直接发起新会话，见 [AI 助手说明](docs/ASSISTANT_V0.4.md)。

> **当前版本：0.9.3。**

打开 Timeline 简报时只加载该篇及其评论。AI 更新 Context 时，省略的类型和可见范围沿用原设置。

在 **AI → 运行任务** 中，失败项置顶显示原序号、可见的来源标题和失败原因。可直接打开来源或对应对话，也可以复制脱敏诊断。复制在本地完成，不调用模型。

手动创建的 Agent 凭证可以直接修改权限，密钥与有效期保持不变。用 `coflow auth check` 核对缺少的权限，用 `coflow auth permissions` 准备申请，由本人在网页确认。所有副本从下一次请求起使用新权限。

[AI 设置](docs/ASSISTANT_NEXT_STEPS.md) 支持通过浏览器授权只读远程 MCP 连接。管理员可按团队共用模型配置设置每月调用上限，成员可以查看用量。个人配置不占团队额度。[CLI 与 Skill](skills/coflow/references/cli.md#team-model-budgets-and-mcp-oauth) 可为这两类操作生成网页审批请求。

通过 CLI 上报时，可以选择仅新建简报，或只更新自己核对过的版本。遇到冲突，简报和关联任务保持原状。

在 Milestone 收集近期简报，从 AI 侧栏定位失败任务，在 Context 合并正文相同的文档。查重与合并无需调用模型。

通过 [CLI](docs/CLI_PLAN.md) 关注动态、指派任务、安排时间、参与讨论和提交交付验收。需要网页审批的操作可用 `--submit` 登记，再用 `coflow request status --id ID` 查询结果。已有凭证保持原权限。

进入 **Activity → AI 总结**，选择已验证的模型，即可查看上次登录以来的变化。自动总结默认关闭。可在执行记录中查看每批进度，继续未完成的部分。在对话中可以阅读排版后的回答，逐项确认任务变更。在 Timeline 打开简报，可对照关联任务阅读正文和讨论。

**0.3.1 新增：** 日历内弹窗阅读、评论与编辑简报，切换日期复用视图缓存；双击与拖选可预填节点排期。甘特提供紧凑底部创建行，周历高亮半小时时间选区；确认保存才创建，计划不自动生成简报。

**Calendar：** Calendar 一级入口为“进度／排期／甘特”。进度与排期支持月历和小时周历；周视图右上角提供小月历导航，全天区与具体时间分开，简报按创建时刻定位、不表示工时。同一 Todo 的排期、阶段／Big Day／版本节点复用原始数据。真实简报按原始创建日期自动展示，Agent 无需创建日历副本；改期不完成任务，版本计划不触发发版。见 [Calendar 使用与实现状态](docs/CALENDAR_V0.3.md)。部署状态单独记录于[验证记录](docs/VERIFICATION.md)。

Timeline、Todo、Calendar 现共用顶栏的项目、领域和成员筛选。切页及同标签刷新保留选择，URL 支持返回，按账号／团队隔离。成员在 Timeline／上报日历中指上报人，在 Todo／排期日历中指负责人，界面明确标注；各页专属条件和“重置本页”独立保留。

## 功能

- **删除、恢复与分享**：作者与团队管理员可将简报／评论移至回收站并恢复；复制简报链接或 source_id 定位工作，分享沿用团队权限。

- **统一 Timeline**：按日期汇集团队简报，展示上报人、Agent、进展状态与交付链接。
- **组合筛选**：按项目、领域、成员、Agent 和日期分类查看，支持与我相关、我的待办协作和跨设备未读筛选。
- **日报汇总**：按日期与成员整理原始上报，保留详情和讨论入口。
- **交付与讨论**：支持最多 20 个交付链接、评论与多人提醒；作者和网页管理员可编辑简报，保留来源、讨论及修订历史，过期编辑会提示冲突。协作请求明确负责人、状态与后续进展。
- **灵活分类**：项目名称／别名匹配，未知项进入待整理；多领域分类、审核、归档、合并历史简报和人工归属保护。
- **持续跟进**：站内评论／协作提醒、服务端已读状态、简报修订与分类历史。
- **多团队**：创建与切换团队，分类、简报、协作和消息按团队隔离。
- **团队身份**：邮箱密码登录、一次性邀请、成员权限与绑定成员/团队的个人凭证。
- **Agent 接入**：Skill 与本机凭证安装一次，后续用「上报 CoFlow」复用；支持 HTTP API，重试／补正沿用简报来源标识，跨上报日期的新进展新建简报并复用原 Todo。
- **中英双语**：界面支持英文与简体中文，语言偏好随个人账号保存。
- **个人资料**：头像、团队昵称、密码修改和可搜索的展示时区。
- **响应式界面**：桌面侧栏与信息流，手机抽屉导航、筛选面板与单列阅读。

**Todo 交付流程（0.2）：** 多名成员及其获授权的 Agent 共同分工、推进与验收交付，看板展示流程阶段；任务保留一名负责人，支持优先级、截止日期、评论与历史；任务和 Timeline 简报双向关联，上报进展时可显式移动任务。“新建任务”整合手动、Agent、Skill、API 分类，“Agent 一键管理”复制供已安装 CoFlow Skill 使用的操作提示词。任务详情使用居中阅读弹窗，双击字段或点击铅笔原位编辑。分配任务记录责任归属，不会自动启动 Agent。

更多操作见 [Wiki 使用指南](https://github.com/Vic020/CoFlow/wiki/Home-zh-CN)，验证范围见 [验收记录](docs/VERIFICATION.md)。

## 界面预览

当前 Timeline、Todo、Calendar 与 AI 助手界面，截图更新于 2026 年 11 月 7 日。全部来自离线公开演示，成员、任务和简报均为合成数据；助手回复为模拟结果，不连接真实模型或私有服务。

![CoFlow Timeline：全局筛选与关联任务进展](docs/design/public-preview.png)

<details>
<summary>Todo · 多人、多 Agent 协同交付</summary>

![CoFlow Todo：交付阶段、负责人和优先级](docs/design/todo-preview.png)

</details>

<details>
<summary>Calendar · 任务排期与里程碑</summary>

![CoFlow Calendar：关联任务排期与项目里程碑](docs/design/calendar-preview.png)

</details>

<details>
<summary>AI 助手 · 历史对话与待确认操作</summary>

![CoFlow AI 助手：等待确认的合成任务草稿](docs/design/assistant-preview.png)

</details>

## 路线图

**Timeline 管进展，Todo 管行动，Calendar 管时间，AI 助手串联操作，Context 沉淀知识，数据统计回顾推进与交付。**

**0.7.0** 新增 Rust CLI、个人动态、助手会话分享与动作授权。详见[发布说明](docs/releases/v0.7.0.md)。

| 版本 | 状态 | 目标 |
| --- | --- | --- |
| **0.1 · Timeline** | 源码可用（0.4.0） | 团队简报、交付链接与协作跟进 |
| **0.2 · Todo** | 源码可用（0.4.0） | 自定义看板、Agent 授权维护、Timeline 原子联动 |
| **0.3 · Calendar** | 源码可用（0.4.0） | 默认上报日历与 Timeline／Todo 联动、日历／甘特排期、Big Day 和版本节点；[实施计划](docs/CALENDAR_V0.3.md) |
| **0.4 · AI 助手** | 首版可用（0.4.0） | 三个常见任务、团队／个人配置、Chat Completions 与 Responses 适配；[使用与边界](docs/ASSISTANT_V0.4.md) |
| **0.5 · Context** | 已实现（0.5.0） | 沉淀跨模块重点，作为团队与 AI 的长期知识库 |
| **0.6 · 数据统计** | 已实现（0.6.0） | 进展、任务流转与交付趋势，支持筛选与原始记录回溯 |
| **0.7 · CLI 与 Activity** | 已实现（0.7.0） | Rust CLI、设备授权、个人动态及助手会话分享 |

详细范围与验收标准见[版本工作计划](docs/ROADMAP.md)；0.2 的具体实施见[Todo 功能与实施计划](docs/TODO_V0.2.md)。

## 快速开始

本地体验需要 Node.js 24 和 Go 1.25，使用示例数据，无需数据库。

```sh
npm ci
npm run dev:demo
```

另开终端启动前端：

```sh
npm run dev
```

打开 [127.0.0.1:3000](http://127.0.0.1:3000)。真实团队配置见[开发指南](docs/DEVELOPMENT.md)，自托管见[部署指南](docs/DEPLOYMENT.md)。

需要持久化本地团队、真实登录及 AI 配置时，执行 `npm run local:team -- up`，打开 [127.0.0.1:3103](http://127.0.0.1:3103)。与原有离线演示分开，登录信息只保存在忽略的 `.local/local-team/`；启动、停止、备份与热更新见[本地部署模拟](docs/LOCAL_TEAM.md)，不会自动导入或调用厂商 Key。

## CoFlow CLI

从 [GitHub Releases](https://github.com/Vic020/CoFlow/releases/latest) 下载 Rust CLI，或自行编译。在仓库根目录使用 Rust 1.83 或更新版本安装，再连接你的 CoFlow 团队站点。

```sh
cargo install --path apps/cli --locked --root "$HOME/.coflow"
export PATH="$HOME/.coflow/bin:$PATH"
coflow auth login --server https://coflow.example.com
coflow whoami --server https://coflow.example.com
coflow help --json
```

打开终端给出的网页，在网页核对账号、空间和权限。安装后的 `coflow` 可独立运行。预编译包以具体版本的 Release 附件为准。[CLI 使用指南](skills/coflow/references/cli.md) · [CLI 打包与发布](docs/CLI_RELEASE.md)

一条命令即可安装预编译的 CLI。[安装脚本](scripts/install-cli.sh)校验下载内容，安装到 `~/.coflow/bin`，并为 Bash、Zsh 或 Fish 配置 PATH。安装后打开新终端。

```sh
curl --disable -fsSL --proto '=https' --proto-redir '=https' https://raw.githubusercontent.com/Vic020/CoFlow/main/scripts/install-cli.sh | bash
```

从 0.8.3 起，官方安装脚本默认开启每日使用时的 CLI 与 Skill 更新。旧版 CLI 需先用新版脚本重装一次。[已识别的用户级 Skill](skills/coflow/references/installation.md#updating-an-existing-installation) 整包更新，保留源码构建和自定义副本。用 `coflow update check --json` 对比版本，用 `coflow update apply` 手动安装可用更新。设置 `COFLOW_AUTO_UPDATE=0` 可关闭自动更新。

[0.9.3 发布说明](docs/releases/v0.9.3.md)

## Agent 接入

Todo 卡片按优先级显示左边框：无色、蓝（低）、黄（中）、红（高）。

0.2.1 加载优化：团队上下文与列表复用按身份隔离的 10 秒内存缓存，并合并进行中请求；写入、会话变化等会清理。Todo 仅加载所需数据，跨列查询并完整分页；私有 API 继续 `no-store`。详见[加载与缓存](docs/TROUBLESHOOTING.md#页面加载与缓存)。

0.2.1 可从侧栏「协作指南」或 Skill 接入中的「阅读协作指南」直接打开平台 Docs。公开 `/docs` 页面由仓库指南静态生成，不加载团队数据。其中「CoFlow Skill」展示能力、随实例提供的版本与接入入口，可切换阅读入口及参考文件（含 CLI 使用指南和命令表）、复制和下载。

协作理念、按工具接入、页面操作与日常工作方案见 [CoFlow 协作指南](docs/COLLABORATION_GUIDE.md)，覆盖 Codex、Claude Code、Cursor 与 Gemini CLI，附官方依据及相应 Skill 版本要求。

全 CoFlow 只安装一个 Skill，上报与 Todo 规则按需读取链接文档。Skill 与 HTTP API 使用绑定成员和团队的个人凭证，各模块权限分别授予；同一 `source_id` 持续更新原简报。

**Skill 1.1.0 协作规则：** 明确委托持续协作后，Agent 主动读取相关工作与反馈、推进获授权任务、向人说明协作或验收需求，并把实质进展同步回 CoFlow；复用已有授权，不在每个节点重复确认。单次上报仍保持单次范围。后台监控、外部 Agent 调度和未来 Calendar 操作需有相应授权与实际能力。

增强后的 Skill 上报具体工作时，也会复用或补齐进行中、已确认待办与已结束工作的 Todo，并关联简报。多次上报复用同一任务，已交付但待验收的保留待确认。这是客户端流程，保留用户明确仅上报及权限缺失时的处理；API 不会自动创建任务。

CoFlow Skill **v1.10.0** 从 1.0.0 开始独立计版。`metadata.version` 使用稳定版本号，覆盖入口及全部参考文件。修复问题递增补丁号，增加兼容能力递增次版本号，流程或配置出现不兼容变化时递增主版本号。单独发布应用不会改变 Skill 版本。手动更新自定义安装时，替换整套文件并保留项目关联与凭证。

[Agent Skill](skills/coflow/SKILL.md) · [CLI 使用指南](skills/coflow/references/cli.md) · [OpenAPI](docs/openapi.yaml) · [简报示例](docs/example-report.json) · [使用指南](https://github.com/Vic020/CoFlow/wiki/Home-zh-CN)

## 部署与备份

参见[部署指南](docs/DEPLOYMENT.md)：Docker 多阶段镜像、Caddy HTTPS、2C2G 资源预算与数据库备份／恢复演练。提供源码、自托管配置与独立的静态演示；不提供公共真实团队服务。

## 公开演示与自用部署

[GitHub Pages 演示站](https://vic020.github.io/CoFlow/)展示虚拟的 Flow Studio 团队。可筛选、查看日报与详情、试填简报和评论；操作只在当前页面内存中有效，刷新恢复示例，不向服务器上传。无需登录，不连接 Go、数据库或真实团队。请勿输入真实项目或个人信息。

0.2 离线演示包含六条 Todo 示例，覆盖待办、进行中、待确认与已完成，分别关联六条 Timeline 简报；可查看负责人、评论、交付链接与完成历史，并双向跳转。源码发布与部署结果分别验收。

**购买的服务器用于维护者自用的真实团队，与 GitHub 公开演示无关。** 自托管用户使用自己的服务和凭证；公开 Pages 不依赖、不代理或访问这些服务器。

Pages 使用独立构建标记静态导出；普通构建仍为 Next.js standalone + Go。详见 [Pages 部署说明](docs/GITHUB_PAGES.md)。
## 技术栈

| 层级 | 技术                                              |
| ---- | ------------------------------------------------- |
| 前端 | Next.js、React、TypeScript                        |
| 界面 | Tailwind CSS、shadcn/ui 组件模式、Radix、Lucide   |
| 后端 | Go、Gin                                           |
| 数据 | PostgreSQL、pgx、sqlc；本地演示可使用 JSON 持久化 |
| 接入 | HTTP API、OpenAPI、Agent Skill、Rust CLI、只读 MCP Client       |

## 项目结构

```text
CoFlow/
├── apps/
│   ├── web/          # Next.js 响应式界面
│   ├── api/          # Go API、存储实现、SQL 与测试
│   └── cli/          # Rust CLI
├── skills/           # Agent 上报规范
├── scripts/          # 资源同步与版本一致性检查
├── docs/             # 产品定义、开发指南、协议与预览图
├── CHANGELOG.md      # 更新日志
├── VERSION           # 当前版本：0.9.3
└── compose.yaml      # PostgreSQL 开发环境
```

## 开发与验证

```sh
npm run typecheck
npm run build
npm run test:api
npm run version:check
```

后端测试覆盖上报幂等、评论持久化、身份字段归属、作者更新边界及输入校验。当前验证范围和限制见[验证记录](docs/VERIFICATION.md)。

## 贡献

提交前请遵循[贡献与公开内容约定](CONTRIBUTING.md)，不要上传真实团队数据、凭证或本机验收记录。

欢迎提出问题、讨论方案与提交改进。提交变更时请说明解决的问题、界面或接口变化，以及实际完成的验证；涉及界面时附桌面或手机截图。

版本由维护者手动管理。普通功能、修复、构建和提交**不自动递增版本号**；变更记录到 [CHANGELOG.md](CHANGELOG.md)。版本更新规则见[版本管理](docs/VERSIONING.md)。

## 社区与项目入口

- [文档导航](docs/README.zh-CN.md)：使用、Agent 接入、开发、部署与排障。
- [Release](https://github.com/Vic020/CoFlow/releases)：版本说明与源码下载。
- [路线图](docs/ROADMAP.md)：0.2 Todo、0.3 Calendar、0.4 AI 助手、0.5 Context、0.6 数据统计的版本范围与验收标准。
- [Projects](https://github.com/users/Vic020/projects/1)：产品事项跟踪，版本规划以路线图文档为准。
- [Wiki](https://github.com/Vic020/CoFlow/wiki/Home-zh-CN)：基本使用指南。
- [Issues](https://github.com/Vic020/CoFlow/issues/new/choose)：Bug 与功能建议。
- [Actions](https://github.com/Vic020/CoFlow/actions)：自动验证；新工作流运行结果以 GitHub 实际状态为准。
- [安全说明](SECURITY.md) · [获取帮助](SUPPORT.md) · [贡献约定](CONTRIBUTING.md)。

## 许可证

本项目采用 [MIT License](LICENSE)。
