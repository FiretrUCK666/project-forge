# 第一轮红蓝对抗战报（Round 1 Adversarial Review）

> **TL;DR（核心结论）**
> 1. **总裁定：初稿（`design/01..05` v1）不予通过，禁止直接升格 PRD。**三路红队合计打穿 **12+ 项 `CRITICAL` 级架构硬伤**，救了我们一命——若按 v1 动工，会造出一个 **5 万～7 万行、日常改 3 行 CSS 都被卡死、Windows 企业大仓锁死、同 UID 密钥形同虚设**的 v7-2.0 怪兽。
> 2. **红队 C（极简降熵）揪出算术穿帮与学术堆砌**：v1 嘴上写 2.5万～3.2万行，实际塞进了手写 WebAuthn CBOR/COSE、完整 Harel 正交状态图、Macaroon 链、双存储引擎、200 影子世界 BFS、4 合 1 拖拽工作台和 3 万行 v7 遗产，真实体量 5万～7万行。
> 3. **红队 B（老旧企业大仓 + AI Builder 体验）揪出 6 个致命实用坑**：改 3 行 CSS 被强逼建工作树+故障注入；全仓 `headSha` 改 1 字节文档废掉 30 分钟测试；Windows VDI 没 `/dev/tty` 且无生物识别导致审批死锁；随机端口炸掉 Passkey/收藏标签；非技术用户被 YAML 墙、Playwright 25 工具拦截、单调性反锁人类自己与 4 面板信息过载劝退；5 万文件 Windows C++/Maven 建工作树复制 8GB 崩盘；把状态塞 `.git/pf-v8/` 撞死 Codex 只读沙盒。
> 4. **红队 A（安全作弊攻防）揪出 6 个致命安全穿帮**：Mode 1 零常驻 CLI 与内存密钥/MCP 代理根本矛盾；同 UID 下 `journal.jsonl`/`overlay.json`/WebAuthn 公钥可被直接改写（安全剧场）；`pf graph propose` 可插非 `pf.*` 空壳节点绕过全部企业门禁；裸机跑外部 PR 测试即刻主机 RCE；`.git/info/exclude` 与共享可写依赖池穿透 `dirty===false`；`remote.origin.pushurl` 污染主仓 `.git/config`。
> 5. **合龙大捷（越减越强）**：三路红队的根治方案高度收敛——砍掉学术冗余后，v8 从“7 公理 6 万行”坍缩为 **「4 公理 · ~4,300 行内核 · ~12,600 行核心全包」**，同时做到**更安全、更丝滑、真零侵入、非技术用户一秒上手**。

---

## 一、三路红队核心致命清单汇总

### 1. 红队 A：安全、权限与防作弊攻防（6 CRITICAL + 7 HIGH + 3 MEDIUM）

| 编号 | 级别 | 核心漏洞与反证 | 根因架构级解法（不打补丁） |
| --- | :---: | --- | --- |
| **RT-01** | `CRITICAL` | **Mode 1 零常驻 CLI 击穿一切内存/密钥承诺**：进程退出后签名私钥必须落盘，同 UID Shell 可直读私钥、重算无密钥哈希链 `journal.jsonl`、篡改 `overlay.json`；每次拉起有状态 MCP（Playwright/DB）也丧失会话 | 统一为**单实例按需本地进程（IPC/stdio MCP + 固定本机端口）**；诚实区分 Model A / Model B-Sandboxed / Model B-Unsandboxed 边界，停止对无沙盒同 UID 宣称本地文件防篡改 |
| **RT-02** | `CRITICAL` | **WebAuthn 协议与信任根四重坑**：`127.0.0.1` 违反 W3C 禁 IP 作 RP ID 规范；Windows/macOS `localhost` 先解析 `::1`；随机端口炸 Passkey；同 UID 可换掉本地公钥实现零生物识别自批；手写 CBOR/COSE 极易出错 | 固定本机端口双栈监听 `127.0.0.1`+`::1`（禁 Cookie，严验 `Host`/`Origin`）；采用 **WebAuthn L2 `response.getPublicKey()`（零 CBOR）** 或系统原生 **`ssh-keygen -Y verify`（~80 行支持 FIDO2 硬件密钥）**；Model B 终极信任根必须锚定在远端托管平台公钥/Rulesets |
| **RT-03** | `CRITICAL` | **`pf graph propose` 支配树被空壳节点秒破**：动态插入 `exec://node -e "process.exit(0)"` 宣称产出非 `pf.*` 事实（如 `team.security_audit.passed`）即可绕过全部企业门禁；把写脚本标成 `effectClass: read` 可绕过全部写门禁 | 支配树绑定**已登记受信任 `capabilityId + verifierDigest`**（所有被不变量引用的事实命名空间均受保护）；AI 动态改图仅限 **3 个类型化操作**（`insert_before`/`escalate_risk`/`split_run`）且只能选用已登记能力，**严禁内联造命令**；任意 `exec://` 不可自封 `read` |
| **RT-04** | `CRITICAL` | **外部 PR 裸机 RCE + 仓内验证脚本自弱化**：混淆外部 PR 绕过静态扫后直接在主机跑 `empirical_verify` 导致主机沦陷；AI 改写仓库里的 `package.json` 或 `validate-openapi.mjs` 为 `exit 0` 即可自封绿灯 | 外部不可信 PR 严禁在无 OS 沙盒主机直接跑测试（缺 OS 沙盒时标 `unavailable` 并委托远端 CI）；所有验证器脚本、能力定义与自动投影一律锁定读取 **`baseRefOid`**， diff 改到验证器本身即触发人工确认 |
| **RT-05** | `CRITICAL` | **`dirty === false` 幻觉与共享依赖池投毒**：AI 往 `.git/info/exclude` 塞隐藏劫持配置（`conftest.py`/`.env`），或篡改共享可写 `node_modules` 里的测试框架，`git status` 仍为空绿灯 | `integrate` 合入前实证/审查必须在**全新干净分离导出**中执行 + 依赖池强制**只读不可变（或 CoW reflink）** + 严格环境白名单（剥离 `NODE_OPTIONS`/`PYTHONPATH`/`LD_PRELOAD`）+ `Fact` 补全 `treeDigest` |
| **RT-06** | `CRITICAL` | **状态放 `.git/pf-v8/` 撞死 Codex OS 沙盒**：Codex `workspace-write` 把 `.git/` 设操作系统只读，既写不了日志又背离零侵入目标仓承诺 | 全部状态无条件迁至仓库外的 **`~/.project-forge/workspaces/<workspaceUuid>/`**；沙盒内代理只碰工作区文件，通过宿主侧 stdio/IPC 请内核代做 Git 与日志写 |
| **RT-07~16** | `HIGH/MED` | OpenCode JWT 私钥落盘泄露；Claude 审查者 `--disallowedTools Edit,Write` 仍漏开 `Bash`/`PowerShell`；审查者提前裸读 `git diff` 绕过因果序；Hatch 2 `envUnavailableCodes` 掩盖真实测试崩溃；Hatch 4 批准框展示 AI 自吹爆炸半径且挑战缺 `baseRefOid`/`policyDigest`；Hatch 3 拆分可切走失败单测；`stepKey` 漏绑 `policyDigest`/`verifierDigest`；`git config pushurl` 污染主仓配置；`/dev/tty` 可被 PTY 伪造且 Windows 不存在 | OpenCode 插件私钥仅驻插件 RAM；审查者默认拒绝仅给 `--allowedTools Read,Grep,Glob` 且**必须等内核跑完 1–3 步再拉起审查进程**；移除测试退出码映射 `unavailable`（仅允许纯只读 `envProbe` + `baseRefOid` 差分基线）；审批框只展示机器真相并隔离 AI 申明、挑战绑定全元组；拆分继承父峰风险且丢弃失败文件须人批；`stepKey` 绑完整纪元；用环境变量 `GIT_CONFIG_COUNT` 禁推绝不改 `.git/config`；移除 `/dev/tty` 出 Tier 2 |

---

### 2. 红队 B：老旧企业大仓与非技术 AI Builder 体验压测（6 CRITICAL + 5 HIGH + 1 MEDIUM）

| 编号 | 级别 | 现实崩盘场景 | 根因架构级解法 |
| --- | :---: | --- | --- |
| **C1** | `CRITICAL` | **“改 3 行 CSS”被过度仪式逼疯**：强建 Worktree 导致本地 `localhost:3000` 看不到改动；强要求无未提交、拉第二个工作树、起审查子进程、对 3 行样式跑故障注入 | 引入一等双车道：**`draft` 本地草稿快车道**（原地受护、0 工作树、0 审查子进程、0 弹窗）vs **`integrate` 合入保护道**（进受保护分支/高危/并行才开全套硬门禁）；`fault_inject` 仅在 `riskTier==='high' && hasAutomatedTests` 时激活 |
| **C2** | `CRITICAL` | **企业 Windows VDI + 断网内网 GitLab 审批死锁**：无指纹、禁 YubiKey、Windows 无 `/dev/tty`、内网 MR 未建先被 `pushurl` 堵死 | **能力探测三阶认证梯队**：(1) 有硬件则选 Passkey/FIDO2 SSH；(2) 无硬件通用跨平台带外命令 `pf approve <短码>`（Windows `CONIN$` / POSIX `/dev/tty`）或口令解锁工作台；(3) 远端 PR/MR 审批（走 `gh`/`glab` 继承企业代理与 CA） |
| **C3** | `CRITICAL` | **随机临时端口炸死收藏标签与 Passkey 体验**：每次审批换端口，旧标签报 `ERR_CONNECTION_REFUSED`，密码管理器反复不认新源 | 固定用户级端口（如 `localhost:4810` 按 `/ws/<id>` 复用多工作区），Passkey 设为显式引导开启的可选升级项 |
| **C4** | `CRITICAL` | **全仓 `headSha` 制造 30 分钟重跑地狱**：改 1 字节 `README` 废掉 30 分钟 Java/C++ 测试；本地 `.env.local` 导致 `dirty===true` 全盘阻断 | 升级为**路径作用域内容摘要（`scopeDigest`）**——测试 Fact 只绑自身声明源码锥面；干净树仅校验受跟踪变更，宽容未跟踪个人文件 |
| **C5** | `CRITICAL` | **非技术 AI Builder 三重绝望壁垒**：写新 Skill 被 10 行 YAML 拦住；Playwright 25 个工具全被拦截；**主人自己在工作台删节点被 AI 单调性规则反锁**；满屏 Hoare/Harel/Dominator/Macaroon 学术黑话 | 纯 Markdown `SKILL.md` 零 YAML 即插即用；内置常见 MCP 预设 + 未知工具一键「允许并记住」；**单调性只锁 AI `pf propose`，永不锁人类编辑工作流**；对外界面零学术黑话 |
| **C6** | `CRITICAL` | **5 万文件 Windows C++/Maven 大仓建 Worktree 翻车**：建工作树复制 8GB、Defender 卡死、绝对路径破坏构建缓存；无测试老模块跑 `fault_inject` 死循环 | 3 档自适应沙盒（`in-place-guarded` 大仓默认 / `sparse-worktree` / `full-worktree`）；只读审查直接读 `git diff`/`git show` 不建第二工作树；无测试模块自动标 `legacy-untested` 跳过 `fault_inject` |
| **H1~H5 & M1** | `HIGH/MED` | 4 面板同时轰炸引发 ADHD 过载；盲跑自动嗅探到的破坏性 `Makefile`/Linux-only CI 脚本；`<repoFingerprint>` 未定义、重克隆丢配置、队友 B 无规则；不支持 0 文件空目录与多微服务仓；Cursor 等 IDE 无无头 CLI 审查进程；手写拖拽画布变成 1 万行屎山 | 默认**单卡聚焦视图（Focus View：当前步 + 红绿灯 + 1 按钮）**，进阶面板折叠；工作流用**清晰表单与开关列表**编辑，SVG 保持只读预览；`pf attach` 给 10 秒勾选清单绝不盲跑未知脚本；以 **`Workspace`（1..N 根目录，支持 0 文件与多仓）** 为作用域，团队策略支持外部策略 Git 仓或 `baseRefOid` 锁定 `.project-forge.json`；审查提供者可插拔（原生子代理 / 可选无头 CLI / 人类 Diff 审查） |

---

### 3. 红队 C：极简降熵与 Deletion Test 审计（防造出 v7-2.0 怪兽）

| 审计项 | v1 吹嘘目标 | 真实估算 | Deletion Test 狠刀裁决 |
| --- | --- | --- | --- |
| **核心内核 `src/kernel/`** | `<= 6,000 行`（7 公理） | **10,500–16,600 行**（手写 CBOR/Harel/Macaroon/双存储/200 影子世界 BFS） | **7 公理砍成 4 公理（~4,300 行）**：<br>• 砍 Harel 正交区与 `H*` → **递归步骤图**（DAG + 祖先 `rejectTo` + `subGraph` + `stepKey` 幂等缓存）<br>• 砍 Macaroon 链 → **内核不透明随机令牌表**（更简单且支持 O(1) 即时吊销）<br>• 砍 `Axiom 7 Solver` → **50 行缺失事实反向查找**（回放降级为可选离线命令）<br>• 砍双存储引擎 → **只选一套：`node:sqlite` WAL（Node 22.13+ 零依赖，彻底消灭 Windows `renameSync` 和 `O_EXCL` 死锁！）** |
| **内置能力 `src/capabilities/`** | 全盘搬入 v7 2.5万～3万行 | **24,000–30,000 行**（光这一层就吃光全包预算！） | **只留 ~6,000 行不可替代核心**（Git/Worktree、验证/故障注入/凭据扫描、GitHub+通用 Git）；其余 4 平台方言、10 镜头架构图、正则静态审计全部拆成**外置可插拔能力包**，第一时间用自己吃自己的开放总线！ |
| **工作台 `src/workbench/`** | 4 大应用塞单文件 HTML | **8,000–14,000 行**（仅拖拽画布就 4,000 行） | 效仿 `nano-ontology` `console.html`（621L）：核心工作台严格控制在 **`~1,200 行`**（500L HTTP+SSE + 700L 聚焦视图/审批箱/表单流编辑）；10 镜头图进外置包 |
| **全包真实体量** | 宣称 `2.5万～3.2万行` | **实为 `4.9万～7.1万行`**（算术翻倍穿帮） | **真实诚实核心全包：`~12,600 行`**（4.3K 内核 + 6K 核心能力 + 1.2K 轻工作台 + 1.1K 宿主适配与默认包） |

---

## 二、第二版架构（`design/` v2）重构总纲（10 条根治决议）

本轮对抗产出的 10 条铁板决议将完整重写 `design/01`–`05`，不留任何历史妥协：

1. **4 公理极简内核（~4,300 行）**：`Fact`（路径作用域摘要 + 四态格）+ `StepGraph`（递归步骤图 + 幂等缓存 + 无锁中断）+ `Policy & Authority`（不变量支配树 + 3 个类型化安全改图操作 + 不透明令牌表 + 探测认证梯队）+ `Store & Sandbox`（唯一 `node:sqlite` WAL 单进程经纪人 + 3 档自适应沙盒）。
2. **双车道工作模式**：日常用 **`draft` 本地快车道**（原地受护、零工作树、零弹窗），合入主干/高危/并行切 **`integrate` 保护道**（干净分离验证 + 只读不可变依赖池）。
3. **绝对仓外状态 + 多根 `Workspace`**：状态统一放 `~/.project-forge/workspaces/<workspaceUuid>/`，彻底避开 Codex `.git/` 只读冲突，原生支持 0 文件空目录、单仓与多微服务仓。
4. **诚实安全边界三模型**：严格区分 Model A（跑偏 LLM）、Model B-Sandboxed（OS 沙盒内对抗）、Model B-Unsandboxed（只靠远端 Rulesets/CI/远端硬件签名兜底），绝不搞本地同 UID 安全剧场。
5. **信任锚定 `baseRefOid` + 外部 PR 零裸机 RCE**：所有验证器与能力定义锚定受保护基线；不可信外部 PR 缺 OS 沙盒绝不在主机直跑测试。
6. **默认拒绝的审查隔离**：内核先跑完确定性验证（1–3 步）再拉起审查者；审查者仅获只读白名单（如 `--allowedTools Read,Grep,Glob`）；审查提供者可插拔。
7. **防钻空子的 5 类逃生舱**：`unavailable` 仅限纯只读 `envProbe` + `baseRefOid` 差分基线；`split_run` 继承父峰风险且切走失败文件须人批；审批框机器真相为主 + 隔离 AI 申明 + 全元组绑定。
8. **AI Builder 零门槛体验**：纯 Markdown `SKILL.md` 零 YAML 即插即用；MCP 预设 + 一键「允许并记住」；单调性只锁 AI 不锁人类；`pf attach` 10 秒勾选不盲跑。
9. **极简 ADHD 友好工作台（~1,200 行）**：固定 `localhost:4810` 双栈服务；默认 1 张聚焦卡片（零学术黑话）；表单开关编辑工作流；WebAuthn L2（`getPublicKey()` 零 CBOR）或 `ssh-keygen -Y` 作为可选硬件升级。
10. **核心与扩展包彻底分层（~12,600 行核心）**：多平台方言扩展、10 镜头架构图、重型静态分析全部做成外置能力包，真刀真枪验证开放能力总线。
