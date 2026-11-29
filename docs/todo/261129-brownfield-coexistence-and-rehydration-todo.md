---
kind: todo
title: 存量企业仓无损共存去噪、多平台模板水合与协调者全量机械重注入
status: draft
created: 2026-11-29
updated: 2026-11-29
issue: null
pr: null
branch: feat/brownfield-coexistence-and-rehydration
owner: plan-slice-d-coexistence
plan_mode: autonomous
approved: false
done_at: null
task_id: brownfield-coexistence-and-rehydration
planned_at: 46547202b42cfc14cad20b6a802b35755966127c
related_prd: null
related_spec: ../specs/261129-brownfield-coexistence-and-rehydration-spec.md
---

# 存量企业仓无损共存去噪、多平台模板水合与协调者全量机械重注入

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft` |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/brownfield-coexistence-and-rehydration` @ `4654720` |
| 任务编号 | `brownfield-coexistence-and-rehydration` |
| 负责人 / 审批 | plan-slice-d-coexistence / `false` |
| 规划态 | `autonomous`（需求、源码锚点与 C1–C8 已全部锁定，待独立 Critique 与 `approve` 后实施） |
| 关联 Issue / PR / SPEC | 未关联 / 未关联 / `docs/specs/261129-brownfield-coexistence-and-rehydration-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交，再运行 `node .agents/skills/dev-plan/scripts/doc-plan.mjs audit --file docs/specs/261129-brownfield-coexistence-and-rehydration-spec.md`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/session-orient.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/triage-rules.mjs`、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/cli.mjs`、`scripts/lib/survey-workspace.mjs`、`scripts/equip.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/agents-sections.mjs`、`scripts/handoff.mjs`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/survey.mjs`、`scripts/lib/render.mjs`、`scripts/lib/survey-ecosystem.mjs`、`templates/githooks-pre-push.sh`、`kit/skills/lib/doc-facts.mjs`、`scripts/lib/claims.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/govern-retro.mjs`、`kit/skills/lib/credential-scan.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/escalation.mjs`、`.github/workflows/check.yml`、`scripts/dev/fixtures-brownfield-coexistence.mjs`(new)、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/session-orient.mjs`（`buildSessionOrientation`）、`kit/skills/lib/doc-facts.mjs`（跨层纯函数原语）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`/`slugifyHeading`/`extractHeadingSlugs`）、`kit/skills/lib/doc-frontmatter.mjs`（`parseDocFrontmatter`/`isManagedPlanDoc`/`readYamlBlockScalar`）、`kit/skills/lib/platform-registry.mjs`（`PR_TEMPLATE_PATHS`/`PR_TEMPLATE_DIRS`）、`kit/skills/lib/git-fast.mjs`（`readGitIndexPathsFast`）、`kit/skills/lib/git.mjs`（`writeAtomic`/`posixPath`）、`scripts/lib/protocol.mjs`（`measureAgentsBytes`/`AGENTS_MANAGED_MAX_BYTES`）
- **本期不做**：不触碰并行切片 C 独占文件（`scripts/backup.mjs`、`scripts/lib/tar.mjs`、`scripts/zip.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence*.mjs`、`kit/skills/lib/profile-sniffer*.mjs`、`kit/skills/dev-explore/scripts/repo-map*.mjs`、`kit/skills/lib/feature-map*.mjs`、`kit/skills/lib/doc-locator.mjs`）；不引入第三方依赖；不改动 `.pf-manifest.json` v3 schema；不改业务侧架构图布局算法。
- **门型与回滚路径**：`two-way`；局部可逆改动，执行 `git revert <commit>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 即可无损回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [ ] C1: 协调者全量机械重注入与默认 `--handoff` 派发：`flow-next.mjs`（`idle`/`ambiguous`/单活跃任务态）与 `flow-inspect.mjs`/`flow.mjs` 均复用 `kit/skills/lib/session-orient.mjs` 同一份完整 Re-Hydration 块（零精简含完整 `AGENTS.md` 高维原则、完整 `decisions[]`/`nonGoals[]`/`deadEnds[]`/`facts`、完整 `contextBrief` 与 `doc-locate --section` 命令及命中流、完整 `concurrencyRadar` 与待消化 `retro`/卡点提醒）；`flow-next.mjs` 与 `workflow-policy-next.mjs` 指向子代理派发的 `[NEXT STEP]` 默认带 `--handoff`；`doc-slice-graph.mjs` 读取 worktree SPEC `scope_files` 且排除 `.agents/` 镜像重叠使互不重叠切片归为 `Wave 1 (parallel)`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C1 正反断言（退出码 0）。
- [ ] C2: Living Visual Brief 防空壳、`triage` 只读直通、套件自感知与 `--out`：`doc-plan-brief.mjs` + `visual-brief-store.mjs` 在 `triage` 自动写入 `goals: [summary]` 并按 `--paths` 反推 `affectedDomains`，内容全空时不输出 `[SHOW USER]`，`sanitizeBriefKey` 生成短 ASCII slug + 6 位哈希；`kit/skills/dev-plan/scripts/triage-rules.mjs` 对 `--files 0` 或显式只读调研且无写改诉求直通 `Case 1 / direct`；`kit/skills/lib/cli.mjs` `resolveAvailableSkills` 在仓内 `.agents/skills/` 缺失时识别兄弟套件并提供 `--out <file>` 原子 UTF-8 写盘透传至 `survey`/`review`/`doc-plan`/`govern-audit`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C2 正反断言（退出码 0）。
- [ ] C3: `gitignore(5)` 父目录解锁、百级技能摘要化与企业仓共存：`scripts/lib/survey-workspace.mjs` 对 `.agents`/`.agents/` 父目录规则输出完整 4 行解锁序列；`scripts/equip.mjs` 折叠重复遮蔽告警为 1 条带计数汇总；`scripts/lib/agents-defaults.mjs` `customSkillsBlock` 在自有技能数 `> 12` 时输出紧凑索引摘要；`scripts/lib/protocol.mjs` 与 `scripts/compose-agents.mjs` 仅在 `managedBytes` 逼近 24KB 时告警；`scripts/lib/agents-sections.mjs` 收紧单词 `'Build'` 关键字；`survey-workspace.mjs`/`handoff.mjs`/`review.mjs` 走 Git Index 消除 20,000 文件硬截断并排除 `benches`/`benchmarks`/`vendored`；`scripts/lib/render.mjs` 使 `survey --markdown` 前 4KB 置顶 `explorationStrategy`（含 `serial-fallback`）、核心缺口与 `NEEDS_HUMAN`；`scripts/lib/survey-ecosystem.mjs` 保留 `workspace.totalCount` 且子包命令不污染根 `s.commands`；`templates/githooks-pre-push.sh` 支持显式配置受保护分支；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C3 正反断言（退出码 0）。
- [ ] C4: 删除重复路径解析器 + `cd <subdir>` CWD 感知单源化：删除 `kit/skills/dev-govern/scripts/govern-docs.mjs` 重复路径校验代码，在 `kit/skills/lib/doc-facts.mjs` 实现单源 CWD 感知解析供 `scripts/lib/claims.mjs` 与 `govern-docs.mjs` 共用，跟踪 `cd <dir>`、`(cd <dir> && ...)`、`--prefix <dir>`、`-C <dir>`、`mvn -f <dir>/pom.xml` 的有效 `cwd` 并按 `join(cwd, p)` 与 `cwd/package.json` 校验；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C4 正反断言（退出码 0）。
- [ ] C5: 存量企业仓 `dev-govern` 误报根治 + 流式单遍加速：`govern-docs.mjs` 的 `related_*` 支持相对当前文档与相对仓根双基校验，仅对 PF Frontmatter 托管文档强制 `kind/issue`/`-issueN-`/`docs/archive/` 门禁，非托管文档汇总为 `info`，Mermaid 与死链默认仅审常青/受管文档（`--all-docs` 全量）；`govern-evergreen.mjs` + `markdown-scan.mjs` + `doc-graph.mjs` 排除 `.gitlab/*_templates/`、`docs/bugs/`、`docs/test-cases/`、`test-case/`，跳过 `/app/`/`/etc/`/`/var/` 容器绝对路径与 `classpath:` URI，锚点兼容 GFM `_` 与 `-`，目录作用域文件名（`skill`/`readme`/`index`/`agents`/`changelog`）排除出重复权威告警；`govern-checks.mjs` + `govern-audit.mjs` 删除 `createFileContentCache` 改单文件流式单遍管线，`pull_request_target` 剥离 `#` 注释后核验 `on:` 键与同 step `actions/checkout` `ref:`，纯自有技能不报 `hygiene.manifest.missing`，`govern-audit.mjs` 顶部输出 `byRule` 聚合摘要与默认 `--max-findings 200`（`--all` 全量）；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C5 正反断言（退出码 0）。
- [ ] C6: 凭据扫描精度、Profile 分号兼容与 Verify-Tools 聚类：`kit/skills/lib/credential-scan.mjs` 对 `*.pub.pem` 及首行为 `PUBLIC KEY`/`CERTIFICATE`/`RSA PUBLIC KEY` 且不含私钥块的 `.pem`/`.crt`/`.pub` 豁免，对非 PEM token 过滤低熵重复占位，将 `trivy`/`sarif`/`sbom` 与 `bench`/`conformance`/`validation` 降级 `info`；`kit/skills/lib/profile.mjs` 支持 `split(/[,，;；]/)` 并对无法解析 `arch-rules` 输出诊断告警；`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` 按 cluster 聚合 `blindSpots`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C6 正反断言（退出码 0）。
- [ ] C7: 多平台 Issue/PR 模板水合 + `escalation.mjs`/`retro` 闭合 + CI 去重：`issue-template-hydrate.mjs` + `pr-template-hydrate.mjs` + `platform-registry.mjs` 统一支持 `.github/ISSUE_TEMPLATE/*.md|*.yml|*.yaml`（YAML Issue Forms 转结构化 Markdown 节）、`.gitlab/issue_templates/*.md`、`.gitea/`/`.forgejo/` 与 `.gitlab/merge_request_templates/*.md`；`escalation.mjs` 缺自定义标签自动降级剔除重试；`govern-retro.mjs` 修复 `defectClass` 错填 `module` 槽位并排除 `.pf-manifest.json` 热点；`.github/workflows/check.yml` 声明 `pull_request: types: [opened, synchronize, reopened]`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` C7 正反断言（退出码 0）。
- [ ] C8: 全量正反双向回归夹具与仓库全门禁绿灯：新增 `scripts/dev/fixtures-brownfield-coexistence.mjs`(new) 覆盖 C1–C7 全部正反双向断言并接入 `scripts/dev/fixtures.mjs`，运行 `node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部退出码 0，且所有改动 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、零触碰切片 C 文件。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新建 `scripts/dev/fixtures-brownfield-coexistence.mjs`(new) 编写 C1–C7 失败复现用例（Red-Green） | `node scripts/dev/fixtures-brownfield-coexistence.mjs` 预期红（复现既有缺陷） | SPEC 经独立 Critique 并 `approve` |
| 2 | 实现底座原语：C4 `kit/skills/lib/doc-facts.mjs` CWD 解析单源、C2 `cli.mjs` 兄弟套件识别与 `writeCliOutput`、C6 `credential-scan.mjs`/`profile.mjs` | `node scripts/dev/preflight.mjs` 与 C4/C6 子用例转绿 | 步骤 1 |
| 3 | 实现存量治理去噪与流式重构：删除 `govern-docs.mjs` 重复路径校验，落地 C4 `claims.mjs`/`govern-docs.mjs`、C5 `govern-evergreen`/`markdown-scan`/`doc-graph`/`govern-checks`/`govern-checks-hygiene`/`govern-audit`/`govern-state` 与 C6 `verify-tools-audit.mjs` | `node scripts/dev/fixtures-brownfield-coexistence.mjs` C4/C5/C6 绿 + `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 退出码 0 | 步骤 2 |
| 4 | 实现勘察与装配共存：C3 `survey-workspace.mjs`/`equip.mjs`/`agents-defaults.mjs`/`compose-agents.mjs`/`protocol.mjs`/`agents-sections.mjs`/`handoff.mjs`/`review.mjs`/`review-helpers.mjs`/`survey.mjs`/`render.mjs`/`survey-ecosystem.mjs` 与 `templates/githooks-pre-push.sh` | `node scripts/dev/fixtures-brownfield-coexistence.mjs` C3 绿 + `node scripts/compose-agents.mjs . --check` 退出码 0 | 步骤 2 |
| 5 | 实现多平台模板水合、Brief/Triage 与闭环收口：C2 `doc-plan-brief`/`visual-brief-store`/`triage-rules`/`doc-audit`/`doc-plan`、C7 `platform-registry`/`issue-template-hydrate`/`pr-template-hydrate`/`escalation`/`govern-retro`/`.github/workflows/check.yml` | `node scripts/dev/fixtures-brownfield-coexistence.mjs` C2/C7 绿 | 步骤 2 |
| 6 | 实现协调者全量重注入与波次排重：C1 `session-orient.mjs`/`flow-next.mjs`/`flow-inspect.mjs`/`flow-start-helpers.mjs`/`flow.mjs`/`workflow-policy-next.mjs`/`doc-slice-graph.mjs` | `node scripts/dev/fixtures-brownfield-coexistence.mjs` C1 绿且 `flow-inspect.mjs <= 800` 行 | 步骤 2 |
| 7 | 同步套件镜像并跑全量门禁与故障注入验证：执行 `node scripts/equip.mjs .`，将夹具挂入 `scripts/dev/fixtures.mjs`，核验全部 `.mjs <= 800` 行与 `arch-rules` / `SCC = 0` | `node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/review.mjs .` 全绿 | 步骤 3–6 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `flow-inspect.mjs`（现 795L）或 `doc-graph.mjs`（现 773L）超 800 行门禁 | 直接在文件内追加大段逻辑 | 提前将 `flow-inspect.mjs` 的 `resolveLocalBranchRef` 等辅助抽至 `flow-start-helpers.mjs`，重注入核心放 `session-orient.mjs`，改完用 `edit-gate.mjs` 复核行数 |
| 安全豁免被恶意样本绕过（公钥混私钥、`pull_request_target` 隐式 `checkout`） | 仅凭文件名或弱正则豁免 | 在 `credential-scan.mjs` 强制检查全文不含 `PRIVATE KEY`，在 `govern-checks.mjs` 按 YAML step 块解析并配备正反恶意回归夹具 |
| `kit/**` 误引 `scripts/lib/**` 破坏自包含分发 | 共享逻辑放错目录层 | 严格将跨层纯函数放在 `kit/skills/lib/doc-facts.mjs`，由 `scripts/lib/claims.mjs` 向下导入，并用 `edit-gate.mjs` 与 `preflight.mjs` 验真 |
| 与并行切片 C 写域碰撞 | 顺手修改 `profile-sniffer.mjs`/`repo-map.mjs`/`feature-map.mjs` 等文件 | 严格锁定 `scope_files` 白名单，改前核对 `git diff --name-only` 确保零触碰切片 C 独占文件 |

## 断点与遗留决策

- **当前状态**：`draft`（规划文档已起草并提交，已通过 `doc-plan.mjs audit`，等待独立 Critique）
- **待拍板事项**：无
- **下一步第一件事**：在规划工作树运行 `node .agents/skills/dev-plan/scripts/doc-plan.mjs audit --file docs/specs/261129-brownfield-coexistence-and-rehydration-spec.md` 核验后移交独立 Critic 执行 `critique-scope` 与 `critique-pass`。

## 澄清与补充记录

- （本轮无额外澄清补充；C1–C8 均已依据真实源码与盲测根因冻结。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
- **文档同步检查**：
- **遗留问题**：
