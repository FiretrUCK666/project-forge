---
kind: spec
title: 存量无损归属边界、自然节点衔接、并发锁与 Rust 体检硬化
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 293
pr: 294
branch: feat/ownership-continuity-concurrency-rust-hardening
owner: plan-slice-e11
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e11-r4, round=4, sha=7f3d4f0a89c5, summary=Round 4 增量复核通过：1) edit-gate.mjs:371-373 baseBlobMap 已覆盖全量 dedupEntries（含根 AGENTS.md）且第 480 行已读 512KB docTxt、第 37 行已导入 resolveOversizedExemption，引入 tool-owned.mjs 后 SCC=0 且 <=780L，非 git/unborn/首次接入/豁免四态边界完整无误杀；2) protocol.mjs/compose-agents.mjs/review.mjs/govern-docs.mjs 去掉 newRepoOversize 后与既有夹具（brownfield-onboarding/coexistence/claims/flow-parallel/s2）及 I24 完全兼容，行数与分支自洽；3) I1321..I1330 与既有注入零冲突；4) SKILL.md(102L/14939B) 与 dev-govern/SKILL.md(112L/12717B) 预算充裕；5) SPEC/Todo audit 均 0 error/0 warning，C1..C9 逐字一致，0 源码改动。)"
related_prd: null
related_todo: ../todo/261130-issue293-ownership-continuity-concurrency-rust-hardening-todo.md
high_risk_paths: [scripts/lib/, kit/, SKILL.md]
---

# 存量无损归属边界、自然节点衔接、并发锁与 Rust 体检硬化 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、接口/契约变更或高风险改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/ownership-continuity-concurrency-rust-hardening` / #293 / #294 |
| 负责人 / 内审状态 | plan-slice-e11 / `passed` |
| 规划态 | `autonomous`（无单向门架构冲突或真业务歧义，默认推进至待内审） |
| 关联 PRD / Todo | 未关联 / `docs/archive/todo/261130-issue293-ownership-continuity-concurrency-rust-hardening-todo.md` |

- **变更一句话**：建立存量 `AGENTS.md` 按归属权切分的无损保护边界与 S4/自然节点无感衔接 `dev-govern`，同时根治跨任务并发开工 TOCTOU 竞态、Round 1 同 HEAD 重复记账、Cargo Workspace 报告体积爆炸、Rust 体检 4 类误报、纯文档沙箱内环验证及 `SliceE2-C7` macOS CDP 偶发抖动。

## 系统变更全景

```mermaid
flowchart LR
  S1["存量归属切分"] --> G["全量门禁实证"]
  S2["交棒与治理衔接"] --> G
  S3["开工仓级原子锁"] --> G
  S4["审查同头防重"] --> G
  S5["多包勘察收敛"] --> G
  S6["Rust与沙箱硬化"] --> G
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/tool-owned.mjs` | 修改 | `measureAgentsManagedBreakdown` 精确拆出 `unmanagedBytes` 与 `userFillBytes` |
| `scripts/lib/protocol.mjs` | 修改 | `measureAgentsBytes` 透出 `unmanagedBytes`、`userFillBytes` 与 `brownfieldOversize` |
| `scripts/lib/compose-agents-helpers.mjs` | 修改 | `formatOversizeBreakdown` 输出存量无损保留红线提示 |
| `scripts/compose-agents.mjs` | 修改 | 统一归属权口径：仅对受管区 `managedBytes > 24KB` 硬阻断，项目内容超 30KB 一律非阻断提示并兼容 `--allow-custom-oversize` |
| `scripts/lib/review-helpers.mjs` | 修改 | 生成与渲染 S4 人话 `handoffBrief`（精确字节分布、既有冲突与自然使用建议） |
| `scripts/review.mjs` | 修改 | 对齐受管区唯一硬红线与项目超长非阻断提示，并透出 `handoffBrief` |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 修改 | 新增根 `AGENTS.md` 超 30KB 只减不增棘轮 `edit.agents-oversized-growth`（复用 `readBlobBatch`/`measureAgentsManagedBreakdown`/`resolveOversizedExemption`，净增约 22L 后 `<= 780L`） |
| `references/docs-set.md` | 修改 | 写入统一归属权边界、首次接入禁裁切与 `dev-govern` 严禁删减/概括有效业务条款（仅允许经人确认的无损外置指针） |
| `SKILL.md` | 修改 | 对齐存量无损与 `dev-govern` 无损外置原则、S4 交棒摘要（严格守住 `<= 200L` 与 `<= 16KB`） |
| `kit/skills/lib/workflow-helpers.mjs` | 修改 | 新增轻量只读 `detectMilestoneGovernOpportunity` 单源探测器 |
| `kit/skills/dev-flow/scripts/flow-next.mjs` | 修改 | 仅 `phase === 'idle'` 空闲自然节点经既有 `warnings` 挂出治理建议 |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | 合并确认自然节点经既有 `warnings` 挂出轻量治理建议 |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 修改 | 复用 `withFileLockSync` 实现运行态仓级准入锁（`start-admission.lock`），并承接从 `flow-inspect.mjs` 迁出的 Tier 2 输出/回滚辅助 |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs` | 修改 | `handleStart` 接入 `admitStartTaskLocked` 并将 Tier 2 落盘/输出收口迁至 `flow-start-helpers.mjs`（净降至 `<= 765L`） |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 修改 | `handleSandboxStart` 接入 `admitStartTaskLocked` 消除并发写域竞态 |
| `kit/skills/lib/ledger.mjs` | 修改 | `classifyTaskLiveness` 对短时 `starting` 占位态（`< 60s`）判为 `active`，防并发锁穿透 |
| `kit/skills/lib/exit-codes.mjs` | 修改 | `FACT_CODES` 登记 `BLOCKED_BRANCH_IN_USE` 守住 `exit-code-parity.mjs` |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | 删除 `round >= 2` 特判，统一拦截任意轮次（含 Round 1）同 HEAD 重复记账 |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | 保持 `consumeReviewToken` 在前，在落盘与发评论前以 `prevRounds` 硬拦同 `(round, headSha)` 重复 `record` |
| `scripts/lib/survey-ecosystem.mjs` | 修改 | 根已声明 workspace 时不再将同生态 member crate 逐条写入 `commandsByEcosystem` |
| `scripts/lib/render.mjs` | 修改 | 对按生态命令桶与 `subdirs` 增上限折叠，砍掉 90%+ 报告噪音 |
| `kit/skills/lib/static-gates-lexer.mjs` | 修改 | 新增 `countEffectiveSourceLines` 剥离 `.rs` 末尾 `#[cfg(test)]`；跳过 `//!`；补 `_tests?\.rs$` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | `TEST_PATH_CORE_SOURCE` 补 `_[Tt][Ee][Ss][Tt]s?\.[Rr][Ss]$` 并复用有效行数 |
| `kit/skills/lib/static-gates.mjs` | 修改 | `evaluateArchRules` 默认跳过 `examples/`；`TEST_CASE_RE` 扩展路径属性测试宏 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 修改 | `god-file` 与 ratchet 复用 `countEffectiveSourceLines` |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 修改 | 修复 `buildMockHelperLineMask` 单行无花括号箭头函数多标 1 行瑕疵 |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | `TARGET_FILTER_RE` 补 `-p\b` 与 `--package\b` |
| `kit/skills/lib/static-evidence-extractors.mjs` | 修改 | `RUST_NOISE_TRAITS` 补齐 20 个 Rust `core`/`std` 通用运算符与标准 trait |
| `kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs` (new) | 新增 | 统一承载 `explicit-none` 与 `inner-low-risk-doc` 纯文档快速验证收口路径 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | 接入 `flow-verify-fastpath.mjs` 实现纯文档 `verify --inner` 分流并将行数降至 `<= 740L` |
| `kit/skills/lib/plan-sync.mjs` | 修改 | 删除第 376 行 `[Plan Sync]` 机器方括号前缀，保持纯人话标题 |
| `scripts/dev/fixtures-deentropy-visual-freshness.mjs` | 修改 | 根治 `SliceE2-C7` macOS Headless Chrome 页面就绪、聚焦与双 rAF 帧竞态 |
| `scripts/dev/fixtures-ownership-concurrency-rust.mjs` (new) | 新增 | 本切片全部 C1..C9 正反双向行为断言与双进程并发撞车验证 |
| `scripts/dev/injections-data-ownership-concurrency-rust.mjs` (new) | 新增 | 故障注入复验数据 `I1321..I1330`（含 `edit.agents-oversized-growth`，避开既有 `I1301..I1316`） |

## 一、背景与边界声明

- **要改什么**：
  1. **统一归属权边界与 `edit-gate` 只减不增棘轮**：按 `managedBytes`（受管自动维护区）、`userFillBytes`（受管填充/定制区）与 `unmanagedBytes`（受管标记外实质手写正文）三元切分 `AGENTS.md` 归属权；`compose-agents`/`review`/`govern-docs` 仅对工具受管区设 24KB 硬红线（绝不对任何用户/项目内容硬阻断），项目内容超 30KB 统一输出非阻断 `notice`/`info` 与宿主 32KB 截断风险提示；在 `edit-gate.mjs` 新增低抽象只减不增棘轮 `edit.agents-oversized-growth` 防日常继续堆肥超长根 `AGENTS.md`；并在文档明确 `dev-govern` 整理大文档时严禁删减或概括有效业务条款（唯一合法瘦身方式为理解业务后经人确认的无损外置指针）。
  2. **S4 接棒与自然节点衔接**：`review.mjs` 输出紧凑人话 `handoffBrief`；`flow next`（仅 `idle` 态）与 `flow merge`（刚合完单）复用既有 `warnings` 单源通道在客观信号达阈值时给出低噪、免记命令的整理建议。
  3. **跨任务并发准入锁**：复用 `withFileLockSync` 以运行态短生命周期仓级锁（`start-admission.lock`）消除 `flow start`（含 `--sandbox`）的 TOCTOU 竞态。
  4. **审查同 HEAD 防重**：删除 `round >= 2` 特判，统一阻断任意轮次（含 Round 1）同 `(round, headSha)` 重复 `record`。
  5. **Cargo/Monorepo 报告收敛**：根存在 workspace 清单时不再把同生态 member crate 逐个写入 `commandsByEcosystem[dir]`，并在 `render.mjs` 折叠超额生态桶与子目录列表。
  6. **Rust 体检与运行态硬化**：收口 Rust 4 类误报、补齐 std `RUST_NOISE_TRAITS`、修复 `buildMockHelperLineMask` 尾行瑕疵、纯文档沙箱 `verify --inner` 走文档静态校验、清理 `[Plan Sync]` 方括号头，并根治 `SliceE2-C7` macOS CDP 滚轮竞态。
- **不改什么**：
  - 不改变 `AGENTS_MAX_BYTES = 30720`、`AGENTS_WARN_BYTES = 24576`、`AGENTS_MANAGED_MAX_BYTES = 24576` 常量值，兼容 `--allow-custom-oversize` 命令行参数；
  - 不改变 `kit/skills/lib/exit-codes.mjs` 现有四档退出码定义；在 `FACT_CODES` 补齐已使用阻断码 `BLOCKED_BRANCH_IN_USE` 守住 `exit-code-parity.mjs`，其余复用既有 `BLOCKED_SAME_HEAD_REREVIEW`；
  - 不弱化 `SliceE2-C7` 的任何一条 GPU 缩放、防重写 `viewBox` 或防锁死断言；
  - 不修改 `docs/archive/` 与 `docs/release-notes/` 等禁改目录。
- **本期不做**：
  - 不新增独立的后台守护进程、定时扫描器或平行治理状态机文件；
  - 不在 `survey.mjs` 引入按仓库名或框架名硬编码的特判正则；
  - 不改动本仓 `templates/agents-project.md` 既有受管区块 ID 体系。
- **复用既有模块**：
  - `kit/skills/lib/tool-owned.mjs`（`measureAgentsManagedBreakdown`、`AGENTS_MAX_BYTES`、`AGENTS_MANAGED_MAX_BYTES`、`USER_FILL_REGION_IDS`）
  - `kit/skills/lib/exec.mjs` / `kit/skills/lib/git.mjs`（`withFileLockSync`、`resolveFlowStateRoot`）
  - `kit/skills/lib/ledger.mjs`（`listTaskLedgers`、`updateTaskLedgerSync`）
  - `kit/skills/lib/concurrency-radar.mjs`（`projectConcurrencyRadar`）
  - `kit/skills/lib/signals.mjs`（`readSignalsJsonl`、`computeSignalFingerprint`）
  - `kit/skills/lib/plan-index.mjs`（`indexPlanDocs`）
  - `kit/skills/lib/workflow-policy.mjs`（`determineWorkflowPolicy`、`runLowRiskDocStaticCheck`）
  - `kit/skills/lib/static-gates-lexer.mjs`（`buildLexedViews`、`extractLineCommentInfo`、`detectCommentedDeadCodeBlocks`）
  - `scripts/lib/review-helpers.mjs`（`summarizeReviewResults`、`renderReviewReport`）
- **架构基线关系**：严格遵循 `docs/TDD.md` 零第三方依赖、全部 `.mjs <= 800L`、`SCC = 0`、单向依赖 `arch-rules`（`kit/**` 绝不导入 `scripts/dev/**` 或 `scripts/lib/**`），并通过 `equip.mjs .` 保持 `kit/skills/` 与 `.agents/skills/` 字节级同步。

### Deletion Test 清单（删旧合单源，绝不叠平行子系统）

| 删减 / 合并对象 | 替代单源 | 避免的平行膨胀 |
| --- | --- | --- |
| `review-locks.mjs:439` 的 `if (round >= 2 ...)` 轮次特判 | 统一按任意轮次 `(round, headSha)` 与跨轮 `prevRound.headSha` 检查 | 消除 Round 1 例外与重复记账/重发评论漏洞 |
| `survey-ecosystem.mjs:471` 根已声明 workspace 时逐个 member crate 写 `commandsByEcosystem[dir]` | 成员分布统一由 `facts.workspace.packages` 单源承载 | 消除 200+ crate monorepo 71.8KB 报告爆炸 |
| `flow-lifecycle.mjs:164-244` 内联 `explicit-none` 收口分支 | 抽取合并至 `flow-verify-fastpath.mjs`，统一承载 `explicit-none` 与 `inner-low-risk-doc` | 避免两套纯文档/免命令 verify 记账逻辑分裂，同时把 `flow-lifecycle.mjs` 从 796L 压至 `<= 740L` |
| 不新增第二套锁原语与第二套治理状态机 | 直接复用 `withFileLockSync` 与 `flow next`/`flow merge` 既有 `warnings` 数组 | 零平行状态文件、零锁格式分叉 |
| `plan-sync.mjs:376` 的 `[Plan Sync]` 机器方括号前缀 | 机器锚点单源收口至第 375 行 `<!-- pf:plan-sync ... -->` | 对齐纯人话评论标准，消除可见机器标签 |
| 分散的 `.rs` 行数与测试文件判定 | 下沉至 `static-gates-lexer.mjs` 单源 `countEffectiveSourceLines` 与同源 `_[Tt][Ee][Ss][Tt]s?\.[Rr][Ss]$` | 保证 `govern-checks`、`edit-gate`、`review-gates` 口径一致 |

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **统一归属权边界与 `edit-gate` 只减不增棘轮（`tool-owned.mjs`、`protocol.mjs`、`compose-agents-helpers.mjs`、`compose-agents.mjs`、`review.mjs`、`govern-docs.mjs`、`edit-gate.mjs`）**：
   - `measureAgentsManagedBreakdown(text)` 扩展返回 `{ bytes, managedBytes, customBytes, userFillBytes, unmanagedBytes }`：
     - `managedBytes`：所有非 `customized` 且不在 `USER_FILL_REGION_IDS` 内的配对受管区间字节总和（语义不变）；
     - `userFillBytes`：所有 `customized` 或在 `USER_FILL_REGION_IDS` 内的配对受管区间字节总和；
     - `unmanagedBytes`：位于所有配对 `begin/end` 区间之外的实质非空正文 UTF-8 字节数（仅剥离模板自动生成的标准 H1 标题 `# ... — 项目工程契约` 及其紧随的 1 行标准导语，确保全新模板仓 `unmanagedBytes === 0`，任何既有手写章节或自定义内容均计入 `unmanagedBytes > 0`）；
     - `customBytes = Math.max(0, bytes - managedBytes)` 保持向后兼容既有夹具断言。
   - `measureAgentsBytes(text)` 同步透出 `{ bytes, managedBytes, customBytes, userFillBytes, unmanagedBytes, totalOversize, managedOversize, customOversize, brownfieldOversize, oversize, warn }`：
     - `managedOversize = managedBytes > _AGENTS_MANAGED_MAX_BYTES`（保持该行形态以兼容既有注入 `injections-data-core.mjs`）；
     - `brownfieldOversize = !managedOversize && totalOversize && unmanagedBytes > 0`；
     - `customOversize = !managedOversize && totalOversize`（无论 `unmanagedBytes` 还是 `userFillBytes` 致总长超 30KB，统一归为非阻断项目内容超长）；
     - **唯一硬红线**：`oversize = managedOversize`——硬红线仅约束工具受管区 `managedBytes <= 24KB`，**绝不**把任何用户/项目内容纳入 `compose-agents.mjs`、`review.mjs` 或 `govern-docs.mjs` 的硬阻断（`--allow-custom-oversize` 保持兼容不报错）。
   - `formatOversizeBreakdown(sizeInfo)` 与非阻断提示：
     - 当 `!managedOversize && totalOversize`（总长 `> 30KB` 但受管区合规）时，`compose-agents.mjs`、`review.mjs`（`notice: agents.custom-oversize`）与 `govern-docs.mjs`（`severity: 'info'`）统一客观汇报受管字节与项目/手写字节分布（含 `managed=`、`custom=`、`unmanaged=`）及宿主 32KB 上下文截断风险，明确「已无损保留项目原有与自定义内容，首次接入严禁裁切或拆移原有章节，留待后续充分理解业务流后再经人确认以无损外置指针整理（兼容 `--allow-custom-oversize`）」。
     - `scripts/review.mjs:351` 改为 `!sizeInfo.oversize`（与 `!managedOversize` 同源一致）；`scripts/compose-agents.mjs:573` 的 `contractHealth` 同步返回 `unmanagedBytes`、`userFillBytes`、`brownfieldOversize` 及 `oversize: managedOversize`。
   - **`edit-gate.mjs` 只减不增棘轮（`edit.agents-oversized-growth`，低抽象复用既有原语）**：
     - 在 `kit/skills/dev-edit/scripts/edit-gate.mjs`（当前 746L，净增约 22 行后严格 `<= 780L`）引入 `AGENTS_MAX_BYTES` 与 `measureAgentsManagedBreakdown`（来自 `kit/skills/lib/tool-owned.mjs`，`SCC = 0`），复用既有第 371-373 行 `baseBlobMap`（`readBlobBatch` 已包含 `dedupEntries` 全部触及文件）与第 37 行已导入的 `resolveOversizedExemption`；
     - 仅当本次变更触及根 `AGENTS.md`（`rel.toLowerCase() === 'agents.md'`）且当前 `AGENTS.md` 总长 `cur.bytes > AGENTS_MAX_BYTES (30720)` 时触发：
       1. 先查 `resolveOversizedExemption({ fileRel: rel, agentsText: docTxt, forgeHooksConfig })`（复用 `AGENTS.md`「## 取舍」或目标仓可选的 `forge-hooks.json` 扩展配置中的 `oversized-allow: AGENTS.md`）：若已豁免则降级为 `warnings`（`edit.oversized-exempt`）放行；
       2. 否则从 `baseBlobMap.get(rel) ?? null` 计算基线 `base = baseText !== null ? measureAgentsManagedBreakdown(baseText) : null`：
          - 基线不存在（首次新建）或基线尚无受管标记（`base.managedBytes === 0`，即首次接入 `project-forge` 那笔提交）：仅当 `base !== null && cur.unmanagedBytes > base.unmanagedBytes`（首次接入顺手往原有手写区堆新内容）时拦截 `edit.agents-oversized-growth`，绝不拦截初次写入的受管块或 `Dev Profile`/`userFillBytes` 填充区；
          - 基线已有受管标记（`base.managedBytes > 0`，接入后的日常开发）：当 `cur.customBytes > base.customBytes`（往已超 30KB 的根 `AGENTS.md` 净增非受管或自定义正文）时拦截 `edit.agents-oversized-growth`（`severity: 'high'`, `defectClass: 'file-bloat'`），`fixHint` 指引把新增细节写入 `<subdir>/AGENTS.md` 或 `docs/TDD.md` 并在根文件只留一行索引指针，或由维护者在「## 取舍」登记 `oversized-allow: AGENTS.md`；若 `cur.customBytes <= base.customBytes`（改错别字、刷新受管区或外置迁移）则无障碍放行。
   - **紧文件零膨胀控制与无损整理文档红线**：
     - `kit/skills/dev-govern/scripts/govern-docs.mjs:417-436`（当前 791L）仅原位替换解构字段与 `info` 提示文案，净增 0 行；`scripts/review.mjs`（当前 773L）仅原位调整第 271-280 行与第 351 行（净增 `<= 4L`，严格 `<= 780L`），全部 `handoffBrief` 逻辑落入 `scripts/lib/review-helpers.mjs`（420L）；
     - 同步校准 `references/docs-set.md`、`SKILL.md` 与 `kit/skills/dev-govern/SKILL.md`：明确写入 `dev-govern` 整理超长 `AGENTS.md` 或其他大文档时**严禁删减或概括有效业务条款**，唯一合法瘦身方式为「理解业务后、经人明确确认的无损外置指针（原样迁出到 `<subdir>/AGENTS.md` 或 `docs/TDD.md` 并留索引指针）」。

2. **S4 交棒人话摘要与自然里程碑治理衔接（`review-helpers.mjs`、`workflow-helpers.mjs`、`flow-next.mjs`、`flow-merge.mjs`）**：
   - `buildReviewHandoffBrief(facts, results)` 位于 `scripts/lib/review-helpers.mjs`，并在 `summarizeReviewResults(facts, results)` 返回值中附带 `handoffBrief`（同步在 `runReviewCli` `--json` 顶层透出，并在 `renderReviewReport` 末尾渲染紧凑人话段落「交棒说明」）：
     - 结构：`{ agentsBudget, addedOrManaged, preservedOrDeferred, existingConflicts, howToStart }`；
     - ① `agentsBudget`：精确交代 `AGENTS.md` 是否超长（`{ file, bytes, managedBytes, unmanagedBytes, customBytes, managedOversize, brownfieldOversize, summary }`）——例如存量超 30KB 时人话写明「`AGENTS.md` 当前总长 `<bytes>B`（受管区 `<managedBytes>B <= 24KB`，原手写正文 `<unmanagedBytes>B`），已完整无损保留、未裁切任何原有章节」；未超长时明确写明合规及受管/手写字节分布；
     - ② `addedOrManaged`：具名列出本次新增或接管的工程设施（如 `.agents/skills/`、`AGENTS.md` 受管节、`docs/TDD.md`、`.githooks/pre-push`、CI 检查流等，严格取自 `results` `ok` 项与 `facts` 真实事实）；
     - ③ `preservedOrDeferred`：具名列出原样无损保留的既有资产（存量 `README`、`LICENSE`、存量架构设计文档、既有本地 Hook 冲突保留、超 30KB 原手写 `AGENTS.md` 等）；
     - ④ `existingConflicts`：具名列出仓库里既有文档/规范当前的具体现状或冲突（例如并存 AI 约定文件 `otherAiConventions` 列表、契约命令与清单脱节 `agents.commands-stale`、取舍与磁盘矛盾 `agents.tradeoff-contradiction`、架构图或设计文档路径漂移、以及 `pending` 待定项，逐条点明具体文件名与现状，无则明确说明「未发现既有规范冲突」）；
     - ⑤ `howToStart`：给出具体、说人话的下一步自然使用建议——直接提新需求或修 bug 即可（系统按改动大小自动走对应流程），若后续想整理留置的大文档或并存规范，随时说一句「体检」或「整理」就会自动衔接全仓梳理，无需记住任何技能名或命令。
   - `detectMilestoneGovernOpportunity({ mainRoot, gitDir, isGit, retroHint = null })` 位于 `kit/skills/lib/workflow-helpers.mjs`（严格只读、`< 30ms`、零全仓遍历）：
     - 检测 3 类跨项目通用客观信号：
       1. `signals.jsonl` 未消化复发聚簇 `>= 2`（优先复用传入 `retroHint?.undigestedClusterCount`，无则轻量调用 `readSignalsJsonl` 统计同指纹 `>= 2`）；
       2. 文档图谱断链或漂移（调用 `indexPlanDocs(mainRoot)` 检查活跃文档 `related_*` 断链；若存在 `docs/feature-map.json` 与 `docs/architecture-map.html` 轻量比对嵌入 SHA 或缺失）；
       3. 存量 `AGENTS.md` 因无损保留超 30KB（读取根 `AGENTS.md` 调用 `measureAgentsManagedBreakdown`，命中 `unmanagedBytes > 0 && bytes > AGENTS_MAX_BYTES`）或仓库存在并存 AI 规范文件（检测常见并存约定文件名如 `CLAUDE.md`、`GEMINI.md`、`.cursorrules`、`.windsurfrules` 以及 `.github` 目录下的 `copilot-instructions.md`）。
     - 若任一信号命中，返回 `{ code: 'WARN_GOVERN_OPPORTUNITY', signals: [...], message: '当前处于自然收口节点，发现可顺手整理的治理信号（<摘要>）；可顺口询问用户是否现在整理，点头后自动执行全仓梳理。' }`；三类均为 0 返回 `null`。
     - 接线边界：
       - `flow-next.mjs`：**仅在 `out.phase === 'idle'` 时**调用并去重压入 `out.warnings`；任何活跃任务阶段（`implementing`/`needs-verify`/`needs-review`/`planning` 等）一律不调用、不打扰；
       - `flow-merge.mjs`：在确认合入后调用，若有建议则通过 JSON `warnings` 数组与文本末尾提醒输出（不阻断合并、不增加额外退出码）。

3. **跨任务并发开工仓级原子锁（`flow-start-helpers.mjs`、`flow-inspect.mjs`、`flow-sandbox.mjs`、`ledger.mjs`、`exit-codes.mjs`）**：
   - 在 `kit/skills/lib/exit-codes.mjs` 的 `FACT_CODES` 正式登记 `'BLOCKED_BRANCH_IN_USE'`（退出码 `EXIT.FACT = 3`），守住 `exit-code-parity.mjs`。
   - 在 `kit/skills/lib/ledger.mjs:43-45` 的 `classifyTaskLiveness` 中，于 `if (ledger.worktreePath && !existsSync(...))` 之前为短时占位状态 `status === 'starting'` 放行窗口：当 `status === 'starting'` 且距 `ledger.updatedAt || ledger.startedAt` 不足 `60_000ms` 时返回 `'active'`（超 60s 仍无物理 worktree 目录的僵尸占位再归入 `'terminal-pending-cleanup'`），防止 `listTaskLedgers(includePendingCleanup: false)` 与 `projectConcurrencyRadar` 在 worktree 尚未建完的毫秒窗口内漏掉正在并发开工的兄弟任务！
   - 在 `flow-start-helpers.mjs` 新增 `admitStartTaskLocked({ gitDir, mainRoot, taskId, branch, ledger, writeScope, files, workRoot, baseBranch, baseSha, stateWorktrees = [], skipBranchConflictCheck = false })` 及 `rollbackStartingLedger(mainRoot, taskId)`：
     - 复用 `withFileLockSync(join(resolveFlowStateRoot(gitDir, mainRoot), 'locks', 'start-admission.lock'), () => { ... })`（锁序严格单向：`start-admission.lock -> ledger-<id>.lock`，无环无死锁）；
     - 锁内同步顺序执行：
       1. 先核对 `stateWorktrees`（覆盖 `--branch main` 等主仓已检出分支）及实时 `listTaskLedgers(mainRoot, { includeTerminal: false, includePendingCleanup: false, repoRoot: mainRoot })`：若存在其他活跃/短时 `starting` 任务（`other.taskId !== taskId`）或现有工作树已占用同 `branch`，立即返回 `{ ok: false, blocked: true, code: 'BLOCKED_BRANCH_IN_USE', exitCode: EXIT.FACT, branch, conflictTaskId: other?.taskId ?? null, checkedOutAt: other?.worktreePath ?? checkedOutWt?.path ?? branch }`；
       2. 若需要新建物理 worktree（`!existsSync(workRoot)`），先以 `status: 'starting'` 调用 `updateTaskLedgerSync` 原子占位落盘（已存在工作树或 Tier 1 则直接写入目标状态）；
       3. 调 `projectConcurrencyRadar(mainRoot, { currentTaskId: taskId, currentWorkRoot: workRoot, currentWriteScope: writeScope, currentFiles: files, baseBranch, baseSha })` 在锁内即时计算写域/分支撞车雷达，确保两并发进程串行可见；
     - 返回 `{ ok: true, ledger: saved, radar }` 后立刻释放 `start-admission.lock`（持锁 `< 10ms`），随后在锁外执行 `git worktree add` 与 `mountSharedDeps`，完成后用 `updateTaskLedgerSync` 将状态更新为最终态（`started`/`planning`/`sandbox-iterating`）并补齐 `depsMode`/`mountedDeps`；若 `git worktree add` 失败则调 `rollbackStartingLedger` 原子清理占位账本避免孤儿残留。
   - **`flow-inspect.mjs`（当前 797L）明确减行落点与注入保护**：将 `flow-inspect.mjs:767-796` 的 Tier 2 启动摘要渲染与 `nextTier2` 组装（约 32 行）及 `flow-inspect.mjs:688-703` 的 Tier 1 启动输出收口（约 18 行）迁出至 `flow-start-helpers.mjs`（导出 `emitTier1StartOutput` 与 `emitTier2StartOutput`），使 `flow-inspect.mjs` 接入 `admitStartTaskLocked` 后净行数从 `797L` 降至 `<= 765L`（`flow-start-helpers.mjs` 从 `670L` 增至 `<= 760L`，双双稳守 `<= 800L`）。同步迁移 `scripts/dev/injections-data-flow-explore.mjs` 中 `I240`/`I241` 的 `file` 与 `alsoDropIn` 目标至 `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` / `.agents/skills/dev-flow/scripts/flow-start-helpers.mjs` 并确保 `from` 缩进锚点精确匹配；同时显式保持 `flow-inspect.mjs` Tier 1/2 `createDefaultLedger` 的 `status: isPlanning ? 'planning' : 'started'` 与 `explored: null` 字面量原样不动（`starting` 占位仅由 `admitStartTaskLocked` 落盘时覆写），100% 守住 `I242`/`I243`。

4. **`review-pack.mjs record` 消除 Round 1 同 HEAD 重复记账（`review-locks.mjs`、`review-ledger.mjs`）**：
   - 修改 `checkSameHeadRereview({ round, prevRound, prevRounds = [], headSha })`：
     - 删除 `round >= 2` 限制前提；
     - 条件 1（任意轮次含 Round 1）：在 `prevRounds` 中查找 `Number(r?.round) === Number(round) && r?.headSha && r.headSha !== 'UNBORN' && headSha && headSha !== 'UNBORN' && r.headSha === headSha`，命中即返回 `{ blocked: true, code: 'BLOCKED_SAME_HEAD_REREVIEW', exitCode: EXIT.FACT, message: 'BLOCKED_SAME_HEAD_REREVIEW: Round <round> 在当前 HEAD (<sha7>) 已有审查记录，禁止重复记账或重复发表评审评论；若已修复请提交新 commit 后推进至下一轮。' }`；
     - 条件 2（跨轮同 HEAD）：保留 `round >= 2 && prevRound?.headSha && prevRound.headSha !== 'UNBORN' && headSha && headSha !== 'UNBORN' && prevRound.headSha === headSha` 拦截逻辑；
   - **关键执行顺序（守住 `fixtures-review-token.mjs:146-159`）**：`kit/skills/lib/ledger.mjs:145-174` 的 `consumeReviewToken` 仅修改内存中的 `baseLedger` 对象，真正将 `consumedTok` 与 `rounds` 落盘位于 `review-ledger.mjs:480` 的 `updateTaskLedger`。因此 `review-ledger.mjs` 保持 `consumeReviewToken`（第 174 行）在 `checkSameHeadRereview`（第 242 行）之前执行，并在第 242 行传入 `prevRounds`：
     - 若调用方误复用已消费令牌，先精确命中 `REVIEW_TOKEN_ALREADY_CONSUMED`（100% 兼容 `fixtures-review-token.mjs:146-159`）；
     - 若调用方持新令牌或走 `optionalLowRiskRecord`（免令牌）在同 `(round, headSha)` 重复调用 `record`，在 `checkSameHeadRereview`（第 242 行）立即返回 `EXIT.FACT (3)` + `BLOCKED_SAME_HEAD_REREVIEW`，**不进入第 480 行 `updateTaskLedger` 落盘，既不持久化消耗新令牌、也不覆写 `rounds`、也不发重复 PR 评论**！

5. **Cargo/Monorepo `survey.mjs` 报告收敛（`survey-ecosystem.mjs`、`render.mjs`）**：
   - 在 `survey-ecosystem.mjs` 新增辅助 `detectRootWorkspaceEcosystems(root, s)`：
     - 根 `Cargo.toml` 含 `[workspace]` -> 标记 `'rust'` 为根 workspace 托管生态；
     - 根 `package.json` 含 `workspaces` 或根存在 `pnpm-workspace.yaml` -> 标记 `'node'` 为根 workspace 托管生态；
     - 根存在 `go.work` -> 标记 `'go'` 为根 workspace 托管生态；
   - 在 `scanSubdirectories(root, s, fileRelList)` 中：
     - 当子目录的全部生态 `sub.kinds` 均已被 `rootWorkspaceEcos` 覆盖时，不再执行 `s.commandsByEcosystem[dir] = mergedSubCmds`，且不再将其塞入面向「根目录无清单」场景的 `s.subdirs`（避免 `render.mjs:225` 误输出 200 个路径）；
     - 仍保留对异构跨语言子目录（例如 Rust workspace 下的独立 `web/` Node 子包）与无根清单分目录仓（如 `frontend/` + `backend/`）的完整记录。
   - 在 `scripts/lib/render.mjs` 中新增常量 `ECO_BUCKETS_MAX = 8` 与 `SUBDIRS_MAX = 8`：
     - `ecoKeys` 超过 8 个时只渲染前 8 个并追加一行 `- 另有 <N> 个子包/生态命令桶已折叠，完整列表见 facts.workspace.packages 与各子目录清单`；
     - `subdirs` 超过 8 个时只列前 8 个并注记「等共 `<total>` 个子目录」。

6. **Rust 体检 4 类误报 + std `RUST_NOISE_TRAITS` + 纯文档沙箱 `verify --inner` + `[Plan Sync]` + `buildMockHelperLineMask` + `SliceE2-C7`**：
   - **Rust 测试路径**：`static-gates-comment-hygiene.mjs:22` `TEST_PATH_CORE_SOURCE` 与 `static-gates-lexer.mjs:401` `EXPLICIT_TEST_BASENAME_RE` 均补 `|_[Tt][Ee][Ss][Tt]s?\\.[Rr][Ss]$`（精确匹配 `*_test.rs` 与 `*_tests.rs`）。
   - **Rust `god-file` 剥离末尾 `#[cfg(test)]`**：在 `static-gates-lexer.mjs` 新增 `countRustProductionLines(text)` 与单源入口 `countEffectiveSourceLines(text, fileRel = '')`：
     - 仅当 `fileRel` 为 `.rs` 时，利用 `buildLexedViews(text, 'rs').codeNoLiteralLines` 扫描顶层花括号深度为 0 处的 `#[cfg(test)]` 属性；
     - 若其后（允许连续其他属性如 `#[allow(...)]` 与空行）紧跟 `mod <ident> { ... }` 且该 `mod` 块闭合后文件剩余部分不存在新的非空生产代码行（即位于文件末尾的测试模块），则将该 `#[cfg(test)]` 起始行至闭合 `}` 行的行数从总行数中扣除；
     - 若 `#[cfg(test)]` 后仍有生产代码，或生产代码本身已超过 800 行，则按真实生产行数判 `god-file`；
     - **单源一致接入**：`static-gates-comment-hygiene.mjs:750-766` 的 `scanStructuralHygiene` 优先基于 `effectiveFullText` 调用 `countEffectiveSourceLines(effectiveFullText, rel)` 计算 `effectiveLineCount`（无 `effectiveFullText` 时回退 `fullLineCount`），使 `edit-gate`、`review-gates`、`govern-checks` 三处完全单源一致；`govern-checks.mjs` 的 `lineCount` 与 ratchet `baseLineCount` 同步调用 `countEffectiveSourceLines`。
   - **架构边界跳过 `examples/`**：`static-gates.mjs` `evaluateArchRules` 中，对命中 `/(?:^|\/)examples\//i` 的文件，若规则的 `r.from` 未显式包含 `examples`（`!/\bexamples\b/i.test(r.from)`），跳过该规则匹配。
   - **Rust 宏属性测试识别**：`static-gates.mjs:166` `TEST_CASE_RE` 将 `#\[\s*test\s*\]` 升级为 `#\[\s*(?:[a-z_][a-z0-9_]*::)*test\b`，并同步更新 `scripts/dev/injections-data-w6b.mjs`（I440）。
   - **Rust `//!` 文档注释免死代码误报**：`static-gates-lexer.mjs:135` 将 `if (!prevSig && s[i + 2] !== '/')` 改为 `if (!prevSig && s[i + 2] !== '/' && s[i + 2] !== '!')`。
   - **Cargo `-p`/`--package` 定向测试放行**：`govern-tests.mjs:29` `TARGET_FILTER_RE` 追加 `|-p\b|--package\b`。
   - **Rust std 噪音 trait**：`static-evidence-extractors.mjs:11-16` `RUST_NOISE_TRAITS` 补齐 20 个 Rust `core`/`std` 通用 trait（`Add`, `AddAssign`, `Sub`, `SubAssign`, `Mul`, `Div`, `Borrow`, `BorrowMut`, `Error`, `Iterator`, `IntoIterator`, `FromIterator`, `FromStr`, `Index`, `IndexMut`, `Future`, `Read`, `Write`, `ToOwned`, `ToString`）。
   - **`buildMockHelperLineMask` 尾行修复**：`govern-checks-hygiene.mjs:66-75` 在 `j > i && !seenOpen` 且 `!cur.includes('{')` 时先判断是否非空并直接 `break`（绝不提前置 `mask[j] = true`），防止单行无花括号箭头函数多标紧随的生产代码行。
   - **纯文档沙箱 `verify --inner` 分流**：新建 `kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs` 统一收口 `explicit-none` 与 `inner-low-risk-doc`（`sbVerify.inner && !opts.cmd && policy.riskTier === 'low'`）：
     - 在 `flow-lifecycle.mjs` 中，若 `sbVerify.inner && !opts.cmd`，先计算 `computeVerifyPolicy()`，当 `policy.riskTier === 'low'` 时走 `runVerifyFastPath`；
     - **无条件执行文档静态检查**：`inner-low-risk-doc` 路径无论目标仓是否存在 CI workflow，均**无条件执行 `runLowRiskDocStaticCheck(implRoot, changedFiles, { diffText })`**（不复用 `workflow-policy.mjs:236` 的 `policy.staticDocCheckRequired` 中 `!hasCiWorkflow` 跳过条件），通过则记账 `skippedReason: 'inner-low-risk-doc'`、`inner: true` 退出 `0`，失败则返回 `BLOCKED_STATIC_DOC_CHECK_FAILED`（`EXIT.FACT`）；
     - **正确的沙箱 `nextSteps`**：当 `ledger.sandboxMode === true` 或 `inner === true` 时，`runVerifyFastPath` 输出的 `nextSteps` 指向 `flow.mjs promote --task <taskId>`（绝不指向被 `guardSandboxPreSubmitOrFinalize` 拦截的 `flow.mjs submit`）；常规非沙箱 `explicit-none` 保持指向 `flow.mjs submit`；
     - 非低风险代码改动（`policy.riskTier !== 'low'`）或显式传 `--cmd` 时，仍照常执行 `quick-test`。
   - **清理 `[Plan Sync]`**：`kit/skills/lib/plan-sync.mjs:376` 改为 `` `### ${title}` ``，同步将 `scripts/dev/fixtures-collab-invariants.mjs` 三处防重复发送检查改为检测 `<!-- pf:plan-sync`。
   - **根治 `SliceE2-C7` macOS CDP 抖动**：在 `scripts/dev/fixtures-deentropy-visual-freshness.mjs` 中，导航后确定性轮询等待 `document.readyState === 'complete'` + `#svg-architecture` 挂载 + `stage.getBoundingClientRect().width > 10`，执行 `Page.bringToFront` 与 `stage.focus?.()`，滚轮派发后等待双 `requestAnimationFrame` 并有界等待 `hostTf` 非空（上限 300ms、确保在交互锁 120ms/rAF 完成时准确观测），不放宽任何一条既有断言。

### 数据与状态变更

- `AGENTS.md` 字节计量新增只读计算字段 `unmanagedBytes`、`userFillBytes`、`brownfieldOversize`（纯内存派生，无落盘迁移）。
- `review.mjs --json` 新增顶层只读字段 `handoffBrief`（向后兼容增量字段）。
- `flow start`（含 `--sandbox`）在既有的 `{flowStateRoot}/locks/` 目录下使用短生命周期锁文件 `start-admission.lock`（写完自动释放、支持陈旧锁回收）。
- 本次不新增任何持久化账本格式版本或需要历史数据迁移的状态文件。

### 异常、回退与安全边界

- 若 `admitStartTaskLocked` 成功落盘后紧随的 `git worktree add` 失败（如磁盘权限或 git 内部异常），捕获异常并删除刚创建的占位账本，避免留下幽灵活跃任务阻塞后续开工。
- `detectMilestoneGovernOpportunity` 内所有磁盘读取均做容错捕获（`readTextSafe` / `try-catch`），绝不因单个损坏的文档或不可读的 `signals.jsonl` 导致 `flow next` 或 `flow merge` 崩溃。
- `countRustProductionLines` 仅对 `.rs` 文件且顶层 `#[cfg(test)]` 位于文件末尾无后续生产代码时扣减，防止恶意在文件开头放 `#[cfg(test)]` 绕过 `god-file` 门禁。
- `evaluateArchRules` 仅默认跳过 `examples/` 目录，若项目在 `arch-rules` 中显式约束了 `examples/**`，依然严格拦截。

### 实现顺序

1. **底层单源原语优先**（零上层依赖，确保 `SCC = 0`）：先改 `kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/static-evidence-extractors.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/workflow-helpers.mjs`。
2. **业务脚本与子系统接入**：依次改 `scripts/lib/compose-agents-helpers.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/render.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`flow-inspect.mjs`、`flow-sandbox.mjs`、`flow-verify-fastpath.mjs` (new)、`flow-lifecycle.mjs`、`flow-next.mjs`、`flow-merge.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`review-ledger.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-tests.mjs`、`govern-docs.mjs`。
3. **契约与文档同步**：更新 `references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md`，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。
4. **测试、故障注入与 CDP 根治**：修复 `scripts/dev/fixtures-deentropy-visual-freshness.mjs`、`scripts/dev/fixtures-collab-invariants.mjs`、`scripts/dev/injections-data-w6b.mjs`、`scripts/dev/injections-data-flow-explore.mjs`；新增 `scripts/dev/fixtures-ownership-concurrency-rust.mjs` 与 `scripts/dev/injections-data-ownership-concurrency-rust.mjs`（`I1321..I1330`）。
5. **全量门禁与性能/行数校验**：跑齐 `preflight.mjs`、`exit-code-parity.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`verify-injections.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| **统一归属权口径 + `edit-gate` 只减不增棘轮（已选）** | 仅对工具受管区设 24KB 硬上限，项目内容超 30KB 一律非阻断并由 `edit.agents-oversized-growth` 在日常编辑防净增 | 零正则猜测仓库形态，首次接入与项目自定义正文完全零误拦，日常膨胀由单源棘轮精准兜底 | 若未来需要为所有仓硬封顶项目自定义区，可在取舍开关中显式开启 |
| 对新仓项目填充区也做 `compose-agents`/`review` 硬阻断（否决） | 引入 `newRepoOversize` 把 `unmanagedBytes === 0` 且超 30KB 判为阻断错误 | 会导致归属权口径分裂，倒逼维护者在无业务上下文时删改自己写下的契约条目 | 永不采用，归属权边界应完全由受管 vs 项目内容切分，日常膨胀交由 `edit-gate` 棘轮治理 |
| **复用 `flow next` (`idle`) / `flow merge` 既有 `warnings` 通道（已选）** | 轻量只读探测器在自然里程碑产出 `WARN_GOVERN_OPPORTUNITY` | 零新状态机、零额外持久化文件、不打扰开发中任务、用户免背命令 | 若未来引入独立异步定时后台通知通道，可复用同一探测器函数 |
| 新增 `govern-nudger` 独立状态机与冷却账本（否决） | 在运行态状态目录下新建独立的 `govern-nudger.json` 记录提醒次数和冷却期 | 违反 Deletion Test，叠加平行状态机与写入点，增加多进程锁竞争面 | 仅当未来高频互动场景出现明显重复提醒噪音且无自然节点可锚定时考虑 |
| **短生命周期同步仓级锁 `withFileLockSync` 包裹准入临界区（已选）** | 在运行态 `locks` 目录下以 `start-admission.lock` 仅包裹冲突检查 + 账本落盘 + 雷达计算 | 复用既有锁原语，持锁 `< 10ms` 不阻塞慢速 Git/网络 I/O，彻底关闭 TOCTOU | 若未来存在超长跨进程事务需锁住远端 API 调用，改用异步 `withFileLock` |
| 用全局 `withMergeLock` 串行整个 `flow start`（否决） | 让所有 `flow start` 抢占 `merge.lock` | 会把并发开工与合并队列互相阻塞，严重拖慢多任务并发吞吐 | 永不采用，开工准入与合并主干是两类独立临界区 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/tool-owned.mjs` | 修改 | `measureAgentsManagedBreakdown` 增加 `userFillBytes` 与 `unmanagedBytes` | `protocol.mjs`、`govern-docs.mjs`、`workflow-helpers.mjs` |
| `scripts/lib/protocol.mjs` | 修改 | `measureAgentsBytes` 返回 `unmanagedBytes`、`userFillBytes`、`brownfieldOversize`，`oversize` 唯一绑定 `managedOversize` | `compose-agents.mjs`、`review.mjs`、`survey-docs.mjs` |
| `scripts/lib/compose-agents-helpers.mjs` | 修改 | `formatOversizeBreakdown` 输出受管/项目字节分布、宿主 32KB 截断风险与无损保留提示 | `compose-agents.mjs` |
| `scripts/compose-agents.mjs` | 修改 | 统一仅受管区超 24KB 硬阻断，项目内容超 30KB 统一非阻断提示并兼容 `--allow-custom-oversize` | S3/S4 接入与日常刷新 |
| `scripts/lib/review-helpers.mjs` | 修改 | 新增 `buildReviewHandoffBrief` 并在报告末尾与 JSON 输出 `handoffBrief` | `scripts/review.mjs` |
| `scripts/review.mjs` | 修改 | 对齐受管区唯一硬红线、项目内容超 30KB 非阻断 `notice` 与 `handoffBrief` 透出 | S4 交付体检调用方 |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 修改 | 新增根 `AGENTS.md` 超 30KB 只减不增棘轮 `edit.agents-oversized-growth`（净增约 22L 后 `<= 780L`） | 日常改码与 `flow verify` 门禁 |
| `references/docs-set.md` | 修改 | 补充统一归属权边界、首次接入禁裁切及 `dev-govern` 无损外置指针红线 | S3 文档落地与治理指导 |
| `SKILL.md` | 修改 | 同步存量无损与 `dev-govern` 无损外置原则、S4 交棒摘要描述（严控预算） | 宿主入口加载 |
| `kit/skills/dev-govern/SKILL.md` | 修改 | 对齐受管区 24KB 硬上限、项目内容无损保留及 `dev-govern` 严禁删减/概括有效业务条款红线 | `dev-govern` 会话调用方 |
| `kit/skills/dev-govern/scripts/govern-docs.mjs` | 修改 | 对齐仅受管区超 24KB 报 `critical`、项目内容超 30KB 统一报 `info` 与无损保留提示（0 增行） | `govern-audit` |
| `kit/skills/lib/workflow-helpers.mjs` | 修改 | 新增 `detectMilestoneGovernOpportunity` 单源只读探测器 | `flow-next.mjs`、`flow-merge.mjs` |
| `kit/skills/dev-flow/scripts/flow-next.mjs` | 修改 | 仅 `phase === 'idle'` 时经 `warnings` 输出 `WARN_GOVERN_OPPORTUNITY` | 协调者冷启动与空闲轮询 |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | 合入后经 `warnings` 输出 `WARN_GOVERN_OPPORTUNITY` | 审查者/调度者合单收口 |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 修改 | 新增 `admitStartTaskLocked`/`rollbackStartingLedger` 与迁出的 Tier 1/2 输出收口（`<= 760L`） | `flow-inspect.mjs`、`flow-sandbox.mjs` |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs` | 修改 | `handleStart` 接入仓级准入锁并迁出启动输出收口至 `flow-start-helpers.mjs`（净降至 `<= 765L`） | 并发多任务 `flow start` |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 修改 | `handleSandboxStart` 接入仓级准入锁 | 并发沙箱 `flow start --sandbox` |
| `kit/skills/lib/ledger.mjs` | 修改 | `classifyTaskLiveness` 为短时 `starting` 占位态（`< 60s`）判 `active`（`<= 785L`） | `listTaskLedgers`、`projectConcurrencyRadar` |
| `kit/skills/lib/exit-codes.mjs` | 修改 | `FACT_CODES` 登记 `BLOCKED_BRANCH_IN_USE` | `exit-code-parity.mjs`、`flow-start-helpers.mjs` |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | 删除 `round >= 2` 特判，统一拦截任意轮次同 `(round, headSha)` 重复记账 | `review-ledger.mjs` |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | 保持 `consumeReviewToken` 在前，在落盘与发评论前以 `prevRounds` 硬拦同 `(round, headSha)` 重复 `record` | `review-pack.mjs record` |
| `scripts/lib/survey-ecosystem.mjs` | 修改 | 根声明 workspace 时跳过同生态 member crate 写入 `commandsByEcosystem[dir]` | `survey.mjs`、`render.mjs` |
| `scripts/lib/render.mjs` | 修改 | 增加 `ECO_BUCKETS_MAX = 8` 与 `SUBDIRS_MAX = 8` 折叠 | `survey.mjs --markdown` |
| `kit/skills/lib/static-gates-lexer.mjs` | 修改 | 新增 `countEffectiveSourceLines`；`//` 分支跳过 `//!`；补 `_tests?\.rs$` | `govern-checks`、`static-gates-comment-hygiene` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | `TEST_PATH_CORE_SOURCE` 补 `_[Tt][Ee][Ss][Tt]s?\.[Rr][Ss]$` 并复用有效行数 | `edit-gate`、`review-gates`、`govern-checks` |
| `kit/skills/lib/static-gates.mjs` | 修改 | `evaluateArchRules` 默认跳过 `examples/`；`TEST_CASE_RE` 扩路径属性宏 | `edit-gate`、`govern-tests`、`govern-checks` |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 修改 | `god-file` 与 ratchet 复用 `countEffectiveSourceLines` | `govern-audit` |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 修改 | 修复 `buildMockHelperLineMask` 单行箭头函数多标 1 行瑕疵 | `govern-checks` 安全/性能扫描 |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | `TARGET_FILTER_RE` 补 `-p\b|--package\b` | Cargo `quick-test` 校验 |
| `kit/skills/lib/static-evidence-extractors.mjs` | 修改 | `RUST_NOISE_TRAITS` 补齐 20 个 std/core 通用 trait | Rust 静态类图/证据抽取 |
| `kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs` (new) | 新增 | 统一承载 `explicit-none` 与 `inner-low-risk-doc` 纯文档快速收口 | `flow-lifecycle.mjs` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | 接入纯文档沙箱 `verify --inner` 分流并瘦身至 `<= 740L` | `flow.mjs verify` |
| `kit/skills/lib/plan-sync.mjs` | 修改 | 第 376 行移除 `[Plan Sync]` 方括号前缀 | `doc-plan` / `flow` 同步评论 |
| `.agents/skills/**` | 修改 | 由 `node scripts/equip.mjs .` 自动同步镜像 | 本仓运行态技能 |
| `scripts/dev/fixtures-deentropy-visual-freshness.mjs` | 修改 | `SliceE2-C7` 确定性加载等待、窗口聚焦与双 rAF 帧确认 | macOS/全平台 CDP 测试 |
| `scripts/dev/fixtures-collab-invariants.mjs` | 修改 | 三处防误发断言由 `[Plan Sync]` 改为 `<!-- pf:plan-sync` | 协作不变量测试 |
| `scripts/dev/injections-data-w6b.mjs` | 修改 | 同步 `I440` `TEST_CASE_RE` 匹配串 | `verify-injections.mjs` |
| `scripts/dev/injections-data-flow-explore.mjs` | 修改 | 同步迁移 `I240`/`I241` 目标至 `flow-start-helpers.mjs` 并校验 `I242`/`I243` | `verify-injections.mjs` |
| `scripts/dev/fixtures-ownership-concurrency-rust.mjs` (new) | 新增 | C1..C9 全量正反行为与并发双进程断言 | `fixtures.mjs` |
| `scripts/dev/injections-data-ownership-concurrency-rust.mjs` (new) | 新增 | 故障注入 `I1321..I1330`（含 `edit.agents-oversized-growth`） | `verify-injections.mjs` |

- **对外可见的变化**：
  - `review.mjs --json` 新增 `handoffBrief` 顶层字段，文本报告末尾新增「交棒说明」；
  - `flow next --json`（仅 `idle` 态）与 `flow merge --json` 在命中客观治理信号时于 `warnings` 中新增 `WARN_GOVERN_OPPORTUNITY`；
  - `compose-agents`、`review.mjs` 与 `govern-docs.mjs` 统一仅对工具受管区超 24KB 硬阻断，任何项目内容致总长超 30KB 一律非阻断提示并客观说明受管/项目字节分布与 32KB 截断风险；`edit-gate.mjs` 新增根 `AGENTS.md` 超 30KB 只减不增棘轮 `edit.agents-oversized-growth`；
  - `review-pack.mjs record` 在 Round 1 同 HEAD 重复调用时返回 `BLOCKED_SAME_HEAD_REREVIEW`（退出码 `3`）；
  - `plan-sync.mjs` 同步评论标题不再带 `[Plan Sync]` 方括号前缀。
- **需要同步改的地方**：`.agents/skills/`（通过 `equip.mjs .` 同步）、`references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md`、`scripts/dev/injections-data-w6b.mjs`、`scripts/dev/injections-data-flow-explore.mjs`、`scripts/dev/fixtures-collab-invariants.mjs`。

## 五、冻结的验收标准

- [x] C1: 统一归属权边界与 `edit-gate` 只减不增棘轮：`measureAgentsManagedBreakdown` / `measureAgentsBytes` 准确拆分 `managedBytes`、`userFillBytes`、`unmanagedBytes`，且硬红线 `oversize` 唯一绑定 `managedOversize`（`managedBytes > 24576B`），绝不对任何用户/项目内容（`unmanagedBytes` 或 `userFillBytes`）在 `compose-agents.mjs` / `review.mjs` / `govern-docs.mjs` 硬阻断（`!managedOversize && totalOversize` 统一输出非阻断 `notice`/`info` 与受管/项目字节分布及宿主 32KB 截断风险，兼容 `--allow-custom-oversize`，`contractHealth` 同步更新新字段）；`kit/skills/dev-edit/scripts/edit-gate.mjs`（`<= 780L`）新增根 `AGENTS.md` 超 30KB 只减不增棘轮 `edit.agents-oversized-growth`（复用 `baseBlobMap`、`measureAgentsManagedBreakdown`、`resolveOversizedExemption`：已超 30KB 且接入后 `cur.customBytes > base.customBytes` 拦截，首次接入加受管块/`Dev Profile` 放行、首次接入净增 `unmanagedBytes` 拦截、不净增或登记 `oversized-allow: AGENTS.md` 放行）；`references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md` 明确写入 `dev-govern` 严禁删减或概括有效业务条款（仅允许经人确认的无损外置指针）；由 `fixtures-ownership-concurrency-rust.mjs` 正反用例与 `I1321`、`I1330` 实证。
- [x] C2: S4 交棒清单：`review.mjs`（文本与 `--json`）输出具体且说人话的 `handoffBrief`（含 `agentsBudget`、`addedOrManaged`、`preservedOrDeferred`、`existingConflicts`、`howToStart`），精确区分 `AGENTS.md` 受管字节与原手写字节及无损保留状态、具名列出仓库中具体既有文档/规范的现状或冲突（并存 AI 约定、契约命令脱节、取舍矛盾、文档漂移、待定项）以及下一步自然使用建议；`scripts/review.mjs <= 800L` 且 `SKILL.md <= 200L` & `<= 16KB`；由 `fixtures-ownership-concurrency-rust.mjs` 正反实测（含超长手写 `AGENTS.md` + 并存 `CLAUDE.md` + 干净仓反例）与 `I1322` 实证。
- [x] C3: 自然里程碑无感衔接 `dev-govern`：`detectMilestoneGovernOpportunity` 复用既有 `warnings` 通道，仅在 `flow next` 的 `phase === 'idle'` 与 `flow merge` 刚合完单且命中客观信号（`signals.jsonl` 同指纹复发 `>= 2`、活跃文档图谱断链/漂移、存量超 30KB `AGENTS.md` 或并存 AI 约定文件）时输出 `WARN_GOVERN_OPPORTUNITY`；反例：活跃开发态（`implementing`/`needs-verify` 等）绝不输出，零信号干净仓在 `idle` 与 `merge` 均不输出；由 `fixtures-ownership-concurrency-rust.mjs` 正反实测与 `I1323` 实证。
- [x] C4: 并发开工仓级原子锁：`admitStartTaskLocked` 复用 `withFileLockSync` 使用运行态仓级锁 `start-admission.lock`（位于 `{flowStateRoot}/locks/` 下）接入 `flow-inspect.mjs`（迁出输出收口至 `flow-start-helpers.mjs` 后 `<= 765L`，并同步迁移 `scripts/dev/injections-data-flow-explore.mjs` `I240`/`I241` 且保持 `flow-inspect.mjs` 的 `I242`/`I243` 字面量不变）与 `flow-sandbox.mjs`；`ledger.mjs` `classifyTaskLiveness` 将短时 `starting` 占位态（`< 60s`）判为 `active` 防穿透并发锁，锁内保留 `stateWorktrees` 检查（覆盖 `--branch main`），`exit-codes.mjs` `FACT_CODES` 登记 `BLOCKED_BRANCH_IN_USE`；双独立子进程并发执行 `flow start --sandbox`（或 `flow start`）时，同写域双任务后进者 100% 看到 `concurrencyRadar` 重叠告警，同分支双任务恰好 1 成功 1 阻断 `BLOCKED_BRANCH_IN_USE` 且无残留脏账本；由 `fixtures-ownership-concurrency-rust.mjs`、`exit-code-parity.mjs` 与 `I1324`、`I240..I243` 实证。
- [x] C5: 审查 Round 1 同 HEAD 防重：删除 `review-locks.mjs` 的 `round >= 2` 特判后，`review-ledger.mjs` 保持纯内存 `consumeReviewToken` 在前（100% 守住 `fixtures-review-token.mjs:146-159`）、`checkSameHeadRereview`（传入 `prevRounds`）在 `updateTaskLedger` 落盘与发远端评论之前硬拦任意轮次（含 Round 1）相同 `(round, headSha)` 重复 `record`，返回 `BLOCKED_SAME_HEAD_REREVIEW`（退出码 `3`），不持久化消耗新令牌、不覆写 `rounds` 且不发第二条评论；反例：新 commit 推进 Round 2 正常通过；由 `fixtures-ownership-concurrency-rust.mjs`、`fixtures-review-token.mjs`、`exit-code-parity.mjs` 与 `I1325` 实证。
- [x] C6: Cargo/Monorepo 勘察收敛：60 个 member crates 的 Cargo workspace 夹具运行 `survey.mjs --markdown` 报告体积严格 `< 12KB` 且 `facts.workspace.packages` 完整保留；反例：异构无根清单双目录仓（`frontend/` + `backend/`）与 Rust workspace 下异构 `web/` 子包命令仍完整保留；`render.mjs` 超 8 桶生态命令自动折叠；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1326` 实证。
- [x] C7: Rust 体检 4 类误报 + std `RUST_NOISE_TRAITS` + `buildMockHelperLineMask` 根治：`_tests.rs` 免 `god-file` 与生产卫生误报；`static-gates-lexer.mjs` `countEffectiveSourceLines` 被 `static-gates-comment-hygiene.mjs`（`scanStructuralHygiene` 基于 `effectiveFullText`）与 `govern-checks.mjs` 单源复用，`.rs` 文件总行 > 800 但剥离末尾 `#[cfg(test)]` 块后 `<= 800` 不报 `god-file`（生产代码本身 > 800 仍报）；`evaluateArchRules` 默认跳过 `examples/`（显式规则仍拦）；`TEST_CASE_RE` 识别 `#[tokio::test]`/`#[gpui::test]` 不误匹配 `#[cfg(test)]`；`detectCommentedDeadCodeBlocks` 跳过 `//!`/`///` 文档注释（普通 `//` 死代码块仍拦）；`govern-tests` 放行 `cargo test -p <crate>`/`--package`；`RUST_NOISE_TRAITS` 过滤 20 个新增 std trait（领域 trait 仍保留）；`buildMockHelperLineMask` 对单行无花括号箭头函数绝不多标紧随的下一行生产代码；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1327`、`I1328` 实证。
- [x] C8: 纯文档沙箱 `verify --inner` 分流 + `[Plan Sync]` 清理：`flow-lifecycle.mjs` 提取 `flow-verify-fastpath.mjs` 后严格 `<= 740L`；纯文档沙箱 `flow verify --inner` 命中 `policy.riskTier === 'low'` 时无论仓库是否存在 CI workflow 均无条件执行 `runLowRiskDocStaticCheck`（不硬跑 `quick-test`），且沙箱态 `nextSteps` 指向 `flow.mjs promote` 而非 `flow.mjs submit`，含代码改动时仍执行 `quick-test`；`plan-sync.mjs` 生成评论标题不含 `[Plan Sync]` 且保留 `<!-- pf:plan-sync` 锚点；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1329` 实证。
- [x] C9: `SliceE2-C7` macOS CDP 确定性修复与全仓门禁闭环：`SliceE2-C7` 经确定性加载等待 + `Page.bringToFront` + 聚焦 + 双 rAF 帧确认稳定通过全部 GPU 缩放断言（零弱化）；`equip.mjs . --check`、`compose-agents.mjs . --check`、`preflight.mjs`、`exit-code-parity.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --only I1321..I1330,I240,I241,I242,I243,I440,I1301` 全部全绿（含 `edit.agents-oversized-growth` 正反实测与故障注入 `I1330`），全部改动 `.mjs <= 800L` 且 `SCC = 0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（触及高风险路径 `scripts/lib/`、`kit/`、`SKILL.md`）；回滚做法：未合入前直接关闭 PR 并删除分支；已合入主干后执行 `git revert -m 1 <merge-commit>` 反向提交，并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 确认恢复。
- **高风险路径**：`scripts/lib/`（`protocol.mjs`、`compose-agents-helpers.mjs`、`review-helpers.mjs`、`survey-ecosystem.mjs`、`render.mjs`）、`kit/`（`tool-owned.mjs`、`workflow-helpers.mjs`、`static-gates*.mjs`、`plan-sync.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`dev-flow/scripts/*`、`dev-review/scripts/*`、`dev-govern/scripts/*`）、`SKILL.md`。
- **故障注入预演**：复用仓内 `node scripts/dev/verify-injections.mjs --jobs 4`，新增独立功能域数据表 `scripts/dev/injections-data-ownership-concurrency-rust.mjs`（`I1321..I1330`）覆盖 C1..C8 与 `edit.agents-oversized-growth` 核心门禁破坏复验，并同步复跑受影响的既有注入 `I240..I243`、`I440`、`I1301` 与 `injections-data-core.mjs` 预算门禁。

## 七、上线与兼容策略

- **向后兼容**：
  - `measureAgentsManagedBreakdown` 与 `measureAgentsBytes` 保留全部既有返回键（`bytes`、`managedBytes`、`customBytes`、`totalOversize`、`managedOversize`、`customOversize`、`oversize`、`warn`），仅增量新增 `userFillBytes`、`unmanagedBytes`、`brownfieldOversize`；
  - `compose-agents.mjs` 继续接受 `--allow-custom-oversize` 参数以兼容既有调用方与脚本；
  - `review.mjs --json`、`flow next --json` 与 `flow merge --json` 均为向后兼容增量字段（`handoffBrief`、`warnings` 条目）。
- **同步发布镜像**：本仓内修改 `kit/skills/` 后同提交运行 `node scripts/equip.mjs .` 保持 `.agents/skills/` 字节级一致，不遗留漂移。

## 澄清与补充记录

- Round 1 Critique（`crit-slice-e11-r1`）4 项 BLOCKER 全部吸收修正：B1（`review-ledger.mjs` 保持纯内存 `consumeReviewToken` 在前、`checkSameHeadRereview` 在落盘与发评前拦截，100% 守住 `fixtures-review-token.mjs:146-159`）；B2（`ledger.mjs:43-45` 对短时 `< 60s` `starting` 占位判 `active` 并保留锁内 `stateWorktrees` 检查，`exit-codes.mjs` `FACT_CODES` 登记 `BLOCKED_BRANCH_IN_USE`）；B3（`flow-verify-fastpath.mjs` `inner-low-risk-doc` 无条件执行 `runLowRiskDocStaticCheck` 且沙箱态 `nextSteps` 指向 `flow.mjs promote`）；B4（`scripts/review.mjs:351` 改为 `!sizeInfo.oversize`、`compose-agents.mjs:573` 同步 `contractHealth`、`flow-inspect.mjs` 迁出 Tier 1/2 输出收口至 `flow-start-helpers.mjs` 压至 `<= 765L`、`static-gates-comment-hygiene.mjs` 基于 `effectiveFullText` 统一调 `countEffectiveSourceLines`）。
- Round 2 Critique（`crit-slice-e11-r2`）1 项 BLOCKER（`C4-BLOCKER-R2`）及 1 项数量对齐已吸收修正：将 `scripts/dev/injections-data-flow-explore.mjs` 纳入改动清单与 C4/C9 验收，同步迁移 `I240`/`I241` 目标至 `flow-start-helpers.mjs` 并保护 `flow-inspect.mjs` 的 `I242`/`I243` 字面量不变；C7 新增 std trait 清单补齐 `SubAssign`（精确 20 个）。
- 已确认：用户拍板对 C1 与 C9 做定向统一微调——去掉 `newRepoOversize` 硬阻断（`oversize` 唯一绑定工具受管区 `managedOversize`），所有项目内容超 30KB 一律非阻断并汇报字节分布与 32KB 截断风险；在 `kit/skills/dev-edit/scripts/edit-gate.mjs` 新增低抽象只减不增棘轮 `edit.agents-oversized-growth`（复用 `baseBlobMap`/`measureAgentsManagedBreakdown`/`resolveOversizedExemption`，新增注入 `I1330`）；在 `references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md` 明确 `dev-govern` 严禁删减/概括有效业务条款（仅允许经人确认的无损外置指针）；C2..C8 保持不变。

## 实现说明

- **实际落地摘要**：按 C1..C9 全量落地归属权三元切分与 `edit.agents-oversized-growth` 只减不增棘轮（`evaluateAgentsOversizedGrowth` 下沉 `tool-owned.mjs` 使 `edit-gate.mjs` 守住 751L `<= 755L` 预算）、S4 `handoffBrief`、自然节点 `detectMilestoneGovernOpportunity`、仓级并发准入锁 `admitStartTaskLocked` 与短时 `starting` 活性保护、任意轮次同 HEAD 防重记账、Cargo/Go workspace 报告收敛与 `render.mjs` 折叠、Rust 体检 4 类误报 + 20 个 std trait + `buildMockHelperLineMask` 尾行修复、纯文档沙箱 `flow-verify-fastpath.mjs` + `[Plan Sync]` 清理及 `SliceE2-C7` CDP 确定性等待修复。
- **与草案的差异**：① 落实内审微建议：接入后日常 `edit.agents-oversized-growth` 采用 `cur.userFillBytes + cur.unmanagedBytes > base.userFillBytes + base.unmanagedBytes` 防受管区插入 `\n\n` +2B 误报，并将纯计算抽入 `tool-owned.mjs` 守住 `[PerfBudget-C3]` `edit-gate.mjs <= 755L` 红线；② `detectRootWorkspaceEcosystems` 仅收口根命令原生覆盖全成员的 `rust`/`go` workspace，保留 Node workspace 按子包脚本兼容既有 `engine-hardening` 与 `w6a-survey-handoff` 契约，并统一由 `render.mjs` `ECO_BUCKETS_MAX = 8` / `SUBDIRS_MAX = 8` 折叠。
- **关联同步文件**：已通过 `node scripts/equip.mjs .` 全量同步 `.agents/skills/`（含新增 `flow-verify-fastpath.mjs`），并同步更新 `references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md`、`scripts/dev/injections-data-w6b.mjs`、`scripts/dev/injections-data-flow-explore.mjs`、`scripts/dev/fixtures-collab-invariants.mjs`。
