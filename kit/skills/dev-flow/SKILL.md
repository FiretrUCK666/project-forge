---
name: dev-flow
description: |
  统一驱动 Git 日常研发全流程：探测身份与凭据、按三档创建分支或 Worktree 并按子包挂载共享依赖、
  认领 Issue、成对归档文档同步锁、执行验证绑定 HEAD、推分支开 PR、返工、审查后合并与安全清理。
  触发词：修 bug、推代码、提 PR、开 PR、合并收尾、清 worktree、处理 Issue、
  收到 Issue、收到 PR、fix bug、create PR、merge PR、cleanup worktree。
metadata:
  intent: 已定案开工 / 修 bug / 改错别字 / 接着做 / 查任务状态 / 启动隔离工作位
  script: "`node .agents/skills/dev-flow/scripts/flow.mjs next` / `inspect`"
  order: 30
  fallback: 用原生 git switch -c <branch> 隔离改动并运行项目本地测试验证后再提交（未装配 dev-flow 技能）
  extra_routes:
    - order: 35
      intent: 实施者归档 / 实证 / 推分支提 PR
      intent_local: 归档文档 / 验证并提交至特性分支
      script: "`node .agents/skills/dev-flow/scripts/flow.mjs finalize` -> `verify` -> `submit`"
    - order: 45
      intent: 审查者合并 PR / 清理分支 / 确认后清理 Worktree
      intent_local: 本地试合并入主干与确认后清理 Worktree
      script: "`node .agents/skills/dev-flow/scripts/flow.mjs merge` / `cleanup`"
    - order: 46
      intent: 外部 Issue・PR 业务分诊 / 里程碑管理 / 裸粘贴链接
      intent_local: 本地新增提案分诊 / 里程碑管理
      script: "`node .agents/skills/dev-flow/scripts/flow.mjs intake` / `inspect <URL...>` / `milestone`"
---

# dev-flow：实现 → 实证测试-形式验证 → 合入 状态机

> 薄运行时目标仓（存在 `.agents/skills/pf-run.mjs` 且无子脚本目录）统一改用 `node ".agents/skills/pf-run.mjs" flow ...`。

承接 `dev-explore` 侦察事实与 `dev-plan` 已批准设计单，驱动 8 阶段闭环中**隔离实现、分层实证、提审与最终合入清理**，并向 `dev-review` 与 `dev-govern` 输出确定性证据；除 `inspect`/`next`/`start` 外所有子命令支持从当前 worktree/分支/唯一活跃账本自动推断 `--task`。

## 核心规则

1. **先 `next` / `orient` / `inspect` / `intake` 再动手（纯函数拉取、双向逻辑名激活、默认并行优先）**：
   - `flow.mjs next [--probe-auth]` 是主 Agent 跨会话唯一入口：扫描未 `start` 就绪切片（`Wave 1 >= 2` 返 `parallelDispatch: true`），输出单一 `[NEXT STEP]` 与紧凑 `{ guardrails, dispatchAnchor }`；派发子代理只带极短锚点，有后台子代理运行且无本地工作时直接结束当前轮等待自动唤醒，不空转轮询。
   - `flow.mjs orient [--task <id>] --role <implementer|reviewer|critique|plan|explore> [--json]` 是子代理首步拉取入口（兼容别名 `impl`/`review`/`planner`/`critic`）：作为实时 Git + 账本 + `receipts` + 风险轴的**纯函数**，按当前态渐进披露纯逻辑名 `requiredSkills`（优先宿主原生加载，无原生则回退读 `.agents/skills/<name>/SKILL.md`）、`legalNextActions`、`staleReceipts`（`reset`/`amend`/切档即时重算永不锁死）与条件指引（仅命中 `faultInjectionRequired`/`visualCheckRequired` 才披露）；无 shell 只读 `explore` 走 `shellMode: optional-readonly`。
   - `flow.mjs inspect [URL...]` 识别五态身份并解析依赖拓扑；`flow.mjs intake --pr <M> | --issue <N>` 做五态分诊（已 `approved` 自研规划豁免，`--apply` 写回）；`flow.mjs status [--all]` 附 `bypassAudit` 暴露绕过 `flow` 的未批准 SPEC、未归档 Todo 或缺审查回执合入记录。
2. **沙箱双环、Worktree 隔离与规划/实施衔接**：
   - `commits > 0` 的 `Case >= 2` 一律隔离（主仓直改拦 `BLOCKED_MAIN_SLOT_VIOLATION`/`BLOCKED_DIRTY_MAIN`）；`Case 1` 可原地微调；无子代理宿主标 `hostCapability: serial-fallback` 分片串行；外部 PR 入 `.worktrees/review-pr-<M>` 先过 `--untrusted-scan`。
   - **可逆沙箱内环 vs 已定案外环**：不确定/可逆探索用 `start --sandbox [--write-scope a,b]` 建 `.worktrees/sandbox-<id>`（内环 `verify --inner` 标 `inner: true`，未晋升禁 `finalize`/`submit`），拍板后 `promote` 按真实 `git diff` 路由；已定案的 `Case 2/3/4` 可直走 `start` 外环隔离 worktree。`start --case 3|4` 前置 `plan-exit-gate`（规划 PR 加 `--allow-plan-bootstrap`）；每任务复用 1 实施槽 + 1 审查槽。
3. **谁改谁认领、离线零网络租约与全员改审分离**：
   - `start` 按「`--issue` -> `ledger` -> 设计文档」绑定工单；`local-only` / `local-ledger-only` / `--offline` 下 `claim`/`start` 严禁触发远端 `git fetch/push`，lease commit 采用可读首行 + 空行 + JSON 正文（兼容旧单行 JSON）。
   - **谁改代码谁跑完 `claim` -> `finalize` -> `verify` -> `submit --agent <id>`**（禁 `coordinator-*`/`reviewer-*` 代提，报 `BLOCKED_SUBMIT_OWNERSHIP_MISMATCH`；跨角色或漏跑门禁触发确定性非零回弹并给 1 行 `rootCause` + 1 行 `recoveryCmd` + 纯逻辑名 `requiredSkill`；接管须 `--takeover --reason`，弃领用 `release`）。
4. **文档同步锁与单源三轴 `evidence.json`（含外环纯文档快路径）**：
   - `finalize [--strict-sync] [--include-master-prd]` 核 `C1..Cn` 全勾 `[x]`、`docs/TDD.md` 与「改哪看哪」，默认轻量 `dev-govern` 并成对 `git mv` 归档（`1:N` 总控 PRD 全覆盖且全勾自动同分支归档）。
   - `verify --mode quick|smoke|full|gate [--inner]` 前置 `edit-gate --final` 绑定 `verifiedHead === HEAD`；外环硬拒 `inner: true` 与 `quick --target` 顶替全量；纯非高风险文档变更在外环通过 `edit-gate --final` 与静态文档门禁后走 `outer-low-risk-doc` 快路径（`inner: false`，碰高风险文档或代码即回退全量）；UI 变更缺真实产物报 `BLOCKED_UI_ARTIFACT_REQUIRED`。`submit`/`merge`/`finalize` 长正文或含反引号写临时 UTF-8 文件经 `--note-file` 传入后删。
5. **独立审查本人直合、`generic-git` 防越权与 7 步确认清理**：
   - 独立审查 PASS（`reviewPassedHead === HEAD`）且 CI 绿灯后，由**通过审查的独立审查者本人**执行 `flow.mjs merge --agent <reviewerId>`（禁实施者自合与主调度代合；弱化门禁或停损解锁退出码 `4` 须 `--human-approved --reason`）；`generic-git` 禁本地强合；`cleanup` 先列清单与 `--preview-hash` 请人确认，再带 `--confirm --preview-hash <hash>` 解绑共享依赖后删 worktree 与分支。

## 标准命令流

```sh
# 1. 状态重水合 / 拉取式实时定向 / 身份探测 / 分诊 / 工单与看板
node ".agents/skills/dev-flow/scripts/flow.mjs" next [--task <id>] [--probe-auth] [--handoff] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" orient [--task <id>] --role <implementer|reviewer|critique|plan|explore> [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" inspect [Issue/PR/Milestone URL...] [--probe-auth]
node ".agents/skills/dev-flow/scripts/flow.mjs" intake (--pr <M> | --issue <N>) [--decision <accept|reject|merge-duplicate|needs-info|defer>] [--rationale "<说明>" | --rationale-file <路径>] [--apply | --dry-run] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" issue <create|list|view|comment|close|migrate> [--issue <N>] [--title "<标题>"] [--case <1..5>] [--body "<内容>" | --body-file <路径>] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" close --issue <N> [--into <targetIssue>] --reason "<原因>" [--task <id>] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" milestone <create|list|assign|close> [--milestone <N|标题|URL>] [--issue <N>] [--task <id>] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" status [--task <id>] [--all] [--json]

# 2. 启动工作位（--sandbox / --worktree / --planning / --delivery plan-only / --adopt-dirty / --use-current-workspace / --with-orient）、晋升、同步与并行队列
node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <id> --slug <slug> [--case <1..5>] [--sandbox] [--worktree] [--write-scope a,b] [--agent <id>] [--base <branch>] [--planning] [--delivery <impl|plan-only>] [--with-orient] [--adopt-dirty] [--use-current-workspace] [--issue <N|URL>] [--slice <key>] [--create-issue --title "<标题>"] [--no-issue --reason "<原因>"] [--spec <path>] [--todo <path>] [--prd <path>] [--external-pr <M|URL>] [--allow-plan-bootstrap] [--offline]
node ".agents/skills/dev-flow/scripts/flow.mjs" promote --task <id> [--issue <N|URL>] [--todo <path>] [--no-issue --reason "<原因>"] [--conflicts-tdd] [--json]
node ".agents/skills/dev-flow/scripts/flow.mjs" sync [--task <id>] [--onto <branch>]
node ".agents/skills/dev-flow/scripts/flow.mjs" batch <plan|check-disjoint|merge-queue|resume-session> [--tasks <a,b>] [--enqueue <id>] [--handoff]
node ".agents/skills/dev-flow/scripts/flow.mjs" abort [--task <id>] [--confirm] [--allow-outbound <路径>]

# 3. 实施者探索 / 认领 / 释放 / 归档锁、执行期护栏与内环/外环分层实证
node ".agents/skills/dev-flow/scripts/flow.mjs" explore [--task <id>] [--mode <mode>] [--agent <id>] [--focus <dir>]
node ".agents/skills/dev-flow/scripts/flow.mjs" claim [--agent <id>] [--issue <N|URL>] [--slice <key>] [--with-orient] [--takeover --reason "<接管原因>"] [--offline]
node ".agents/skills/dev-flow/scripts/flow.mjs" release [--task <id>] [--reason "<释放原因>"]
node ".agents/skills/dev-flow/scripts/flow.mjs" finalize [--note <text> | --note-file <path>] [--strict-sync] [--include-master-prd]
node ".agents/skills/dev-flow/scripts/flow.mjs" verify --mode quick|smoke|full|gate [--target <file>] [--inner] [--e2e-evidence "<观察>"] [--visual-evidence "<视觉>"] [--artifact <path>]... [--visual-checked] [--visual-blocked-reason "<原因>"] [--surface-blocked-reason "<原因>"]
node ".agents/skills/dev-flow/scripts/flow.mjs" guard --stage <pre-write|pre-commit|pre-push|stop-check> [--file <path>] [--once-per-head] [--json]
node ".agents/skills/pf-run.mjs" guard --stage <pre-write|pre-commit|pre-push|stop-check> [--file <path>] [--json]

# 4. 实施者一键幂等交付（ship）或分步提审（submit）-> 移交 dev-review -> 返工 -> 审查者合入 -> 确认清理
node ".agents/skills/dev-flow/scripts/flow.mjs" ship --agent <id> [--mode full|gate] [--message "<提交说明>"] [--note <text> | --note-file <path>] [--e2e-evidence "<观察>"] [--surface-blocked-reason "<原因>"] [--draft] [--offline]
node ".agents/skills/dev-flow/scripts/flow.mjs" submit --agent <id> [--note <text> | --note-file <path>] [--host-mode <multi-agent|single-session>] [--human-approved] [--draft] [--new-pr] [--offline] [--reset-review-slot]
node ".agents/skills/dev-flow/scripts/flow.mjs" rework [--reopen --reason "<原因>"] [--rebut "<findingId>: <reason>"]
node ".agents/skills/dev-flow/scripts/flow.mjs" merge [--agent <reviewerId> | --reviewer-id <id>] [--method merge|squash|rebase] [--note <text> | --note-file <path>] [--human-approved] [--reason "<原因>"]
node ".agents/skills/dev-flow/scripts/flow.mjs" cleanup --confirm --preview-hash <hash> [--only-review-worktree|--keep-worktree] [--keep-local-branch] [--keep-remote-branch] [--allow-outbound <路径>]
```
