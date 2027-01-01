# 验证记录

以下按验收时间倒序记录结果。各节的版本、发布状态和限制均以当次验收为准。

## 0.9.3 发布验收（2027-01-01）

[Release v0.9.3](https://github.com/Vic020/CoFlow/releases/tag/v0.9.3) 对应源码 [`d9980bd24000e529284e40b2cd642fa1e6d76570`](https://github.com/Vic020/CoFlow/commit/d9980bd24000e529284e40b2cd642fa1e6d76570)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/53111540086) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/53112706303) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/53112730857) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/53112744922) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:d03d9537110ced45800c3caa8206e047e4a083b0848c79d46a348c5db3ddc538` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:5b71668827937145ac2ed323bbb9bd25c8823a6e13ac1a4cacbc26ce410e8302` |

## 0.9.2 发布验收（2026-12-28）

[Release v0.9.2](https://github.com/Vic020/CoFlow/releases/tag/v0.9.2) 对应源码 [`0bc8ea1385ce319b83d95c8bdf82ab03101bc0d1`](https://github.com/Vic020/CoFlow/commit/0bc8ea1385ce319b83d95c8bdf82ab03101bc0d1)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/52144503068) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/52146549149) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/52146567886) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/52146586506) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:763ff86c9dacdc77c2374cca30c096e105f1d735b649bd2e849e8d9e0cc94253` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:41890052b6f52e84b98710025c07c9b51da6a9af96fb1360391ecf9aae2596f7` |

## 0.9.1 发布验收（2026-12-27）

[Release v0.9.1](https://github.com/Vic020/CoFlow/releases/tag/v0.9.1) 对应源码 [`86476dca7355d97b85a2806bcb5e1d7cc97c7ce8`](https://github.com/Vic020/CoFlow/commit/86476dca7355d97b85a2806bcb5e1d7cc97c7ce8)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/52117196087) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/52130569221) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/52130588274) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/52130606863) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:60d09b9b2f416774696b75e6bfbe23f7124a45aeb31990ef628a74a9fe30e386` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:78a15a87cd2aa551e77ef842b3679157afe5c763aebe19ea314418f97424c10e` |

## 0.9.0 发布验收（2026-12-27）

[Release v0.9.0](https://github.com/Vic020/CoFlow/releases/tag/v0.9.0) 对应源码 [`e26e83dc9e0686f16d7b8f5d1773e492e977eb78`](https://github.com/Vic020/CoFlow/commit/e26e83dc9e0686f16d7b8f5d1773e492e977eb78)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/52075513751) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/52076707804) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/52076721086) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/52076734985) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:ee1b299b70e1e4ed48b4e43e930ce1b66d1eba840661677658867537c10bb6e1` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:8e8f0cb0608601c604475e12699750869871229dbe4d1364c4670d8c3ae81979` |

## 0.8.5 发布验收（2026-12-27）

[Release v0.8.5](https://github.com/Vic020/CoFlow/releases/tag/v0.8.5) 对应源码 [`5a5716dbf8966310b40341aed8b6e7c52f310cbb`](https://github.com/Vic020/CoFlow/commit/5a5716dbf8966310b40341aed8b6e7c52f310cbb)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/52046024227) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/52047190654) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/52047204394) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/52047219133) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:1f6a4a24d0ce64c4f2d5f8b9dd77b53292c6979d3138bff137c873df4d00aa3e` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:7967ac062468c4e4ccb0339ca2e2adab826ffc84a9a19af78e33e47fb3b04a2b` |

## 0.8.4 发布验收（2026-12-27）

[Release v0.8.4](https://github.com/Vic020/CoFlow/releases/tag/v0.8.4) 对应源码 [`5617c987827f61a1a5934e179f2c97a0cc504e70`](https://github.com/Vic020/CoFlow/commit/5617c987827f61a1a5934e179f2c97a0cc504e70)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/51960876912) 通过。

| 范围 | 验收结果 |
| --- | --- |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/51962000400) | Linux x64 和 macOS arm64 共四份附件下载及校验通过。在 macos-arm64 临时安装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/51962019655) | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 [Pages](https://github.com/Vic020/CoFlow/actions/runs/51962039240) | 正式站备份解码通过。正式站健康版本一致。71 项 HTTP 检查通过。两站各 11 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
| 浏览器 | 两站共 48 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:04b1bbc14184f418fa3e0a14d4a2f3e0f4025b56457445e20cfc1cbd0d8f697a` |
| WEB | `ghcr.io/vic020/coflow-web@sha256:edefc357a64858d66965240f703237cd1990dea61f0762e3dc76efb52dcc200a` |

## 0.8.3 工作区交互与 CLI、Skill 更新（2026-12-26）

[Release v0.8.3](https://github.com/Vic020/CoFlow/releases/tag/v0.8.3) 对应源码 [`4050c8b120b6b33e8a38b8682ba13cda10b29985`](https://github.com/Vic020/CoFlow/commit/4050c8b120b6b33e8a38b8682ba13cda10b29985)。[主分支 CI](https://github.com/Vic020/CoFlow/actions/runs/51943935616) 的 Web、三个 API 分组、Linux 和 macOS CLI 共六项通过。

| 范围 | 验收结果 |
| --- | --- |
| 本地 | 138 项 JavaScript 测试、6 项本地团队环境检查、23 项 Rust 测试、格式、Clippy、类型及双构建通过。Go 三组竞态检查覆盖 103 个 HTTP 用例及其余包。另验 CLI 与周期任务、排期、甘特、里程碑及跨空间权限联动。 |
| 界面 | 合成团队和离线演示共 46 个桌面与窄屏布局、11 组菜单交互、12 个延迟加载场景和 48 项 HTTP 检查通过。测试了快速切换、筛选、刷新位置和指标空值。复制回调用模拟剪贴板验证。 |
| 升级 | 同一隔离 PostgreSQL 17 数据库由 0.8.2 升级到 0.8.3，切回旧应用后再升级。29 个迁移摘要一致，会话、任务与简报关联、阻塞、日历及多日指标保留。 |
| [CLI 与 Skill](https://github.com/Vic020/CoFlow/actions/runs/51945236102) | 下载 Linux x64 和 macOS arm64 两组归档及校验文件，SHA-256 核对通过。macOS 临时安装返回 0.8.3。用该版本识别 1.7.0 原版 Skill，按正式标签升到 1.8.0，再次同步命中缓存。Linux 安装未在本机运行。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/51945374889) | 匿名读取 API 和 Web 镜像索引、Linux amd64 清单和配置，核对各层摘要、平台、版本和源码标签。 |
| 团队实例 | 备份完整解码，API 与 Web 按摘要切换。健康版本、运行镜像、29 项迁移、业务与配置保留、备份定时器及匿名权限边界核验通过。未调用付费模型或独立联网服务。 |
| [Pages](https://github.com/Vic020/CoFlow/actions/runs/51945291603) | 两站共 70 项 HTTP 检查，包含 Skill 入口、七份参考文档、更新清单、安装脚本与 OpenAPI。浏览器复核正式站匿名入口、公开文档与合成演示，演示未连接业务 API。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:6c0f376176cc0ea7618e8bc0ca1e1a1a371dc840e58e9df32f623f154e1e246a` |
| Web | `ghcr.io/vic020/coflow-web@sha256:6df584623d19e542a0cfef319c558d0abe71d685063928ead3f4adb050f6db5b` |

## 0.8.2 里程碑多日指标与 AI 对话排查（2026-12-20）

[Release v0.8.2](https://github.com/Vic020/CoFlow/releases/tag/v0.8.2) 对应源码 [`15debd437e64ffbeb5cf41e202e3759f9c1f32ab`](https://github.com/Vic020/CoFlow/commit/15debd437e64ffbeb5cf41e202e3759f9c1f32ab)。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/50586129806) 的 Web、三组 Go 与 PostgreSQL 竞态检查、Linux 和 macOS CLI 共六项通过。

| 范围 | 验收结果 |
| --- | --- |
| 本地 | Go 全套测试、三组竞态检查（103 个 HTTP 用例）、135 项 JavaScript 测试、6 项本地环境检查、9 项 Rust 测试、静态检查、类型检查和生产构建通过。用合成数据核对多日写入、回执、权限边界与中英文日趋势。用模拟即时和延迟响应验证桌面及 320px 窄屏的「执行记录」展开和排查入口。 |
| 升级 | 在独立 PostgreSQL 17 上用合成数据从 0.8.1 升级，切回旧应用后再升级。验证会话、任务与简报双向关联、阻塞和日历保留。演练范围是旧数据兼容，启用新字段后的回退须先核对增量。 |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/50587028256) | 下载 Linux x64、macOS arm64 归档与校验文件，两个归档的 SHA-256 分别与对应校验文件一致。macOS arm64 临时安装显示 0.8.2。用安装后的 CLI 验证 18 条 Milestone 命令。一份简报关联三天指标，重复提交后仍为三条，取最新值正确。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/50587077436) | 匿名读取两个 Linux amd64 镜像清单，核对平台、摘要、版本与源码标签。 |
| 团队实例 | 备份解码、应用摘要、健康版本、29 项迁移校验、配置保留及备份定时器通过。旧凭证保持原权限，未授权时里程碑接口返回 403。里程碑写入仅在隔离环境验证。 |
| [Pages](https://github.com/Vic020/CoFlow/actions/runs/50587054188) | 浏览器检查合成演示和团队实例匿名入口。演示未请求业务 API，里程碑提示在团队空间使用。两站合计 68 项 HTTP 检查，含 Skill 全套文件、OpenAPI、安装脚本与匿名访问边界。 |
| 外部依赖 | 未调用付费模型或独立联网服务。按既定范围保留模拟验证。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:ad3e34c5190e9891b2da0cbea4cfad3cfbd8ce4ea29cfb5db4f041e3a6950260` |
| Web | `ghcr.io/vic020/coflow-web@sha256:f63a861a75e2d6c4d6a03a407b9488c01d3761a5600ad779b7c881b0012e2214` |

## 0.8.1 里程碑、周期任务与 Agent 协作（2026-12-18）

[Release v0.8.1](https://github.com/Vic020/CoFlow/releases/tag/v0.8.1) 对应源码 [`bf5d0cac53ab0217a76d1feb480ecf9d8b3dfae8`](https://github.com/Vic020/CoFlow/commit/bf5d0cac53ab0217a76d1feb480ecf9d8b3dfae8)。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/50228702363) 的 Web、三组 Go 与 PostgreSQL 竞态检查、Linux 和 macOS CLI 共六项通过。

| 范围 | 验收结果 |
| --- | --- |
| 本地 | Go 全套、相关竞态检查、132 项 JavaScript 测试、6 项本地环境检查、9 项 Rust 测试、静态检查、类型检查和生产构建通过。桌面与 390px 窄屏分别检查里程碑展开、延迟加载和凭证权限。 |
| 升级 | 在独立 PostgreSQL 17 上用合成数据从 0.8.0 升级，切回旧应用后再升级。验证会话、任务与简报双向关联、阻塞和日历保留。演练范围是旧数据兼容，启用新字段后的回退须先核对增量。 |
| [CLI](https://github.com/Vic020/CoFlow/actions/runs/50229704268) | 下载 Linux x64、macOS arm64 归档与校验文件，两个归档的 SHA-256 分别与对应校验文件一致。macOS arm64 临时安装显示 0.8.1。18 条 Milestone 命令在隔离团队验证。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/50229770197) | 匿名读取两个 Linux amd64 镜像清单，核对平台、摘要、版本与源码标签。 |
| 团队实例 | 备份解码、应用摘要、健康版本、29 项迁移校验、配置保留及备份定时器通过。旧凭证保持原权限，未授权时里程碑接口返回 403。里程碑写入仅在隔离环境验证。 |
| [Pages](https://github.com/Vic020/CoFlow/actions/runs/50229744299) | 浏览器检查合成演示和团队实例匿名入口。演示未请求业务 API，里程碑提示在团队空间使用。两站合计 68 项 HTTP 检查，含 Skill 全套文件、OpenAPI、安装脚本与匿名访问边界。 |
| 外部依赖 | 未调用付费模型或独立联网服务。按既定范围保留模拟验证。 |

| 镜像 | 部署引用 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:23fb5063989d15ab0dc85cdab9bb5261f576dd9a07f61b6ed5f0a13b13d367f0` |
| Web | `ghcr.io/vic020/coflow-web@sha256:22f6d5cb73cf82450e210fdadec6220dfb48ce0c4671282c730c6beb07b55013` |

## Milestone API 与 CLI（2026-12-18，未发布）

- 使用临时 PostgreSQL、合成团队和本地编译的 Rust CLI 调用 Go 测试服务。逐条验证 18 条 Milestone 命令、4 期 Todo、日历节点跟随改期、按里程碑筛选甘特和状态回查。检查重复操作未新增任务，预演完成后没有业务记录。
- 核对无授权、只读、来源不可见、跨成员修改、重复计入简报和过期修订。凭证缺少来源权限时保留已有绑定。CLI 模拟旧服务时没有提交预演请求。未调用真实模型。

## Todo 周期排期与绑定（2026-12-18，未发布）

- 在独立 PostgreSQL 测试库和合成团队中验证，从甘特发起每周二、五重复的 Todo，生成四个独立任务，甘特显示一行四个可操作的期号。仅将其中两期绑定到运营里程碑，检查日期过滤、指标记录和移动端页签。指定日期模式另建三期。
- 从排期创建阶段并跟随单期，修改 Todo 后核对节点和排期日期一致。接口覆盖跨月移动、取消排期、固定历史观测日期、月末跳过、时区变化、权限、事务回滚和重复确认。AI 使用模拟模型，未调用外部服务。
- 下方的多步骤批次记录对应早期界面。当前操作入口和范围以[使用指南](SCHEDULING.md)为准。

## Milestone 与周期排期本地验收（2026-12-18，未发布）

- 侧边栏一级入口和独立路由 `/milestone`。本地生产构建连接隔离的 PostgreSQL 与合成团队，浏览器走查中英文界面。由 Calendar 带入日期，建立四期、每期三步的计划，生成 12 项 Todo。甘特同一步骤归行，展示 3 行任务与 1 行里程碑，保留 13 个可点选的排期条。另核对 Data 周期统计、Todo 回链、390px 小屏和 AI 面板展开时的布局。
- 核对软件发版的版本修改、任务绑定、Changelog 转团队 Context 并回绑，验证 DAU 目标记录与完成度。PostgreSQL 集成测试覆盖私有知识隔离、简报重复计数、历史补录、旧修订、改期冲突整批回滚、跳过及恢复。模拟模型经对话和确认接口执行，确认前无业务写入，重复确认不增发任务。未调用外部模型。
- 运行 Go 全套测试、两个 Milestone 专项集成测试、前端相关 77 项测试、TypeScript、文档及版本检查。实际支持范围见 [使用指南](SCHEDULING.md)。旧节点归并、长期滚动生成与线上环境均未验收。

## 0.8.0 发布后同步与验收范围调整（2026-12-15）

- [Wiki](https://github.com/Vic020/CoFlow/wiki) 已更新至 CoFlow 0.8.0、Skill 1.7.0。七组双语页面、侧栏和页脚从远端回读一致。抽查公开首页、快速开始、CLI 审批回查和路线图通过。
- [项目看板](https://github.com/users/Vic020/projects/1)已按验收记录调整。0.3 至 0.6 的六张历史卡已完成，重复专项草稿保留原清单后归档。[0.8 里程碑](https://github.com/Vic020/CoFlow/milestone/5)及两条功能议题均已关闭。0.9 和 0.10 继续沿用既有双周计划。
- [真实服务验收专项](https://github.com/Vic020/CoFlow/issues/1)按不再计划关闭。保留 DeepSeek 实测及模拟协议测试结果。GLM、OpenAI／Codex API 和独立联网服务未做真实账户验证，后续无需补测。本次同步未调用模型或联网服务。
- [跨版本专项](https://github.com/Vic020/CoFlow/milestone/1)剩余两项，分别跟踪[不同工具、成员和远程 MCP](https://github.com/Vic020/CoFlow/issues/2)与[异地网络、容量和恢复](https://github.com/Vic020/CoFlow/issues/3)。下文保留上线当时的检查结果。

## 0.8.0 CLI 协作、动态与审批回查（2026-12-15）

[Release v0.8.0](https://github.com/Vic020/CoFlow/releases/tag/v0.8.0) 对应源码 `5bd1ad83d134c405bb52ee094739c73407ba0727`。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/49353943859) 的 Web、三组 Go 与 PostgreSQL 竞态检查、Linux 和 macOS CLI 共六项通过。源码 CI 和 CLI 打包的 macOS 作业首次均因未分配到托管构建机而取消，单独重跑后通过。

| 范围 | 验收结果 |
| --- | --- |
| 本地回归 | 三组 Go 竞态测试覆盖 89 项 HTTP 用例。125 项 JavaScript 测试、6 项本地检查、7 项 Rust 测试及静态检查通过。桌面和窄屏检查覆盖延迟加载。 |
| 隔离联调 | 合成成员验证动态与关注、收件箱、任务指派与排期、讨论、交付与验收。原凭证可回查网页执行、拒绝和失败结果。重复查询没有重复执行。 |
| 升级与回退 | 在隔离 PostgreSQL 17 上从 0.7.7 升级到 0.8.0，保留迁移 028 回退应用后再升级。原会话、任务依赖、简报回链和日历记录均保留。 |
| [CLI 附件](https://github.com/Vic020/CoFlow/actions/runs/49357590938) | 下载 Linux x64 和 macOS arm64 两份归档及对应 SHA-256 文件，校验均通过。在 Apple Silicon 临时目录试装并核对版本。 |
| [镜像](https://github.com/Vic020/CoFlow/actions/runs/49357693898)与团队实例 | 核对源提交、版本和 linux/amd64 镜像摘要后部署。备份解码、配置元数据、28 项迁移、业务记录数量和备份定时器均通过检查。只读验收覆盖项目交接、变更、简报、任务与排期。未获动态权限的原凭证请求动态返回 403。 |
| [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/49357651828)与[离线演示](https://vic020.github.io/CoFlow/) | 两站共 58 项 HTTP 检查通过，包含页面、匿名接口边界与下载文件。浏览器核对 CLI 指南和离线演示的简报详情、Context 阅读及提取选择、Activity 总结入口。演示未请求真实 API。 |

本次上线未新增付费模型调用。GLM、OpenAI 和独立联网服务仍需真实配置验证。公开 Wiki 七组双语映射可用，首页和快速入门尚未反映 0.8 的审批流程。Projects 仍将 0.5、0.6 的历史条目列为待办。[动态与关注](https://github.com/Vic020/CoFlow/issues/8)和[审批回查](https://github.com/Vic020/CoFlow/issues/9)在核对时仍为打开状态。本次未修改这些外部记录。

| 服务 | 部署镜像 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:d782d651885162062ed9a83f8a941f59c26bec3ad99fc8980d6351d7077c0a5f` |
| Web | `ghcr.io/vic020/coflow-web@sha256:33b6ca1d100ae48a614c46cbc18da4ee19c3acc085af14f4eb7748b2ebf85da5` |

## 0.8 开发版 CLI 与真实模型专项验证（2026-12-15）

| 环境 | 验证路径 | 结果 |
| --- | --- | --- |
| 0.7.7 正式站 | DeepSeek `deepseek-flash`，Chat Completions | 合成指令触发只读日历查询，结果与工具记录一致。流式生成中暂停并恢复，逐项核对 60 个输出值，关闭流式后追问可引用前两轮的结果。已恢复流式设置。 |
| 0.7.6 本地模拟空间和开发版 CLI | `ai chat --prepare` 生成草案，核对账号、空间、路径和正文后通过登录会话请求真实模型 | Flash 生成的排期范围、任务修订号、交付简报关联任务及知识来源均符合预期。三项草稿均已取消，原任务未变。模型清单中的 `deepseek-v4-pro` 通过配置草案短回复验证，未改动默认配置。 |
| 0.8 开发版，隔离 PostgreSQL 和合成成员 | Rust CLI、Go 和 Next.js 联调 | 验证动态、关注、收件箱、指派、排期、评论、简报、日历、知识审核、任务完成与重开。网页执行、拒绝和只读请求均可用原凭证回查。模型配置不存在时，网页返回 404，连续两次查询均显示失败，回执不含对话正文。 |
| 0.8 开发版，模拟模型 | 登记 AI 请求、网页审批、状态轮询和重复确认 | 服务商限流并要求等待 60 秒时停止重试。连接超时后回执显示失败。短暂限流后自动重试一次成功。登记、轮询、重复确认和重放已完成请求均未额外调用模型。 |

本地旧版重放三项已取消请求时，接口均返回初始待确认状态。开发版让重放与历史会话共用已保存的操作记录，并修复带审批编号的 AI 对话在流式响应开始后失败仍被记为成功的问题。开发版修复仅在隔离环境验证。

[真实服务商验收](https://github.com/Vic020/CoFlow/issues/1)仍有未验证项。当前可用配置不含 GLM、OpenAI／Codex API 和独立联网服务。Tavily、DeepSeek、Exa、Firecrawl 的搜索与单页抓取仅通过模拟契约测试。未在线上主动制造超时或限流。暂停请求和模型配置验证未返回用量，无法据此核算总费用。

## 0.7.7 AI 总结恢复、回答排版与多任务确认（2026-12-14）

- [Release v0.7.7](https://github.com/Vic020/CoFlow/releases/tag/v0.7.7) 固定源码 `575d266325d8bcce9f318f808593c0271a643aa9`。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/49285297956) 的 Web、两平台 Rust CLI 和三组 Go race 与 PostgreSQL 检查均通过。
- 在隔离 PostgreSQL 上用合成账号从 0.7.6 升级、回退并再次升级，验证原会话、任务阻塞关系、简报回链和日历记录。新版本的提取预览返回对应来源并拒绝匿名访问。迁移保持 27 项。
- 使用合成数据和模拟模型响应，验证中英文界面、桌面与窄屏、快慢请求、总结分批重试与停止、跨页进度、流式 Markdown、代码复制和分享阅读。Go 集成测试覆盖同一回复中的多项确认、旧卡片恢复、幂等重放和其他修改引发的真实冲突。本地单组竞态检查达到 10 分钟超时，改用 CI 的三组划分后 87 项 HTTP 用例和其余包均通过。本次上线验收未调用付费模型，真实服务商兼容性和线上失败率变化仍需观察。
- [CLI 构建](https://github.com/Vic020/CoFlow/actions/runs/49286691599) 的 Linux x64 和 macOS arm64 归档从 Release 重新下载后均通过 SHA-256 校验。Apple Silicon 临时安装后，`coflow --version` 返回 `0.7.7`。
- [镜像构建](https://github.com/Vic020/CoFlow/actions/runs/49286788803)（第 1 次执行）的两个公开镜像已匿名核对索引、Linux amd64 清单、配置摘要、版本和源码。团队实例按摘要升级，备份完整解码、业务记录与配置保留、27 项迁移校验和及备份定时器检查通过。
- [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/49286747874) 后，在[离线演示](https://vic020.github.io/CoFlow/)用浏览器核对 AI 入口、Context 提取预览和全文阅读、Timeline 详情、排期月视图、Data 及 Activity 总结提示，未观察到业务 API 请求。团队实例核对登录边界，用 CLI 只读核对任务、简报、交接和排期。两站共 54 项 HTTP 检查通过，覆盖 Skill 全部参考文件、OpenAPI、安装脚本及匿名访问边界。
- Wiki 的七组双语页面均存在，路线图内容落后于仓库。[公开 Projects](https://github.com/users/Vic020/projects/1) 仍将 0.5 Context 和 0.6 数据统计列为 Todo。本轮未修改这两处。升级与回退见[版本说明](releases/v0.7.7.md)。

| 组件 | 镜像摘要 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:f4c5c530b91e249abda40524a67573040c41a550c48fced8553d32e411e56c3d` |
| Web | `ghcr.io/vic020/coflow-web@sha256:05f432fda4146665fc25a373c551baf96037676546edf3a25afc9f12c15ae575` |

## 0.7.6 AI 后台任务、排期与 Context 阅读（2026-12-14）

- [Release v0.7.6](https://github.com/Vic020/CoFlow/releases/tag/v0.7.6) 固定源码 `56ac6aad90e191e330bbc44236f741c4536f1249`。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/49144668585) 的 Web、两平台 Rust CLI 和三组 Go race 与 PostgreSQL 检查均通过。
- 在隔离 PostgreSQL 上用合成账号从 0.7.5 升级、回退并再次升级，验证原会话、任务阻塞关系、简报回链和日历记录。新版本的提取预览返回对应来源并拒绝匿名访问。迁移 027 新增后台任务表及个人用量设置。
- 使用合成账号和模拟响应，检查中英文界面、桌面与窄屏、慢响应、逐轮查看、刷新重连及暂停后继续。修复排期确认兼容性后，原有中断重放用例、Go 全量测试和 AI 相关并发检查通过。未在正式站触发付费模型，真实服务商兼容性和线上失败率变化仍需单独验证。
- [CLI 构建](https://github.com/Vic020/CoFlow/actions/runs/49145432965) 的 Linux x64 和 macOS arm64 归档从 Release 重新下载后均通过 SHA-256 校验。Apple Silicon 临时安装后，`coflow --version` 返回 `0.7.6`。
- [镜像构建](https://github.com/Vic020/CoFlow/actions/runs/49145482614)（第 1 次执行）的两个公开镜像已匿名核对索引、Linux amd64 清单、配置摘要、版本和源码。团队实例按摘要升级，备份完整解码、业务记录与配置保留、27 项迁移校验和及备份定时器检查通过。
- [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/49145461816) 后，在[离线演示](https://vic020.github.io/CoFlow/)用浏览器核对 AI 入口、Context 预览、Timeline 详情及 Activity 总结提示，未观察到业务 API 请求。团队实例核对登录边界，用 CLI 只读核对任务、简报、交接和排期。两站共 54 项 HTTP 检查通过，覆盖 Skill 全部参考文件、OpenAPI、安装脚本及匿名访问边界。
- Wiki 的七组双语页面均存在，路线图内容落后于仓库。[公开 Projects](https://github.com/users/Vic020/projects/1) 仍将 0.5 Context 和 0.6 数据统计列为 Todo。本轮未修改这两处。升级与回退见[版本说明](releases/v0.7.6.md)。

| 组件 | 镜像摘要 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:09acc68f96f7b642ac74616f8ce705bdada1f3610083795950bd400974b2cb20` |
| Web | `ghcr.io/vic020/coflow-web@sha256:10057a671fe47fce48ceb2086c6bb0f7028779a8c08438d87f0416aa500ebab7` |

## 0.7.5 AI 对话恢复与 Context 提取（2026-12-13）

- [Release v0.7.5](https://github.com/Vic020/CoFlow/releases/tag/v0.7.5) 固定源码 `e4e6be8f3141ab9eabe30baa012ee6aaa7f57b52`。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/49125411860) 的 Web、两平台 Rust CLI 和三组 Go race 与 PostgreSQL 检查均通过。
- 在隔离 PostgreSQL 上用合成账号从 0.7.4 升级、回退并再次升级，验证原会话、任务阻塞关系、简报回链和日历记录。新版本的提取预览返回对应来源并拒绝匿名访问。本版没有新增迁移。
- 用模拟响应检查桌面与窄屏、中英文界面、跨页进度和部分失败续跑。流式连接中断后能找回已保存的回复，手动重试复用原请求标识。32 秒延迟响应通过 Web 转发。未在正式站触发付费模型，真实服务商兼容性和线上失败率变化仍需单独验证。
- [CLI 构建](https://github.com/Vic020/CoFlow/actions/runs/49126214337) 的 Linux x64 和 macOS arm64 归档从 Release 重新下载后均通过 SHA-256 校验。Apple Silicon 临时安装后，`coflow --version` 返回 `0.7.5`。
- [镜像构建](https://github.com/Vic020/CoFlow/actions/runs/49126244948) 的两个公开镜像已匿名核对索引、Linux amd64 清单、配置摘要、版本和源码。团队实例按摘要升级，备份完整解码、业务记录与配置保留、26 项迁移校验和及备份定时器检查通过。
- [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/49126514435) 后，在[离线演示](https://vic020.github.io/CoFlow/)用浏览器核对 AI 入口、Context 预览、Timeline 详情及 Activity 总结提示，未观察到业务 API 请求。团队实例核对登录边界，用 CLI 只读核对任务、简报、交接和排期。两站共 52 项 HTTP 检查通过，覆盖 Skill 全部参考文件、OpenAPI、安装脚本及匿名访问边界。
- Wiki 的路线图和公开 Projects 的部分草稿落后于仓库，本轮未同步。升级与回退见[版本说明](releases/v0.7.5.md)。

| 组件 | 镜像摘要 |
| --- | --- |
| API | `ghcr.io/vic020/coflow-api@sha256:fe8f24e3c9e80aca58a4382c2e2faa96c164a72aebb2e643c53095e4c30422eb` |
| Web | `ghcr.io/vic020/coflow-web@sha256:312ced82b0a46ad6bbef86bcc8788a065001b7cd6aacb06ea4529092fa847c1e` |

## 0.7.4 Activity AI 总结与 Timeline 阅读（2026-12-13）

- [Release v0.7.4](https://github.com/Vic020/CoFlow/releases/tag/v0.7.4) 对应提交 `3e69b5233594349f0452a564ef5af4d3d5c6f1ea`。[源码 CI](https://github.com/Vic020/CoFlow/actions/runs/49112874858) 的 Web、两平台 Rust CLI、三组 Go race 与 PostgreSQL 检查全部通过。
- 在隔离 PostgreSQL 上从 0.7.3 的表结构和合成会话升级，验证登录时间回填、重复启动、旧客户端写入和默认关闭自动总结。统一 Context 与登录时间来源后，动态排序和登录区间回归通过。使用合成身份和模拟模型检查双语界面、跨空间隔离、分段重试、审阅与评论，覆盖桌面、窄屏和延迟响应。
- 从 Release 重新下载 [CLI 工作流](https://github.com/Vic020/CoFlow/actions/runs/49113539772) 生成的 Linux x64 与 macOS arm64 归档，两份 SHA-256 校验通过。Apple Silicon 临时安装后，`coflow --version` 返回 `0.7.4`。
- [API 和 Web 镜像](https://github.com/Vic020/CoFlow/actions/runs/49113581204) 可匿名读取，已核对镜像索引、Linux amd64 清单、配置摘要、版本和源码。团队实例按摘要升级，备份完整解码通过。26 项迁移校验和与源码一致，登录时间回填、业务记录数量、配置保留和备份定时器均通过检查。
- [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/49113943741) 后，在[离线演示](https://vic020.github.io/CoFlow/)打开并关闭 Timeline 详情、查看 Activity AI 总结的离线提示，未观察到业务 API 请求。团队实例用匿名浏览器核对登录边界，用 CLI 只读核对简报、任务、交接变化与排期。两站的 Skill 入口、全部参考文件、OpenAPI 和安装脚本逐一比对通过。匿名访问动态与总结接口时，团队实例返回 401，Pages 返回 404。
- 本轮未在正式站触发付费模型或执行审批。真实模型与联网、跨工具协作及异地网络与容量仍需专项验收。公开 Projects 看板仍含已发布版本的旧待办草稿，本次未同步看板和 Wiki。升级与回退步骤见[版本说明](releases/v0.7.4.md)。

## 0.7.3 Activity 与收件箱（2026-12-05）

- [Release v0.7.3](https://github.com/Vic020/CoFlow/releases/tag/v0.7.3) 固定源码 `14aff74a26c8eba7bdf912467fd5672575392d8f`。[发布提交的 CI](https://github.com/Vic020/CoFlow/actions/runs/47482433344) 六项检查全部通过，覆盖 Web、两种平台的 Rust CLI 和三组 Go race 与 PostgreSQL 测试。
- 从 Release 下载 [CLI 工作流](https://github.com/Vic020/CoFlow/actions/runs/47483018100) 发布的 Linux x64 和 macOS arm64 归档，分别核对 SHA-256。在 Apple Silicon 上用安装脚本装入临时目录，`coflow --version` 返回 `0.7.3`。
- [API 和 Web 镜像](https://github.com/Vic020/CoFlow/actions/runs/47483016897) 均可匿名读取。核对了镜像摘要、Linux amd64 平台、应用版本和源码提交。
- 团队实例按镜像摘要升级，迁移 025 和健康检查通过。[Pages 演示](https://github.com/Vic020/CoFlow/actions/runs/47483054673) 独立部署。两站的 Activity、Todo、Calendar、CLI 和 Docs 页面均可访问，CLI 指南和命令表与发布源码一致。匿名访问通知、动态和关注接口时，团队实例返回 401，离线演示返回 404。
- 历史任务评论无法唯一匹配时，通知打开所属任务。详见[版本说明](releases/v0.7.3.md)。

## 0.4.3 发布与 Pages 部署（2026-11-08）

- 发布源码 `eaccd951ebcdcb1e62f13c62f0d05b736db5f466`；[精确源码 CI](https://github.com/Vic020/CoFlow/actions/runs/42437461906) 的 Web 构建与 Go race／隔离 PostgreSQL 检查通过。[Release v0.4.3](https://github.com/Vic020/CoFlow/releases/tag/v0.4.3) 固定此提交；应用 0.4.3，Skill 1.4.0 不变。
- [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/42437967415) 成功；本机 HTTPS 直接核对六份规范下载与固定源码一致，`/api/v1/meta` 返回 404，保持合成离线演示边界。本轮未声称浏览器专项验收。
- [镜像构建](https://github.com/Vic020/CoFlow/actions/runs/42439356074) 成功。工作流提交 `d8ff5197cee5703cf83f198f66f014e7a0cd04c3` 比发布源码仅多验收文档；构建按固定 `v0.4.3` 标签校验、检出发布源码。匿名核验两份 OCI 内容摘要、amd64 平台及镜像配置的版本／源码标签均匹配，不将工作流提交误当成构建源码。
- 自用实例按固定摘要升级到 0.4.3，迁移 015／016 应用后总计 16。完整备份解码、业务数据保留、原主密钥、模型配置 ID／修订／验证时间及密文元数据保留检查通过；数据库／网关不替换，备份定时器、内部端口、HTTPS／未登录权限和六份规范下载验收通过。镜像拉取约 8.456 秒，应用切换及内部健康恢复约 2.404 秒。私有运维证据留在 Git 外。
- 75 项本地 JS、类型、文档／版本／diff 检查通过；迁移与真实服务商边界见[发布说明](releases/v0.4.3.md)。未创建真实 AI 配置、付费请求、定时任务或 MCP 连接；本轮未上报 CoFlow 或同步 Wiki／Projects。真实服务商与跨会话／容量专项保持独立验收。

## GitHub Actions 运行时与 Runner（本地 Unreleased，2026-11-07）

- CI、镜像、Pages 共 6 个作业固定 `ubuntu-24.04`；9 个直接依赖 Action 升级并锁定官方稳定发布的完整提交 SHA，JavaScript 运行时均为 Node.js 24。Pages 组合上传 Action 的底层 upload-artifact 同样核对为 Node.js 24。镜像 setup-node 显式禁用不需要的包管理器缓存，原权限、发布源校验和手动触发保持不变。
- YAML 解析、按固定 SHA 下载官方 action.yml 核对运行时／输入名、手动触发边界检查通过；4 项镜像工具与 8 项发布工具测试、文档／版本／diff 检查通过。本地未执行实际镜像构建或 Pages 部署，也未推送新源码，远端警告消除仍待新 CI 验证；应用 0.4.2／Skill 1.4.0 不变。

## 个人信息与 AI 设定分离（本地 Unreleased，2026-11-07）

- 账号菜单在“个人设置”下增加“个人 AI 设定”；原弹窗仅资料／密码，新独立弹窗仅模型服务／联网服务，保留账号级跨空间配置。助手个人模型、联网及旧链接进入新配置弹窗；不重复叠加个人信息窗。
- Playwright 合成身份确认菜单顺序、两个弹窗的页签完全分离、联网页可用且当前仅一个 Dialog；420px 视口下配置弹窗宽 388px、scrollWidth/clientWidth 均 386px，无横向溢出。助手联网入口直接选中独立弹窗的联网页。截图 `/private/tmp/coflow-personal-ai-dialog.png` 保持 Git 外。
- 类型、8 项多语言检查、文档／版本／diff 检查、隔离团队及离线演示 webpack 构建通过。本次仅 UI 与说明调整，不重复 Go／数据库回归；测试预览已清理，版本未变，未提交、推送、发布或部署。

## 独立联网服务（本地 Unreleased，2026-11-07）

- 新增迁移 016 与独立账号／团队联网配置，先验证搜索与抓取再保存，域隔离凭据、加密密钥、默认项与修订约束；不复制模型 Key。Tavily、DeepSeek、Exa、Firecrawl 的官方搜索／单页正文归一化，兼容不同对话模型。定时与离线演示保持禁用。
- 合成 transport 覆盖四家目标地址、认证头、限量参数、结果归一化、重复成功调用复用、已知模型密钥不进入搜索词、错误不回显；隔离 PostgreSQL race 验证验证不落库／保存不重复请求、账号跨空间、团队可见与编辑边界、其他用户不可使用凭据／证明、独立模型与联网密钥路由、成功重试不再请求、缺联网配置拒绝、在途修订变化拒绝提交、旧来源历史保留及无业务写入。
- 相关助手 HTTP 回归、迁移及单元 race 通过，75 项 JS、类型／多语言、OpenAPI YAML、文档／版本／diff 检查与隔离团队／离线演示 webpack 构建通过。浏览器合成接口验收无配置引导、个人联网页、验证前禁存／通过禁用验证、携证明保存、兼容模型搭配 Tavily、请求独立配置 ID、新对话关闭联网、团队入口和 420px 无横向溢出；未连接真实提供商或产生付费调用。
- 本地预览及一次性数据库已清理。合成截图 `/private/tmp/coflow-web-services-settings.png`、`/private/tmp/coflow-web-services-narrow.png` 不进入 Git。应用 0.4.2／Skill 1.4.0 不变；未提交、推送、发布、部署、上报或同步远端 Wiki／Projects。真实提供商账户、额度与目标站可达性仍需单独验收。

## 结构骨架加载（本地 Unreleased，2026-11-07）

- 工作空间首载及主要列表／列／月历／周历／甘特／设置使用共用骨架组件；助手管理列表与 AI 配置初读同样占位。已有内容刷新使用固定进度条，读取不再以旋转图标作为主要反馈；保存／验证等按钮保留局部操作状态。样式规范及 AGENTS 同步。
- Playwright 挂起合成请求验证 MCP 骨架显示、完成移除、说明与新建按钮位置变化 0px、无读取旋转 SVG；减少动态效果时骨架动画为 none。420px 下 Todo 首读无横向溢出；日历首读主区宽度前后均为 698px，右栏 x 均为 964px，月历刷新保留原网格且不重盖骨架。
- 75 项 JS、类型／多语言、文档／版本及 diff 检查通过，隔离团队与离线演示 webpack 构建通过；无 Go／数据权限变化，不重复数据库测试。合成截图 `/private/tmp/coflow-skeleton-mcp.png` 与 `/private/tmp/coflow-skeleton-calendar.png` 不进入 Git，测试预览已清理。应用 0.4.2／Skill 1.4.0 不变，未提交、推送、发布、部署或上报。

## 账号级个人 AI 设置（本地 Unreleased，2026-11-07）

- 左下角“个人设置”增加 AI 页签；助手个人配置入口打开同一弹窗，空间设置只显示团队共用配置。旧 `scope=personal` URL 兼容新入口。配置与个人默认项归属账号，聊天／业务／定时任务及显式模型选择仍按空间隔离。
- 迁移 015 专项验证旧个人配置的加密字节、ID、修订与验证记录保留，多默认项收敛，原空间删除后账号配置保留及迁移重复执行。接口专项验证切换空间后真实走合成模型调用、其他管理员不可读取／调用／修改／删除、团队配置和历史不可跨空间访问、旧关联密钥解密及保存后规范化、跨空间修改默认／删除；未调用真实服务商。
- 助手单元及迁移 race、现有全部助手 HTTP 回归和新增跨空间专项通过；75 项 JS、类型／多语言、文档／版本／diff 检查及隔离团队／离线演示 webpack 构建通过。Playwright 合成接口验收个人入口、切换另一空间后复用同一配置、旧链接、团队设置无个人切换项；420px 视口下编辑弹窗宽 388px、无内部横向溢出。
- QA 数据库与预览均已清理；截图 `/private/tmp/coflow-account-ai-settings.png` 不进入 Git。版本保持应用 0.4.2／Skill 1.4.0；未提交、推送、发布、部署或上报，线上仍运行已发布行为。

## 0.4.2 发布与部署（2026-11-07）

- 发布源码 `3ab538afa6c1584aab7f6e1fc1d59d908668f2f1`；[完整 CI](https://github.com/Vic020/CoFlow/actions/runs/42358331172) 的前端生产构建及 Go race／隔离 PostgreSQL 测试通过。[Release v0.4.2](https://github.com/Vic020/CoFlow/releases/tag/v0.4.2) 固定该源码，应用 0.4.2、Skill 1.4.0。
- [镜像构建](https://github.com/Vic020/CoFlow/actions/runs/42358968640) 成功；匿名读取 manifest，核对两份内容摘要与 linux/amd64 平台。自用实例按固定摘要仅替换 API/Web，数据库／网关与原加密主密钥保留；完整备份解码、数据数量、14 个迁移、备份定时器、内部端口、HTTPS／未登录权限及六份规范下载检查通过。镜像拉取约 7.238 秒，应用切换及内部健康约 2.210 秒；私有证据不进入 Git。
- 独立 [Pages 部署](https://github.com/Vic020/CoFlow/actions/runs/42359027541) 成功。当前本机浏览器／Node 直连 Pages 被关闭，未声称浏览器线上验收；改用既有实例的出站 HTTPS 独立验证六条公开页面、六份规范文件 SHA-256 与发布源码一致，API 返回 404，维持合成离线演示边界。检查点明确记录此核验网络，不把网络失败写成默认验证成功。
- 发布前修正发布工具测试的跨平台临时目录、路径规范化和独立 Git 身份；默认临时目录、`/tmp` 及无全局 Git 配置的本地测试均通过，最终源码的 Linux CI 也通过。无新增数据库迁移、付费模型／联网请求、真实 AI 配置、定时任务或 MCP 连接。本轮没有上报／Wiki／Projects 写入，真实服务商账号、跨会话及容量专项仍待独立验收。

## 统一异步反馈（本地 Unreleased，2026-11-07）

- 新增 `docs/UI_DESIGN.md` 并纳入 AGENTS 与双语文档索引：固定布局、读取槽位、150ms 延迟、刷新保留有效内容、身份隔离、按钮反馈、空态和无障碍要求。
- Playwright 以本地合成接口挂起 MCP 请求，比较加载中／完成后标题及说明的矩形：位置变化均为 0px，指示器为 absolute；快速切换模板／MCP 完成后无残留指示。420px 窄屏及减少动态效果模式下页面宽度为 420px，无横向溢出。
- 类型、多语言、文档、版本检查及 75 项 JS 测试通过；隔离团队与离线演示 webpack 构建通过。截图 `/private/tmp/coflow-loading-mcp-stable.png` 留在 Git 外；其他旧页面不视为已完成同等级专项验收。版本不变，本次未提交、推送、发布、部署或上报。


## DeepSeek 联网（本地 Unreleased，2026-11-07）

- 按 DeepSeek 中文官方 Search／Fetch 指南接入固定官方端点，使用当前已验证官方配置的原密钥；工具栏默认关闭，新对话／历史切换／配置切换恢复关闭。非官方地址、其他厂商、定时任务与合成演示不能启用。
- 每轮 3 次请求，搜索 5 条、短摘要／截断抓取、8 秒单次超时、失败停止且无自动重试；只抓当前搜索结果或用户提供的公开 HTTPS 目标，密钥只发送 DeepSeek。结果与网页按不可信数据处理；来源卡片、请求尝试数、轨迹单独记录，内部模块权限及确认卡保持。
- 合成接口及隔离 PostgreSQL race 验证搜索／抓取完整循环、关闭不联网、代理／定时拒绝、同已保存请求不重复计费调用、开关变化冲突、私有历史来源、无业务写入；单元验证响应脱敏、URL／参数校验、缓存、次数及失败保护。75 项 JS、类型／多语言、OpenAPI／文档／版本检查通过，隔离团队与离线演示 webpack 构建通过。
- Playwright 使用本地假配置／回复检查默认关闭、显式开启、外链过滤及 noopener／noreferrer、窄屏无溢出、非支持配置无入口及新对话重置。未连接真实模型／联网 API，也没有真实 Key 或付费调用；真实账户权限／余额／网络仍待单独验收。未提交、推送、发版、部署或上报，应用与 Skill 版本保持不变。


## AI 配置先验证再保存（本地 Unreleased，2026-11-07）

- 验证移到个人／团队配置表单；未验证时保存禁用，验证成功按钮显示已验证且禁用，列表移除重复验证入口。修改连接参数使结果失效，改名称／默认项保留验证；过期与在途改参不会解锁保存。验证不持久化草稿或密钥，保存复用服务端十分钟签名凭据，不重复调用模型。旧版保存／验证 API 保留兼容，已验证配置的旧验证端点不再重复请求厂商。
- 隔离 PostgreSQL／合成身份 race 通过：未保存配置不落库、改参／过期／伪造证明／跨身份和修订绑定、修改与重验、改名保留状态、个人隔离／共享管理权限、匿名拒绝、保留密钥不发往新地址以及上游错误脱敏。既有配置与模型列表隔离回归通过。
- Playwright 仅用本地假接口验证首次验证、验证失败、参数变化、过时响应、已验证列表与编辑状态；没有使用真实厂商 Key 或生成付费请求。74 项 JS、多语言／类型、文档／版本、OpenAPI 引用与 diff 检查通过，隔离团队 webpack 构建通过。
- README 中英、助手手册、OpenAPI 与生成下载已同步；应用与 Skill 版本不变，无数据库迁移，未提交、推送或部署。


## README 截图更新（本地 Unreleased，2026-11-07）

- 使用隔离的离线演示静态构建重新截图：Timeline、Todo、Calendar 排期、AI 助手待确认草稿，共四张 1440×960 PNG，逐张检查为合成成员／任务／简报及模拟助手回复，无真实凭证或私有服务内容。
- 中英文 README 共用新版主图与三个可展开模块预览；Git 与镜像允许列表仅新增这三张已审查图片，其他本机 QA 图片继续忽略。浏览器资源只访问本地静态源，没有 API 请求；文档、镜像规则测试、版本及 diff 检查通过。未提交／推送或部署。


## 发布工具优化（本地 Unreleased，2026-11-07）

- 新增默认 plan 的统一入口，独立选择 checks／push／Release／镜像／Pages／私服／报告，固定源码 CI、私有检查点与触发意图、续跑复用和脱敏输出；不自动改版本、暂存／提交或创建触发器。公开逻辑无真实实例或身份，私有连接及适配留在忽略目录。
- 8 项工具测试通过，包含一次性仓库与假 GitHub／Registry／hook 的全流程及续跑、未知触发不重发、身份／权限路径保护；私有适配另有 2 项合成测试验证动态部署参数和任务／报告去重。74 项仓库 JS、类型、文档／版本及 diff 检查通过。
- 实际只运行计划预览；没有连接服务器、推送、发布、部署或上报。GitHub CLI 登录已核验可用；首次真实执行仍须当次授权和现场验证。


## 0.4.1 发布与双环境部署（2026-11-07）

- 发布源码 `26f180d30e63011e7aabc8506b38e351ad0cbe48`，应用 0.4.1、统一 Skill 1.4.0；[Release](https://github.com/Vic020/CoFlow/releases/tag/v0.4.1) 与标签固定该提交。[精确源码 CI 42333092151](https://github.com/Vic020/CoFlow/actions/runs/42333092151) 全部成功，包含 PostgreSQL 完整 Go race（API 作业 7 分 47 秒）。66 项本地 JS、类型／多语言／文档／版本、隔离团队及演示 webpack 构建通过。
- [镜像 42333946877](https://github.com/Vic020/CoFlow/actions/runs/42333946877) 成功；匿名 manifest 内容摘要与构建 Summary 一致，包含 linux/amd64。API：`ghcr.io/vic020/coflow-api@sha256:7390150223b500b632d1a0141b31de7b4f90a643c8f018eadc08ed4b18bf828b`；Web：`ghcr.io/vic020/coflow-web@sha256:46444af36096c24f2d5e9eaa2221cc77671c9d4c6fa6451dadcecbcd1b530cf1`。
- 自用实例升级前完成服务器内数据库备份及完整解码检查，保留回滚配置和原加密主密钥；固定摘要只替换 API／Web，数据库／网关容器保持，既有数据计数未减少，14 个迁移及备份定时器正常。拉取 8.051 秒，切换及内部健康检查 2.534 秒；私有备份和操作资料不公开。
- HTTPS health 为 team／ok／0.4.1，应用路由成功，未登录任务及助手配置／历史／定时／MCP 仍拒绝访问。Skill 入口、四参考与 OpenAPI 下载逐字节匹配源码。既有浏览器会话打开线上助手，流式按钮为单行／nowrap；没有新建生产模型配置、定时任务或 MCP 连接。
- [Pages 42334014971](https://github.com/Vic020/CoFlow/actions/runs/42334014971) 从同一源码独立部署成功，六条页面路由与六份下载哈希通过，API 为 404；Chrome 可打开合成 Docs 并展示 Skill 1.4.0。公开演示不连接真实 API 或使用真实凭证。
- README 中英、发布说明、手册与本机忽略发布规则同步。该条为发布后的验证追加，不移动源码标签。真实厂商账户、外部 MCP、跨会话 Agent 与容量专项继续独立待验收；Wiki／Projects 本轮未修改。本机已安装 Skill 未被自动覆盖。


## AI 服务商与模型选择（本地 Unreleased，2026-11-07）

- 配置列表展示服务商；表单带出默认地址及经官方文档核对的模型建议，支持候选列表、自定义 ID 和手动获取服务端列表。查询不保存配置、不覆盖已选模型、不标记验证完成。
- 一次性 PostgreSQL 17 的独立 schema 模拟测试通过（含 race）：个人密钥隔离、团队配置维护权限、旧修订及变更地址／服务商拒绝复用密钥、未登录／Agent Token 拒绝、查询不修改配置。单元覆盖 ID 去重／排序、500 项截断、超长响应、非法地址和服务响应脱敏；助手包全量单元通过。
- 66 项 JavaScript、TypeScript、多语言、文档及版本检查通过；OpenAPI YAML 与本地引用通过。团队及 `/CoFlow` 离线演示 webpack 构建通过。
- 隔离本地构建的 Playwright 合成接口验证：点击获取更新候选但保留自定义模型；列表不支持时显示原因并保留建议；查询期间切换服务商，过时结果不会覆盖新候选。没有使用真实厂商密钥，也未创建真实模型配置或付费生成请求。
- 应用及 Skill 版本保持不变，未提交／推送／发布／部署；本次设置功能没有改变 Agent Skill 协议。


## Todo 验收与交接（本地 Unreleased，2026-11-07）

- 原 Todo JSON 增加可选验收配置与服务端状态，无额外数据库迁移；通过 todo-review-v1 发现能力。标准／验收人显式配置，客户端不能伪造决定、依据或时间。未配置的任务保留原完成流程。
- 提交／撤回由原维护者操作，通过／退回仅允许指定验收人；只读 Token、创建人和管理员不能借角色代替另一验收人决定。通过在同一事务完成任务，退回保留原因；重开重置当前批准，内容变化使待验收提交失效，历史快照保留原标准、依据和意见。
- 普通完成、拖列、列迁移、完成列属性变更和联合上报共用完成保护；联合上报失败无部分写入。验收人待处理范围和通知定位原任务，普通编辑权限不随验收身份扩展；重复动作不增加决定或重复通知。Timeline／Calendar 继续引用同一 Todo，验收本身不自动发布简报。
- 一次性 PostgreSQL 17／隔离 schema 完整 Go race 通过；覆盖伪造批准、角色／Token 边界、材料变更与旧修订、各完成路径保护、联合回滚、退回原因、提交版本、批准幂等、前后快照独立及重开。新增模拟模型 race 用例验证助手可准备／确认提交，但即使调用者本人是验收人、模型忽略参数约束，也不能通过该工具自动作批准决定。
- 66 项 JavaScript、多语言、TypeScript、版本／文档／diff、OpenAPI YAML 唯一键／本地引用和 Skill 官方校验通过。包含最终历史界面的隔离 webpack 团队版及 `/CoFlow` 离线演示构建通过；CI 新增验收演示回归步骤，未增加发布或部署触发器。
- Chrome 仅操作 3104 本页合成数据：配置标准及显式验收人→提交→退回并保留原因→补充依据再提交→通过并完成；原任务显示 Accepted／Done，历史页能展开旧退回前后快照及依据。英文界面无原始动作协议名；截图 `/private/tmp/coflow-review-accepted.png` 保持 Git 外。
- Roadmap、README 中英、协作指南、助手边界、OpenAPI、统一 Skill 和生成下载副本同步。应用 0.4.0／Skill 1.3.0 未递增；没有提交、推送、发版、部署、安装用户级 Skill、真实团队写入或外部同步，没有付费模型调用或自动化创建。测试数据库清理，3104 独立合成预览保留。
- 单验收人允许显式选择自己，不声称多人会签或强制职责分离。轻量依赖、持久委托、真实模型／实际 Coding Agent 联调、Context 与统计仍为后续范围。

## 协作闭环 P0（本地 Unreleased，2026-11-06）

- 新增迁移 014 与团队模式 `agent/changes`／`agent/context`；meta 以 changes-v1／context-v1 显式发现能力，旧服务继续使用原模块接口。变化流仅保存失效元数据，按模块读取权限过滤；游标绑定身份、项目和权限，首次空基线、分页续读，原／新项目均可接到改归属信号，不消耗人的未读状态。
- 指定项目／任务接续返回有限原始事实、近期讨论摘录、未结束且未转交的协作和相关节点；标明总数、截断、缺失权限及原对象链接。全文、历史与完整证据回原模块补读，不推断验收、授权或长期知识。
- 助手确认卡补齐移动、完成、重开、转派和评论。服务端解析真实任务／列／成员，清理模型伪造的展示字段；复用原 Todo 修订、看板修订、权限、历史及动作幂等。助手来源仅由进程内受信执行设置，网页登录和 Agent 身份不因此扩权。新增两个独立 v1 内置模板，原模板版本不改，定时模式仍不开放任务写工具。
- 独立 PostgreSQL 17／可丢弃 schema 完整 Go race 回归通过。覆盖跨团队／成员／模块权限、空基线与分页、无变化不产出、未提交事务阻塞增量读取、草稿确认前不写入、五类任务推进、人工修订冲突、重复确认与业务已提交但动作响应丢失后的重放；接续原对象链接和转派元数据的补充 race 用例通过。
- 64 项 JavaScript、TypeScript、多语言、文档／版本／diff 检查通过；OpenAPI YAML 重复键／本地引用及 Skill 官方校验通过。隔离 webpack 团队生产构建与 `/CoFlow` 离线导出通过，未覆盖原开发预览构建目录。
- Chrome 合成验收：创建草稿→确认原任务→完成确认卡显示原／目标列→确认执行→原 Todo 详情显示同一任务已完成；结果回链和新增模板与旧 v1 模板并存。仅操作本页合成内存数据，截图留本机临时目录，不进 Git。
- README 中英、Roadmap、协作指南、助手手册、OpenAPI、统一 Skill 及生成下载副本同步；应用 0.4.0／Skill 1.3.0 未递增。未提交、推送、发版、部署、安装用户级 Skill、更新远端 Wiki／Projects 或向真实团队上报；未调用真实付费模型、创建真实配置或定时任务。
- 真实厂商账户／外部 MCP 与两个实际 Coding Agent 跨会话验收仍独立待验，结构化验收、轻量阻塞、持久委托以及 0.5 Context／0.6 统计保持后续规划。本次 QA 数据库清理，原 3102 开发预览保留，3104 为独立合成验收副本。

## 0.4.0 发布、镜像与双环境部署（2026-11-06）

- [Release v0.4.0](https://github.com/Vic020/CoFlow/releases/tag/v0.4.0) 固定在 `dbec03cb083cd52f7f81ec530804802c8f08ab91`，应用 0.4.0、Skill 保持 1.3.0。[源码 CI 42150934485](https://github.com/Vic020/CoFlow/actions/runs/42150934485) 成功（5 分 43 秒），包含 Web 默认构建、Go 全量 race 与隔离 PostgreSQL。63 项本地 JS、类型／版本／文档检查、完整 Go race、团队与离线演示 webpack 构建通过。
- [镜像 42152123574](https://github.com/Vic020/CoFlow/actions/runs/42152123574) 成功；匿名 manifest 内容摘要与构建 Summary 一致，包含 linux/amd64。API：`ghcr.io/vic020/coflow-api@sha256:a77d1443a4863f2440a6979a73df4af60ba6e456de7aea0e8226d00227898416`；Web：`ghcr.io/vic020/coflow-web@sha256:366493b3d257e707762ebbb7cf8da8c8245020f1d2f77339ef98555e7b87ee27`。
- 自用实例升级前数据库备份完整解码，私有环境与回滚配置保留；固定摘要仅更新 API／Web，数据库／网关容器不变，既有数据计数未减少，13 个迁移及备份定时器正常。拉取 11.459 秒，切换与内部健康 3.056 秒。稳定加密主密钥在服务器私有环境与私有备份保存，没有输出或上传。
- 外网 health 为 team／ok／0.4.0；应用路由成功，未登录的原任务与助手配置／历史／定时任务／MCP 接口均拒绝访问。Skill、四参考文件和 OpenAPI 与发布源码逐字节一致。既有登录会话可打开助手，无共享配置时引导个人服务，设置页直接显示个人／团队范围。未创建生产模型配置、定时任务、MCP 连接或合成验收数据。
- [Pages 42152251047](https://github.com/Vic020/CoFlow/actions/runs/42152251047) 从同一源码独立部署成功。首页／Todo／Calendar／Docs／助手／设置路由和六份规范下载哈希通过，API 路径 404。Chrome 验收助手左栏历史及模板／定时任务／MCP 入口、定时列表在右侧直接展示、返回对话，演示明确不连接真实模型或执行定时任务。
- README 中英、助手手册、规划、OpenAPI、发布说明及本机忽略发布规则同步。该条为发布后补充验证，不移动源码标签；远端 Wiki／Projects 本轮未修改。真实提供商账号、外部 MCP 服务、真实 Agent 跨会话及容量专项仍需独立验收。

## AI 助手挤压式面板修正（本地未发布，2026-11-06）

- 按最终交互要求保留左侧 AI 助手独立页入口和右侧贴边入口；桌面面板占据右侧空间，主内容随展开／关闭收窄／恢复。面板宽度响应式限制为 320–440px，手机保留全宽显示。
- Chrome 合成验收：左侧入口存在；桌面面板宽 440px，主内容右边界与面板左边界同为 2064px；展开主内容宽 1854px，收起恢复 2294px，再展开并 Todo→设置切页后仍为 1854px、预留 440px，无额外宽度跳变。最新截图保留本机临时目录。

## AI 助手贴边入口（本地未发布，2026-11-06）

- 入口固定右侧中部，36px 宽；移除左侧主导航及标题栏重复入口，保留面板内展开独立页。面板覆盖显示，取消主内容 margin-right 变化。
- Chrome 合成设置页验收：主内容 x=210px、宽 2294px，标题 x=246px、y=61px；打开助手、打开／关闭配置弹窗以及面板保持展开时 Todo→设置切换，上述基准保持不变。关闭后入口 right=viewport=2504px，重新展开正常，页面无横向溢出。截图保留本机临时目录，不进 Git。
- 历史／定时／Skill／MCP 本轮仅整理计划，不创建自动化或外部连接。

## AI 助手首版本地实现（未发布，2026-11-06）

- 独立助手页、Timeline／Todo／Calendar 右侧面板、三个常见任务及团队／个人配置入口已实现；Go 保存加密 Key、隔离会话及待确认动作，复用原模块创建任务、修改排期、发布关联简报。新增迁移 012，应用版本保持 0.3.1、Skill 保持 1.3.0。
- 60 项 JavaScript 测试、类型检查、文档与版本检查通过。隔离 PostgreSQL 全量 Go race 回归通过；后续助手专项 race 补充核对配置与会话隔离、Agent Token 拒绝、取消、人工修订冲突、确认幂等、首轮请求恢复、已提交排期在确认响应丢失后的重放、已编辑草稿历史回读与配置选择。全部使用合成身份和模拟模型，无真实付费调用。
- 协议测试覆盖 Chat Completions 与 Responses，保留当前工具循环的 reasoning／加密 reasoning 项、稳定调用 ID，限制外部响应与步骤并脱敏上游错误；公网 HTTPS 及私网／重定向边界有单测。真实 DeepSeek／GLM／OpenAI 账户、余额与各型号兼容性仍待用户配置后验证，不声称厂商实测已完成。
- Chrome 合成演示验收：任务草稿确认后原 Todo 可见、排期原／新日期及取消、简报编辑草稿后确认发布并回链 Timeline，进度日历可见该原简报；独立页与侧面板继续同一会话。中英文界面及 390px 手机宽度无整页横向溢出，视口已恢复。隔离团队验收无配置时禁用发送、个人配置保存后仍待验证、团队列表不暴露个人配置；未向真实服务验证合成 Key。
- 隔离 webpack 团队生产构建和带 /CoFlow 前缀的静态演示导出通过，均包含 /assistant。临时团队网页／API 与一次性数据库已停止清理，合成预览保留在本机 3102；截图与 QA 材料不进 Git。
- README 中英、使用手册、规划、OpenAPI 和下载副本已本地同步。完整流式回复、其余原生协议、预算／费用统计及全模块管理仍未实现；未提交、推送、发版、部署、上报或同步远端 Wiki／Projects。

## 0.3.1 发布、镜像与双环境部署（2026-11-01）

- 应用 0.3.1、Skill 1.3.0；[标签与 Release](https://github.com/Vic020/CoFlow/releases/tag/v0.3.1) 指向 `9a6b84a70d92865d3686f5d82b77df58f88231c0`。[源码 CI 41286747069](https://github.com/Vic020/CoFlow/actions/runs/41286747069) 成功，Web 与 Go race／隔离 PostgreSQL 通过；57 项本地 JavaScript、类型／文档／版本检查及隔离双模式 webpack 构建通过。
- [镜像 41287042908](https://github.com/Vic020/CoFlow/actions/runs/41287042908) 成功，匿名 manifest 摘要与 Summary 一致且包含 linux/amd64。API：`ghcr.io/vic020/coflow-api@sha256:6180a16499befc9f638021cd667573f7a8ec9c1c99d22dcaa628f9349d9523e9`；Web：`ghcr.io/vic020/coflow-web@sha256:789ce2da3ddc09b61ec77f6977ff0ccf1c4a31651b368939af6a73c5db1981eb`。
- 自用实例升级前完整备份解码通过，保留回滚配置；固定摘要仅更新 API／Web，数据库／网关容器不变，既有数据计数未减少，11 个迁移与备份定时器通过。拉取 8.292 秒，切换及内部健康 2.370 秒；外网 team／ok／0.3.1、应用路由及未登录任务接口 401 均通过，Skill、四参考文件和 OpenAPI 六文件与源码逐字节一致。既有浏览器会话可打开 Calendar 三个入口；未向真实团队写入验收数据。
- [Pages 41287068129](https://github.com/Vic020/CoFlow/actions/runs/41287068129) 从同一源码独立部署成功；首页／Todo／Calendar／Docs 与六文件哈希通过，API 路径 404。线上 Chrome 核对日历内简报详情及关闭后留在日历、紧凑甘特入口（按钮实测 27px）、日期范围预填与周历 08:00–09:00 时间范围预填，均取消草稿；无真实 API／账号／数据库。
- README 中英、发布说明、使用手册和本机忽略发布流程已同步。追加验证文档不移动发布标签；Wiki／Projects 本轮未修改，未额外上报。真实 Agent 长期试用、异地网络与历史容量专项仍独立待验。

## 周历时间块拖选（本地未发布，2026-11-01）

- 空白小时列支持鼠标／笔拖选，实时显示蓝色时段及起止时刻；六像素门槛区分点击与拖动，半小时对齐、端点独占、反向范围整理与午夜截断，保存前只生成草稿。保留触屏滚动、普通选日、双击及条目点击；Esc 取消选区与在途手势，方向键／Shift／Enter 可完成键盘选择。
- Chrome 合成验证：拖选 08:05–10:20，预填 08:00–10:30，确认保存后排期周历出现同一时段；键盘选择显示 08:00–10:30，Enter 预填完整范围，Esc 取消不打开弹窗。范围／时区／模式变化清除旧选区，夏令时不确定端点仍要求人工明确。
- 57 项 JavaScript、类型／文档／版本检查，以及隔离 webpack 团队构建和 `/CoFlow` 演示静态导出通过；应用 0.3.0、Skill 1.3.0 不变。本轮只本地实现和合成验证，无真实业务写入、提交、发版、部署或上报。

## Calendar 快捷创建与甘特选区（本地未发布，2026-11-01）

- 月历空白日期、周历日期／全天区和小时网格双击预填节点；小时按展示时区向下对齐半小时。夏令时重复／不存在时刻保留未解析时间并要求明确选择，创建仍须确认保存，不生成进度简报。
- 甘特任务／项目列底部“+”展开一条创建行；指针捕获支持拖选连续日期，含首尾且允许反向选择，取消手势不写入；方向键移动、Shift 扩选、Enter 创建、Escape 清选区。使用原节点弹窗、API、修订及来源权限。
- Chrome 合成验证：双击 11 月 4 日预填当天；周历 10:15 附近预填 10:00–10:30；拖选 11 月 2–5 日预填四天并成功保存，创建行收起；键盘选择 11 月 2–5 日不自动写入，Enter 可预填范围。隔离浏览器来源首次显示提示，刷新后不重复。
- 55 项 JavaScript、类型／文档／版本检查，隔离 webpack 团队构建及 `/CoFlow` 静态演示导出通过；临时提示验证服务已停止。应用保持 0.3.0、Skill 保持 1.3.0。临时合成预览与真实团队隔离，截图和 QA 副本不进 Git；不提交、不发版、不部署、不上报。

## Calendar 内简报详情（本地未发布，2026-11-01）

- 月历标题、周历时间点、当日列表及节点关联统一在 Calendar 内打开居中简报详情，复用 Timeline 组件；支持阅读、评论与编辑。URL 保留日期、视图、项目／领域／成员及节点上下文，关闭仅移除 report，详情请求即时读取，晚响应不会更新已关闭弹窗。公开演示补齐合成详情读取，不访问真实 API。
- Chrome 合成验收：日历直达详情、发表评论与回读、关闭后选日保留、周历原地打开、取消编辑及浏览器返回关闭；Timeline 原详情仍可用。新增 URL 上下文与演示详情／讨论／任务关联测试，全部 52 项 JavaScript、类型／文档／版本检查，以及隔离 webpack 团队构建与 `/CoFlow` 合成演示静态导出通过。截图只留本机忽略位置。
- 保留前一轮缓存和整格点击优化。应用仍为 0.3.0，Skill 仍为 1.3.0；本轮不提交、不发版、不部署、不上报。

## Calendar 加载与整格选日优化（本地未发布，2026-11-01）

- 完整分页日历视图与普通读取共用身份／团队／角色隔离的 10 秒内存缓存、请求去重和写入／刷新／跨标签失效；同步读取命中快照。同月换日保留计数与预览，当前日期明细独立，旧请求不覆盖新日期。无持久浏览器或服务器缓存新增。
- 仅本机忽略副本的合成数据读取加入 3 秒延迟：加载期间保留 5 条月历预览，网格顶部位置保持 328.30px，右侧刷新位置出现状态动画；切回缓存日期无需等待，在途旧请求结束后仍保留所选日期。月历底部空白点击可选日；简报链接仍独立打开。首次 Calendar→Timeline 回链在列表就绪后定位详情，不再误报不存在。
- 50 项 JavaScript、类型、文档及版本检查，以及隔离 webpack 团队构建与 `/CoFlow` 静态导出通过；390px 合成视口无整页横向溢出，临时视口与慢网服务均已恢复／关闭。应用保持 0.3.0、Skill 保持 1.3.0。未提交、发版、部署或上报；3 秒延迟只存在本机合成验收副本，不进入产品代码。

## 0.3.0 发布、镜像与双环境部署（2026-11-01）

- 应用 0.3.0、Skill 1.3.0；[标签与 Release](https://github.com/Vic020/CoFlow/releases/tag/v0.3.0) 指向 `0fab1500b8ce11a40011c3b732f73c64e6c32d1e`。[发布提交 CI 41278999310](https://github.com/Vic020/CoFlow/actions/runs/41278999310) 成功，Web 与 Go race／隔离 PostgreSQL 均通过；49 项本地 JavaScript、类型、文档、版本及双模式 webpack 构建通过。
- [镜像 41279380813](https://github.com/Vic020/CoFlow/actions/runs/41279380813) 成功，匿名 manifest 摘要与 Summary 一致，包含 linux/amd64。API：`ghcr.io/vic020/coflow-api@sha256:8db615d1bd465f5eb1db85ddd0f298ac08442aa864736fc4c5db7ed56aed3103`；Web：`ghcr.io/vic020/coflow-web@sha256:5b34d8f9ce876650d40c9ee84b89147f756acecf8366916d0d93ba75cbf6ed35`。
- 自用实例升级前完整备份解码核验，保留回滚配置与旧摘要；仅替换 API／Web，数据库／网关容器保持不变，既有数据数量保留，迁移 011 与备份定时器通过。镜像拉取 11.584 秒，切换及内部健康 2.591 秒。外网 team／ok／0.3.0，未登录身份和任务接口为 401，Skill 入口、四参考文件和 OpenAPI 六文件逐字节匹配；既有登录会话可打开 Calendar 三个一级入口，无错误提示。未写合成任务到真实团队。私密运维依据保存在本机忽略目录。
- [Pages 41279391479](https://github.com/Vic020/CoFlow/actions/runs/41279391479) 从同一源码独立部署成功；线上浏览器核对合成周视图、小时排期、右上角小月历与三个一级入口。首页／Todo／Calendar／Docs 可达，六文件哈希匹配，API 路径为 404。无真实身份、凭证、数据库或业务后端。
- README 中英、发布说明、日历手册及本机忽略的发布流程已同步。Wiki／Projects 本轮未改动；真实多工具 Agent 长期试用、异地网络与历史容量专项仍单独待验证。部署证据追加提交与发布源码分别记录，不移动标签。

## Calendar 本地实现与联合验证（未发布，2026-11-01）

- 后续统一工作范围：项目／领域／成员集中到 Timeline、Todo、Calendar 顶栏，移除重复公共控件；页面状态／来源等与“重置本页”保持独立。新增 4 项筛选测试，连同既有测试共 44 项通过，覆盖 URL 与详情参数保留、显式重置、异常存储和账号／团队切换不继承旧身份筛选。
- 浏览器合成验证：Calendar 选“使用指南”后切到 Todo 仅显示对应任务；成员 Dan 在 Todo 中标明负责人，进入 Timeline 明确变为上报人并筛出对应原简报。更改 Agent 再重置本页后公共选择保留；刷新与返回恢复工作范围。390px 手机顶栏三项同排，未发生整页横向溢出。筛选只在浏览器本标签恢复，不修改权限、分配任务或同步为账号设置。

- 新增默认上报月／周历、按日计数及最多三条标题预览、日期明细和原始 Timeline／Todo 链接；Todo schedule 与截止日期、完成状态分别维护。独立阶段／Big Day／版本节点及甘特共用团队身份、修订、幂等和审计，业务版本计划不触发软件发布。
- 完整 Go 回归在本机一次性 PostgreSQL 17 合成数据库通过；额外执行 Go race 回归。日历集成覆盖 reports:read 单独读取、任务／节点权限隔离、跨团队拒绝、无权引用及历史脱敏、幂等重试、过期修订、归档恢复、软删除计数、改期不改变任务流程／截止日期。205 条相同时间上报的 200＋5 分页没有重复或截断。
- 49 项本地 JavaScript 测试通过，含共享筛选、Calendar、既有缓存、Skill Prompt、演示、i18n 与镜像规则；时区样例覆盖跨月／跨年、日期型不漂移、23／25 小时夏令时日、重复／不存在的本地时刻、午夜跳时和被跳过的日期。TypeScript、文档、版本一致性及 OpenAPI YAML／本地引用检查通过。
- 隔离副本完成团队生产构建与带 `/CoFlow` 前缀的公开演示静态导出，包含 `/calendar`。公开演示仅使用浏览器内的合成任务、简报与节点，不接入真实团队 API、账号或数据库。
- 浏览器核对中英文上报／排期、甘特、独立节点创建、任务先读后改、保存后甘特同步及截止日期不变；390px 手机宽度无整页横向溢出，甘特仅在容器内滚动。键盘方向键移动后选日和焦点均到达目标日期。浏览器截图与构建输出仅留在本机验证环境，不进入 Git。
- 功能、迁移、README 中英、Docs 工作手册、统一 Skill Calendar 参考文件和 OpenAPI 已本地同步。应用仍为 0.2.3、Skill 仍为 1.2.0；本次没有提交、推送、发版、部署或同步远端 Wiki／Projects。真实团队多工具／跨日 Agent 长期试用、生产容量与网络加速比例尚未验证，不能用合成 API 测试代替。

### 周视图与入口优化（本地未发布）

- 一级进度／排期／甘特与旧链接兼容；七天小时网格区分全天、截止节点、时间范围和简报时间点，桌面右上小月历支持切月与选日定位。重叠排列、跨午夜、夏令时跳时／重复时段、ISO 周数跨年均有回归测试。
- Chrome 合成演示核对小时排期、全天区与时间栏层级、进度周内全部简报、小月历跨周跳转和直接甘特入口；390px 视口无整页横向溢出，七天网格在容器内滚动。恢复桌面视口并保留本地预览。
- 49 项 JavaScript、TypeScript、文档与版本检查通过；隔离 webpack 团队生产构建及 `/CoFlow` 公开演示静态导出通过。应用及 Skill 版本不变，无远端发布或部署。

## 0.2.3 发布、镜像与双环境部署（2026-10-29）

- 应用 0.2.3、Skill 1.2.0，标签及 [Release](https://github.com/Vic020/CoFlow/releases/tag/v0.2.3) 指向 `a79223d393284d46cbbbf548245e0a0dd244df86`；[精确源码 CI 40735643923](https://github.com/Vic020/CoFlow/actions/runs/40735643923) 成功，含云端默认生产构建、Go race 和隔离 PostgreSQL。37 项本地测试、类型／文档／版本检查及隔离 webpack 构建通过。
- [镜像构建 40736550062](https://github.com/Vic020/CoFlow/actions/runs/40736550062) 成功。匿名 manifest 摘要与 Summary 一致，均包含 linux/amd64；API 为 `ghcr.io/vic020/coflow-api@sha256:95fbd6706bfcf62f82e590696d828b5c9709bf22eaad0142dc480b6b1d6f4597`，Web 为 `ghcr.io/vic020/coflow-web@sha256:6cec1b9d9c93de7e87096545338e9130103c925beeff4ea6d17ea210ba0c9fa7`。
- 自用实例升级前完成备份和完整解码检查，保留回滚配置及旧镜像；固定摘要仅更新 API／Web，数据库／网关容器不变，数据和任务数量未减少，10 个迁移、端口边界及备份定时器核验通过。拉取共 7.771 秒，切换及内部健康 2.38 秒。外网 HTTPS health 为 team／ok／0.2.3，应用路由可达，未登录身份和任务接口为 401；既有网页登录可进入新版凭证页，权限说明可见，未创建或撤销真实凭证作测试。Skill 四文件及 OpenAPI 与源码逐字节一致。私有地址、数据数量和运维细节只记录在本机忽略目录。
- [Pages 40736666663](https://github.com/Vic020/CoFlow/actions/runs/40736666663) 使用同一源码构建部署成功。独立出站 HTTPS 核验首页、Todo、Docs 及五份静态下载哈希，无真实 API 后端；本机 Chrome 访问演示域名仍遇到连接关闭，未将其记为浏览器线上验收通过。公开演示始终仅使用合成数据。
- 发布说明和下载副本随源码更新；后续验证记录追加提交与发布源码标签分开，不移动已发布标签。真实 Agent 跨午夜专项验收仍留待试用，不将文档规则或 Prompt 测试描述为已跑过真实跨日协作。

## 0.2.3 本地验收：凭证能力与安装提示词（2026-10-29）

- 跨天上报规则补充：核对当前日报使用 `created_at`，同 source_id 的服务端 upsert 保留创建时间；规范、生成提示词和使用文档统一为跨上报日期有新进展时新建简报、复用任务，旧简报补正／重试保留原标识，无变化不空报。19 项既有 Agent Prompt／多语言测试及文档／版本检查通过，真实 Agent 跨午夜场景仍待试用验收，未为验证规则制造线上简报。

- 凭证能力判定与安装授权相关测试 11 项、多语言 8 项、类型／文档／版本检查通过。凭证按真实 scopes 区分，不推断凭证或本机 Skill 版本；升级入口只预选表单，仍需用户签发。
- 隔离副本的 webpack 生产构建通过。默认 Turbopack 构建受当前本机进程绑定端口权限限制失败，未将其记为通过，也未修改正式构建配置。
- 浏览器使用独立回环 fixture 和合成身份验证：仅简报／仅任务出现联动权限建议，任务与简报都有读写权限及只读凭证不出现该建议；点击配置后列表数量不变，合成签发后安装提示词声明实际 scopes。替换授权默认未勾选，勾选后只授权对应本机凭证替换；提示词默认单目标，不自动多报，不附带自动化建议。
- 单目标为通用默认，多目标仅为明确启用的私有项目偏好；真实身份、目标和凭证不写入仓库。本地验收未操作线上业务数据。发布版本为应用 0.2.3、Skill 1.2.0；远端证据见上节。Skill 的通用校验脚本因本机缺少 PyYAML 未运行，已另外核对原有 frontmatter 和参考文件路径。

## 0.2.2 发布、镜像与双环境部署（2026-10-28）

- 优先级边框在合成演示中验证：无／低／中／高分别计算为透明、`#3b82f6`、`#eab308`、`#dc2626`，宽度均为 3px；原有文字与卡片操作保持可用。临时无／低优先级示例仅在本地演示内存，未写入真实团队或提交到 Git。
- 应用版本 0.2.2，Skill 保持 1.1.0，无新增迁移。35 项本地测试、类型／文档／版本检查通过；[精确源码 CI 40706191362](https://github.com/Vic020/CoFlow/actions/runs/40706191362) 全部成功（含 Go race 与隔离 PostgreSQL），提交 `c9ac58f98fe82b2f6355317869639daa0ea7f38e`。标签及 [Release v0.2.2](https://github.com/Vic020/CoFlow/releases/tag/v0.2.2) 指向该源码，附件仅为源码归档。
- [手动镜像构建 40707141804](https://github.com/Vic020/CoFlow/actions/runs/40707141804) 成功，匿名 GHCR 清单与摘要、linux/amd64 核验通过。API 为 `sha256:a06301c2378570545de8144afd60b219940903dc898323bc1663e3e6e0978797`，Web 为 `sha256:d868f9a81e41fbf463ff8c3facf4bb003726cf7c6836d1e5ad7210c8e8ba00ba`。
- 自用服务器升级前完成数据库备份和完整解码，保存回滚配置及旧镜像；仅替换 API/Web。现有数据与任务数量未减少，数据库／网关容器、10 个迁移、私有端口边界及备份定时器核验通过；未写入合成任务或修改真实团队内容。
- 外网 HTTPS health 为 team／ok／0.2.2，首页、Todo、Docs、凭证和设置可达；未登录的身份／任务接口返回 401，Skill、参考文件和 OpenAPI 与规范逐字节一致。既有浏览器会话仍可进入真实 Todo，Docs 入口可用。私有域名、回滚路径、数据数量和截图仅保留在忽略目录。
- [Pages 部署 40707090708](https://github.com/Vic020/CoFlow/actions/runs/40707090708) 成功，源码同上。浏览器核验六条合成任务、高／中优先级红／黄 3px 边框、Docs 和 Skill 1.1.0 四文件展示；页面与规范哈希检查通过，无后端边界返回 404。README 中英增加公开 Docs 直达入口。
- Wiki 提交 `9119b29` 同步了中英 0.2.2 版本、配色与部署状态；[Projects 0.2.2 交付项](https://github.com/users/Vic020/projects/1?pane=issue&itemId=286138561) 已记录本地／CI／镜像及双环境验收依据并置为 Done。规划中的功能仍保留未完成。
- 本次也将 0.2.1 的 Docs、Skill 1.1.0、内存缓存和并行加载首次部署到两个环境。缓存的权限／失效边界由测试验证，实际用户网络的整体加速比例未量化。发布后验证记录更新在 main，不改写既有版本标签。

## 0.2.1 发布与 GitHub 同步（2026-10-28）

- 本地 9 项缓存／分页／请求传输测试通过，覆盖 10 秒过期、去重、快照隔离、有限内存、身份／角色／会话切换、写入失败、跨标签失效、401 及 200 条以上任务的完整分页；新测试加入 CI。
- TypeScript、8 项 i18n、9 项 Agent Prompt、5 项公开演示、文档／版本与 diff 检查通过。团队生产构建和 `/CoFlow` 前缀静态导出均在隔离副本完成，未停止用户原有开发服务。
- 合成浏览器验证 Docs 独立阅读、目录跳转、提示词复制、Skill 四文件展示及标签键盘操作；桌面与 390px 手机无页面横向溢出。Todo 新建后立即可见，切换 Timeline 再返回保留新数据；重新加载恢复合成演示基线。
- 应用版本 0.2.1，Skill 1.1.0；规范下载副本与入口／三份参考文件一致，升级不扩权，不新增数据库迁移或后台调度。
- 线上只做过无认证性能读取：静态资源已有 CDN 缓存，业务 API 使用 no-store，网络与串行请求会叠加等待。测量环境与真实用户网络不同，不宣称已验证生产加速比例。测试和运维原始记录仅保存在忽略目录。
- 源码 `d2f023dc8e6bafc127754a940ba7ab89273c7c11` 已推送 main，标签 v0.2.1 指向该提交；[发布提交 CI 40670199565](https://github.com/Vic020/CoFlow/actions/runs/40670199565) 的 web、api 均成功，包含 Go race 与隔离 PostgreSQL 回归。本机未重启既有阻塞的 Docker／数据库服务，完整 Go 验证以该云端结果为依据。
- [v0.2.1 Release](https://github.com/Vic020/CoFlow/releases/tag/v0.2.1) 已发布并标记 Latest，页面核对标签、精确源码、CI 链接、双语说明和两个 GitHub 源码归档；没有附本机 QA、私有数据或凭证。
- Wiki 提交 `c7c0157` 已推送，更新 Home、Quick-Start、Agent-Reporting、Team-Collaboration、FAQ、Roadmap 的中英页面及侧栏／页脚，共 14 文件；线上中英 Home 已核对版本、Skill、Docs 与部署边界。
- [GitHub Projects](https://github.com/users/Vic020/projects/1) 四个既有 0.2 工作包按验收依据移至 Done，补充 CI 和验证链接，详情要求同步为居中阅读。新增 [0.2.1 交付项](https://github.com/users/Vic020/projects/1?pane=issue&itemId=285865227) 并记录验收通过；新增 0.4 AI 助手、0.5 Context、0.6 统计规划，含未勾选验收与源文档链接，保留 Todo。真实 Agent 试用、容量验收及其他未实现规划未被改为完成。
- 本轮没有发布新镜像，没有部署 GitHub Pages 或私有实例。已发布源码与已运行实例分别记录，生产加速比例尚未验证。

## 0.2.0 自用实例与公开演示部署（2026-10-27）

- 维护者明确指定同时更新自用服务器与 GitHub Pages，两个环境分别部署、验收。
- 自用实例部署已验证的 v0.2.0 API/Web 镜像摘要：升级前在服务器备份数据库并完整解码核验，保留原镜像和私密 Compose 供回滚；仅替换应用容器，数据库／网关容器和证书、环境配置保持不变，既有数据数量保留，10 个迁移及备份定时器核验通过。实例地址、备份和回滚路径只保存在私有运维清单。
- 外网 HTTPS health 为 team 模式、status=ok、version=0.2.0，首页、Todo、凭证与设置页面可达；未登录访问身份和任务接口均返回 401。Skill 入口、三份参考文件和 OpenAPI 与规范源逐字节一致。现有浏览器登录会话可进入真实团队 Todo，未写入演示任务或修改真实团队内容。
- [Pages 部署 40493602382](https://github.com/Vic020/CoFlow/actions/runs/40493602382) 成功，源码为 `5d863b0077a98b58c4caccf297b1f4692e687914`。线上浏览器验证六条任务、四列、居中阅读详情、任务→简报→原任务双向跳转、新建方式分类及 Skill 1.0.0 展示；公开演示继续使用独立合成数据。
- Pages 首页、Todo 直达、Skill 入口及三份参考文件、OpenAPI 静态下载通过 HTTPS 核验，文件哈希与规范相符，API 路径返回 404。本机 curl 到 github.io 出现 TLS 连接错误，浏览器 HTTPS 正常，静态文件核验改由实例网络完成，未关闭 TLS 或改动安全配置。
- 中英文 README 增加 Todo 演示直达入口；Wiki／Projects 未修改。GitHub Pages 与自用实例分别核验成功，未将镜像构建成功替代部署结果。

## 0.2.0 发布与镜像（2026-10-27）

- 源码提交 `41f3a7ec760ac35bbcbc573b149c22808cde6916` 已推送 main，标签 v0.2.0 指向该提交；[Release](https://github.com/Vic020/CoFlow/releases/tag/v0.2.0) 已发布，仅包含 GitHub 源码归档。
- [云端 CI 40483443544](https://github.com/Vic020/CoFlow/actions/runs/40483443544) 全部通过，包含 Go race 与隔离 PostgreSQL 集成测试、前端生产构建、类型、翻译、Prompt、演示、文档与版本检查。本次本机 Docker 无响应导致数据库连接测试超时，不计为成功；完整数据库验证以该精确提交的云端结果为依据，前文保留此前本地验收事实。
- 本机隔离副本的团队生产构建和 /CoFlow 前缀静态构建通过；Skill 官方格式和 48 个 OpenAPI 路径的引用解析通过。公开提交内容已检查，无私有实例信息、真实团队数据、凭证或本机 QA 产物。
- [手动镜像构建 40484236198](https://github.com/Vic020/CoFlow/actions/runs/40484236198) 成功；匿名访问 GHCR 清单成功、清单 SHA256 与 Registry 摘要相符，包含 linux/amd64。API 摘要为 `sha256:026b20ec07e6cb501827cb1686cda5e72634e94c79203828c77b809c880a6a0f`，Web 为 `sha256:d5e18f9f6fee1b904b8f08ade9337fb881ce112d527f9cad34b70ba8eafd7ca8`。
- Release 与通用镜像完成后，维护者补充指定了两个部署目标；后续部署结果见上节。Wiki／Projects 未修改，实例预检和运维资料仅记录在私有目录。

## Todo 阅读与原位编辑（2026-10-27）

- 任务详情改为居中弹窗，默认展示标题、属性、Markdown 描述和交付链接；只展开当前编辑字段。桌面双击或悬停末尾铅笔进入编辑，触屏直接显示铅笔，保留权限与 expected_revision 检查，保存仅提交当前字段。
- 独立浏览器验证弹窗居中、默认没有任务编辑控件、悬停铅笔、双击、Escape 取消后仍保留详情、标题／描述／负责人／链接原位保存、Markdown 渲染、编辑期间冲突操作禁用、任务与简报双向跳转、新建任务回归；390px 触屏验证弹窗边界、铅笔和保存，无页面错误。
- 修改任务字段保留未发送评论；未修改应用或 Skill 版本，仅更新本地预览，未发布或部署。
- TypeScript、8 项多语言测试、5 项离线演示测试、文档与独立版本检查、diff 检查通过；隔离副本的 /CoFlow 前缀静态生产构建通过。

## Skill 独立版本与演示任务（2026-10-27）

- 统一 Skill 的 metadata.version 设为 1.0.0，无 dev 后缀；应用 VERSION 保持 0.1.5。接入面板版本从规范文件生成，version:check 只读核对界面及中英文 README，Skill 官方格式验证通过。
- 离线 Flow Studio 新增六条合成任务，覆盖四列、负责人、优先级、截止日期、评论及历史，双向关联六条现有简报。示例测试验证引用一致、完成状态与列一致、两条完成事件、待我处理过滤、读取副本隔离和刷新恢复；不连接 Go 或真实团队。
- 独立浏览器验证六张任务卡、评论、任务→简报→同一任务、返回后继续新建、Skill 界面及下载版本 1.0.0、390px 无整页横向溢出；零 API 请求与页面错误。修复离线详情隐藏关联任务和跨页面保留旧详情弹窗的问题。类型、5 项演示测试、9 项 Agent 测试、8 项多语言测试、文档与版本检查通过，带 /CoFlow 前缀的离线静态构建通过。
- 中英文 README 同步说明本地 Unreleased Todo 能力、Skill 版本规则与演示范围；本次没有发布 Pages、更新应用版本或部署。

## 0.2 验收界面与统一 Skill 调整（2026-10-27）

- 后续交互补验：管理按钮改为“Agent 一键管理”，复制反馈原位显示且按钮宽度不跳动；新建任务整合手动、Agent、Skill、API 四个标签，切换保留任务草稿和编辑过的提示词。浏览器验证新建保存关闭、重新打开详情及 390px 布局，无页面错误。
- 离线管理提示词包含完整工作流，排除预览 URL 和演示身份；草稿 JSON 仅包含可写字段。9 项 Agent Prompt 测试通过，覆盖真实目标与凭证引用、离线关联边界及只读字段排除。

- 看板高度补验：1513×1253 桌面创建六列，横向可滚动且使用细淡滚动条；列填满剩余高度。创建 18 条合成任务后，任务仅在列内纵向滚动。390×844 手机保留相同行为，整页宽高均不超出视口，看板底部保留 16px 间距。

- Todo 项目／领域／负责人筛选改为统一弹出列表，选中项使用绿色高亮。桌面浏览器验证实际选中背景、弹层点击外部关闭、筛选栏与列菜单外部点击／Escape／选择操作后收起。
- 列管理修正勾选框尺寸与横向布局，新增完成列的简短说明；桌面与 390px 手机无横向溢出。截图仅保存在 Git 忽略的本地目录。
- 全仓库只保留 skills/coflow/SKILL.md 一个 Skill 入口，链接安装、Timeline 与 Todo 三份参考文件；安装提示词和下载副本同步更新。旧下载 URL 返回迁移说明，不作为额外 Skill 安装。格式验证器、参考文件相对链接及生成副本一致性检查通过，六个公开下载地址在本地服务均返回成功。
- typecheck、test:agent、test:i18n、test:demo、docs:check、version:check、生产构建与 git diff --check 通过。本次只修改界面、协议说明及静态下载资源，未更改 Go 权限或数据库规则。
- 更新的是本地 3102 合成验收预览；未提交、推送、发布或部署，Wiki／Projects 待授权同步。真实 Agent 调度不属于本次能力，任务分配与进度维护仍按成员身份和显式授权执行。

## 0.2 Todo 本地验收（2026-10-27）

- 全量 `go test -race -count=1 ./...` 与随机隔离 PostgreSQL schema 集成测试通过。最终幂等与引用提示调整另跑 Todo、简报编辑及分类的针对性 race 回归，通过；没有用跳过数据库测试代替集成验收。
- Todo 集成覆盖：旧 Token 不扩权、Todo-only Token 不获得简报权限、管理员 Agent 拒绝管理列、创建来源与操作标识去重、部分更新保留负责人、过期编辑拒绝、并发修改仅一个成功、筛选锚点及分页、列归档迁移、完成与重开、联合上报失败全部回滚、成功重试不重复移动、双向引用、删除简报的不可用占位、协作转交幂等及跨团队拒绝。
- 独立浏览器连接临时 PostgreSQL 团队验证：新建任务、拖拽跨列、刷新后保持顺序与状态、联合上报移至待确认、Timeline 任务标签与回链、390px 手机新建及菜单移动。测试仅使用合成账号；临时测试 API 停止后自动清理 schema，本地临时测试入口已移除。
- 独立合成演示验证：任务新建、完成、重新打开、评论、联合上报、自定义列、聚焦卡片后 Alt + 左／右方向键移动、手机抽屉编辑保存。桌面和手机截图仅保存在 Git 忽略的本地 QA 目录，未加入公共截图清单。
- 团队 Web 生产构建通过；最终构建在仓库内的隔离副本完成，未停止用户原有开发服务。Pages 使用 `/CoFlow` 前缀构建通过，实际静态导出页面可新建合成任务、刷新重置，Skill 下载前缀正确，浏览器观察到零 API 请求与零页面运行错误。仅构建和本地检查，没有发布 Pages。
- `typecheck`、`test:i18n`、`test:agent`、`test:demo`、`docs:check`、`version:check` 与 `git diff --check` 通过。OpenAPI YAML 可解析，48 个路径及 249 个内部引用解析通过；上报与 Todo Skill、OpenAPI 下载副本已同步。sqlc 已依据迁移重新生成数据库类型。
- 尚未验证：真实 Agent 的跨会话发现与调用、异地网络与大规模任务／事件容量。API 中的 Agent 来源是模拟数据。首版采用团队 JSONB 文档与团队事务锁，容量边界见 [实施计划](TODO_V0.2.md)；不据此宣称生产容量或部署已验收。
- 仓库仅本地修改，Wiki／Projects 待授权同步；未提交、推送、更新版本、创建 Release 或部署。

## 0.1.4 本地验收（2026-10-25）

- 全量 Go `-race -count=1` 与隔离 PostgreSQL 测试通过；新增测试覆盖作者／管理员与跨团队权限、Agent 拒绝、过期删除冲突、重复操作幂等、评论与简报恢复、通知／协作隐藏，以及已删除 source_id 的上报冲突。
- TypeScript、版本一致性、文档检查、6 项 Agent、8 项多语言和 3 项离线演示测试通过；Skill 格式及 OpenAPI 引用、安全方案与唯一 operationId 校验通过。
- 团队 webpack 生产构建与 Pages 离线静态导出通过；没有据此触发 Pages 发布。
- 合成团队浏览器验收通过：复制链接与 source_id、评论删除／恢复、简报删除退出列表、回收站恢复，以及分享链接重新定位原简报。
- 所有测试使用合成身份和独立 schema；截图与会话 fixture 只保留在本机忽略目录。公网性能、异地容量与真实 Agent 调度不在本次验收范围。

## 0.1.3 发布与部署（2026-10-25）

- 已发布 [v0.1.3 Release](https://github.com/Vic020/CoFlow/releases/tag/v0.1.3)，对应提交 `6fb89c5`。公开附件仅为 GitHub 生成的源码包。
- 经维护者明确授权，已独立完成自托管实例应用升级：升级前备份、8 个迁移、应用健康版本、HTTPS、既有会话与规范下载核对通过。实例地址、备份及镜像清单仅保留在私有运维记录。
- 本次没有更新 GitHub Pages，也未将健康检查描述为异地容量、完整数据库恢复或真实 Agent 调度验收。下方保留源码提交前的测试范围。

## 0.1.3 源码提交前验收（2026-10-25）

- 版本一致性、TypeScript、6 项 Agent Prompt、8 项多语言／时区搜索、3 项公开演示测试通过；Skill 格式与 OpenAPI／GitHub YAML 校验通过。
- 团队版 Next.js webpack 生产构建和 GitHub Pages 离线静态导出通过，仅验证构建，没有触发部署。
- 全量 Go `-race -count=1` 测试通过，使用自动创建并清理的隔离 PostgreSQL schema，覆盖邀请人／邮箱后缀、个人偏好、头像校验、团队昵称、密码变更、会话撤销、身份与权限边界。
- 本机合成账号浏览器检查覆盖中英切换、跨刷新语言／展示时区保存、个人资料和密码 Tab、昵称即时更新、安装提示词一次性展示、时区前缀／模糊搜索与 Esc 取消，以及手机表单布局。
- 图片安全和密码写入通过接口测试验证；未将其描述为真实用户凭证或完整头像上传浏览器验收。真实 Agent 跨会话安装、定时调度、线上部署和异地容量不在本次验收范围。
- 待提交源码、迁移、测试和 Wiki 文案已检查；不上传真实账号、密钥、数据库、私有部署信息或本机验收产物。

## GitHub Pages 离线演示（2026-10-24）

- 使用独立构建开关静态导出到 `.next-pages`，仅包含合成团队、虚拟成员与公开仓库／Wiki 交付链接；不连接 Go、真实账号、token 或数据库。
- 浏览器验证 `/CoFlow/` 首屏、领域筛选与重置、日报、创建试填简报、详情与评论；刷新后试填简报及评论消失。静态预览服务请求中无 `/api` 请求。
- 3 项演示测试覆盖示例身份、读取副本、页面内存写入与刷新重置、无网络访问、拒绝真实身份／凭证操作和非法链接；5 项 Agent Prompt 测试、类型、版本检查及普通 standalone 生产构建通过。
- Pages 工作流只上传静态导出目录；自用服务器仍独立用于真实团队，不承担公开演示后端。发布地址与线上状态以工作流及实际页面为准。
- GitHub CI 与 Pages 工作流均已通过。经维护者明确授权解除个人主页旧域名绑定后，CoFlow 恢复 `https://vic020.github.io/CoFlow/`，HTTPS 强制开启；浏览器使用新请求参数避开旧重定向缓存，确认虚拟团队、简报和资源正常加载。DNS 记录未改动。

## GitHub 首次发布验收（2026-10-24）

- 全量 Go race 测试使用新建独立临时数据库 `coflow_release_acceptance_20261024`，通过后删除该测试库；未指向真实团队数据库。
- Next.js webpack 生产构建、TypeScript、5 项 Agent Prompt 测试、版本一致性及 Skill 校验通过。版本保持 0.1.0。
- 增加 GitHub CI：前端检查与构建、独立 PostgreSQL 服务上的 Go race 测试；本地通过不等同于 GitHub Actions 已通过。
- 使用指南、贡献／安全／支持说明、Issue 模板和 PR 模板随源码提供；发布素材不包含数据库、本机凭证或私有验收截图。

## 本机凭证约定与两种 Prompt（2026-10-24）

- 首次配置 Prompt 包含一次性凭证、明确的用户级文件路径、保存授权、身份校验、目录 700／文件 600 及不同凭证替换确认。日常 Prompt 不含密钥，优先环境变量，否则读取同一指定文件，不扫描目录或旧聊天。
- 路径按规范化 origin、团队及成员隔离；5 项 Agent 测试覆盖不同端口／协议／身份隔离、路径穿越编码、首次／日常凭证边界、演示模式及权限元数据。
- 创建后的弹窗改为复制配置 Prompt，并展示保存位置。浏览器验证日常上报 Prompt 的路径、身份要求和不含密钥；本次未新建凭证，未将真实凭证写入本机文件。
- 实际文件写入与权限设置由获得保存授权的 Agent 按 Skill 执行；本次验证的是生成逻辑与指引，未宣称完成操作系统存储端到端验收。
- Skill quick_validate、TypeScript、版本一致性、diff 检查与 Next.js 生产构建通过。公开 Skill 副本已同步；版本保持 0.1.0。
- 本机截图 `design/local-credential-prompt-preview.png` 已被 Git 忽略，不作为公开仓库素材。

## 本机隔离双会话与公开内容审查（2026-10-24）

- 生产前端构建配合本机临时代理，以两个 localhost 子域分别承载 Alice、Bob 的独立 Cookie，会话互不覆盖，也未改变现有真实账号会话。
- 使用随机临时 PostgreSQL schema 和虚拟身份／示例链接；Codex、Claude Code 仅为测试接口模拟来源。浏览器验证评论提醒、协作分配与完成、内容编辑权限、多链接保存及跨会话可见性。
- 日报确认 2 名成员、2 条简报、1 项交付、0 阻塞、3 个链接、0 待办协作。测试 PASS 后清理 schema，停止测试服务并关闭临时浏览器页。
- Git 追踪改为截图白名单：仅保留审核过的虚拟公开预览和早期设计素材。本机验收图、HAR、日志、临时目录和数据库导出加入忽略规则；取消截图追踪仅影响后续提交，已有历史不改写。
- 本节之前引用的验收截图可能是本地文件，不再作为公开仓库交付物。正式公网、真实 Agent 工具和异地体验仍待验收。

## 网页编辑、多链接与接入边界（2026-10-24）

- 网页详情增加编辑入口；原作者和网页管理员可修改标题、正文、分类、状态、关注成员及最多 20 个链接，来源 Agent／Model、原作者、source_id 和创建时间不变。
- 保存采用最新 updated_at 检查和数据库行锁；发生并发更新／新评论时拒绝过期编辑，保留草稿并提示重新打开。记录编辑前后快照与通知。
- 独立 PostgreSQL schema 验证多个链接保存与移除、非法 URL 拒绝、作者／管理员权限、Agent Token 拒绝、跨团队隔离、来源保护、分类锁和历史数量；Go race 全量通过。
- 浏览器检查多链接新增、现有四个链接回填、桌面／390px 编辑布局及取消；未修改用户的正式简报。
- 上报方式排序为手动、Agent、Skill、API、CLI、MCP；CLI 与 MCP 共用暂未提供提示，当前正式接入为 HTTP 与 Skill。
- 增加 MIT LICENSE 和包元数据，版本保持 0.1.0；类型、版本一致性、Agent 测试及生产构建通过。
- 预览：`design/report-edit-preview.png`、`design/report-edit-mobile-preview.png`、`design/report-multiple-links-preview.png`。

## 布局与分类排序（2026-10-24）

- 项目／领域改为紧凑列表与对齐编辑区，桌面拖拽句柄、Alt + ↑ / ↓ 键盘操作、手机上下移动按钮共用持久化排序接口；保留 Timeline 内联编辑。
- 浏览器实际验证项目拖拽保存、键盘恢复顺序、手机领域上下移动；测试结束已恢复原顺序。
- 新增迁移 005 保存团队分类顺序，GET catalog 与 meta 沿用保存的顺序。
- Go PostgreSQL 测试覆盖排序持久化、元数据顺序、重复／不完整列表拒绝、Agent 权限与跨团队隔离；Go race、TypeScript、Agent 测试、版本检查、生产构建通过。
- 预览：`design/catalog-layout-preview.png`、`design/catalog-order-mobile-preview.png`。

## 设置分类管理（2026-10-24）

- 团队设置包含成员、邀请、项目、领域四个独立入口；项目与领域复用现有分类管理功能，无重复的类型切换栏。
- 浏览器验证项目待整理计数、现有项目编辑与合并目标、切换领域后表单重置；未修改真实团队数据。
- 检查 390 × 844 手机布局，类型检查、版本一致性和 Next.js 生产构建通过。
- 预览：`design/settings-projects-preview.png`、`design/settings-domains-mobile-preview.png`。

## 统一上报弹窗（2026-10-24）

- 顶部上报默认进入手动页签；右侧更多接入方式已在后续精简中移除。
- 浏览器检查六种页签、方向键切换、手动草稿保留及复制成功提示，未发布测试简报。
- 验证 Skill 下载入口、API / CLI 命令与示例展示；MCP 明确显示暂未提供。
- 检查桌面及 390 × 844 手机布局；类型检查、3 项 Agent 测试、版本检查与 Next.js 生产构建通过。
- 预览：`design/report-hub-agent-preview.png`、`design/report-hub-mobile-preview.png`。

## 构建与协议

- Next.js 生产构建与 TypeScript 检查通过。
- OpenAPI 的结构与引用校验通过；Skill 官方 quick_validate 校验通过。
- 版本一致性检查通过，CLI `--version` 输出 0.1.0。
- Skill 下载返回 Markdown，并从规范源文件同步生成。

## PostgreSQL 身份集成

使用项目 PostgreSQL，在独立随机 schema 内运行 `COFLOW_TEST_DATABASE_URL=... go test -race ./...`，结束后清理测试 schema，不覆盖正式团队数据。

通过的行为：

- 首次工作空间/管理员初始化，重复初始化被拒绝；迁移可重复运行。
- 密码登录、HttpOnly/SameSite 会话 Cookie、退出后会话失效；不返回密码哈希。
- 两名真实成员通过邀请加入同一团队，各自 Agent 上报归属正确，客户端伪造成员/团队字段无效。
- 邀请一次性使用、撤销和过期；两个请求并发接受同一邀请时仅一个成功。
- 已有账号加入需验证原密码或匹配登录态，不会通过邀请重置密码。
- 相同成员/团队/source_id 的重复上报更新原记录，其他成员相同来源标识互不覆盖。
- Token 只读/上报/评论权限，不能管理账号/邀请/凭证；无效 Bearer 不回退到浏览器身份。
- Token 仅存哈希，过期/撤销后立即失效，其他成员不能撤销不属于自己的 Token。
- 团队切换后的数据隔离，以及 Token 固定归属原团队。
- 成员不能更新他人记录；网页管理员可更新团队记录，管理员 Agent Token 没有额外权限。
- 移除成员后，会话和全部旧凭证失效且被撤销，不能借重新加入恢复旧凭证。
- 评论、JSON 持久化、链接和分类校验及跨站写入保护的原有演示测试继续通过。

## 页面与 CLI

在临时验证 schema 中执行，结束后已删除全部测试账号、会话、邀请与凭证。正式工作空间保持未初始化，留给用户创建自己的管理员。

- 浏览器登录后显示真实团队与当前成员。
- 团队设置生成邀请链接、复制入口和撤销操作正常。
- 创建个人凭证后，带凭证的 Prompt 可用；撤销后清除当前凭证并禁用复制。
- 退出登录回到登录页。
- CLI 使用真实 Token 上报，服务端成员/团队归属正确；撤销该 Token 后 CLI 被拒绝。
- 原有桌面/移动 Timeline、筛选、日报、评论与侧栏交互已验证；新账号页面检查桌面和手机布局。

截图：`design/team-settings-preview.png`、`design/token-management-preview.png`、`design/workspace-setup-preview.png`。前两张使用临时测试人物，完整凭证和有效邀请链接不包含在截图中。

## 独立邀请页面

- `/invite` 独立展示四步协作动效，390px 手机布局和底部邮箱输入已在浏览器检查。
- 无邀请参数时提交邮箱会提示使用完整邀请链接；失效邀请显示错误并禁用继续按钮。
- 新生成链接采用 `/invite#invite=...`；邮箱匹配后继续原有账号确认流程，旧 `/#invite=...` 入口保留。
- TypeScript、版本一致性及 `git diff --check` 通过。Turbopack 在当前沙箱中出现本地端口权限错误，改用 `npm run build --workspace @coflow/web -- --webpack`，生产构建通过。
- 预览截图：`design/invite-preview.png`、`design/invite-mobile-preview.png`、`design/invite-mobile-form-preview.png`。

## 当前边界

邀请通过复制链接分享，不自动发邮件。邮箱验证、找回密码、管理员转让和公网部署仍待后续实现。独立演示模式继续保留，与真实团队模式分开。


## 2026-10-24：分类与协作闭环

保持版本 0.1.0。新增功能记录在 Unreleased。

- `go test -race ./...` 全部通过，使用独立测试 schema：未知分类提议、名称／别名匹配、多领域去重、8 个并发上报、分类合并、归档与事务回滚、人工归属保护、历史快照、评论提醒、协作状态与进展、通知、已读以及跨团队隔离。
- `npm run typecheck`、`npm run version:check`、`git diff --check` 通过；OpenAPI 与 Skill 校验通过，公开下载资源已同步。
- Next.js webpack 生产构建和 Go／Next.js Docker 镜像构建通过；前端独立容器本机 HTTP 检查返回 200。
- 浏览器在专用验收 schema 中验证：分类合并后历史简报归并、协作从处理中更新至完成、日报统计、评论提醒、消息全部已读；390px 手机端验证详情与评论可用。
- 实际执行数据库备份，并恢复到独立临时库：核对 2 条简报、1 个协作请求及 3 条历史记录。随后清理恢复库与专用验收 schema，不保留虚拟账号与凭证。
- 生产 Compose、Caddy HTTPS 和备份／恢复步骤已准备。尚未购买服务器、配置真实域名或进行公网部署；2C2G 配置是资源预算，尚非真实服务器压力测试结论。

截图：`design/catalog-management-preview.png`、`design/collaboration-detail-preview.png`、`design/daily-summary-preview.png`、`design/collaboration-mobile-preview.png`，均使用虚拟验收数据。

## 首次创建工作空间引导

- 三步依次填写团队名称、称呼、邮箱与密码；仅最终提交调用原有 Go 初始化接口。
- 浏览器验证团队名进入第二步文案、姓名进入最终欢迎语，返回后称呼仍保留；未提交或创建验收账号。
- 桌面与 390px 手机布局检查通过，密码显示按钮保留；动效遵循减少动态效果偏好。
- TypeScript、版本一致性和 diff 检查通过。截图：`design/onboarding-ready-preview.png`、`design/onboarding-mobile-preview.png`。


## Agent 凭证独立页面

- `/credentials` 使用工作空间侧栏和共享 AuthGate；侧栏常驻，客户端切换页面时保留 Timeline 状态；完整凭证仅在一次性弹窗打开时暂存。
- 创建表单直接选择名称、权限与有效期；管理列表展示前缀、权限、有效／过期／撤销状态和最近使用日期，复用原有 Go 创建／撤销 API。
- 凭证创建后提供复制凭证与上报 Prompt。完整凭证在弹窗内明文展示，关闭／离开页面时清空；已有凭证验证仍校验当前成员与团队。
- 浏览器验证真实账号的已有凭证列表、侧栏导航及 390px 手机布局，未创建额外凭证或撤销已有凭证；此前身份集成测试覆盖创建、撤销和权限隔离。
- Next.js webpack 生产构建包含 `/`、`/credentials`、`/invite` 并通过；TypeScript、版本一致性与 diff 检查通过。标语与时区已从界面移除。
- 截图：`design/credentials-page-preview.png`、`design/credentials-mobile-preview.png`，只展示凭证前缀。


## 常驻布局、团队切换与独立称呼

- 共享路由布局保留侧栏、团队信息和 Timeline 状态；浏览器输入搜索词后切换凭证再返回，搜索词保留，侧栏节点未重新挂载。
- 团队设置改为 `/settings` 独立页面；团队切换菜单底部提供 `/teams/new`，仅填写团队名称和本团队称呼，无邮箱／密码步骤。浏览器只预览，未创建额外真实团队。
- 新迁移 004 为已有成员回填称呼。独立 schema 中 `go test -race ./...` 通过，验证新团队称呼、当前身份与元数据一致、原团队称呼不受影响、切回后恢复，以及 Agent Token 无权新建团队。
- 一次性凭证弹窗明文展示，关闭、路由离开或团队切换清除完整凭证；异步创建响应不会在页面卸载后写回全局凭证。浏览器验收未创建／撤销真实账号凭证。
- Next.js webpack 构建包含 `/`、`/credentials`、`/settings`、`/teams/new`、`/invite`；类型、版本与 diff 检查通过。团队设置桌面／390px 手机布局已检查。
- 截图：`design/team-switcher-preview.png`、`design/new-team-onboarding-preview.png`、`design/team-settings-page-preview.png`。


## 设置分类、个人菜单与快捷上报

- 设置页提供成员／邀请侧边分类；分类管理移入 Timeline 铅笔入口，点击展开内联编辑，完成后收起；退出登录仅在个人菜单展示。
- AuthGate 只读取当前成员的凭证元数据判断是否有有效可上报凭证，不恢复、存储或回显完整密钥。创建／撤销后刷新元数据，切换团队丢弃旧团队的异步响应。
- 默认上报 Prompt 复用 Agent 既有配置，包含目标团队／成员校验要求；首次配置仍在一次性弹窗复制带凭证 Prompt。Skill 说明凭证缺失、身份不匹配与重复上报的处理。
- 浏览器验证成员／邀请切换、个人菜单中的退出入口、Timeline 编辑开关，以及已有凭证时的复制按钮和默认 Prompt 文案。未执行退出、邀请发送、分类写入或新建／撤销真实凭证。
- `npm run test:agent` 三项测试通过，覆盖默认 Prompt 不含空／伪造密钥、首次配置与演示模式密钥边界、只读／过期／撤销凭证判定。Skill quick_validate、生产构建、类型、版本及 diff 检查通过。
- 截图：`design/settings-categories-preview.png`、`design/account-menu-preview.png`、`design/timeline-catalog-edit-preview.png`。


## 2026-11-06 · 助手工作流（本地 Unreleased）

在既有助手首版上补齐历史管理、版本化模板、定时任务和远程只读 MCP Client；保留侧导入口及桌面挤压式右侧面板。应用 0.3.1、统一 Skill 1.3.0 均未变更。

- `go test ./...` 在独立 PostgreSQL 17 容器与可丢弃 schema 中通过；未连接开发或真实团队数据库。助手工作流专项 `go test -race ./internal/assistant ./internal/httpapi -run 'TestNextRun|TestTemplateParameters|TestMCP|TestAssistant'` 通过。最后配置修订变化禁止续传旧会话、下一次运行只读预览及模型密钥可解密检查，另跑对应隔离用例通过。
- 覆盖 35 条历史的游标分页、搜索与归档／回收恢复、他人访问拒绝、不可变模板版本／必填参数、固定模型配置失效、默认草稿无发布、并发 worker 单次产出、重复执行无重复简报、无变化静默、时区工作日与夏令时跳时／重复时刻。
- MCP 使用合成 HTTPS transport 验证初始化／会话及协议头、JSON／SSE 响应、只读工具筛选、逐项授权及清单变化撤销；不连接真实外部服务或使用生产凭证。
- `node --test scripts/*.test.mjs`：63 项通过；`npm run typecheck`、`docs:check`、`version:check`、OpenAPI YAML 与本地引用检查通过。团队 standalone 与 `/CoFlow` 离线导出在 Git 忽略的副本中构建通过。
- 浏览器合成预览验证面板继续会话、历史重命名、模板／定时任务／MCP 管理入口、工作日下次运行预览、Calendar 计划入口不增加实际进度数量。手机 390×844 下弹窗宽 362px、页面宽 390px，无横向溢出；恢复原视口。截图位于 `/private/tmp/coflow-assistant-workflows.png`，不纳入 Git。
- 没有为真实团队创建任务、上报、定时授权或 MCP 连接，没有模型付费调用；没有提交、推送、发版、部署或同步远端 Wiki／Projects。真实账户／MCP 服务联调、OAuth 和 CoFlow 对外 MCP Server 不在已验证能力中。

- 流式补充：合成上游 SSE 验证正文／工具参数分片、隐藏推理不展示、密钥跨分片脱敏、Responses 完成事件、截断／错误拒绝；客户端逐字节 UTF-8／CRLF 分片与中断测试通过。HTTP 流重试复用一份草稿，未确认不写 Todo。


## 2026-11-06 · 助手历史侧栏与设置页（本地 Unreleased）

- 全屏助手左侧常驻历史列表，复用原有检索、分页、归档／恢复与修订检查；新回复自动更新列表，当前会话高亮。返回助手时先显示当前认证 Provider 内存里的历史，避免短暂空列表。
- 模型／密钥配置统一在设置页“AI 服务”，个人与团队配置通过独立范围切换；助手和账号菜单入口均跳转设置页，不再打开配置弹窗。分类与范围保留在 URL，支持直接进入与返回。
- 合成浏览器验收两条会话创建、左侧切换、未发送输入草稿保留、设置页跳转及个人配置范围切换；设置页没有配置 Dialog。390×844 下隐藏常驻侧栏，保留历史按钮，未出现横向溢出；恢复原视口。
- `npm run typecheck`、63 项前端测试、文档／版本／diff 检查通过；生产构建在 Git 忽略的源码副本中验证。本次没有 Go 业务与权限改动，不重复数据库测试。
- 本地预览保留在 3102，合成截图 `/private/tmp/coflow-assistant-history-layout.png` 不进入 Git。版本保持应用 0.3.1／Skill 1.3.0，没有提交、推送、发布或部署。


## 2026-11-06 · 助手左栏功能导航（本地 Unreleased）

- 左栏顶部为新对话，其下为任务模板、定时任务和 MCP 连接，历史列表放在下方；点击功能入口直接切换右侧管理内容，当前项高亮，右侧不再叠加管理弹窗。紧凑面板和窄屏保留原入口。
- 复用既有模板、任务和连接管理组件与接口；切换管理页和历史会话保留当前输入草稿。生成中不能切离到管理页，停止生成入口保持可见。
- 浏览器用合成会话和一个暂停的演示任务验证：从左栏进入定时列表、页内创建／保存、模板与连接页无 Dialog、选择历史返回原对话且草稿保留。仅公开演示内存数据，未创建或启用真实定时任务。
- 63 项前端测试、类型、生产构建、文档、版本与 diff 检查通过；没有 Go 或权限变更，不重复数据库测试。截图 `/private/tmp/coflow-assistant-sidebar-jobs.png` 保持 Git 外，本地预览仍为 3102。
- 应用 0.3.1／Skill 1.3.0 未变，没有提交、推送、发版或部署。


## 2026-11-08 · 阻塞、持续委托与 Context（本地 Unreleased）

- 应用保持 0.4.3、统一 Skill 保持 1.4.0；复用 PostgreSQL 看板 JSON 事务存储，无新增 SQL migration。实现说明见 [Context、阻塞与持续委托](CONTEXT.md)。
- 一次性 PostgreSQL 17 与可丢弃 schema 中，全量 `go test -race ./...` 通过；后续修订另跑 7 条 HTTP 集成场景及 Context 专项 race 测试通过，最终源码的全包单元／race 检查通过。覆盖依赖循环、各完成路径阻塞、委托撤销／到期／越权、项目合并与授权人降权、两名 Agent 接续与过期修订冲突、个人历史隔离、来源权限／删除／版本、知识确认／合并及操作重放。
- 助手使用合成模型响应：确认前不写入，确认后仅创建待确认事实；重复请求不重复创建。没有真实厂商调用、真实 MCP 服务或 Coding Agent CLI 验收；用户明确选择不提供这些测试配置，相关项保留为“未实测”。
- `node --test scripts/*.test.mjs`：79 项通过；类型、i18n、文档、版本一致性、Skill quick_validate、OpenAPI 引用／operationId 和 diff 检查通过。团队版与离线 Pages 版均在 Git 忽略的隔离副本完成 webpack 生产构建；Pages 仅使用合成内存数据。
- 独立浏览器上下文验证知识创建／阅读／编辑／确认，Todo／Timeline／Calendar 来源提取、重复提取复用、阻塞详情、授权／撤销及共享筛选。人为延迟 1000ms 时保留既有内容且标题位置不变；420px 视口下阅读与来源编辑无横向溢出，未出现页面脚本错误。截图与 QA 数据留在 Git 外。
- 未修改原本地预览或真实团队数据，未安装用户级新版 Skill，未提交、推送、发版、部署或同步远端 Wiki／Projects。


## 2026-11-09 · Context 整理时机与初始化模板（本地 Unreleased）

- 统一 Skill 增加决定、规则、阶段交付与交接的知识整理检查点，保留授权范围、来源去重和冲突人工处理；不因每次上报或跨天自动建知识。助手通用提示同步该规则。
- 新内置“初始化 Context”模板要求项目参数，时间范围可选，仅提供读取与 Context 草稿能力。每轮最多五条的模型指引保留覆盖范围说明与人工确认；不修改旧模板版本、不启用自动化。离线模板明确说明未推断或保存知识。
- Go 助手 race 测试通过，新增用例验证缺少项目参数拒绝、模板不包含其他模块写工具，以及默认有效知识检索与显式待确认去重检索隔离。知识／助手前端测试通过，新增用例验证离线初始化不产生事实或写入。类型、i18n、文档、版本、Skill 验证及 diff 检查通过；未调用真实模型，未发版部署。


## 2026-11-09 · Context 样式统一（本地 Unreleased）

- Context 铺满现有工作区，复用搜索框、SelectMenu 筛选器与设计变量，统一工具栏间距；卡片使用两行摘要和紧凑状态标签。新增本页重置，不影响全局工作范围。
- 合成浏览器在 1440px 验证内容与标题同宽（1158px）、筛选／重置、Esc 关闭及刷新时工具栏位置不变；390px 断点稳定后页面与阅读弹窗无横向溢出，无页面脚本错误。私有截图未纳入 Git。类型、i18n、文档及 diff 检查通过；未改变后端权限或发布部署。


## 2026-11-09 · 平台内 Context Wiki（本地 Unreleased）

- 新增 Markdown 文档／索引、同范围父级目录、项目／领域介绍骨架和权限过滤目录。正文来源支持 Context 引用、版本变化提示及反向引用；循环／跨可见范围引用由 Go 拒绝。演示仅有合成介绍内容。
- Go race 单元测试通过：目录层级、循环拒绝、个人来源及派生文档隐藏、来源变化、目录无正文投影和 Unicode 正文分页。一次性 PostgreSQL 中知识／接续／助手原有场景及 Wiki HTTP 专项通过；合成模型验证 Wiki 模板确认前不写入、确认后保留父级／来源并保持待确认，重复确认不重复创建。目录仅盘点元数据，不代表模型已读正文或整理全部内容。
- 前端 81 项测试通过；浏览器使用独立合成上下文验证目录切换、Markdown 页内链接、子文档创建编辑、领域分组及 390px 无横向溢出，无脚本错误。类型、i18n、文档、版本、OpenAPI、Skill 与 diff 检查通过，团队与离线演示 webpack 构建通过。截图和 QA 数据不进入 Git。
- 未连接真实模型／MCP、未读写真实团队、未安装用户级新版 Skill、未提交推送或发版部署。应用保持 0.4.3、Skill 保持 1.4.0，全部列于 Unreleased。


## 2026-11-09 · Context 一键自动执行（本地 Unreleased）

- 右上角统一为 AI 提取／新建 Context，目录、文档、Todo／Timeline／Calendar 原记录提供就地 AI 操作。无需先打开助手，模型配置就绪后可直接运行；后台状态不新增顶行，按钮宽高在执行前后不变。
- 新浏览器专用 `/assistant/context-auto` 使用本次范围授权自动执行 Context 变更，来源当前有效时自动生效；普通聊天确认、外部 Token scope 和原模块写入边界不变。自动同主题复用及稳定身份、请求重放、源修订冲突、待确认来源保持复核、越权工具拒绝均使用 Go 契约。
- 一次性 PostgreSQL 与合成模型专项 race 集成通过：自动保存／生效、同请求和再次提取不重复、Token 不可调用、Todo 写入拦截、错误明确返回、错误来源版本不发布、待确认来源不自动认定为事实；普通助手确认流程回归通过。Go 全包 race 与新增范围／同名歧义单元检查通过。前端 82 项测试、类型／i18n／文档／版本／Skill／OpenAPI／diff 检查通过，团队与离线演示构建通过。
- 独立合成浏览器验证两个可见主按钮、一键逐条处理无确认弹窗、Todo 内提取不跳页、执行前后操作栏位置尺寸一致及 390px 无横向溢出，未出现脚本错误。演示仅模拟／复制合成内容，不宣称调用真实 LLM。截图不进入 Git。
- 未连接真实模型或真实团队，未安装用户级 Skill，未提交、推送、发版、部署或创建定时自动化；本地 3102 预览继续运行。


## 2026-11-09 · Context 知识关系图谱（本地 Unreleased）

- Context 目录／图谱切换沿用全局项目、领域、成员及本页筛选。六类节点通过实际结构化来源、父级、分类、Todo 交付与 Calendar 既有关联连接；不生成 AI 猜测关系。图谱仅返回元数据，默认上限 120 条知识／600 节点／2400 边，并明确截断。
- Go 全包 race 检查通过；一次性 PostgreSQL 专项验证全部节点类型、父子／来源／Calendar 关联、无正文／摘录返回、个人数据隐藏、源模块 scope 不可绕过、项目筛选与删除来源后派生节点隐藏。单元测试覆盖展示上限、无悬空边及来源服务错误不能伪装为空成功。
- 84 项前端测试通过，覆盖离线无网络图谱、元数据边界、节点／边类型过滤、确定性布局及关系方向文案；类型、i18n、文档、版本、OpenAPI、Skill 与 diff 检查通过。团队与离线演示 webpack 构建通过。
- 独立合成浏览器验证节点选择、关系详情、缩放／适应画布、画布及节点拖动、滚轮不带动页面、类型筛选、刷新保留视角及节点位置、390px 无横向溢出、双击进入知识正文；无脚本错误。标签保持可读字号并避让重叠，截图未纳入 Git。
- 未增加 SQL migration、外部图谱／绘图服务或 npm 依赖，未读取真实团队／调用真实模型、未提交推送或发版部署。应用 0.4.3、Skill 1.4.0 未变；本地 3102 预览继续提供验收。


## 2026-11-09 · Context 逐层探索（本地 Unreleased）

- 增加与目录／图谱并列的探索视图，按真实项目／领域／团队主题和文档父子关系逐层进入；本层初始八个分支可继续展开。提供面包屑、上一层、URL 路径恢复、就地预览和居中阅读全文，每层复用原 AI 整理入口。浏览标记仅保存在本次视图内，不作为掌握、任务进度或解锁权限。
- 首次只取目录元数据，进入节点后按需读取原记录；预览请求按身份与请求顺序隔离，刷新不以过时响应覆盖当前数据。搜索／状态／类型／来源匹配保留当前授权目录中的上级路径，不补出范围外或不可读父级。目录接口增加 q／kind／source 筛选，无新存储或 SQL migration。
- 前端 86 项测试、Go 全包 race、类型／i18n／文档／版本／OpenAPI／Skill／diff 检查通过；一次性 PostgreSQL 集成覆盖新增元数据筛选和间接来源 scope 隔离。单元测试验证仅直接子节点、过滤保留祖先、无结果及 1000 项宽目录不重建未知父级。团队和离线演示 webpack 构建通过。
- 独立合成浏览器验证主题起点、多层深入、叶子状态、弹窗阅读不退出探索、返回／浏览标记、URL 重载恢复、搜索保留路径和 390px 无横向溢出，无脚本错误；截图留在 Git 外。未调用真实模型或真实团队、未提交推送或发布部署，版本保持应用 0.4.3／Skill 1.4.0，本地 3102 继续提供验收。


## 2026-11-09 · Context 紧凑筛选与列表返回（本地 Unreleased）

- 视图切换改为统一紧凑分段控件，“目录”视图入口明确为“列表”；阅读页提供“返回列表”，点击顶部列表也会取消未完成的正文打开并回到原列表，保留筛选与分页。首次由元数据视图进入列表时使用列表骨架。
- 本地筛选控件统一 30px，低频刷新使用有可访问名称的图标；刷新进度固定在筛选区域右侧间距内，不再多占一行。未修改全局工作范围或业务权限。
- 合成浏览器验证列表标签／返回按钮、探索和图谱回到列表、类型筛选保留、六组控件实际高度均为 30px、刷新位置尺寸不变及 390px 无横向溢出，无脚本错误。类型、i18n、文档与 diff 检查通过；本轮仅界面调整，不重复数据库或发布构建。截图保留在 Git 外，未提交推送或发版部署。

## 2026-11-09 · Context 标题与紧凑操作（本地 Unreleased）

- 搜索与主操作通过共享工作区标题挂载点同排显示，保留原手机导航入口；手机标题与主操作同行，搜索独占下一行。顶部按钮 30px、正文工具 28px；目录 AI 与新增按钮右对齐，间距 2px。停止控制位于原按钮内，成功反馈在按钮原位短暂显示，不新增提示行。
- 独立 Chrome 与本地合成演示验证：桌面标题／搜索／主操作中心对齐、执行前后按钮尺寸不变、正文五个操作高度一致、目录工具右侧间距 4px、390px／320px 无整页溢出、视图切换后标题操作不重复，无脚本错误。类型、8 项 i18n、文档／版本和 diff 检查通过；本轮未重复数据库或发布构建，未提交推送或发版部署。

## 2026-11-10 · 全局筛选紧凑化（本地 Unreleased）

- 全局筛选控件统一 28px，桌面间距 6px、手机 4px；缩小默认宽度与底部留白，首载占位同步为含分隔线 35px。仅修改共享样式，筛选权限、持久化和模块联动逻辑不变。
- 独立 Chrome 与本地合成演示验证 Timeline／Todo／Calendar／Context 四页均为 35px 栏高、三个控件均为 28px；选择项目后重置入口不撑高筛选栏，390px／320px 无整页横向溢出，无脚本错误。文档与 diff 检查通过。截图保留在 Git 外，未提交推送或发版部署。

## 2026-11-10 · Todo／Calendar 标题合栏（本地 Unreleased）

- Todo 搜索、持续委托、Agent 管理与新建任务移入共享标题挂载点；Calendar 搜索、状态／类型、Agent／Model、时区及重置筛选同样与标题同行。保留日期导航行和原业务处理，手机在标题区域换行；控件统一 30px。
- 独立 Chrome 合成演示验证桌面标题与输入框中心对齐、原内容区无重复工具栏、390px／320px 无整页横向溢出，无脚本错误。类型、8 项 i18n、文档及 diff 检查通过。未提交推送、发版或部署。

## 2026-11-10 · 目录 AI 操作反馈与范围（本地 Unreleased）

- 目录图标显示运行／完成／错误状态及短暂就地结果，演示结果明确未调用 AI、原文保持不变；点击和停止不切换目录展开状态。目录按当前可见未归档文档 ID 固定处理范围，团队知识不再因空项目筛选扩展到全部项目。
- 独立 Chrome 合成演示验证团队知识只处理一篇原文、完成反馈可见、目录仍展开，以及「+」打开介绍文档弹窗，无脚本错误。类型、8 项 i18n、文档和 diff 检查通过；未调用真实模型、上报或部署。

## 2026-11-10 · Context 与协作闭环整体验收（本地 Unreleased）

- 全部 86 项 JavaScript 测试、TypeScript、Go 全包 race（无集成环境）、两种模式的隔离 webpack 生产构建、Skill 格式、438 个 OpenAPI 内部引用、版本及文档检查通过。应用保持 0.4.3、Skill 保持 1.4.0；本轮没有发版部署或远端同步。
- 全量 HTTP PostgreSQL race 初轮发现一项失败：受托人无法读取自己的委托，导致项目合并后的撤销状态无法发现。修复列表可见性，补充受托人发现及无关成员隔离断言；阻塞／委托、项目合并撤销／授权人降权、两 Agent 接续三个针对性集成场景最终 race 通过（27.458s）。初轮其他 HTTP 场景通过；未把初轮全量运行标为全绿，也未重复与该修复无关的全部集成场景。
- 独立 Chrome 合成演示验收图谱六类节点、关系详情、缩放／拖动／刷新保位、逐层探索／返回／URL 恢复／搜索祖先保留、Wiki 页内链接及子文档新建编辑、Todo 与 Calendar 进度就地一键提取、手机无溢出，均无脚本错误。
- 额外启动隔离生产前端和真实 Go／PostgreSQL 合成账号，验证 Context 新建／确认、1.2 秒延迟刷新保留内容且标题几何不变、Todo／Calendar 的 AI 入口在缺配置时打开个人设置且留在原模块、阻塞显示、委托授权／撤销、全局范围跨页保留及 390px 布局。验收副本在双模式构建后曾启动为离线演示，纠正为显式团队构建并观察到实际 API 请求后才执行和计入本项验收。
- 修正文档中“尚未自动提炼”与“全部整理均需人工确认”的旧表述：普通聊天保留确认，页面一键授权流程按来源有效性保存／激活。真实厂商模型输出质量、外部 MCP、实际 Coding Agent CLI 及大规模性能未实测，不能据此宣称通过。
- 仅使用专用可丢弃数据库与合成身份；临时 API／Web 和数据库容器已清理，原 3102 预览保留。临时凭证和截图均在 Git 忽略路径或系统临时目录，变更文件的凭证模式扫描无匹配。

## 2026-11-10 · 0.5.0 发布候选 CI 分组

- 首个候选提交 `010cc8d3957c16f6217e14354abf8939fd80f933` 的 Web CI 通过，API 在密码哈希计算中达到 Go 默认 10 分钟总超时；未出现业务断言失败或 race 报告，未据此创建 Release 或部署。
- API CI 改用三个确定性测试名分组，保留 `-race -count=1`，每组独立测试数据库，单组明确 15 分钟上限；其他 Go 包由第一组完整执行。只读枚举核对 51 项 HTTP 测试全部且仅覆盖一次，未降低生产哈希成本或跳过测试。最终精确源码 CI 结果后续记录。

## 2026-11-10 · 0.5.0 发布与部分部署

- 正式源码 `612e93419e90d33ba42fa0ca8a2616591d19e3ec`；[精确源码 CI](https://github.com/Vic020/CoFlow/actions/runs/42669790181) 的 Web 和三个 API race 分组全部成功，最长作业约 4 分钟。[Release v0.5.0](https://github.com/Vic020/CoFlow/releases/tag/v0.5.0) 已发布，统一 Skill 1.5.0；标签固定在上述源码。
- [镜像工作流](https://github.com/Vic020/CoFlow/actions/runs/42670574621) 成功，两份公开镜像的 index／manifest／config 摘要、amd64 平台及源码／版本标签经匿名验证。自用实例固定摘要部署成功，备份完整解码、16 项迁移、原数据／加密主密钥／模型配置密文元数据保留、健康、七份规范下载及 Context 页面通过；镜像拉取 7.841 秒，切换及内部健康 2.411 秒。新增 Context／目录／图谱／委托接口匿名访问全部为 401。
- **Pages 尚未升级。** [原运行](https://github.com/Vic020/CoFlow/actions/runs/42671131856) 三次尝试在构建前或部署作业启动前失败，实际执行的构建成功，公开运行注释为 GitHub “Internal server error”。保留失败历史后发起的[同源码新运行](https://github.com/Vic020/CoFlow/actions/runs/42673176378) 也失败；没有更改部署保护或伪造完成检查点。GitHub [官方 Actions 事故](https://stspg.io/7yw63xl9ztrv) 当时状态为 investigating／major outage，仍待平台恢复后续跑并做线上校验。
- 两个获授权空间均已上报真实部分完成和 Pages 阻塞，任务／简报关联已回读；复用 Context 主任务至待确认，发布任务保持进行中，没有关闭真实模型、MCP、Coding Agent 或容量专项。真实空间身份、业务对象 ID、私有备份和凭证不写入公开记录。
- 发布检查点、失败运行历史、固定摘要、未完成 Pages 阶段及恢复命令保存在 Git 忽略的本机记录中。服务器、Release、镜像与 Pages 分别计状态，不把前三项完成写成全部部署完成；本节的后续文档提交不改变正式源码标签，也不代表其 CI 已通过。

## 2026-11-10 · 一键 AI 操作统一进度（本地 Unreleased）

- Context／Todo／Timeline／Calendar 的一键提取、目录及文档整理改由按账号／空间隔离的工作区控制器执行；来源按钮可打开“运行任务”，助手全屏左栏与紧凑面板有入口，边缘助手显示活动计数。列表展示本批总量、已处理／已保存／待复核数量、实际错误、来源页、Context 结果和返回的助手对话 ID；定时任务仍使用原独立入口。
- 站内导航不再因按钮卸载停止本批；初始范围和请求身份保留。停止仅阻止后续条目，当前请求可能继续保存；继续只处理未完成条目。传输结果未知时保留相同请求体，明确单项失败另起尝试。会话缓存只含内部 ID、计数、状态与安全来源路径，不含正文、回复、错误正文或配置密钥；刷新恢复原活动项为待确认，不自动执行，身份切换阻止旧范围后续写入。
- 91 项 JS 全量及后续受影响的 5 项操作状态测试／8 项 i18n 复核、TypeScript、文档／版本／diff 检查通过；隔离团队与离线演示 webpack 生产构建均通过。没有新增 Go 接口、数据库迁移、Token 权限、服务端后台队列或跨设备实时运行承诺。
- 独立 Chrome 在 Git 忽略副本对每项合成处理加 1.5 秒延迟：立刻看到运行项及 0/4；关闭弹窗并转入助手后仍完成 4/4；来源标题尺寸不变；刷新出现待确认且没有自动重跑；停止完成当前 1 项后保留，继续只跑余下 3 项。模拟失败同时在来源和助手显示实际原因，继续复用同一操作并完成。390px 弹窗内部滚动、无横向溢出、无脚本错误；原 3102 演示入口另行 smoke 通过。
- 仅使用合成演示和模型假响应，未调用真实模型、未写真实团队，未提交推送或部署。临时验收预览关闭，原 3102 用户预览保留；应用 0.5.0／Skill 1.5.0 不变，变更记录于 Unreleased。

## 2026-11-10 · 持久本地团队与部署模拟（本地 Unreleased）

- 新增 `compose.local.yaml`、本机网关镜像与 `local:team` 命令，独立 PostgreSQL 卷、固定加密密钥、真实团队账号及同源 Go／Next.js 生产服务；保留原 3102 离线演示，团队入口只监听 127.0.0.1:3103，开发 API 只监听 127.0.0.1:18083，数据库不发布宿主端口。随机配置和初始登录信息仅在 Git／Docker 忽略的本机目录，目录 700、敏感文件 600；没有导入线上数据或配置。
- 初始化三个练习任务、一条关联进度、日历节点，以及父子 Context 文档，子文档带 Todo／Timeline／Calendar 三个真实来源。数据库／API／Web／网关重启后使用原会话读取相同 ID、修订和文档来源；重复启动未改写示例或密钥。备份做完整解码检查通过，未执行数据库恢复或清空操作。
- 本机目录绑定挂载被容器拒绝读取，网关改为构建时复制无敏感信息的 Caddy 配置，避免依赖宿主机文件挂载权限；期间 Docker CLI 曾阻塞，未重启全局容器运行时或操作其他数据库，恢复后仅继续本环境。
- `dev` 实测在同一入口切换为 Next.js 热更新，使用 `.next-team`，复用同一 Go／PostgreSQL；Ctrl+C 后容器入口恢复。开发与容器两种前端分别以本地账号浏览器验收：真实登录、Context 目录、个人 AI 配置表单、未验证不可保存，无脚本错误；拦截外部请求，未填入／调用厂商 Key。模型配置初始为空，实际厂商能力由使用者自行配置后验收。
- 五项私有文件／稳定密钥／缺失数据卷保护／本地 Compose 边界单元测试、类型、镜像规则、文档／版本和 diff 检查通过。已有初始化记录而配置／卷／数据库不匹配时停止，不自动生成新密钥或空白替代库。用户可用服务保持运行，非一次性验收环境；无新版本、Git 提交推送、远程部署、Agent 绑定或定时任务。

## 2026-11-10 · 0.5.1 发布与部署

- 应用 0.5.1、Skill 1.5.0；发布源码 `99986d1127c682a45c5fc0b78eef6839c39b7b2a`，精确源码 [CI 42781127313](https://github.com/Vic020/CoFlow/actions/runs/42781127313) 的 Web 与三个 API race 分组全部成功。[Release v0.5.1](https://github.com/Vic020/CoFlow/releases/tag/v0.5.1) 固定该源码，不移动旧标签。
- [镜像 42781821529](https://github.com/Vic020/CoFlow/actions/runs/42781821529) 成功，API／Web 匿名 manifest、内容摘要、amd64 平台与版本／源码标签匹配。GitHub API 查询期间短暂失败，复用原运行与检查点恢复，未重复触发镜像。
- [Pages 42782530139](https://github.com/Vic020/CoFlow/actions/runs/42782530139) 构建和部署成功；七份规范下载与发布源码逐字节一致，API 404。新版独立部署取代此前受 Actions 平台故障阻塞的 0.5.0 演示更新；旧失败运行和故障事实保留，不宣称它们成功。
- 自用实例固定摘要升级至 0.5.1：备份完整解码、16 个迁移、既有数据／加密主密钥／配置密文元数据保留、健康／匿名权限／七份规范下载通过；镜像拉取 9.084 秒，切换及内部健康 2.329 秒。数据库和网关保留。
- 两个获授权目标的发布 Todo 与 Timeline 简报均已保存并回读；旧 Pages 阻塞任务由后续版本解决并关联本次进度，原故障简报保留。Context 主任务继续待确认，真实模型、外部 MCP、实际 Coding Agent 和容量专项未因发布关闭。私有地址、身份、上报链接及运维收据只保存在本机记录；未修改 Wiki／Projects，未覆盖用户级 Skill。
- 本地 3102 离线演示与 3103 持久团队入口仍可访问；本次没有重建本地镜像、替换其密钥或数据。发布后文档补充提交与其 CI 独立于上述源码证据。

## 2026-11-10 · AI 运行任务入口与输出截断修复（本地 Unreleased）

- 运行任务入口改用内容宽度，图标与计数不压缩。离线合成浏览器在 1200／760／390px、英文／中文、两位运行计数下检查按钮子项边界，无重叠和稳定状态页面溢出；窗口缩放后等待布局稳定，未将过渡测量误判为持续溢出。
- Context 一键操作使用独立 8192-token 输出上限，普通聊天维持 2048；单来源提示优先一份精简主文档，保留原有工具／轮数边界。长度截断与其他未完成请求分别提示，不执行不完整工具参数，不自动重试付费请求。
- Go 助手包 race、Chat Completions／Responses 输出预算及截断回归（含流式半截工具调用）、5 项运行任务生命周期测试、TypeScript、多语言、文档／版本和 diff 检查通过。真实模型兼容与效果未调用验收；不能将上限调整声称为所有长文档都可成功。修复未发版、未部署远端、未上报。

本次本地团队更新：先创建私有备份并完整解码，再重建本地 API／Web（生产 webpack 构建通过）；3103 健康为 0.5.1，原联动 Todo／Timeline／Calendar／父子 Context ID 登录回读通过，数据库与网关未重建。原账号和固定加密配置复用，未调用模型、未重置账号。3102 离线预览已启动供布局复测。

## 2026-11-10 · 可选实时模型配置名称（本地 Unreleased）

名称改为“配置名称（可选）”，按服务商／模型实时生成；手动改名保持，清空恢复自动，已有名称不覆盖。TypeScript、多语言、文档和 diff 检查通过；3103 本地前端生产构建并更新，浏览器验证可选输入、模型联动、自定义保护、清空恢复、验证请求内最终名称及改名不使验证失效。验证响应使用合成拦截，未调用厂商、未保存或改写已有配置。未提交、发版或远端部署。

## 2026-11-10 · 本地模型验证的 Fake-IP 连接诊断（Unreleased）

容器 DNS 将模型服务域名解析到 198.18.0.0/15 保留地址，触发原有 SSRF 检查；直接指定公共 DNS 也仍返回 Fake-IP。用两家独立 HTTPS DNS 核对同一公网答案，仅在 Git 忽略、权限 600 的本地网络覆盖中为 API 添加域名映射，保留原域名、TLS、公网检查及现有数据库／密钥。重建本地 API／Web后，域名解析为公网地址，无凭证 HTTPS `/models` 返回预期 401，3103 健康通过；这证明网络可达，不代表用户密钥或付费模型调用已验收。未读取、替换或发送用户 Key，未修改全局代理或生产环境；静态地址变更需重新核对。

模型连接错误新增非公网／Fake-IP、DNS 失败和超时的安全分类，Go 助手包 race 与诊断回归、多语言／类型／文档检查通过。本地网络覆盖的普通文件／600 权限／拒绝链接和命令合并纳入安全测试。

## 2026-11-10 · 运行任务逐项进度（本地 Unreleased）

任务明细可展开／收起，按来源保留处理中、已处理、失败、未开始及每项保存结果；失败保留前项与本项已返回的部分成果，继续跳过已处理来源。目录／文档入口传递当前已读标题，仅在内存使用；会话摘要不持久化标题、错误或正文，刷新中在途项变为待确认，旧摘要不补造明细。

7 项生命周期／部分失败／续跑／刷新隐私测试、类型、多语言和文档检查通过。3103 前端生产构建并更新；隔离浏览器植入合成摘要，验收三项明细的完成／失败／待处理、保存结果、展开收起及 390px 无横向溢出。未调用真实模型、未写合成业务记录；本次用户失败请求的具体原因未读取，不宣称其已产生保存成果。

## 2026-11-11 · Context 工具轮次耗尽的真实联调修复（本地 Unreleased）

- 修复有效提案仍需额外模型总结轮次、达到轮数后事务回滚的问题。Context 一键操作收到通过权限和版本校验的提案即进入保存流程；独立最多 8 轮、仍为 12 次工具调用，普通聊天仍 5 轮。诊断日志仅包含允许工具名、轮次和执行状态。
- 在独立合成 PostgreSQL schema 运行全组 TestContextOneClick race 验收通过（37.057 秒），新回归覆盖第五／六轮才返回提案、无需额外总结调用、真实保存／生效及同请求重放不调用模型。Go 助手包 race、类型／文档／版本检查通过。
- 本地使用者明确授权实际调用后，使用其已验证 DeepSeek 配置完成单来源提取，18.04 秒返回 1 项、无错误，并回读修订与生效状态。随后真实页面启动两来源批处理，2/2 完成、返回 2 条保存结果、0 错误，各结果回读通过；没有代理合成模型响应。密钥始终由 Go 从既有加密配置使用，未输出或复制。真实响应与截图只保存在 Git 忽略的私有本机目录，不发布到 Git 或外部服务。
- 首次页面验收脚本误用了默认 30 秒等待而提前结束，未将该次标为成功；改正等待后完成上述两来源验收。已存在的失败记录保持历史事实，新成功记录属于隔离验收浏览器会话；用户可在原页面与助手历史核对已保存变更。没有新增自动重试或自动化，不扩大为其他厂商、MCP 或容量验收；未提交、发版或远端部署。

## 2026-11-11 · AI 执行计划与加载／停止槽（本地 Unreleased）

- 共用 AI 提取／整理按钮先展示只读计划：处理范围、逐项来源数量与标题、所用配置、Context 写入影响和模型计费说明。取消不发执行请求；确认后复用冻结的来源清单，不二次发现并扩大范围；配置修订或范围变化需重新确认。数量未知的范围扫描明确告知待确定，继续入口说明只处理剩余项。
- 加载与停止图标共用原停止槽，默认加载、悬停或键盘聚焦显示停止；触屏使用可见停止，主按钮不再重复旋转。
- 8 项运行任务／计划只读与清单冻结测试、类型、多语言／文档／版本检查通过。隔离本地浏览器验收预览／取消零执行请求、确认后执行、悬停图标透明度切换及槽位尺寸不变、停止阻断后续来源、继续预览、单文档整理与 390px 弹窗布局。执行接口均用合成拦截，未调用厂商或写业务文档。单文档验收改用实际目录阅读入口，未把打开详情链接误作内嵌阅读。
- 本地 3103 前端生产构建并更新，原数据库、模型密钥与私有 DNS 设置保留；未提交、发版、远端部署或上报。

## 2026-11-11 · 统一 Context 按钮与浮层反馈（本地 Unreleased）

- 目录、正文与探索等共用 AI 入口保持动作名称、紧凑按钮高度与固定状态槽；结果用状态图标表达，运行继续复用加载／悬停停止。长错误不再在按钮下常驻，而通过顶层 Portal 的悬停／聚焦浮层查看，支持换行、最大高度、视口避让、Esc／外部点击关闭及查看任务。目录显式限制横向溢出。
- 本地合成错误注入验收：目录宽度、正文起点和按钮尺寸前后一致；目录 scrollWidth 未超过 clientWidth；超长无空格错误在浮层换行，浮层确实位于 body、未成为目录溢出内容；悬停、聚焦、Esc、查看任务交互通过。探索入口统一尺寸，390px 浮层在视口内且页面无横向溢出。测试窗口缩放会结束悬停，重新悬停后核对边界。
- 使用含实际文档的目录组验收，空目录仍按计划规则禁用开始；执行接口均合成拦截，未调用厂商或写业务文档。8 项任务生命周期测试、类型、多语言、文档／diff 检查与本地生产构建通过。3103 已更新，账号、密钥、业务数据及私有 DNS 覆盖保留；未提交、发版、远端部署或上报。

## 2026-11-11 · 运行任务紧凑折叠列表（本地 Unreleased）

任务统一为默认收起的概要行，失败也不自动展开；概要显示动作、来源、状态、时间与处理／保存数，零复核计数省略，只有运行中显示细进度。点击一行直接展开来源明细、说明和操作，避免重复层级。

类型、多语言、文档／diff 和本地前端生产构建通过；隔离浏览器以 6 条合成记录验收默认全部收起、各行高度小于 85px、明细隐藏、鼠标展开与键盘收起、390px 无横向溢出。已更新 3103，未调用模型或写业务数据；未提交、发版、远端部署。

## 2026-11-11 · 0.5.2 发布与部署

- 应用 0.5.2、Skill 1.5.0；发布源码 `5b540a07652469b081d29d59c61990895c06cc5f`，[CI 42862634074](https://github.com/Vic020/CoFlow/actions/runs/42862634074) 的 Web 与三个 API race 分组全部成功。[Release v0.5.2](https://github.com/Vic020/CoFlow/releases/tag/v0.5.2) 固定该源码，不移动旧标签。
- [镜像 42863729835](https://github.com/Vic020/CoFlow/actions/runs/42863729835) 成功，API／Web 匿名访问、manifest／内容摘要、amd64 平台及版本／源码标签核验通过。[Pages 42864338281](https://github.com/Vic020/CoFlow/actions/runs/42864338281) 构建与部署成功，七份规范下载逐字节匹配，API 404。
- 自用实例按固定摘要升级至 0.5.2：备份完整解码、16 个迁移、原数据／加密主密钥／模型配置密文元数据保留、健康／匿名权限／七份规范下载通过。镜像拉取 8.219 秒，切换及内部健康 2.413 秒；数据库和网关保留。本机 Fake-IP／域名覆盖没有进入公开源码或生产部署。
- 标签阶段 Git 远端读取短暂失败，核查尚无标签／Release 后复用原源码和检查点恢复；没有重写标签或重复触发成功的构建。两个获授权 CoFlow 目标的发布任务和简报保存及关联回读通过，Context 主任务继续待确认，其他专项未随发布关闭；真实身份、上报链接与运维收据仅在私有记录。
- 未更新 Wiki／Projects 或用户级 Skill；原本地预览、持久团队及密钥／数据保留，本次没有因发布重建本地镜像。公开验证补充提交与其 CI 独立于上述已通过的发布源码，正式标签不移动。

## 2026-11-11 · 会话提前创建与模板直接启动（本地 Unreleased）

- 会话在首轮模型调用前独立创建私有标题、配置快照和原请求；成功回复清除未完成输入，失败保留供本人手动重试，不能自动重跑。模型结果／动作草稿仍原子提交，生成中的会话可被本人读取列表，其他成员隔离、归档限制与配置快照变化保护保留。POST /assistant/conversations 纳入规范，下载副本重新生成；无 SQL 迁移或版本变化。
- 侧栏显示“所有会话”，原搜索、活动／归档／回收站筛选及分页保留；新记录立即合入列表，正在执行时有限刷新。项目／领域／成员类模板参数使用现有元数据下拉并准确匹配当前范围，提交 ID／领域名；未知参数仍为文本。任务模板的启动按钮直接以当前版本和最新参数开启会话，不带旧的联网／MCP 选择，后续业务写入仍需确认。定时任务参数复用控件，未创建定时任务。
- Go race 隔离 PostgreSQL 验收通过：首回复前读取历史、成员隔离、创建不调用模型、同请求复用与重放不重复调用、失败保留、归档拒绝复活、首轮配置变化拒绝；Context 一键保存回归通过（47.325 秒）。既有助手配置隔离、历史／模板、重试、流式完成回归通过（30.276 秒）。Go 助手包 race、94 项 JS、类型／多语言／文档／版本与 diff 检查通过。
- 本地 3103 生产前端／API 已更新，保留原数据库、账号、密钥与网络覆盖。浏览器使用合成会话／模型接口拦截验证项目默认匹配和下拉、必填阻止启动、所选项目 ID 与最新参数、点击后直接发起、未回复时新记录可见及仅一次请求；未创建真实 QA 会话、未调用厂商、未写业务数据。未提交、发版、远端部署或上报。

## 2026-11-11 · 0.5.3 发布与部署

- 应用 0.5.3、Skill 1.5.0；发布源码 `aca9540304a808b4800cf0291f8bab24bd7928fe`，[CI 42967221791](https://github.com/Vic020/CoFlow/actions/runs/42967221791) 的 Web 与三个 API race 分组全部成功。[Release v0.5.3](https://github.com/Vic020/CoFlow/releases/tag/v0.5.3) 固定该源码。
- [镜像 42967865779](https://github.com/Vic020/CoFlow/actions/runs/42967865779) 成功，API／Web 匿名访问、manifest／内容摘要、amd64 平台与版本／源码标签核验通过。[Pages 42968248158](https://github.com/Vic020/CoFlow/actions/runs/42968248158) 构建部署成功，七份规范下载匹配、API 404；维持独立的离线合成演示。
- 自用实例按固定摘要升级至 0.5.3：备份完整解码、16 个迁移、原数据／加密主密钥／模型配置密文元数据保留、健康／匿名权限／七份规范下载通过。镜像拉取 8.134 秒，切换及内部健康 2.396 秒；数据库与网关保留。
- runner 达到本轮等待预算后，从同一源码及工作流检查点继续；未重复成功构建或移动标签。两个获授权 CoFlow 目标的发布任务完成，简报与任务关联回读通过；Context 主任务继续待确认，其他厂商／MCP／CLI／容量验收未随发布关闭。真实身份、上报链接及运维收据仅存私有记录。
- 未更新 Wiki／Projects 或用户级 Skill，未重建原本地 3102／3103，保留用户配置与数据。该公开验证补充提交及其 CI 独立于已通过的发布源码，不移动正式标签。

## 2026-11-12 · 协作闭环与数据统计首版（本地 Unreleased）

- 完成隔离 PostgreSQL 的完整交付链：两成员创建／维护同一 Todo，关联 Timeline 证据与 Calendar 排期，按修订号拒绝陈旧修改；助手提取有来源的 Context，经网页确认后在新会话中检索同一知识。助手统计工具与网页复用同一 Go 服务及源记录；统计不生成动作草稿，跨团队总数、模块读取范围、数据变化分页与删除后的统计一致性均验收。
- 新增侧栏统计页、公共工作范围、7／30 天与自定义日期／时区、Agent／Model 来源筛选、快照／期间事件、趋势、完成用时、项目／领域／成员／来源分组、每页 50 条来源下钻与只读 AI 查询。已交付简报是期间新建对象的当前状态，不伪造历史交付日；任务完成／重开按事件快照去重，历史缺失明确说明。旧协作完成无归属快照时仅提供团队总数，不用当前负责人推算历史。
- 55 项 HTTP 集成场景按既有三个分组在隔离 schema 执行，均通过 race，其他 Go 包 race 也通过。最终新增统计用例及助手／workspace race 再次通过；99 项 JS、类型、多语言、文档、版本与 diff 检查通过。完整回归后的小范围修改又运行了对应测试，不把旧快照检查冒认为新结果。
- 可手算样本覆盖区间末端排除、夏令时 23 小时日、重复链接、多领域、转派、完成／重开／再完成、归档、缺少周期起点、未知／失效分页与权限遗漏；已完成协作重复提交终态不算新的完成。1 万任务的纯 Go 聚合样本约 31 毫秒／次（3 次迭代）。另在 PostgreSQL 放入 5000 任务、1 万事件快照、约 11.9 MiB JSON：完整 HTTP 读取 race 下约 2.782 秒，普通构建约 0.498 秒；结果去重、50 条分页、用时分布与查询前后文档指纹不变。仅为本机合成样本，不等同生产 SLO 或 10 万对象容量承诺。
- 本地持久团队浏览器验收真实 API 指标、来源链接、导航高亮、全局范围、分组和日期切换；延迟 700ms 请求时原内容与页头高度保持，390px 无页面横向溢出。首读失败会退出骨架并提供重试，重试后恢复真实指标，已验收。API／Web 在本机重建，原数据库、账号、密钥及网关保留。Docker Hub 一度返回 401／EOF，改用临时无登录配置；后续隔离源码快照复用相同依赖的安装层，根清单只保留旧测试脚本元数据，运行时代码和锁文件为当前内容，不修改全局 Docker 凭证或公开构建流程。
- 独立 webpack 静态导出成功，统计页及简报下钻在阻断所有外部请求时可用，零 `/api/` 请求；只用合成演示数据。临时静态验收服务已停止，原本地预览保留。原始响应和截图只在 Git 忽略目录。
- 真实 DeepSeek 统计验收因自动审批要求明确外部披露授权而未执行，授权问题保持待答；没有用隔离模型响应冒认为真实厂商成功。其他厂商、实际 MCP／Coding Agent 跨会话与生产容量仍按原范围待验收。未修改版本、创建发布、提交推送、部署远端或上报团队；README 双语、统计手册、OpenAPI、路线图和 Skill 参考已同步至本地 Unreleased。

## 2026-11-14 · DeepSeek 真实只读统计验收（本地 Unreleased）

- 维护者明确授权一次真实只读验收后，使用本地已验证的 DeepSeek 配置和既有合成项目，发起一轮助手统计会话；未读取或输出 API Key，没有开启联网搜索或 MCP。整轮约 6.479 秒；真实 trace 只包含成功的 `read_statistics`。
- 模型返回的 `reports_created`、`todos_completed`、`todos_open` 三项整数与同条件 API 基线完全一致，并返回 Go 生成的统计来源链接。没有动作草稿；查询前后指标一致，关联合成 Todo、Timeline、Calendar、Context 的完整读取指纹未变。
- 请求意图先保存在本地以阻止误重试，原始回复、会话 ID 和验证证据仅存 Git 忽略目录。此结果仅覆盖该配置的一次小范围真实统计查询，不扩大为其他厂商、MCP、Coding Agent、长期可靠性或生产容量验收；没有创建任务、发布简报、启用自动化、提交推送或远端部署。
- 11 月 12 日自动审批所需的外部披露授权现已获得，并完成本次验证；原阻塞记录保留为当时事实。应用仍为 0.5.3、Skill 1.5.0，统计功能仍处于 Unreleased。

## 2026-11-23～24 · 0.6.0 发布与部署

- 应用 0.6.0、统一 Skill 1.6.0。发布源码 `9df85519c0dee3b39c822740fd8f9ef295075377`，[精确源码 CI](https://github.com/Vic020/CoFlow/actions/runs/45203167966) 通过。[Release v0.6.0](https://github.com/Vic020/CoFlow/releases/tag/v0.6.0) 指向该提交。
- [API／Web 镜像](https://github.com/Vic020/CoFlow/actions/runs/45204071072) 通过镜像摘要与源码核验。[Pages](https://github.com/Vic020/CoFlow/actions/runs/45204933277) 与自用实例部署及七份规范下载核验均通过。自用实例备份完整解码，沿用 16 个迁移，镜像拉取约 11.9 秒，切换及内部健康检查约 5.4 秒。
- 两个环境的 Data 页面均可访问。自用实例的统计接口匿名访问返回 401，两个获授权空间分别验证了统计读取和来源选项；Pages 统计 API 返回 404，演示使用离线合成数据。发布简报及关联任务在两个空间均已回读。

## 2026-11-24 · 0.6.0 真实跨会话交接

- 两个独立的 Codex Agent 会话在同一获授权项目中完成一项实际文档任务。第一段补齐发布验证文档，并将交接要求记录在同一 Todo 及其关联 Timeline。第二段通过已保存的增量游标识别原对象，从任务反馈与首份简报恢复上下文，补齐协作闭环的人工验收步骤。
- 旧修订写入返回 HTTP 409。第二个会话重读任务与看板后，按新修订提交交付简报及状态更新。两份简报均关联同一 Todo。Data API 的「新增进展」包含两份简报，「待确认任务」包含原 Todo，明细返回对应的原件链接。人工验收仍待维护者确认。
- 两个会话使用同一获授权成员身份，验证范围为跨会话接手、修订冲突和来源回链。长期 Context 知识库读取因现有凭证缺少权限返回 403。两个不同的 Agent 产品、不同成员身份之间的交接和外部 MCP 保持独立待验收。空间及对象标识仅存本地忽略目录。

- 后续只读核验通过线上空间隔离。原空间可读回待确认 Todo 及交付简报，另一空间读取同一对象分别返回 404。两个空间现有 Agent 凭证查询长期 Context 均返回 403。两份绑定对应同一成员，无法据此验证线上跨成员交接。
- 本地隔离 PostgreSQL 复跑四项 HTTP race 测试，全部通过（47.762 秒）。合成的两个独立成员经显式委托接手同一 Todo，旧修订触发 409，按当前修订恢复更新。新客户端复用原身份，在接续接口读回已确认且有来源的 Context。另核验增量游标的身份与权限边界、个人知识可见性，以及统计来源和空间隔离。线上跨成员实测仍需同项目的第二成员，长期知识实测仍需具备 `context:read` 的凭证。

## CLI 本地验收

- 本地 tarball 离线安装通过，可运行 `coflow --version`。脚本覆盖逐级帮助、错误提示、OAuth 轮询、空间选择、目录绑定、命令草案和按项目隔离的交接游标。
- 隔离 PostgreSQL 测试通过。覆盖设备授权兑换和撤销、旧 Agent Token 兼容、跨空间确认、项目及单任务边界、批量改期整体回滚与重试，以及 Data 交付闭环。
- 网页生产构建使用 webpack 通过。钥匙串交互、CLI 网页草案的逐条浏览器交互和真实 AI／MCP 厂商未实测。

## Rust CLI 迁移验收

- Cargo 锁定依赖后可离线安装，清除 PATH 中的 Node 环境后可运行 `coflow --version`。
- Rust 测试覆盖 110 条命令的帮助清单、请求与错误格式、网页确认草案、OAuth 轮询与撤销、旧凭证文件、多空间选择、目录绑定及交接游标。macOS 系统钥匙串读写已编译，实际登录钥匙串交互未实测。
- Rust CLI 已连接隔离 Go 演示 API，验证任务创建与重试、移动、带任务关联的简报和评论、日历节点、Context 以及 Data 下钻。
- Web 生产构建、脚本测试、文档和版本一致性检查通过。

## 0.7.6 AI 后台任务发布前验收（2026-12-14）

- 隔离 PostgreSQL 和模拟模型通过 Go 全量测试及后台任务并发测试。连续读取 14 条不同任务后正常汇总，重复读取会收尾。连续 22 轮对话保留全部历史，发给模型的较早内容按窗口压缩。
- 验证了文字续写、不完整工具参数丢弃、任务预算暂停与检查点恢复、重复请求复用结果、批量提取跳过已完成项。暂停或撤销配置后，迟到的回复未写入会话。
- Next.js 生产构建、类型检查与 121 项脚本测试通过。Chromium 使用合成接口验证中英文界面的执行记录、刷新重连、暂停与继续、个人预算保存及逐项处理说明。这组合成检查未连接生产环境和真实模型服务。
