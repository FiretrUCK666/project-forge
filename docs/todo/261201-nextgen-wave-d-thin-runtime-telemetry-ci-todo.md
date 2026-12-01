---
kind: todo
title: Wave D 薄发现桩运行时解耦、遥测提案、删警察与语义故障矩阵收口
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-d-thin-runtime-telemetry-ci
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
done_at: null
task_id: nextgen-wave-d-thin-runtime-telemetry-ci
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-nextgen-wave-d-thin-runtime-telemetry-ci-spec.md
---

# Wave D 薄发现桩运行时解耦、遥测提案、删警察与语义故障矩阵收口

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/nextgen-wave-d-thin-runtime-telemetry-ci` @ `040e4f8` |
| 任务编号 | `nextgen-wave-d-thin-runtime-telemetry-ci` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：Wave A、Wave B、Wave C 全部合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/specs/261201-nextgen-wave-d-thin-runtime-telemetry-ci-spec.md` |

- **断点恢复**：接手人先确认 Wave A–C 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`scripts/dev/eval-routing-refusal.mjs (new)`、`scripts/dev/fixtures-schema-compat.mjs (new)`、`scripts/dev/fixtures-cross-layer-contract.mjs (new)`、`scripts/dev/fixtures-semantic-faults.mjs (new)`、`scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`scripts/dev/cli-parity.mjs`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/verify-injections.mjs`、`scripts/dev/merge-gate.mjs`、`scripts/equip.mjs`、`scripts/equip-ci.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/equip-upgrade.mjs`、`scripts/lib/equip-integrity.mjs`、`scripts/lib/protocol.mjs`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/handoff.mjs`、`scripts/update.mjs`、`templates/githooks-pre-push.sh`、`.gitattributes`、`.github/workflows/check.yml`、`kit/skills/lib/import-graph.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-retro.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/release-prep-collect.mjs`、`kit/skills/dev-govern/scripts/release-prep-lib.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/dev/fixtures.mjs`、`references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md`
- **复用既有模块**：`kit/skills/lib/repo-adapter.mjs (new)`（Wave B 新增）、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增）、`kit/skills/lib/command-spec.mjs (new)`（Wave B 新增）、`kit/skills/lib/state-paths.mjs (new)`（Wave B 新增）、`kit/skills/lib/guard-check.mjs (new)`（Wave C 新增）、`kit/skills/lib/signals.mjs`、`kit/skills/lib/import-graph.mjs`
- **本期不做**：不引入外部 npm 依赖、常驻 Daemon/SQLite、多宿主 Hook 方言表或硬编码模型名册；不强行压缩 `AGENTS.md` 正文（`5A`）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs . --vendor` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 薄发现桩与外部锁版本运行时分发解耦落地（对应总控 PRD `C6`）：默认 `equip.mjs` 仅写入薄 `SKILL.md` 桩 + ~30L `pf-run.mjs` + 初始配置（目标仓侵入 `~150–300L`），按 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256 校验解析运行时，缺省或校验失败绝不联网且返回 `EXIT.FACT (3)`；`--vendor` 兜底全量可用且 `kit/skills/` 内核从 96,515L 净减至 `~87K–88K` 行；`equip-ci`、`.githooks/pre-commit`、`.githooks/pre-push`、`.gitattributes` 对齐并通过 `e2e-zip-harness.mjs` 真包双模式验真。
- [ ] C2: 多语 `SCC=0` 守卫、确定性遥测提案、多 CI、白名单个人偏好与 `release-prep` 落地（对应总控 PRD `C7`）：`import-graph-scc.mjs (new)` 检出多语言循环导入且 `import-graph.mjs <= 795L`；`govern-retro.mjs` 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入库的 `adapter.json`/测试 Diff 提案与 `rejected-findings.json`；`equip-ci.mjs` 生成 GitLab/通用 CI 同源模板；`user-preferences.mjs (new)` 白名单隔离硬拒策略覆写字段；`release-prep` 适配 `docs.releaseNotes`（含 `CHANGELOG.md`）。
- [ ] C3: 删事后警察、三大契约/语义故障矩阵与离线 Eval 落地（对应总控 PRD `C7`）：整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L）；`fixtures-schema-compat.mjs (new)`（v0/v1/v2 金丝雀）、`fixtures-cross-layer-contract.mjs (new)`（`orient === reviewPack`、`survey === review === govern`）、`fixtures-semantic-faults.mjs (new)`（~25–40 条核心安全红线语义级故障测试）与 `eval-routing-refusal.mjs (new)`（`bad/guard/control` 离线 Eval）全部通过，残余 `injections-data-*.mjs` 归档淘汰且 `scripts/dev/` 维护税降 `>= 60%`，`preflight.mjs --package` 确认无自用脚本泄入用户包。
- [ ] C4: 面向人协同配方与全仓常青文档/门禁对齐（对应总控 PRD `C7`）：`references/collaboration.md`、`README.md`、`README.en.md` 补充「原生 Swarm / Agent Teams 与个人 `pf-run.mjs guard` 协同配方」且内核代码零宿主硬绑定；`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check` 绿）、`docs/feature-map.json`、`SKILL.md` 全对齐；全套仓库门禁（`preflight.mjs`、`preflight.mjs --package`、`gap-coverage.mjs`、`fixtures.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .`、`merge-gate.mjs`）全绿。
- [ ] C5: Round 5 三仓 OpenCode 端到端盲测收口通过（对应总控 PRD `C8`）：Wave A–D 全合入后基于清洁导出包复测三类目标仓，Round 4 2 P0 + 11 P1 与 4 处源码 Bug 0 项复现，0 次因 `.env*`/`os.tmpdir()` 挂起，默认接入侵入 `~150–300L`，低风险 Case 1–2 往返 `<= 3` 步，`flow next <= 300ms`，Visual 零状态失真与零 HTML 漂移阻断，外部 PR 篡改 `.project-forge/adapter.json (new)` 100% 由 `baseRefOid` 锁拦截，单/多切片 Plan-Only PR 零误关单。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)` 与 `fixtures-semantic-faults.mjs (new)` 覆盖 Wave D 全量 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-d-runtime-telemetry.mjs` 先红 | Wave A, B, C 已合入 |
| 2 | 实现 `scripts/lib/equip-runtime.mjs (new)` 与 `templates/pf-run.mjs (new)`，改造 `equip.mjs`/`equip-ci.mjs`/`templates/githooks-pre-push.sh`/`review.mjs`/`handoff.mjs`/`update.mjs`/`.gitattributes`/`protocol.mjs` 与 `e2e-zip-harness.mjs` 双模式验真 | 薄桩与 `--vendor` 双模式 E2E 转绿 | 步骤 1 |
| 3 | 实现 `kit/skills/lib/import-graph-scc.mjs (new)` 重导出至 `import-graph.mjs`（`<= 795L`），接入 `edit-gate.mjs` 与 `govern-checks.mjs` | 多语 `SCC=0` 正反用例转绿 | 步骤 1 |
| 4 | 升级 `govern-retro.mjs`/`govern-state.mjs`（手术级 `adapter.json` Diff 提案 + `rejected-findings.json`）、新增 `templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`user-preferences.mjs (new)`、`release-prep` 适配与 `scripts/dev/eval-routing-refusal.mjs (new)` | 遥测提案、白名单偏好、多 CI 与离线 Eval 转绿 | 步骤 2, 3 |
| 5 | 整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L），在 3 套契约/语义故障矩阵全绿后淘汰残余 `injections-data-*.mjs`，同步更新 `preflight.mjs`/`merge-gate.mjs`/`.github/workflows/check.yml` | 3 套矩阵、`preflight.mjs --package` 与 `merge-gate.mjs` 全绿 | 步骤 4 |
| 6 | 在 `references/collaboration.md`/`README.md`/`README.en.md` 补充面向人原生 Swarm 与个人 `pf-run.mjs guard` 协同配方，全对齐 `docs/TDD.md`/`AGENTS.md`/`docs/feature-map.json`/`SKILL.md` 并执行 `node scripts/equip.mjs .` 与 `compose-agents.mjs .`；全套门禁通过合入后开展 Round 5 三仓 OpenCode 盲测验收 `C5`（总控 `C8`） | 全套门禁退出码 `0` + Round 5 盲测指标全达标 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 删 `cli-parity.mjs`/`subcommand-parity.mjs` 或淘汰残余 `injections-data-*` 导致安全回归盲区 | 语义故障矩阵漏覆盖某条核心安全红线 | 删除前先核对 ~25–40 条语义级故障测试 100% 覆盖外环旁路、`baseRefOid` 锁、门禁弱化、CAS 竞态、SHA-256 与授权红线 |
| 面向人协同配方不慎引入内核代码宿主耦合 | 脚本层误读宿主专有路径或环境变量 | `preflight.mjs` 扫描产品层零宿主名红线，协同配方仅写入 `references/collaboration.md` 与 `README*.md` |

## 断点与遗留决策

- **当前状态**：`草稿 (draft)`（等待独立 Critic 评审与 `approve`，并等待 Wave A–C 合入后开工）
- **待拍板事项**：无
- **下一步第一件事**：Wave C 合入主干后基于最新 `main` 启动 Wave D 实施工作树

## 澄清与补充记录

- （已整合红队定稿增补 ⑪–⑫：删事后警察、落三大兼容/契约/语义故障矩阵并淘汰残余 `injections-data-*`，面向人文档补充原生 Swarm 与个人 `pf-run.mjs guard` 协同配方。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现与验证阶段补齐
- **文档同步检查**：待归档前核对 `references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json` 与 `node scripts/equip.mjs . --check`
- **遗留问题**：无
