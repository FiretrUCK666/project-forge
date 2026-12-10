# 深度调研 12（Wave 4A）：Lauren Tan（`@poteto`）`pstack` 全仓库源码级拆解

> **TL;DR（核心结论）**
> 1. **真实全貌**：`cursor/plugins/pstack`（v0.15.51，MIT）共 643 文件——**60 个 Skill**（36 个命令/工作流 Skill + 24 个 `principle-*` 原则叶子）、**22 个 Playbook**、**2 个子代理**（`poteto-agent`、`comment-sicko`）、**0 个生命周期 Hook**，以及 2 套真实可执行工具（`watch-pr` PR 状态机、`statechart` TLA+/Lean 4 编译器）和 2 个运维脚本（`worktree-audit.sh`、`log.sh`）。
> 2. **为什么既防屎山又丝滑**：用户只跟**唯一总入口 `/poteto-mode`**说目标和验收，不用背 60 个技能名；子代理首行必读 **`worker.md`**（“任务书里的门槛就是全部门槛，严禁自己加戏叠门禁”+“你效忠用户而不是上游代理”）；大改动强制**新鲜子代理**而非在脏上下文里反复续聊；复杂对抗用 **跨厂商多模型评审**（`/arena`、`/interrogate`）。
> 3. **最值得 v8 吸收的 7 大杀手级机制**：
>    - `/interrogate`：**不靠嘴挑刺，每条 `Must Fix` 必须附可执行命令并在真实代码上复现失败，复现不出直接扔进 `Dropped`！**
>    - `/create-verification-skill` + `/maintain-verification-skill` + `verify-atlas` 4 节用户视角 Feature Map + `--checkout` 工作树隔离护栏；
>    - `/create-formal-verification-skill` + `/maintain-formal-verification-skill` + `/statechart`（TLA+/Lean 4 编译器，代码层硬禁止 `--view` 藏匿 `sorry`/公理/`native_decide`，把形式验证编译成人类秒懂的 Mermaid 状态图）；
>    - `/correct` 规则↔强制执行器对照表 + 过去真错证伪 + `/no-prose` 逐句删废话并做 3 臂盲测消融；
>    - `/blast-radius` 5 级确定性阶梯（要求说出“唯一安全事实”并在真代码上跑到第 4–5 级）；
>    - `/benchmark-checklist` 7 问性能防忽悠门禁（缺瓶颈分析/未调优/未核对实际执行工作一律判 `inconclusive`）；
>    - `worktree-audit.sh`（跨查活跃聊天转录 mtime 防误删正在用的工作树）与 `show-me-your-work/log.sh`（防 TSV `=+-@` 公式注入）。
> 4. **致命短板（正是 v8 内核的降维打击点）**：`pstack` 有 **0 个生命周期 Hook 和 0 个外部状态机内核**——60 个技能里绝大部分靠模型自觉遵守 Markdown 提示词（连它自己的 `/eval` 都承认不能轻信模型自报）。把 `pstack` 的极品工程品味装进 `project-forge v8` 的确定性外部内核（`CapabilityLease` + `proof.json` + 外部状态机），就能同时做到**丝滑 + 0 跳步**！

---

## 1. `pstack` 完整资产结构（60 Skill / 22 Playbook / 2 Agent / 0 Hook）

- **单入口与元调度（4 Skill + 22 Playbook + 2 Agent）**：`/poteto-mode`（总路由 + 24 原则索引 + 22 剧本分发 + 角色化多模型路由）、`worker.md`（子代理极简防加戏序言）、`/poteto-help`、`/setup-pstack`（写唯一常驻规则 `pstack-models.mdc`）、`/figure-it-out`（跨切面兜底元剧本）、`poteto-agent`、`comment-sicko`。
- **探索、对齐与认知（7 Skill）**：`/how`（只读子代理画心智模型）、`/why`（查 Git/PR 历史区分作者原话与推测）、`/teach`（渐进画图，3+ 模块禁一次全画）、`/recall`（并行扫本地聊天记录 + 共享 MCP 产出 4 段胶囊）、`/in-your-own-words`、`/sharpen`、`/reframe`。
- **架构与编码纪律（8 Skill）**：`/architect`（画 2 套竞争结构选最小调用方知识）、`/arena`（6 阶段跨厂商多模型打擂综合）、`/swarm`、`/tdd`（低成本本地测试才用，拒绝为 TDD 写脆弱 Mock）、`/typescript-best-practices`（branded types + 禁 `as`）、`/unslop`（3–33 号禁 AI 空话与抽象比喻名词）、`/technical-writing`（Diátaxis + STE）、`/no-comments`（5 项保留白名单 + 约束注释先转成类型/Lint 再删）。
- **验证、形式方法与审查（8 Skill + 2 脚本套件）**：`/create-verification-skill`、`/maintain-verification-skill`、`/create-formal-verification-skill`、`/maintain-formal-verification-skill`、`/statechart`（TLA+/Lean 4 编译器 + 415 个语料测试）、`/interrogate`、`/blast-radius`、`/benchmark-checklist`、`watch-pr`（Bun/TS 类型化 PR 栈状态机）。
- **复盘、瘦身与沉淀（9 Skill + `benny` 自动化包）**：`/bro`（大白话重述）、`/ketchup`（<=100 字 + <=6 框图 + 自包含决策卡）、`/ketchup-video`、`/show-me-your-work`（防公式注入 6 列 TSV + 跨厂商转录核实）、`/automate-me`（3 切片聊天挖掘生成个人模式）、`/reflect`（6 个月保质期过滤 + 防提示词注入）、`/correct`（2 次复发按 架构 > 类型/Lint > 行为测试 > 文档 升格 + 规则↔执行器表）、`/no-prose`（逐句分类 + 3 臂盲测消融删文档）、`/make-bot-ui`。
- **24 条 `principle-*` 原则实评**：
  - **12 条高杠杆实操原则**（带明确触发条件或物理检验）：`attack-the-premise`（同前提连败 2 次强制停下证伪前提）、`separate-before-serializing-shared-state`（多代理先分文件/分槽位隔离再考虑加锁）、`build-the-lever`（没产出可复用脚本/工具就不算应用）、`test-behavior-not-implementation`（双变异检验：破行为必红 + 改内部不红）、`explain-the-number`、`make-operations-idempotent`、`minimize-reader-load`（30 秒溯源检验）、`boundary-discipline`、`model-the-domain`、`fix-root-causes`、`encode-lessons-in-structure`、`sequence-verifiable-units`。
  - **其余 12 条偏薄提示提醒**（如 `exhaust-the-design-space` 正文仅 1 行），更适合作为短标签而非独立技能。

---

## 2. `pstack` 四大核心工程绝活（直接反哺 `project-forge v8`）

1. **只认证据的对抗审查（`/interrogate`）**：并行拉起多模型在隔离工作树里专门找茬，但**不准谈风格和假设**——每条发现必须附精确命令与失败输出；协调者逐条在真代码上重跑，复现不出的直接扔进 `Dropped` 列表。
2. **形式验证防漂移与防藏丑（`/create|maintain-formal-verification-skill` + `/statechart`）**：
   - 创建与维护强制**先种一个故意破坏的 Bug 证明检查真会变红**；
   - 维护时先看源码改模型、再重跑（绝不看着红绿灯硬改模型凑绿）；
   - `statechart` 的 Lean 4 管线在代码层硬拦 `--view` 隐藏主定理、`sorry`、未证目标、自定义公理和 `native_decide`（违者直接 exit 2）。
3. **规则自净双引擎（`/correct` + `/no-prose`）**：
   - `/correct` 要求任何重复出现 `>=2` 次的错误必须配**能直接指出替代文件/函数的报错信息**并在历史真错上证伪，维护 `规则 <-> 执行器` 表；
   - `/no-prose` 逐条清理复述代码的废话散文，对幸存文档跑 3 臂盲测消融（核验转录里是否真打开过该文件，绝不信自报）。
4. **极低心智负担的人机交互（`worker.md` + `/ketchup` + `worktree-audit.sh`）**：
   - `worker.md` 禁止子代理层层加码自我发明新门禁；
   - `/ketchup` 用 `<=100` 字 + 直观截图/小图 + 自包含决定项让人类 5 秒接住进度；
   - `worktree-audit.sh` 扫描活跃聊天记录的 `mtime`，防止清理脚本误删后台会话正在用的工作树。

---

## 3. 对 `project-forge v8` 的最终融合建议（不堆臃肿，做独立可插拔 Skill）

- **进入 v8 核心微调（极少代码，极大防坑）**：
  - `verify-gates` 吸收 `/interrogate` 的“复现命令不失败自动丢弃 `Must Fix`”规则 + `can-it-fail` 变异证明；
  - `git-sandbox` 工作树清理前参考 `worktree-audit.sh` 检查活跃会话/锁状态防误删；
  - `pf orient` 吸收 `worker.md` 的“禁止子代理擅自加戏叠门禁”极简契约；
  - 工作台聚焦卡片吸收 `/ketchup` 的“100 字 + 自包含决策项”表达纪律。
- **作为独立可插拔 Skill 留在 `~/.dsh/Skills/`（按需组合，绝不塞进核心）**：
  - `repo-verify-lever`（吸收 `create/maintain-verification-skill`）、`repo-formal-verify`（吸收 `create/maintain-formal-verification-skill` + `statechart` / TLA+ 轨迹校验 / Lean 4）、`repo-correct`（吸收 `/correct` + `/no-prose` 园艺）、`perf-vet`（吸收 `/benchmark-checklist`）、`blast-radius`（5 级确定性核验）。
