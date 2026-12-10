# 架构蓝图 02（v3.0 定稿）：双车道递归引擎、前缀缓存安全门控、逃生舱与纵深防御

> **TL;DR（核心结论）**
> 1. **双车道严格硬隔离**：日常试错/小修走 **`draft` 快车道**（`in-place-draft`、0 工作树、0 审批弹窗，保留 `<50ms` 禁推受保护分支 + 零字节防泄密底线）；正式合入走 **`integrate` 保护道**（显式 `pf promote` 切新纪元，`lane`/`isolationMode` 编进 `Fact.epoch` 与 `stepKey` 永不串味），验证分 **`hermetic-worktree`** 与 **`in-place-audited`**（0 复制 + 未跟踪个人白名单强扫）双模。
> 2. **前缀缓存安全的 `CapabilityLease` 投射（严禁 `tools/list_changed`）**：5 个 MCP 工具 Schema 全程字节冻结（保 90–99% 前缀缓存命中），`CapabilityLease` 在调用期（`pf_run` + 宿主 `PreToolUse`/`tool.execute.before` exit `2`）硬执行；AI 调 `Read` / MCP / `pf_run` 时自动无感签发观测 `Fact`，实现任意领域「先看 A 再看 B、先做 A 再做 B、必须用工具 T」。
> 3. **两段物理审查 + R2+ `range-diff` + 复现即正义**：阶段 A（内核零 LLM 跑结构化扫雷 + 验证 + `proof.json` + 高危基线故障注入）全绿后，才拉起默认拒绝只读白名单（`Read,Grep,Glob`）的阶段 B 审查者——**Phase B1（锁 Diff 审行为与 `proof.json`）→ Phase B2（解锁 Diff 审结构与安全）**；R2+ 自动走 **`git range-diff` 增量范围锁**防 50 轮挑刺，`[minor]` 禁拒审，吸收 `pstack /interrogate`“能复现才算 `Must Fix`”。
> 4. **五类防钻空逃生舱 + Stripe/DeepAgents 刹车**：50 行依赖找路 `pf_plan`、基线差分 `unavailable`、继承父峰风险的 `split_run`、全元组绑定机器真相豁免、以及 `2–4KB` 含 `deadEnds[]` 的极速换会话接力包；叠加 Stripe 2 轮 CI 上限、DeepAgents 单文件编辑死循环探测、停滞熔断 1 次 `--hypothesis` 重置与无锁 `awaiting_human`。
> 5. **非对称治理 + 跨平台三阶认证**：安全红线/防篡改（含拦截 `--no-verify`/`HUSKY=0`/`LEFTHOOK=0`）**fail-closed**，建议性提示 **fail-open**；不锁死人类自己的终端；认证梯队自动探测 WebAuthn L2（零 CBOR）/ `ssh-keygen -Y` / 跨平台 `pf approve <短码>`（`CONIN$`/`/dev/tty`）/ 远端 PR 审批。

---

## 1. 双车道与自适应验证矩阵

| 维度 | `draft` 本地快车道（原型 / 小修 / 自由探索） | `integrate` 合入保护道（进受保护主干 / 高危 / 多代理并行） |
| --- | --- | --- |
| **沙盒与验证隔离** | `in-place-draft`（原地受护 + 轻量快照，本地 `localhost:3000` 实时可见；误改脏主干支持 **`--adopt-dirty` SHA-256 原子急救**） | 诚实写入 `Fact.epoch.isolationMode`：<br>• **`hermetic-worktree`**（中小仓/稀疏并行）：`git worktree add --detach` + 严格环境白名单 + 锁文件/只读依赖摘要核验 + **Monorepo/Python `.pth` 防回指主仓检查** + Windows Junction 先解绑再删；<br>• **`in-place-audited`**（5 万文件 Windows C++/Maven 大仓）：0 复制 + **Untracked-Hygiene Gate**（仅放行人类批准的个人白名单） |
| **失效范围 (`scopeMode`)** | 允许 `narrow-glob` 极速重跑 | 默认 fail-closed **`exclude-non-code`**（全仓扣 `**/*.md`/`docs/**`/`LICENSE*`）；仅当有真实依赖图时允许 `transitive-cone` |
| **故障注入与证明** | 关闭（零额外仪式） | 仅当 `riskTier === 'high' && hasAutomatedTests(baseRefOid)` 时激活（删测试触发 `tests_deleted` 人审）；可插拔证明 Skill 校验 `soundness` + `canItFailWitness`（代码或规约变异） |
| **推送与切换** | `<50ms` 不可绕过底线：禁推主干及 Layer 1 保护分支 + 零字节 `.env*` 与 5 前缀防泄密 | 显式 **`pf promote`** 开启新 `integrate` 纪元（全量失效 `draft` 缓存）；环保 `GIT_CONFIG_COUNT` 禁误推（0 碰 `.git/config`） |

---

## 2. 分形递归执行、蓝图交错与 B1/B2 物理审查隔离

吸收 **Stripe Minions 蓝图**（确定性零 LLM 节点与有界 LLM 节点交错执行）与 **Anthropic/pstack 独立评估**：

```text
外层保护道步骤图（例：integrate-change，零 LLM 节点与有界 LLM 节点交替）
  [orient(code)] ──► [implement(subgraph)] ──► [verify_and_review(subgraph)] ──► [land(code/oneway)]
                            │                                │
                            ▼ 内层子图（同一引擎）             ▼ 两段物理隔离（绝不同时存活）
                ┌─────────────────────────┐       ┌────────────────────────────────────────┐
                │ 1. pre_flight (code)    │       │ 【阶段 A：内核独自执行，零 LLM 参与】    │
                │    并发雷达 + 基线核对   │       │  1. untrusted_scan (纯结构化，零正则)   │
                │ 2. edit (llm-bounded)   │       │  2. verify -> 产出 30 行 proof.json    │
                │    LoopDetection 计数    │       │  3. fault_inject (高危且基线有测试时)   │
                │ 3. local_checks (code)  │       ├────────────────────────────────────────┤
                └─────────────────────────┘       │ 【阶段 B：A 全绿后才拉起只读审查者】    │
                                                  │  4a. review_behavior (B1: 锁 Diff)    │
                                                  │      审需求 + 可选 FeatureMap + proof │
                                                  │  4b. review_structure (B2: 解锁 Diff) │
                                                  │      R2+ 锁 git range-diff；复现才算  │
                                                  │  5.  merkle_rollup (齐备 1..4b 凭证)  │
                                                  └────────────────────────────────────────┘
```

### 五项物理硬防线
1. **前缀缓存安全的 `CapabilityLease` 投射 + 主调度物理禁写**：5 个 MCP 工具 Schema 永久冻结；`integrate` 模式下主调度（`role: 'coordinator'`）`writableGlobs = []` 物理禁写代码（强迫派实施子代理，无钩子宿主则在 `land` 校验存在独立 `implementer` + `reviewer` 会话）；调用期由 `pf_run` + 宿主钩子（OpenCode `tool.execute.before` / Claude `PreToolUse` exit `2`）拦截未授权工具或绕过标志（`--no-verify`/`-n`/`HUSKY=0`/`LEFTHOOK=0`）；Codex 走宿主侧 5 工具 MCP 桥 + 分阶段切换 OS 沙盒。
2. **分层可观测回执（绝不死锁 IDE 直连 MCP）**：
   - `universal` 档（`kernel-exec` + `pf` 受控验证子后端）：**四大宿主全部硬门控**；
   - `host-observed` 档（`Read` + 宿主直连的 `figma`/`github` 等外部 MCP，在 `src/adapters/` 做规范名映射如 `mcp__figma__get_frame -> observed:mcp:figma/get_frame`）：**仅当活跃 Tier-1 `PostToolUse`/`tool.execute.after` 钩子在线时硬门控**；在缺乏后置钩子的 Codex/Cursor/Tier-C 上自动优雅降级为 `advisory`，永不死锁 `Edit`/`Write`。
3. **纯结构化 `untrusted_scan`（零正则防投毒）**：仅跑 BiDi 控制符 + 受保护路径交集（CI/锁文件/校验器/策略 + **`AGENTS.md`/`CLAUDE.md`/`.agents/**`/`.cursor/**`**）+ `JSON.parse` 查 `package.json` 钩子；并在 `pf_orient` 与阶段 B 对仓内 `AGENTS.md`/PR 文本施放**不可信建议数据围栏**（免疫 Directus `🤖🤖🤖` 蜜罐）。
4. **外部不可信 PR 零裸机 RCE + 提交尾标中立**：无已验证外部 OS 沙盒（`bwrap`/容器）拒绝本机跑外部 PR 测试（标 `unavailable` 交远端 CI）；默认严禁自动加 `Signed-off-by`/`Co-Authored-By`；`postWorkpad` 只写 PR 评论绝不改 PR 正文。
5. **收敛与反噪音门禁**：R2+ 审查强制 `git range-diff` 增量范围锁（±3 行）；`[minor]`/`[nit]` 禁止拒审；无结构化阻塞项禁打回；可执行代码上的 `Must Fix` 吸收 `pstack /interrogate` 要求附复现命令（复现不出自动归入 `Dropped`）。

---

## 3. 安全动态改图（`pf_propose` 4 动作）与五重刹车

- **`pf_propose` 统一 4 动作**：`insert_before(targetNodeId, registeredCapId)`（禁内联造命令）、`escalate_risk(tier)`、`split_run(paths, reason)`（继承父峰风险，切走失败文件/测试须人批）、`waiver(invariantId, reason)`。
- **五重防死循环刹车**：
  1. 反幻觉退出码交叉校验（自报成功但 `exitCode !== 0` 硬拒）；
  2. `LoopDetection`（单文件连续修改超阈值在 `pf_orient` 注入退后审视提醒）+ `PreCompletionChecklist`（`Stop` 钩子核对完结前沿）；
  3. 固定 `<=6` 条噪声剥离同因短路（连撞 2 次熔断，允许 **1 次显式 `--hypothesis "<新假设>"`** 重置，再撞升 `awaiting_human`）；
  4. 三层有界上限（CI 修复环默认 **2 轮**、微循环 `<=10`、严格祖先返工默认 3 轮）；
  5. 无锁 `awaiting_human` 中断（写 SQLite `interrupts` 表，释放进程与槽位，零轮询刷屏）。

---

## 4. 五类防钻空逃生舱 + 跨平台探测认证梯队

| 逃生舱 | 机制与防钻空铁律 |
| --- | --- |
| **Hatch 1：50 行依赖找路（`pf_plan`）** | 沿已登记 `{ emits -> requires }` 反向输出最短合规链，纯只读零副作用 |
| **Hatch 2：基线差分降级（`unavailable`）** | 仅纯只读 `envProbe` 在未改 `baseRefOid` 也离线时才判 `unavailable`（彻底禁止从测试退出码猜） |
| **Hatch 3：单调升级与受控拆分** | `insert_before` / `escalate_risk` / `split_run`（继承父峰风险；丢弃失败文件须人批） |
| **Hatch 4：机器真相豁免租约** | 默认 `waivable: false`；审批框主屏只展机器真相并隔离 AI 申明；每 `(runId, invariantId, scopeDigest)` 限 1 活跃申请；挑战绑定完整元组 `{ repoId, runId, action, invariantId, targetBranch, baseRefOid, policyRefOid, headShas, treeDigests, policyDigest, nonce, expiresAt }` |
| **Hatch 5：抗遗忘换会话接力包** | SQLite 直出 `2–4KB` `pf_orient`（含机械记录的 `filesRead`/`filesModified`/`deadEnds[]`），靠 `stepKey` 跳过已完成步骤 |

- **跨平台三阶认证梯队**：(1) 可选硬件（固定每用户双栈 `localhost:<perUserPort>` 下 WebAuthn L2 `getPublicKey()` 零 CBOR，或 `ssh-keygen -Y verify` ~80L）；(2) 通用 Model A 基线（独立终端 `pf approve <短码>` 读 `CONIN$`/`/dev/tty`，覆盖审批/豁免/工作台削弱门禁）；(3) Model B 终极底线（远端 Rulesets + CI + 维护者 PR 审批）。安全类钩子 **fail-closed**，建议类钩子 **fail-open**。
