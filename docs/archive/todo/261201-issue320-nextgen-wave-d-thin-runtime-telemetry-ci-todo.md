---
kind: todo
title: Wave D 外部运行时解耦、遥测提案、删警察与语义故障矩阵收口
status: done
created: 2026-12-01
updated: 2026-12-02
issue: 320
pr: null
branch: feat/nextgen-wave-d-thin-runtime-telemetry-ci
owner: planner-nextgen-e14
approved: false
done_at: 2026-12-02
task_id: nextgen-wave-d-thin-runtime-telemetry-ci
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-issue320-nextgen-wave-d-thin-runtime-telemetry-ci-spec.md
plan_mode: autonomous
---

# Wave D 外部运行时解耦、遥测提案、删警察与语义故障矩阵收口

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / 基线 | `feat/nextgen-wave-d-thin-runtime-telemetry-ci` @ `040e4f8` |
| 任务编号 | `nextgen-wave-d-thin-runtime-telemetry-ci` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：Wave A、Wave B、Wave C1、Wave C2 全部合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/specs/261201-issue320-nextgen-wave-d-thin-runtime-telemetry-ci-spec.md` |

- **断点恢复**：接手人先确认 Wave A、Wave B、Wave C1、Wave C2 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/equip-runtime.mjs (new)`、`kit/skills/pf-run.mjs (new)`（Wave C2 新增，本波次升级）、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增，消费 `locale`/`color`）、`kit/skills/dev-flow/scripts/flow-batch.mjs`（消费 `maxConcurrency`）、`scripts/dev/preflight-command-spec.mjs (new)`、`scripts/dev/eval-routing-refusal.mjs (new)`、`scripts/dev/fixtures-schema-compat.mjs (new)`、`scripts/dev/fixtures-cross-layer-contract.mjs (new)`、`scripts/dev/fixtures-semantic-faults.mjs (new)`、`scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`scripts/dev/cli-parity.mjs`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/verify-injections.mjs`（保留为语义入口）、`scripts/dev/injections-data.mjs`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`scripts/dev/merge-gate.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-conv-s3.mjs`、`fixtures-doc-contract-parity.mjs`、`fixtures-flow-truth.mjs`、`fixtures-gate-runtime.mjs`、`fixtures-perf-budget.mjs`、`fixtures-r6d-contracts.mjs`、`fixtures-repo-alignment.mjs`、`fixtures-sandbox-dual-loop.mjs`、`fixtures-w6b-kit-hygiene.mjs`、`fixtures-w6c-harness-gates.mjs`、`fixtures-worktree-policy-v2.mjs`、`scripts/equip.mjs`、`scripts/equip-ci.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/equip-upgrade.mjs`、`scripts/lib/equip-integrity.mjs`、`scripts/lib/protocol.mjs`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/handoff.mjs`、`scripts/update.mjs`、`templates/githooks-pre-push.sh`、`.gitattributes`、`.github/workflows/check.yml`、`kit/skills/lib/import-graph.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-retro.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/release-prep-collect.mjs`、`kit/skills/dev-govern/scripts/release-prep-lib.mjs`、`references/collaboration.md`、`references/publish.md`、`references/remote-github.md`、`CONTRIBUTING.md`、`RELEASING.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md`
- **复用既有模块**：`kit/skills/lib/repo-adapter.mjs (new)`（Wave B 新增）、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增）、`kit/skills/lib/command-spec.mjs (new)`（Wave B 新增）、`kit/skills/lib/state-paths.mjs (new)`（Wave B 新增）、`kit/skills/lib/guard-check.mjs (new)`（Wave C2 新增）、`kit/skills/lib/signals.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/proc-budget.mjs`
- **本期不做**：不引入外部 npm 依赖、常驻 Daemon/SQLite、多宿主 Hook 方言表或硬编码模型名册；不强行压缩 `AGENTS.md` 正文（`5A`）；文档严禁写入特定厂商 AI 宿主名称；合入后 Round 5 三仓盲测归口总控 PRD `C8` 收口
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 外部运行时解耦与自举分轨落地（对应总控 PRD `C6`）：升级 Wave C2 `kit/skills/pf-run.mjs (new)` 支持 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256（缺省或校验失败绝不联网且返回 `EXIT.FACT (3)`）；外部目标仓默认 `thin-runtime`（目标仓侵入 `~150–300L`，保留 `--vendor` 兜底且 `kit/skills/` 内核净减至 `~87K–88K` 行）；本仓自举（含 `kit/skills/`）锁定 `vendored` 镜像，保 `node scripts/equip.mjs . --check` 与 `preflight-suite.mjs:582` 100% 绿灯；`equip-ci`、`.githooks/pre-commit`、`.githooks/pre-push`、`.gitattributes` 全对齐。
- [x] C2: 多语 `SCC=0` 守卫、确定性遥测提案、多 CI（过 `checkPlatformLock`/`checkLinks`）、白名单个人偏好真实消费与 `release-prep` 落地（对应总控 PRD `C7`）：`import-graph-scc.mjs (new)` 检出多语言循环导入且 `import-graph.mjs <= 795L`；`govern-retro.mjs` 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入库的 `adapter.json`/测试 Diff 提案与 `rejected-findings.json`；`equip-ci.mjs` 生成 `templates/ci-gitlab.yml (new)` 与 `templates/ci-generic.sh (new)`，在 `preflight-suite.mjs:415-433` 精准扩展 `MULTI_FORGE_CORE_RE` 仅白名单放行两模板/脚本及参考文档且在 `references/publish.md`/`references/remote-github.md` 字面路径引用通过 `checkLinks`；`user-preferences.mjs (new)` 白名单隔离硬拒策略覆写字段并接入真实生产消费者 `cli-envelope.mjs`（`locale`/`color`）与 `flow-batch.mjs`（`maxConcurrency`）（`inDegree >= 2` 过 `scanDeadProdLibModules` 与 `checkOrphanScripts`）；`release-prep` 适配 `docs.releaseNotes`（含 `CHANGELOG.md`）。
- [x] C3: 先迁自检后删事后警察、保留 `verify-injections.mjs` 收敛 671 逐字注入与 Eval 入可达链落地（对应总控 PRD `C7`）：`preflight-command-spec.mjs (new)` 完整承接基于 `CommandSpec` 的 12+1 入口与 `auditSkillDocsAndNextSteps`（`SKILL.md`/`printNextStep` 零幽灵参数），同步 `preflight-suite.mjs`（`<= 792L`）与全部 9 份导入夹具后整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L）；保留 `scripts/dev/verify-injections.mjs` 作为语义级故障矩阵执行入口（复用 `proc-budget.mjs` 并核验 `fixtures-gate-runtime.mjs:28`/`fixtures-perf-budget.mjs:70`/`RELEASING.md:84` 一致），`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`（~25–40 条核心语义级故障测试）全通过并归档淘汰 671 条逐字 `injections-data-*.mjs`（同步 `.github/workflows/check.yml:125-175`、`preflight-suite.mjs:301-303`、`merge-gate.mjs`、`AGENTS.md`、`CONTRIBUTING.md:127`，`scripts/dev/` 维护税降 `>= 60%`）；`scripts/dev/eval-routing-refusal.mjs (new)` 登记入 `AGENTS.md` 与 `merge-gate.mjs` 通过 `bad/guard/control` 回归、借 `scripts/dev/` 整目录排除通过 `preflight.mjs --package` 且通过 `preflight-suite.mjs:270-320` 零孤儿脚本校验。
- [x] C4: 零厂商宿主名面向人协同配方与全仓文档/门禁对齐（对应总控 PRD `C7`）：`references/collaboration.md`、`README.md`、`README.en.md` 补充「原生多代理编排（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方」且全仓文档与内核零特定厂商 AI 宿主名称硬绑定；`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check` 绿）、`docs/feature-map.json`、`SKILL.md` 全对齐；全套仓库门禁（`preflight.mjs`、`preflight.mjs --package`、`gap-coverage.mjs`、`fixtures.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .`、`merge-gate.mjs`）全绿。
- [x] C5: 分支真包 E2E 实证通过并为总控 PRD `C8` 合入后收口就绪：基于 Wave D 分支清洁 `git archive` 真包在隔离沙盒实测通过 `thin-runtime`（侵入 `~150–300L`）与 `--vendor` 双模式接入、低风险 Case 1–2 往返 `<= 3` 步、`flow next <= 300ms`、外部 PR 篡改 `.project-forge/adapter.json (new)` 100% 由 `baseRefOid` 锁拦截、单/多切片 Plan-Only PR 零误关单；总控 PRD `C8`（全切片合入后的 Round 5 三仓端到端盲测）留归全切片合入主干后在总控收口阶段执行验证。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)` 与 `fixtures-semantic-faults.mjs (new)` 覆盖 Wave D 全量 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-d-runtime-telemetry.mjs` 先红 | Wave A, B, C1, C2 已合入 |
| 2 | 落盘 `scripts/lib/equip-runtime.mjs (new)` 并升级 Wave C2 的 `kit/skills/pf-run.mjs (new)` 实现 3 级外部运行时定位与自举 `vendored`/外部仓默认 `thin-runtime` 分轨，更新 `equip.mjs`/`equip-ci.mjs`/`templates/githooks-pre-push.sh`/`review.mjs`/`handoff.mjs`/`update.mjs`/`.gitattributes`/`protocol.mjs` 与 `e2e-zip-harness.mjs` 双模式验真 | 本仓 `equip.mjs . --check` 绿且外部仓薄桩/`--vendor` 双模式 E2E 转绿 | 步骤 1 |
| 3 | 实现 `kit/skills/lib/import-graph-scc.mjs (new)`（重导出至 `import-graph.mjs <= 795L`）、`user-preferences.mjs (new)`（接入 `cli-envelope.mjs` 与 `flow-batch.mjs` 保 `inDegree >= 2`）、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`，同步 `preflight-suite.mjs:415-433` `MULTI_FORGE_CORE_RE` 与 `references/publish.md`/`references/remote-github.md` 模板字面引用，升级 `govern-retro.mjs`/`govern-state.mjs`/`release-prep-*.mjs` | 多语 `SCC=0`、遥测提案、白名单偏好、`checkPlatformLock`、`checkLinks` 与多 CI 用例转绿 | 步骤 1 |
| 4 | 落盘 `scripts/dev/preflight-command-spec.mjs (new)`（迁 `auditSkillDocsAndNextSteps`）与登记入可达链的 `scripts/dev/eval-routing-refusal.mjs (new)`，同步 `preflight-suite.mjs`（`<= 792L`）与全部 9 份导入夹具后整文件删 `cli-parity.mjs` 与 `subcommand-parity.mjs`；保留 `scripts/dev/verify-injections.mjs` 为语义级故障矩阵入口（核验 `fixtures-gate-runtime.mjs:28`/`fixtures-perf-budget.mjs:70`/`RELEASING.md:84` 一致），在三大矩阵全绿后淘汰 671 条逐字 `injections-data-*.mjs` 并同步 `.github/workflows/check.yml:125-175`/`preflight-suite.mjs:301-303`/`merge-gate.mjs`/`AGENTS.md`/`CONTRIBUTING.md:127` | 零孤儿脚本、`preflight.mjs --package`、三大矩阵与 `merge-gate.mjs` 全绿 | 步骤 2, 3 |
| 5 | 在 `references/collaboration.md`/`README.md`/`README.en.md` 零厂商宿主名补充面向人协同配方，全对齐 `docs/TDD.md`/`AGENTS.md`/`docs/feature-map.json`/`SKILL.md` 并执行 `node scripts/equip.mjs .`（本仓自举 `vendored`）与 `compose-agents.mjs .` | `sync-toc.mjs --check` 与零厂商宿主名扫描全绿 | 步骤 4 |
| 6 | 跑通分支清洁 `git archive` 真包 E2E 与全套仓库门禁（含 `merge-gate.mjs`），合入后触发总控 PRD `C8` Round 5 三仓端到端盲测收口 | 全套门禁与分支真包 E2E 退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 删 `cli-parity.mjs`/`subcommand-parity.mjs` 或收敛 `injections-data-*` 遗漏夹具或破坏既有 `verify-injections.mjs` 调用方 | 未先迁至 `preflight-command-spec.mjs (new)` 或误删 `verify-injections.mjs` 入口 | 先迁再删并保留 `verify-injections.mjs` 为语义入口，同步核验 `fixtures-gate-runtime`/`fixtures-perf-budget`/`RELEASING.md` 并全跑 `fixtures.mjs` 与 `preflight.mjs` |
| 多平台 CI 模板或 `user-preferences.mjs (new)` 触发 `checkPlatformLock`/`checkLinks`/`scanDeadProdLibModules` | 漏配 `MULTI_FORGE_CORE_RE`、漏引模板路径或无生产消费者 | 在 `preflight-suite.mjs:415-433` 仅精准白名单放行并在 `references/publish.md`/`remote-github.md` 字面引用；接入 `cli-envelope.mjs`/`flow-batch.mjs` 保 `inDegree >= 2` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：提交 PR 交由独立审查子代理执行双门审查、故障注入与合入；全部切片合入主干后于总控 PRD 收口执行 `C8` Round 5 三仓盲测

## 澄清与补充记录

- （已按 Critic R1 退回全量闭环；按 Critic R2 退回将 `pf-run.mjs` 统一至 `kit/skills/pf-run.mjs (new)`、精准扩展 `MULTI_FORGE_CORE_RE` 并在 `references/publish.md`/`remote-github.md` 字面引用多 CI 模板过 `checkLinks`、为 `user-preferences.mjs (new)` 接入真实消费者 `cli-envelope.mjs`/`flow-batch.mjs`、明确保留 `verify-injections.mjs` 语义入口并纳入 `fixtures-gate-runtime`/`fixtures-perf-budget`/`RELEASING.md` 核验、删去 `eval-routing-refusal.mjs` 多余 `.gitattributes` 声明。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：已实跑 `node scripts/dev/preflight.mjs`（46 项通过）、`node scripts/dev/gap-coverage.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`（3 套矩阵 36/36 通过，逐字棘轮 0/0）、`node scripts/dev/eval-routing-refusal.mjs`（10/10 通过）、`node scripts/dev/bench.mjs`（6/6 通过）、`sh -n templates/{ci-generic,githooks-pre-push,githooks-pre-commit}.sh`（全部 0）、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node scripts/sync-toc.mjs README.md README.en.md --check`；提交后复跑全量 `fixtures.mjs`、`e2e-zip-harness.mjs`、`preflight.mjs --package` 与 `flow.mjs verify --mode gate/smoke`。
- **文档同步检查**：已同步 `references/collaboration.md`、`references/publish.md`、`references/remote-github.md`、`CONTRIBUTING.md`、`RELEASING.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md`、`.github/workflows/check.yml` 与 `.agents/skills/` 镜像。
- **遗留问题**：无（总控 PRD `C8` 合入后 Round 5 三仓盲测按规划留归总控收口执行）
