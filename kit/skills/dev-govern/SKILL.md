---
name: dev-govern
description: |
  代码体检、清技术债、安全与规范审计、重构治理、同步 AGENTS/TDD、reconcile、规则下沉、园艺聚类、sample 事后抽检与跨多版本发版筹备（release-prep）。
  触发词：代码体检、清技术债、审计、重构治理、同步 AGENTS/TDD、reconcile、仓库巡检、
  清理过期 worktree、检查 deadcode、安全扫描、治理计划、批量提 Issue、技术债盘点、
  规则下沉、园艺聚类、sample 抽检、arch-rules 检查、release-prep、发版筹备、汇总更新日志。
metadata:
  intent: 代码体检 / 清技术债 / 更新长青文档 / 同步功能地图与架构文档 / 复盘下沉
  script: "`node .agents/skills/dev-govern/scripts/govern-audit.mjs` (`audit` / `reconcile` / `retro`)"
  order: 50
  fallback: 手工运行项目测试与 git status / git worktree list 检查工作区干净状态（未装配 dev-govern 技能）
---

# dev-govern

> 薄运行时目标仓（存在 `.agents/skills/pf-run.mjs` 且无子脚本目录）统一改用 `node ".agents/skills/pf-run.mjs" govern ...`；`.env*` 凭据文件仅做路径元数据检查，绝不读取正文。

对仓库做**只读静态代码体检、分批重构治理、契约与工作树巡检（`reconcile`）、园艺信号聚类、自动周期复盘与发版筹备**；
全部入口收敛在：`node .agents/skills/dev-govern/scripts/govern-audit.mjs`。
**职责红线**：本技能严守静态分析与历史信号复盘边界，**绝不编写业务或并发测试，也不启动目标业务服务**。

## 组合工作模式与新增子命令

默认只读，先出事实与 `[GAP_SCAN]`，再按需出计划、聚类、抽检或生成 Issue：

```sh
# 1. 只读审计、基线增量与生命周期轻量自动体检（支持 security,deadcode,tests,docs,hygiene,perf）
node .agents/skills/dev-govern/scripts/govern-audit.mjs audit [--scope src] [--categories security,tests,docs] [--strict] [--cluster]
node .agents/skills/dev-govern/scripts/govern-audit.mjs audit --save-baseline   # 快照存量基线至 <mainRoot>/.worktrees/.state/govern-baseline.json
node .agents/skills/dev-govern/scripts/govern-audit.mjs audit . --changed --quiet --json  # flow finalize/verify 轻量增量体检
node .agents/skills/dev-govern/scripts/govern-audit.mjs audit . --skip-govern --reason "<原因>" --json  # 显式留痕跳过

# 2. 分批计划 / 多轮收敛 / 按 TaskBackend 三态建单（github / generic-git / local-only）
node .agents/skills/dev-govern/scripts/govern-audit.mjs plan [--write-todo]
node .agents/skills/dev-govern/scripts/govern-audit.mjs audit --execute --loop
node .agents/skills/dev-govern/scripts/govern-audit.mjs issues [--apply-issues]

# 3. 园艺信号记录、聚类、事后抽检与三层倒金字塔自动复盘
node .agents/skills/dev-govern/scripts/govern-audit.mjs record --pattern <key> --message "<text>" [--module <dir>] [--file <path>]
node .agents/skills/dev-govern/scripts/govern-audit.mjs cluster [--signals-only]
node .agents/skills/dev-govern/scripts/govern-audit.mjs sample [--commits 30]
node .agents/skills/dev-govern/scripts/govern-audit.mjs retro [--task <id>] [--auto] [--apply-patches] [--allow-tier3-fallback --reason "<原因>"] [--json]

# 4. 跨多版本人类可读发版筹备（支持跳跃自定义号、浅克隆警告与多子包版本聚合）
node .agents/skills/dev-govern/scripts/govern-audit.mjs release-prep [--from <tag|rev>] [--to HEAD] [--version <ver>] [--json]
```

## 跨多版本发版筹备（release-prep）

只读采集发版区间变更事实，适配发版说明目录或 `CHANGELOG.md`（按需成节、不留空节）：
- **区间与版本源**：探测 `--to` 前最新可达标签（无标签追溯全史；`--from` 覆盖基线），支持 `--version` 跳号；汇总多清单版本与最低运行环境变更（`breakingSignals`）。
- **降噪与发版纪律**：过滤内部/测试/CI 噪音入 `userFacingCandidates`，同步采集合规 `implemented` 规格与 `publicSurfaceTouched`；未经人明令严禁打标签或改史。

## 工程契约巡检（reconcile）

怀疑契约文档、架构边界或隔离目录漂移时运行只读 `node .agents/skills/dev-govern/scripts/govern-audit.mjs reconcile`：
- **契约体积与无损归属**：`AGENTS.md` 仅受管区设 `24576` B 硬上限，手写超 `30720` B 无损保留并报 `info`（整理大文档禁删减业务条款，仅允许经人确认后无损外置指针）；同步校验反引号路径、默认分支与 `Dev Profile`。
- **文档温差、死链与 Frontmatter**：查 80 次提交滞后（`docs.stale-vs-churn`）、活跃目录死链（`docs.dead-link`）、Mermaid `16/12`、`docs/TDD.md` 漂移及活跃规划 YAML Frontmatter 与互链。
- **结构腐化与跨层边界**：拦截墓碑注释、压制标记、连续注释死代码、`>800`/`>1500` 行大文件与 `arch-rules:` 跨层违规。
- **测试、CI 与功能地图对齐**：聚合多生态脚本与 CI 产出 `testInventory`（拦孤儿测试 `tests.orphan-suite`）；只读校验 `docs/feature-map.json` 拓扑无环与引用有效性。
- **Worktree 四态与清单卫生**：以 `<mainRoot>/.worktrees/` 为基准判 `merged`/`squash_or_rebase_merged`/`no_own_commits`/`unmerged` 四态；校验 `.pf-manifest.json`、明文凭据、`>1MB` 大文件与 macOS 杂项。

## 测试分层、控频与质量治理

- **客观盘点与分层**：生成 `testInventory`（有测无 CI 报 `tests.no-ci-config`）；识别多生态单元测试/集成/E2E 分层，多层混跑拦 `tests.collapsed-tiers` 与 `tests.unfiltered-quick-test`。
- **三段控频与反假测**：编码期跑单文件，阶段跑 `--mode quick --target`，合前跑 1 次 `full-test`/`merge-gate`；剥离注释后检出单测 `>=1s` sleep、重依赖、`>=5` mock 且 0 真实断言、`>800` 行单测与非无头配置。

## 严格三层倒金字塔与自动复盘升格

1. **禁止默认写回 `AGENTS.md`**：`signals.jsonl` 按 `{ defectClass, pyramidTier, fingerprint, targetArtifact }` 记账，`retro` 默认不追加自然语言规则。
2. **同类故障复发 `>= 2` 次强制升格**：**Tier 1**（架构重构优先，经 `escalation.mjs` 建单）> **Tier 2**（确定性静态门禁/`arch-rules`/`edit-gate`/CI）> **Tier 3**（仅 `--allow-tier3-fallback --reason` 允许写 `[TIER-3-FALLBACK]` 极简词条，常规 `retro` 自动淘汰）。
3. **生命周期触发**：`flow finalize`/`verify` 跑轻量 `audit . --changed --quiet --json`，`flow merge`/`cleanup` 跑 `retro --auto`。

## 先最小运行复现，再评整类加固

静态体检仅标「可疑」：先写最小可执行 PoC 复现（无法复现判误报，不打补丁）；修后复跑同命令并固化正反回归；确属共性时，能靠共享边界原语或架构解耦一次性收口的做 **Tier 1**；能靠类型、确定性静态门禁或原生校验配置下沉拦截的做 **Tier 2**。验收只锁产物、接口与断言，不锁私有过程。

## 园艺缓冲聚类、事后抽检与顽固 Bug 三步止损

- **园艺聚类（`cluster`）与抽检（`sample` / `retro`）**：汇总 `signals.jsonl` 按模块+模式整片清理；`sample --commits 30` 统计返工热点；`retro` 消费 `<gitCommonDir>/project-forge-govern/signals.jsonl` 产出建议补丁反馈下轮 `dev-plan`。
- **三步止损**：同一模块/缺陷连续修复 **3 次仍复发或退回**时立即停手，用 `sample`/`cluster` 复盘后交人类拍板。

## 常青文档与功能地图深度核对

覆盖 `docs/TDD.md`、`DESIGN.md`、`ARCHITECTURE.md`、`RUNBOOK.md`、`SECURITY.md`、「改哪看哪」登记文档与 `docs/feature-map.json`：
1. 跑 `govern-audit.mjs reconcile` 获取 `evergreenDocs`、`featureMapDrift`、`emptyDocAnchors`/`emptyToolDomains`/`emptyTestRefDomains` 与 `nextCommands`；
2. 按 `nextCommands` 调 `dev-explore`（`repo-map.mjs` + `doc-locate.mjs --file <doc>`）按章节对照源码核查语义漏项；
3. 缺口汇总后走 `dev-flow` 隔离分支修改并经 `dev-review` 审校合入。

## 与其余七套研发技能的联动

- **`dev-explore`** / **`dev-plan`**：遇文档漂移或架构违规先只读定位；`plan --write-todo` 产物直通 `doc-plan.mjs audit`，跨模块债走 `doc-plan.mjs triage`。
- **`dev-edit`** / **`dev-flow`** / **`dev-review`**：共用 `static-gates.mjs` 词法内核；整改走 `flow.mjs start` 隔离推进并经 `review-pack.mjs --local` 收口，`record --disposition` 回流 `signals.jsonl`。
- **`dev-verify-tools` / `dev-iterate`**：前者管验证工具地图、后者管原生测试扩展；本技能专管静态体检、常青文档对齐与历史复盘。

## 执行与安全护栏

- **只读先行与删目录确认**：`audit`、`plan`、`reconcile`、`cluster`、`sample`、`release-prep` 与不带 `--apply-issues` 的 `issues` 均为只读；清 `.worktrees/`（尤其 `no_own_commits`）前必列清单请人确认并先解绑依赖。
- **Issue 富证据与隔离写改**：`issues --apply-issues` 走 `validateIssueBodyQuality`（不合规退出码 `3` 报 `BLOCKED_ISSUE_QUALITY_INCOMPLETE`）与临时 UTF-8 `--body-file`；从只读体检转入**任何非 `Case 1` 文件写改**必先走 `flow.mjs start` 隔离 worktree 并经 `edit-gate` 与 `review-pack` 闭环，禁直改主干。
