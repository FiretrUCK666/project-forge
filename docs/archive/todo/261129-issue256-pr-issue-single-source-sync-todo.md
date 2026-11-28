---
kind: todo
title: PR/MR/Issue 单源协同投影、无损验收条款与 Frontmatter 结构化审计
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 256
pr: 258
branch: feat/pr-issue-single-source-sync
owner: planner-s4-collab
plan_mode: interactive
approved: false
done_at: 2026-11-29
task_id: pr-issue-single-source-sync
planned_at: 81238c3046519043aac7d808a5240c937dd172fe
related_prd: null
related_spec: ../specs/261129-issue256-pr-issue-single-source-sync-spec.md
---

# PR/MR/Issue 单源协同投影、无损验收条款与 Frontmatter 结构化审计

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/pr-issue-single-source-sync` @ `81238c3` |
| 任务编号 | `pr-issue-single-source-sync` |
| 负责人 / 审批 | planner-s4-collab / `false` |
| 规划态 | `interactive`（已完成 Round 1 M1-M6 修订，待 Round 2 独立 Critique 复审并 `approve` 后等 Slice 3 合入 `main` 再 rebase 开工） |
| 关联 Issue / PR / SPEC | #256 / #258 / `docs/archive/specs/261129-issue256-pr-issue-single-source-sync-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `feat/pr-issue-single-source-sync` 最新提交，并在动手写业务代码前先 rebase 合入 Slice 3 后的最新 `main`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/collab-render.mjs` (new)、`kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/lib/docs.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/lib/master-criteria-sync.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/task-backend-local.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`scripts/dev/mock-remote-server.mjs`、`scripts/dev/fixtures-review-contracts.mjs`、`scripts/dev/fixtures-flow.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/fixtures-collab-sync.mjs` (new)、`scripts/dev/injections-data-collab-sync.mjs` (new)、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（围栏状态机与 `stripMarkdownCodeSpans`）、`kit/skills/lib/pr-template-hydrate.mjs`（`formatFileSample`）、`kit/skills/lib/platform-registry.mjs`（`resolveRemoteTarget`/`readGitConfigFast`）、`kit/skills/lib/platform.mjs:264`（`hasLocalOnlyMarker`）、`kit/skills/lib/git-fast.mjs:50`（`resolveCommonGitDir`）、`kit/skills/lib/ledger.mjs`（`readTaskLedger`/`updateTaskLedger`）、`kit/skills/lib/github-client.mjs`（`withUtf8TempFile`/`assertWellFormedMarkdownBody`）、`kit/skills/lib/platform-providers.mjs`（`sanitizePayloadFourByteChars`）、`kit/skills/lib/empirical-artifacts.mjs`（`stageAndSyncTaskArtifacts`/`formatArtifactEvidenceLines`）
- **本期不做**：不触碰 Slice 3 并行返工工作树 `.worktrees/impl-visual-brief-sync-and-diagram-craft`、不改 `CAPABILITY_KEYS` 10 键与 `TASK_BACKEND_METHODS` 17 项、不引入第三方依赖。
- **门型与回滚路径**：`one-way`（涉及 `kit/` 高风险路径与五远端 PR 写入契约）；合前直接重置分支，合后通过 `git revert -m 1 <merge-sha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 回退。
- **快测命令**：`node scripts/dev/preflight.mjs && node scripts/dev/fixtures.mjs --domain collab-sync`

## 验收标准与执行清单

> 与 SPEC「冻结的验收标准」`C1..C9` 一一对应，冻结后实现期间不删减或放宽；每条完成后由可执行命令实证再勾选 `[x]`。

- [x] C1: `kit/skills/lib/collab-render.mjs` (new) 导出 `formatChangeRef` 并收口 `doc-comments.mjs`（含 `:322-323`）、`review-comment-render.mjs`（`:46/:80/:148`）、`review-sync.mjs`、`flow-merge.mjs`（`:202`）、`flow-merge-claim.mjs` 与 `task-backend.mjs:74-86`/`task-backend-local.mjs:185-207` 的 `claimTask` `prUrl` 透传；有 `prUrl` 单次输出裸 `prUrl`、无 `prUrl` 输出 `#N`/`!N`，消除 `PR #N`/`PR #null` 与 Issue 自引用 `Fixes #self`；同步 `scripts/dev/fixtures-review-contracts.mjs`、`scripts/dev/fixtures-flow.mjs:217`、`scripts/dev/fixtures-conv-s1-merge.mjs:248`，运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain review-contracts`、`--domain flow`、`--domain conv-s1-merge` 均退出码 0。
- [x] C2: `kit/skills/lib/collab-render.mjs` (new) 导出 `sanitizeLosslessCell` 与 `renderLosslessCriteriaTable`：`mode: 'progress'` 冻结表头 `| 条款 | 状态 | 说明 |` + `` `C1` ``，`mode: 'review'` 冻结表头 `| 标准 | 状态 | 核对内容与阻塞定位 |` + 无反引号 `| C1 | FAIL |`；零字符硬截断，短清单（`<= 5` 行且 `<= 1200` 字）直接展开，长清单将 `PASS` 折入原生 `<details>`（表前后留空行），`FAIL`/`Must Fix` 永顶置展开；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain multi-platform`、`--domain flow` 均退出码 0。
- [x] C3: `plan-sync.mjs` 仅在 `round > 0` 输出 `- 轮次：Round N` 并经 `formatStructuredCritique` 结构化展示 `plan_critique`；`doc-plan-ops.mjs` 与 `plan-sync.mjs` 按三态规则推导 `generic-git`/`contributor-fork`/`maintainer`（复用 `platform.mjs:264` `hasLocalOnlyMarker` 与 `git-fast.mjs:50` `resolveCommonGitDir`），`plan-sync.mjs:471-476` 归一 linked worktree 共享目录并对陈旧 `local-only` 账本自愈写回（保留纯本地/`generic-git` 降级）；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain trace-sync` 均退出码 0。
- [x] C4: 不改 17 项 `TASK_BACKEND_METHODS`，在 `github-client.mjs`、`platform-providers.mjs`（GitLab/GitCode `PUT` 兼容自建 GitLab 10.x，Gitee/Gitea/Forgejo `PATCH`）、`task-backend.mjs`（Bitbucket 等未知客户端返回 `skipped: true`）、`task-backend-local.mjs`（`generic-git`/`local-only` 返回 `skipped: true`）补齐 `updatePrBody`，并更新 `scripts/dev/mock-remote-server.mjs` 支持 PATCH 正文；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain multi-platform`、`--domain local-backend` 均退出码 0。
- [x] C5: `pr-template-hydrate.mjs` 用 `markdown-scan.mjs` 实现 `mergeRefreshedPrBody`（白名单托管节刷新、`## 自查` 人工勾选保留、非白名单自定义段保留、纯手写无受管标题 PR 零覆盖保底、无变化跳过写调用），经 `flow-lifecycle-hooks.mjs`（`flow-lifecycle.mjs` 仅增 `<= 4` 行委托）在 `flow submit` 更新已有 PR/MR 时幂等刷新正文与最新改后实证且异常 fail-soft；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain lifecycle` 均退出码 0。
- [x] C6: `pr-template-hydrate.mjs` 用 `formatFileSample(..., 6, '项')` 替代 `.slice(0, 6)`、消除 `## 改动理由` 重复「关联文档」、用 `truncateAtSemanticBoundary` 替代 180 字硬切并经 `platform-registry.mjs` 兼容 `.gitlab/merge_request_templates/*.md` 与 `.github/PULL_REQUEST_TEMPLATE/*.md`；`workflow-policy.mjs:140` `isOneWayBoundaryFile(rel, { repoRoot })` 无 `repoRoot` 默认保守拦截，仅在 `repoRoot` 下 `.agents/skills/.pf-manifest.json` 证实派生镜像时排除（保留 `.husky/*`/锁文件/迁移脚本检出）；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain worktree-policy-v2` 均退出码 0。
- [x] C7: `kit/skills/lib/empirical-artifacts.mjs` 支持 `--artifact` 可选阶段前缀 `/^(before|after):(.+)$/i`（默认 `after`，绝不误拆 Windows `C:\...`，前后端/CLI/UI/数据通用）；`formatArtifactEvidenceLines` 保留 5 列元数据表（守住 `I_MP7`）与非上传平台 `仅本地元数据` + 阶段标注，对已上传图片在表下方独立展区直显改后大图或输出 `| 改前实证 | 改后实证 |` 双列并排对比表；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain empirical-cycle`、`--domain multi-platform` 均退出码 0。
- [x] C8: `doc-audit-helpers.mjs` 与 `doc-audit.mjs` 结构化拆分 YAML Frontmatter 与 Body 占位检查，Frontmatter 跳过机器/审计字段仅校手写标量占位，Body 跳过代码块与行内代码并放行数学比较表达（如 `<= 788L ... > 18`），同时对真实未填尖括号占位严格阻断；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain doc-rules` 均退出码 0。
- [x] C9: 全量文件 `<= 800L`、`SCC = 0`（`collab-render.mjs` 零内部导入）、零第三方依赖与零 emoji；全部 **99 处**既有受触及故障注入锚点无损，且 `scripts/dev/injections-data-collab-sync.mjs` (new) 覆盖全部新增不变式；同步 `node scripts/equip.mjs .`、`docs/TDD.md`、`docs/feature-map.json` 后，`preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 等 Slice 3 合入 `main` 且本 SPEC 经独立 Critique `approve` 后，rebase 最新 `main` 并先在 `scripts/dev/fixtures-collab-sync.mjs` (new) 写入 C1-C8 失败复现用例（Red） | `node scripts/dev/fixtures.mjs --domain collab-sync` 确认按预期变红 | SPEC `approved` + Slice 3 合入 `main` |
| 2 | 新建零内部依赖叶模块 `kit/skills/lib/collab-render.mjs` (new)，实现 `formatChangeRef`、`sanitizeLosslessCell`、`renderLosslessCriteriaTable`、`formatStructuredCritique`、`truncateAtSemanticBoundary`（0 内部导入） | `node scripts/dev/preflight.mjs` 校验零依赖与 `SCC = 0` | 步骤 1 |
| 3 | 落地支柱一：收口 `doc-comments.mjs`、`review-comment-render.mjs`、`review-sync.mjs`、`flow-merge.mjs`、`flow-merge-claim.mjs`、`task-backend.mjs`、`task-backend-local.mjs`、`docs.mjs`、`doc-templates.mjs`，并同步 `fixtures-review-contracts.mjs`、`fixtures-flow.mjs`、`fixtures-conv-s1-merge.mjs` | `node scripts/dev/fixtures.mjs --domain review-contracts`、`--domain flow`、`--domain conv-s1-merge` 与 `--domain collab-sync` C1 变绿 | 步骤 2 |
| 4 | 落地支柱二：改造 `master-criteria-sync.mjs`、`plan-sync.mjs`、`doc-plan-ops.mjs`（两态无损条款表、去 `Round 0`、结构化 `plan_critique`、三态 `role` 推导、worktree `resolveCommonGitDir` 归一与陈旧 `local-only` 自愈） | `node scripts/dev/fixtures.mjs --domain trace-sync`、`--domain multi-platform` 与 `--domain collab-sync` C2/C3 变绿 | 步骤 2 |
| 5 | 落地支柱三与实证附件收口：改造 `empirical-artifacts.mjs`（`before:`/`after:` 前缀与大图/双列对比展区），补齐五远端 `updatePrBody`（`github-client`/`platform-providers`/`task-backend`/`task-backend-local`/`mock-remote-server`），改造 `platform-registry`/`workflow-policy`/`pr-template-hydrate`/`flow-lifecycle-hooks`/`flow-lifecycle` | `node scripts/dev/fixtures.mjs --domain lifecycle`、`--domain local-backend`、`--domain worktree-policy-v2`、`--domain empirical-cycle`、`--domain multi-platform`、`--domain collab-sync` C4/C5/C6/C7 变绿 | 步骤 2 |
| 6 | 落地支柱四：改造 `doc-audit-helpers.mjs` 与 `doc-audit.mjs`（Frontmatter/Body 结构化占位分流与数学比较防误报）并新增 `scripts/dev/injections-data-collab-sync.mjs` (new) | `node scripts/dev/fixtures.mjs --domain doc-rules` 与 `--domain collab-sync` C8 变绿 | 步骤 1 |
| 7 | 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，更新 `docs/TDD.md`、`docs/feature-map.json`（及 `docs/architecture-map.html`），并逐项跑通全量门禁与故障注入 | `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 全部退出码 0 | 步骤 3-6 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 紧迫文件超 `800L` 门禁 | `flow-lifecycle.mjs`（782L）、`doc-audit.mjs`（782L）、`workflow-policy.mjs`（782L）、`docs.mjs`（789L）直接内联新逻辑 | 全部新增函数放进 `collab-render.mjs`、`flow-lifecycle-hooks.mjs`、`doc-audit-helpers.mjs`，原文件仅留 `<= 4` 行委托调用并由 `preflight`/`edit-gate` 拦截 |
| 误破坏既有 99 处故障注入锚点 | 重构 `empirical-artifacts.mjs`（含 `I_MP7`）/`flow-merge-claim.mjs`/`doc-plan-ops.mjs`/`plan-sync.mjs`/`review-sync.mjs`/`doc-audit.mjs`/`workflow-policy.mjs` 时改动锚点 `from` 文本 | 改前对照 SPEC「高风险点、门型与回滚路径」99 处锚点清单锁定语句，改后必跑 `node scripts/dev/verify-injections.mjs --jobs 4` 验证 100% 命中变红 |
| `plan-sync` 远端升级误伤纯本地仓 | 无远端或显式 `pf-local-mode` 仓库被强制尝试远端 API 同步 | 仅在 `hasRemote && !hasLocalOnlyMarker(commonGitDir, { hasRemote }) && opts.role !== 'local-only'` 时按三态规则升级，由 `I351`/`I352` 双向锁死 |
| 刷新 PR 正文误擦人类手写内容或自查勾选 | `mergeRefreshedPrBody` 整篇覆写、误切围栏内 `##` 或覆盖纯手写 PR | 复用 `markdown-scan.mjs` 围栏状态机，仅刷新白名单节、保留 `## 自查` 人工勾选、纯手写无受管标题 PR 零覆盖保底 |
| `before:`/`after:` 前缀误伤 Windows 路径 | `C:\...` 被前缀正则拆分 | 严格使用 `/^(before|after):(.+)$/i` 匹配，并配 Windows 绝对路径反面用例 |

## 回滚预案

- **出问题时的第一步**：运行 `git status` 确认状态；合前直接执行 `git reset --hard <base-sha>` 停止推送；合后立即在 `main` 准备反向提交。
- **回滚用什么**：`git revert -m 1 <merge-sha>`，随后执行 `node scripts/equip.mjs .` 恢复 `.agents/skills/` 同步镜像。
- **回滚之后要做什么**：运行 `node scripts/dev/preflight.mjs && node scripts/dev/fixtures.mjs && node scripts/equip.mjs . --check` 核验全绿，并在 Issue #256 记录回滚原因与复现条件。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立规划审校者（Round 2 Critic） | 对修订后 SPEC 执行 Round 2 独立复审并落盘 `critique-pass` | 开工编码前 | `@coordinator` 调度 `critic-s4-r2` |
| Slice 3（PR #255） | 合入 `main` 以消除 `flow-lifecycle-hooks`/`pr-template-hydrate`/`plan-sync` 潜在合并冲突 | 实施者 rebase 开工前 | `@coordinator` 协调合入后放行 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已一次性闭合 Round 1 M1-M6 与 `#1219` 实证附件收口，待 Round 2 独立 Critique 复审）
- **待拍板事项**：无
- **下一步第一件事**：由全新 Round 2 Critic（`critic-s4-r2`）对 `docs/archive/specs/261129-issue256-pr-issue-single-source-sync-spec.md` 执行复审并 `approve`，等 Slice 3 合入 `main` 后 rebase 实施。

## 澄清与补充记录

- 已确认（2026-11-29，来源 `#1219` / `#1220` / `#1221`）：逐项闭合 Round 1 Critique 全部 6 项 Major（M1-M6）并纳入通用实证附件 `before:`/`after:` 阶段语义与改后大图/双列并排对比展示，保护全部 99 处既有锚点与既有夹具 100% 向下兼容。
- 已补充（2026-11-29，来源 `#1242` / `#1243`）：同步落地审查评论实证/安全扫描/补充说明、返工实证提交、`## 最新审查与实证状态` 受管刷新及 `canRefreshPrBodyByOwnership` 外部/他人 PR 正文只读归属守卫（全仓零历史评论修改）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`node scripts/equip.mjs . --check`（exit 0）、`node scripts/dev/preflight.mjs`（exit 0，`SCC=0`、0 暗参数、0 emoji、全部文件 `<= 800L`）、`node scripts/dev/fixtures.mjs`（678/678 通过）、`node .agents/skills/dev-edit/scripts/edit-gate.mjs --final --json`（0 blockers）、`node scripts/dev/verify-injections.mjs --jobs 4`（545 条锚点 0 漂移，新增 `I_CS1..I_CS13` 13/13 变红拦截）、`node scripts/dev/merge-gate.mjs` 与 `iterate.mjs run --concurrency 4 --no-signals --json` 全绿。
- **文档同步检查**：已同步 `.agents/skills/`（`equip.mjs .`）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`，并经 `flow.mjs finalize` 成对归档 SPEC 与 Todo。
- **遗留问题**：无。
