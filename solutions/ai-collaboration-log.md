# AI Collaboration Log

> Required. Every AI assistant used for this challenge must append meaningful steps here. Do not replace this file with a summary at the end; preserve the chronological trail.

---

## How I built system understanding 

> 第一人称：我如何从「Slack ticket 像欠费」走到「这是 presentation + release 安全问题」。

### 1. 我先建立的心智模型（读代码后、动刀前）

```text
客户 CSV → POST /api/analysis → Mongo analysis_jobs (PENDING)
         → MQ AnalysisRequested → Worker → COMPLETED + demographics
         → GET /api/analysis/:jobId/console → UsageCostDisplay + ReviewedAiResult
         → Console HTML（唯一客户面）
```

并行还有一条 **发布面**：`ops/current-rollout-state.json` 里 stable A 99% / canary B 1% 且 `canaryHasPublicTraffic: true`。Billing 修复的代码内容，必须能安全落到 **基于 A 的新 image C**，不能原地改公网 canary B。

### 2. 我主动拆开的歧义词（避免 AI 默认合并）


| 我听到的词               | 我在本仓库里的定义                                                    | 我明确禁止混用的含义                         |
| ------------------- | ------------------------------------------------------------ | ---------------------------------- |
| balance             | 客户 prepaid wallet 余额（ticket 说扣了 $40）                         | provider 余额；auth-pool 轮转 weight    |
| total / actual cost | ticket 口语；分别映射 official $100 vs payable $40                  | 单一 `cost` 字段                       |
| usage               | job 上的 `officialUsageCostCents` / `payablePrepaidDebitCents` | gateway 事件流；auth-pool `lastUsage`  |
| stable / canary     | ALB target group + image（ops JSON）                           | git branch 名叫 stable               |
| retry               | 同一 `jobId` + `analysis:${jobId}` 幂等重放                        | 新的 `POST /api/analysis`（新计费事件）     |
| official result     | `reviewedResult`（仅 COMPLETED 后展示）                            | create 时的 preliminary demographics |


### 3. 我的根因判断（贯穿 Parts 1–4）

- **算术一致**：`100 × 0.4 = 40` → 不是 undercharge 证据。
- **产品面问题**：UI/contract 把 official 与 payable 说成含糊的 “Total usage cost”；console 未绑 `/console` DTO。
- **工程面问题**：create 路径 preliminary demographics + `delayedUpdate` 与 worker 竞态；mapper 默认值让 queued 任务看起来已扣费。
- **发布面约束**：canary 已有公网流量 → 冻结 B，紧急内容基于 A → C。

### 4. 我对 AI 的协作原则（本 challenge 里反复执行）

1. **先 spec / decision-log，再改代码**（中高风险 billing / release 不静默实现）。
2. **否决「改 ledger / 统一扣 $100」**；接受「label + contract + COMPLETED 门控」。
3. **否决 fallback UI**；接受「删除竞态触发源」。
4. **否决大爆炸重构 / 换 Kafka**；接受「surgical mapper + characterization + 约束内 scale」。
5. **验证**：characterization tests + local E2E evidence + `pnpm run verify:submission`。

---

## Candidate steering narrative (decision matrix)

> 快速对照：AI 建议 vs 我的拍板。详细时间线见下方 chronological entries。


| 场景           | AI 最初建议                     | 我的决定                                                             | 我当时的理解 / 理由                                       |
| ------------ | --------------------------- | ---------------------------------------------------------------- | ------------------------------------------------- |
| Part 1 根因    | 改 ledger / 统一扣 $100         | **否决**。只做 label + contract                                       | ticket 算术与类型注释一致；SoT 是 presentation，不是钱包写错        |
| create 路径竞态  | 加 UI fallback 藏 preliminary | **否决 fallback**。删 `calculateQuickDemographics` + `delayedUpdate` | 规则是消除触发场景，不是堆兜底                                   |
| release 紧急修复 | 直接 patch 公网 canary B        | **否决**。Phase 1 冻结；Phase 2 基于 stable A → C                        | `canaryHasPublicTraffic: true`；原地改扩大 blast radius |
| mapper 默认值   | 保留 10000/4000/0.4 方便 demo   | **纠正**。worker 持久化快照 + `snapshotAvailable`                        | queued 显示 $100/$40 = 语义撒谎                         |
| refactor 范围  | 拆整个 billing 模块              | **否决**。mapper + characterization                                 | 面试要 surgical，证明边界意识                               |
| scale 方案     | Kafka + 新 DB                | **否决**。SQS/Mongo 内分区 + idempotency                               | 题目是约束内演进，不是 greenfield                            |


**我接受 AI 的部分**：先写 `spec.md`；console 只读 `/console`；retry 幂等键 `analysis:${jobId}`；共享 repo-root `local-queue` 修 cwd 分裂；characterization 锁合同。

---

## Entry template

```md
## 2026-xx-xx HH:mm — Step title

### User prompt / intent
...

### AI action
...

### Files inspected
- ...

### Commands run
- ...

### Assumptions
- ...

### Human corrections / decisions
...

### Remaining risks
- ...
```

---

## Chronological trail

## 2026-07-16 20:47 — Draft solutions/spec.md from code

### User prompt / intent

接受「先根据当前代码起草 `solutions/spec.md`」；我要求这是动代码前的系统理解文档，不是事后补写。

### AI action

通读 analysis / console / worker / types / ops；填完 Part 1 spec：SoT map、glossary、UI states、API contract、根因假设、non-goals、blast radius、validation、AI recommendation review、release safety snapshot。未改应用代码。

### Files inspected

- apps/legacy-app/src/console/console.controller.ts
- apps/legacy-app/src/analysis/analysis-contract.ts
- apps/legacy-app/src/analysis/analysis.service.ts
- apps/legacy-app/src/analysis/analysis.controller.ts
- apps/legacy-app/src/main.ts
- apps/legacy-app/src/shared/database/database.service.ts
- apps/worker-service/src/processors/analysis.processor.ts
- apps/worker-service/src/audience-integration/mock-auth-pool.ts
- packages/shared-types/src/types.ts
- ops/current-rollout-state.json
- docs/CHALLENGE_BILLING_SEMANTICS.md
- docs/CHALLENGE_FULLSTACK_AI_WORKFLOW.md
- solutions/spec.md (written)

### Commands run

- rg for officialUsage/payablePrepaid/ledger/wallet across apps/packages/docs

### Assumptions

- Ticket `$100 / $40 / 0.4` 对应 contract 默认美分 `10000 / 4000 / 0.4`，优先按 labeling 解释。
- 仓库内无独立 wallet collection；customer wallet SoT 由 ticket + payable 字段断言。
- 我审完术语与根因后再允许改代码 / 做 release。

### Human corrections / decisions

- **我接受**「先 spec 后代码」的工作顺序。
- **我纠正** AI 把 incident 往 ledger undercharge 推的倾向：我坚持读完 SoT 后，这是 **label / contract / console wiring** 问题；算术 `100×0.4=40` 一致。
- **我要求** 在任何代码前，把 balance / cost / stable / canary 写进 decision-log 式定义。

### Remaining risks

- Create-path preliminary demographics + `delayedUpdate` 仍会污染「官方结果」观感，直到 COMPLETED 门控落地。
- Retry 幂等键已投影，但未对真实 ledger 强制。
- 文件名：README Part 2 报告写在 `part1-billing-semantics.md`（后续需在口头上澄清）。

---

## 2026-07-16 20:51 — Fix missing shared-types module on start

### User prompt / intent

本地 `pnpm start` / `start:all` 失败：`Cannot find module '@senior-challenge/shared-types'`。我要先跑通环境，再继续语义排查。

### AI action

定位到 package `main`/`types` 指向未构建的 `dist/`；对 shared-types 执行 build。

### Files inspected

- packages/shared-types/package.json
- apps/legacy-app package/tsconfig
- node_modules/@senior-challenge symlink

### Commands run

- `pnpm --filter @senior-challenge/shared-types build`

### Assumptions

- Worker 能起来是因为 type-only import 被 tsx 擦除；Nest 启动需要 `dist/*.d.ts`。

### Human corrections / decisions

- **我接受**「先 build shared-types」作为本地 unblock；不在此步加复杂 monorepo 改造。
- **我判断** 这是环境问题，不是 billing 根因；不把「装依赖失败」写进 incident 分类。

### Remaining risks

- 干净 clone 后仍需先 build shared-types，再起 legacy-app。

---

## 2026-07-16 21:06 — Clarify what spec.md completed

### User prompt / intent

确认 `solutions/spec.md` 完成了什么、还缺我拍板什么——用于面试时讲清「我读懂了什么」。

### AI action

对照模板总结已填章节 vs 仍待我正式接受的点；未改 spec。

### Files inspected

- solutions/spec.md

### Commands run

- none

### Assumptions

- 我要的是状态摘要，不是继续扩写。

### Human corrections / decisions

- **我确认** Part 1 交付物 = 填满的 `spec.md`（SoT、glossary、non-goals、blast radius、validation）。
- **我暂缓** 立刻改代码：必须先把 decision-log / Part 2 billing 语义写死，避免 AI 边写边改语义。

### Remaining risks

- 若我不明确否决「改 ledger」，后续实现仍可能漂移。

---

## 2026-07-16 21:07 — Fill decision-log + part1-billing-semantics

### User prompt / intent

继续挑战：填 `decision-log.md` 与 `part1-billing-semantics.md`（README Part 2）。我要把「术语定义 → 决策 → 验证计划」固化，再允许 UI/API 动刀。

### AI action

完成 glossary + 多条 decision entries；填 billing 报告的分类、SoT、API/UI contract、fix plan、pre-implementation verification。无应用代码 / 无 ledger 改写。

### Files inspected

- solutions/spec.md
- docs/CHALLENGE_BILLING_SEMANTICS.md
- apps/legacy-app/src/analysis/analysis-contract.ts
- packages/shared-types/src/types.ts
- ops/current-rollout-state.json

### Commands run

- none（基于既有代码阅读填文档）

### Assumptions

- 我推进 Part 2 文档 = 接受「labeling 非 undercharge」方向，除非我之后纠正。
- Customer wallet SoT 仍是 out-of-band prepaid ledger；仓库内代理是 payable 字段 + ticket。

### Human corrections / decisions

- **我拍板**：incident = wrong/ambiguous UI label + incomplete console wiring；**不是** 欠费。
- **我拍板**：official 与 payable 必须保持双字段；禁止合成单一 “Total usage cost”。
- **我拍板**：不改写历史 ledger；只修 presentation / contract。
- **我拍板**：客户 console 只读 `/console` DTO，不绑 raw job。
- **我否决**：为「修显示」去改扣款金额。

### Remaining risks

- 尚无自动化测试输出可贴到报告 §6。
- Retry 仍未对真实 ledger 强制。
- 实现 UI fix 时仍禁止热补公网 canary。

---

## 2026-07-16 21:11 — Fill Part 3 release interruption docs

### User prompt / intent

继续：填 README Part 3 release 中断产物。我要证明自己读懂了 **发布状态机**，不是只会改业务代码。

### AI action

记录观察到的 rollout snapshot；Phase 1 对公网 canary 采取 freeze+drain；紧急 Phase 2 以 stable image A 为基线出 image C；拒绝原地更新 canary B；写 HA 顺序、兼容矩阵、smoke checklist。未执行真实 release 命令。

### Files inspected

- ops/current-rollout-state.json
- ops/urgent-phase2-ticket.md
- docs/CHALLENGE_RELEASE_INTERRUPTION.md
- solutions/release-command-log.md
- solutions/part2-release-interruption.md
- solutions/decision-log.md

### Commands run

- none（文档 + 计划中的 ALB 命令示意，未对真实流量执行）

### Assumptions

- QBR 不被 Phase 1 aggregation on B 阻塞；A+C 上清晰的 official/payable 标签即可。
- 60 分钟窗口内 FE/BE 可同镜像 C 交付。

### Human corrections / decisions

- **我否决**「直接 patch 正在吃公网流量的 canary B」。
- **我拍板**：Phase 1 = 冻结 / 收回 canary 流量；Phase 2 = 基于 **stable A** 构建含 billing/console 修复的 **C**。
- **我理解的安全判据**：先看 `canaryHasPublicTraffic`、权重、rollback target，再谈「改哪台」。

### Remaining risks

- 尚无真实 deploy/smoke 输出（本 challenge 以本地证据 + 文档计划为主）。
- Phase 2 的「补丁内容」仍依赖后续 Part 4 代码落地。

---

## 2026-07-16 21:16 — Part 4 console wiring + contract tests

### User prompt / intent

继续：实现 Part 4 fullstack 切片——把 console 接到真实 contract，并用测试锁住语义。

### AI action

`analysis-contract.ts`：reviewed 结果仅在 COMPLETED 暴露。`/` 与 `/api/console` HTML 经 `/api/analysis` + `/console` 渲染独立 official vs payable；状态 / retry / idempotency；loading/empty/error/stale；in-flight polling。Characterization tests + evidence。未改 ledger 金额、未改 release 状态。

### Files inspected / modified

- apps/legacy-app/src/analysis/analysis-contract.ts
- apps/legacy-app/src/console/console.controller.ts
- apps/legacy-app/test/analysis-contract.characterization.ts
- apps/legacy-app/package.json
- solutions/test-evidence.md
- solutions/part1-billing-semantics.md

### Commands run

- `pnpm --filter legacy-app test` → 5 passed

### Assumptions

- Parts 2–3 文档方向已被我接受，本步实现「合同内容」而非重新争论根因。
- Contract 单测不依赖 Mongo；浏览器全路径需要 compose + legacy。

### Human corrections / decisions

- **我接受** label/wiring 修复，拒绝 ledger rewrite。
- **我接受** 代码作为未来 image C 的补丁内容（发布策略已在 Part 3 定死）。
- **我继续否决**：把 official 与 payable 合成一行；热补公网 canary。

### Remaining risks

- AnalysisService 上 create-path 竞态仍在（客户面被 COMPLETED 门控缓解，但触发源未删）。
- Retry 仍主要是 UI 提示；无独立 billable replay 强制层。
- 本步未跑 live Mongo 浏览器 E2E。

---

## 2026-07-16 21:20 — Part 5/6 docs + create-path race removal

### User prompt / intent

继续：完成 refactor-plan、scale-plan；并处理 create-path 竞态。我明确偏好「消除触发」而非「再加 fallback」。

### AI action

填写 surgical refactor 与两周 scale 计划。删除 preliminary demographics + `delayedUpdate`。修 `verify:submission`（去掉 billing `Answer:` 占位；release log 补 frontend/api contract/compatibility）。

### Files inspected / modified

- solutions/refactor-plan.md
- solutions/scale-plan.md
- apps/legacy-app/src/analysis/analysis.service.ts
- solutions/part1-billing-semantics.md
- solutions/release-command-log.md

### Commands run

- `pnpm --filter legacy-app test` → 5 passed
- `pnpm run verify:submission`（修复后重跑）

### Assumptions

- Scale plan 以设计为主；challenge 窗口不建 5M 行 infra。
- Parent-job 扣款幂等键保持 `analysis:${jobId}`。

### Human corrections / decisions

- **我否决**「用 UI fallback 永远藏 preliminary」作为终态；**接受**手术式删除 fake demographics。
- **我否决** 拆整 billing 模块 / 换消息中间件；refactor = mapper 边界 + characterization；scale = 现有 SQS/Mongo 约束内。
- **我理解**：Part 5/6 考的是边界意识与运维控制词（idempotency / backpressure / stale-data），不是再写一套平台。

### Remaining risks

- Shard/fan-out 未落代码——scale 是 operational design。
- Live Mongo E2E 证据仍可选补强。

---

## 2026-07-16 21:26 — Local E2E console smoke evidence

### User prompt / intent

继续：跑本地 console E2E，留下可提交证据，证明「文档里的合同」在进程里真实出现。

### AI action

拉起 Mongo + legacy-app + worker；smoke health / create / `/console` / HTML labels / worker → `complete`。清理 HTML 注释中的 “Total usage cost”。产物写入 `solutions/evidence/`，更新 `test-evidence.md`。观察到 local-queue cwd 分裂。

### Files inspected / modified

- apps/legacy-app/src/console/console.controller.ts
- solutions/test-evidence.md
- solutions/evidence/*

### Commands run

- `docker compose up -d`
- `pnpm start:legacy` / `pnpm start:worker`
- curl health / POST analysis / GET console / GET HTML
- 手动对齐 queue 文件后轮询至 complete
- `pnpm run verify:submission`

### Assumptions

- Queue 目录分裂是本地问题；生产应是真实 SQS。
- 本步仍未改 ledger；默认美分关系不变。

### Human corrections / decisions

- **我要求** 用真实 HTTP 证据，而不只是单测绿。
- **我接受** 当时「手动 copy queue」作为 unblock，并记下这是本地拓扑缺陷（后续用共享目录修）。

### Remaining risks

- legacy 与 worker 的 local-queue cwd 不一致会导致 job 卡在 queued。
- Worker demographics 边角质量噪音不在 billing 范围内。

---

## 2026-07-16 21:43 — Clarify LLM / API key setup

### User prompt / intent

确认分析链路是否需要真实 LLM / API key，避免把 demo 卡在密钥配置上。

### AI action

确认 worker 使用进程内 mock third-party 响应；仓库无 OpenAI/Anthropic 密钥要求。

### Files inspected

- apps/worker-service/src/processors/analysis.processor.ts
- apps/worker-service/src/audience-integration/mock-audience-api.ts
- glob for .env*

### Commands run

- none

### Assumptions

- 问题指 localhost:3000 console 主路径。

### Human corrections / decisions

- **我确认**：本地 demo **不需要** LLM API key；mock 即可验证 billing/console 合同。
- **我区分**：本 challenge 考的是合同 / 发布 / 协作，不是「接真模型」。

### Remaining risks

- none（对本评分维度）

---

## 2026-07-16 21:57 — 2-min pitch + interview Q&A

### User prompt / intent

要一份约 2 分钟口述稿 + 可能追问（双计费 / canary），用我自己的决策语言讲，而不是背 AI 摘要。

### AI action

按已拍板决策写中文 pitch 与 Q&A（根因、否决项、demo 路径、发布安全）。

### Files inspected

- prior challenge narrative（spec / release / billing decisions）

### Commands run

- none

### Assumptions

- 面试可能用中文；答案必须第一人称「我决定」。

### Human corrections / decisions

- **我接受** coaching 跟进；口述时强调：算术一致 → 否决改账本；canary 有公网流量 → 否决原地 patch；fallback → 否决。

### Remaining risks

- 过度宣称「我做了个 AI 平台」会歪曲题目——pitch 必须锚定 challenge 边界。

---

## 2026-07-16 22:06 — Clarify README Part 1 vs filename confusion

### User prompt / intent

再次确认「Part 1 完成了什么」，以及如何向面试官解释项目主线。

### AI action

区分 README Part 1 交付物（`spec.md`）与文件名混淆（`part1-billing-semantics.md` 实际是 Part 2 报告）；给出面试叙事：目的、故事、决策、demo、评分点。

### Files inspected

- README scoring dimensions / prior specs

### Commands run

- none

### Assumptions

- 「Part One」= Spec-Driven Triage，不是「整个 Part1 文件名」。

### Human corrections / decisions

- **我确认**：README Part 1 = `solutions/spec.md`；`part1-billing-semantics.md` = Part 2 文档命名遗留。
- **我确认** 面试主线应讲：语义拆词 → SoT → 否决错误修复 → 小范围实现 → 发布安全 → 证据。

### Remaining risks

- 口头若不澄清文件名，评审可能以为 Part 2 文档缺失。

---

## 2026-07-16 22:31 — Fix stuck queued status / shared local-queue

### User prompt / intent

Console 上 job 一直 `queued`；我要理解是业务状态机坏了，还是本地拓扑问题。

### AI action

诊断 cwd 分裂（legacy 写一份 queue，worker 读另一份）。复制 pending events 使 `d9721465` 完成；把 publisher 与 poller 指到 repo-root `../../local-queue`（或 `LOCAL_QUEUE_DIR`）。

### Files inspected / modified

- apps/legacy-app/src/shared/message-queue/message-queue.service.ts
- apps/worker-service/src/queue-poller.ts

### Commands run

- curl console/raw job；比对两侧 queue 目录；copy events；再 curl（status complete）

### Assumptions

- 修好路径后需重启 legacy+worker；Refresh console 可见 complete。

### Human corrections / decisions

- **我判断**：这是本地 MQ 模拟的路径分裂，不是 billing 语义回归。
- **我接受** 共享 repo-root `local-queue`；验证 Refresh 后 queued → complete。

### Remaining risks

- 旧事件可能仍留在 `apps/*/local-queue`；新任务在重启后走 repo-root。

---

## 2026-07-16 23:58 — Billing snapshot persistence + human-steering narrative

### User prompt / intent

提升评分信号：强化 semantic correctness 与 human-AI collaboration。我要求协作日志能区分「AI 写了什么」与「我决定了什么」，并堵住「queued 显示已扣费」的语义漏洞。

### AI action

- 新增 `packages/shared-types/src/billing-snapshot.ts`（`createTeamBillingSnapshot` / `hasBillingSnapshot`）。
- Worker `updateJobWithResults` 在 COMPLETED 持久化 official / payable / multiplier。
- Contract 去掉默认值伪装；增加 `usage.snapshotAvailable`；UI 在 false 时显示 Pending billing snapshot。
- Characterization 扩到 7 case；decision-log 追加条目；协作日志加入 steering 表。

### Files inspected / modified

- packages/shared-types/src/billing-snapshot.ts
- packages/shared-types/src/types.ts
- apps/worker-service/src/processors/analysis.processor.ts
- apps/legacy-app/src/analysis/analysis-contract.ts
- apps/legacy-app/src/console/console.controller.ts
- apps/legacy-app/test/analysis-contract.characterization.ts
- solutions/decision-log.md
- solutions/ai-collaboration-log.md

### Commands run

- `pnpm --filter @senior-challenge/shared-types build`
- `pnpm --filter legacy-app test`
- `pnpm run verify:submission`

### Assumptions

- FAILED/PARTIAL 未完成可无 snapshot——本切片可接受。
- Snapshot 是 reporting projection，不是 ledger rewrite。

### Human corrections / decisions

- **我否决**「保留 mapper 默认值方便 demo」：queued 显示 $100/$40 = 对客户撒谎。
- **我要求** worker 写快照 + `snapshotAvailable` 门控。
- **我要求** 协作日志用第一人称明确 AI 建议 vs 我的拍板（本文件顶部矩阵）。

### Remaining risks

- 变更前已 COMPLETED 的 Mongo 文档可能缺 cost 字段，需新 job demo。
- 面试应演示 queued（Pending snapshot）→ complete（双金额标签）的过渡。

