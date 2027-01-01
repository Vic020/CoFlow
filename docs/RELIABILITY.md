# 性能与不变量

## 测量范围

对照源码为 `da857ae`。在同一台 Apple M3 Max 上用 PostgreSQL 17、Go 单核和合成团队，登录后经回环 HTTP 读取。每篇简报有三条评论，四分之一有链接和提及，Todo 看板为空。预热一次后取七次顺序请求的中位数。计时含鉴权、SQL、组装、JSON 编码及完整响应传输，未计浏览器解析、渲染、并发竞争和公网延迟。

| 简报 / 评论 | 请求 | 对照 | 优化后 | 提速 |
| --- | --- | ---: | ---: | ---: |
| 1,000 / 3,000 | 全量列表 | 25.599 ms | 14.050 ms | 1.82 倍 |
| 1,000 / 3,000 | 单篇详情 | 20.885 ms | 1.490 ms | 14.02 倍 |
| 10,000 / 30,000 | 全量列表 | 1,251.987 ms | 86.225 ms | 14.52 倍 |
| 10,000 / 30,000 | 单篇详情 | 1,239.614 ms | 1.700 ms | 729.18 倍 |

原详情端点读取整队记录后才选出一篇。新查询用团队与简报 ID 限定可见行，在同一语句中读取未删除的评论。列表按简报主键关联评论，平均组装复杂度从 O(R × C) 降至 O(R + C)，R 为简报数，C 为评论数。最大样本的列表仍传输 10,872,799 字节，详情只传输 1,127 字节。一次预热同时校验详情与列表对应行逐字节一致。

下列 Go 基准独立测量内存里的工作，取五次中位数，不计模型、SQL 和网络。

| 范围 | 对照 | 优化后 |
| --- | ---: | ---: |
| 10,000 个任务，三项一组串联，含当次建索引 | 78.809 ms | 0.384 ms |
| 本地演示读取 100 篇约 8 KB 的简报 | 4.749 ms | 0.042 ms |
| AI 流式解析 4,096 个文本片段 | 17.011 ms | 7.093 ms |
| AI 流式解析 2,048 个 Context 参数片段 | 7.027 ms | 4.227 ms |
| AI 证据窗口连续追加 48 轮 | 6.338 ms | 0.420 ms |

任务阻塞索引只在一次读遍历中使用，最多先顺序查 20 次。万项样本额外分配约 108 KiB。流式文本累计分配从 120.4 MB 降到 7.5 MB。吞吐量取决于数据分布，以上倍数仅适用于对应场景。

## 已复现的反例

| 条件 | 原行为 | 当前检查 |
| --- | --- | --- |
| 简报版本 1 已更新到 2，随后收到事件时间为 1 的评论 | 版本回到 1，旧编辑有机会再次通过 | 更新版本严格递增。评论保留原事件时间。重复删除和恢复保持幂等 |
| 保存后修改原对象的领域、链接或分类字节 | 内存版存储内容可绕过版本校验被修改 | 写入参数和每次读取的可变字段相互隔离。持久化失败恢复原快照 |
| 同一秒的 .123500 先返回，.123300 后返回 | 旧失败可覆盖新结果 | 精确到毫秒后再比较剩余小数位 |
| 两次搜索为 `q=a?b`、`q=a?c` | 查询字符串被第二个问号截断 | 仅首个问号分隔路径与查询 |
| 未知占位符 `{constructor}` | 可能显示继承的函数值 | 仅替换自有字段 |
| PostgreSQL 和 Go 进程时区不同 | 优化初版中列表和详情的时间偏移文本不同 | 统一解码后的时间表示，并对同一时刻的评论按 ID 排序 |

## 代码规模

以 `da857ae` 为基线，统计 `apps/` 和 `scripts/` 的 Go、Rust、TS、TSX、CSS、SQL、MJS、Python、Shell 源文件及 `apps/cli/commands.json`，按物理行计算。排除独立测试、验证脚本、声明文件与 sqlc 生成目录。同一文件内的测试一并计入。该口径从 88,642 行降至 87,489 行，减少 1,153 行（1.30%）。主要删减来自 98 处 HTTP 响应分支去重、84 条无引用样式，以及 CLI 命令参数和帮助默认值复用。含新增测试、文档和生成文件的全仓文本行数增加，未达到减半目标。

## 证明边界

[Z3 脚本](../scripts/prove-invariants.py) 对每条性质的否定求解。无解表示给定模型和前提下成立。两个旧实现的反例和一个候选算法的反例必须有解。证明不覆盖编译器、外部系统、时钟解析器、越界时间或全部并发执行。另用真实实现做属性和集成检查，防止模型与代码分离。

| 模型 | 归纳步骤或判定条件 |
| --- | --- |
| 简报版本 | 假定同一行串行更新且时间可表示。PostgreSQL 取事件时间与旧版本加一微秒的较大者。Go 在事件时间未前进时补一微秒。每次成功变更都严格递增，归纳得到任意旧版本均不再匹配。两个相同前置条件的编辑至多一个成功 |
| 阻塞索引 | 空后缀无已完成项。从右向左加入一项，ID 不匹配则保留后缀值，匹配时用当前项覆盖，包括撤销已完成状态。归纳得到与从左向右首个匹配相同的结果 |
| 证据窗口 | 假定组在入窗后不再改变，编码可用。非空 JSON 数组的字节数为各组总长加组数再加一。追加和移除各含一个逗号。每轮裁剪严格减少组数并保留最后一组 |
| 任务时间 | 规范化后的整毫秒与其余 0 至 999,999 纳秒按字典序比较，等价于比较完整时间 |
| 上线重试 | 仅暂时性读取错误可进入下一次尝试，重试额度严格减少。分类器由离线组合测试另行验证 |
| 周期归属 | 按同一时区得到自然日后，区间内每个日期只落入一个 1、7 或 14 天分组。观测日和发布日期各自计算 |
| 评论归属 | 假定可见简报主键唯一、索引准确。对每条评论，索引命中与逐篇扫描的追加条件一致。由空列表逐条追加，保留每篇的顺序和数量 |

## 历史回归覆盖

| 历史问题 | 可执行检查 |
| --- | --- |
| 0.5.0 委托不可见、错误授权、重复任务操作 | [委托、接续与重放](../apps/api/internal/workspace/delegation_properties_test.go) |
| 0.5.2 有效 Context 因额外总结轮次回滚 | [第 2 至 10 轮分别提交提案并重放](../apps/api/internal/httpapi/knowledge_integration_test.go) |
| 0.7.2 新建项目星标、历史动态遗漏或重叠 | [两个项目和一个任务的八种星标组合](../apps/api/internal/httpapi/inbox_integration_test.go) |
| 0.7.6 全天排期与 0.7.7 同回复多任务误冲突 | [日期、六种动作顺序与外部修改](../apps/api/internal/assistant/action_properties_test.go) |
| 0.8.0 重试后旧草稿覆盖确认结果 | [编辑与取消、确认的组合](../apps/api/internal/httpapi/assistant_integration_test.go) |
| 0.8.2 多日指标漏写、Context 分类、历史证据丢失 | [助手业务属性](../apps/api/internal/assistant/engine_properties_test.go) · [脱敏诊断](../apps/api/internal/assistant/diagnosis_test.go) |
| 流式中断、乱序工具调用、参数截断 | [双协议与分片](../apps/api/internal/assistant/stream_properties_test.go) |
| 0.8.4 至 0.9.2 任务提醒、缓存隔离、筛选、日历和指标 | [Web 属性](../scripts/web-properties.test.mjs)，15 组各 64 个种子 |
| 0.8.5 条件写入、断线与工作流恢复 | [版本与冲突](../apps/api/internal/httpapi/report_conditions_integration_test.go) · [512 个阶段组合和 729 条读取序列](../scripts/release-properties.test.mjs) |
| 运行任务遮挡、分享弹窗、Todo 状态徽章、Timeline 焦点 | [布局检查](../scripts/layout-properties.mjs)，两种语言、四种宽度、四个场景 |
| CLI 登记、参数和审批路径 | [命令属性](../apps/cli/src/command_tests.rs)。本轮另对 154 条命令和全局帮助的文本与 JSON 做了 310 份逐字节对照 |

提交与更新日志里有合并发布记录，无法由提交数确定独立 Bug 总数。上表只列已覆盖的性质。早期视觉稿一致性、第三方框架内部修复、浏览器真实跨标签时序、供应商故障与实际线上恢复等仍需专项验证。

## 复跑

根目录执行。Go 数据库测试和 HTTP 基准须把 `COFLOW_TEST_DATABASE_URL` 指向独立的临时 PostgreSQL，缺少该变量时相关测试会跳过。基准用合成数据，数据库测试自动建立和清理独立 schema。

```sh
npm run test:properties
WEB_PROPERTY_SEED=790288 node --test scripts/web-properties.test.mjs
uv run --script scripts/prove-invariants.py
cargo test --locked --manifest-path apps/cli/Cargo.toml
(cd apps/api && go test -count=1 ./...)
(cd apps/api && go test -race ./internal/store ./internal/assistant ./internal/workspace)
(cd apps/api && go test ./internal/httpapi -run '^$' -bench '^BenchmarkReportsHTTP$' -benchtime=7x -cpu=1)
(cd apps/api && go test ./internal/store ./internal/workspace ./internal/assistant -run '^$' -bench 'Benchmark(MemoryReportList|PostgresReportAssembly|TodoBlockers|AssistantStream|AssistantEvidenceWindow)$' -benchmem -benchtime=300ms -count=5 -cpu=1)
```

布局验证需要本地 Playwright 和 Chromium。先运行 `npm run build --workspace @coflow/web -- --webpack`，再运行 `node scripts/layout-properties.mjs`。脚本只读取构建文件与合成响应。布局和 Z3 校验单独运行，常规 CI 运行 Web、上线脚本、Go 与 Rust 回归。
