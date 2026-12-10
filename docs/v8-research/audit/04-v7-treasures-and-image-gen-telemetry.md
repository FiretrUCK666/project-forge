# 本仓全景体检 04（Wave 4C）：`v7` 与 `image-gen` 实战寻宝（防一刀切误删清单）

> **TL;DR（核心结论）**
> 1. **`image-gen` 真实运行数据（112 个任务目录、568 条信号、50+ 合并分支）硬证明**：v7 真正值钱的不是冗长散文，而是 **12 项经实战抓出大量真 Bug 且让流转极丝滑的确定性微机制**——前面两轮瘦身差点把其中几颗明珠一刀误删，必须精准抢救回 v8。
> 2. **实战抓 Bug 铁证**：`doc-plan critique` 多次在写代码前抓出循环导入与并发冲突；独立审查 + 故障注入在 `image-gen` 里抓出 GPU/CPU 双驻留、数学边界错与 `np.array_equal` 提前返回绕过卷积等真实 P1 Bug。
> 3. **实战暴露的 5 个真摩擦（v8 趁机根治）**：原始文本正则 `fit(` 误杀英文句子 `'perspective fit ('`（`b27f69e`）；净断言数 `-8/+7` 逼出假凑数提交（`af1cdfc`）；审查者填 0 条 `mustFix` 仅写散文打回；`owner: coordinator` 致 SPEC/Todo 状态漂移；`local-only` 合并后本地 Issue `#34`/`#37` 未自动关闭。
> 4. **精准抢救进 v8 的 8 颗核心明珠（绝不增加内核臃肿）**：`deadEnds[]` 防重踩死胡同、R2+ `range-diff` 增量审查范围锁、停滞熔断的 1 次 `--hypothesis` 换思路机会、`[minor]` 禁无理拒审、`--adopt-dirty` 脏主干 SHA-256 原子急救、`concurrency-radar` + `serial-by-overlap` 波次防撞、`signals` 聚合缓冲（`>=2` 次复发才升格门禁防规则膨胀）、以及 Python `.pth`/Monorepo 软链回指主仓防投毒检查。

---

## 1. `image-gen` 真实实战复盘（什么真好用 vs 什么真卡人）

### 1.1 实战证明极高价值的机制
- **规划前独立 Critique**：在写第一行代码前多次拦下 `SCC=2` 循环导入、并行切片争抢 `_stdio.py`、`pipe ops --compact` 字节超限；第 4 轮停损触发后收敛通过；
- **独立审查 + 双阶段故障注入**：实抓 `taskId=34` 四处 P1 内存/缓存 Bug、`quality` 边缘填充数学错、`fix-erase-decompose-psd-stroke-diff` 提前返回漏卷积，抓出大量“全绿但没牙”的弱测试；
- **50+ 特性分支隔离合入 + 成对归档**：全程保持 `main` 工作区干净，所有遥测与 `scratch/` 试制脚本留在仓外；
- **`gate-receipt.json` 干净 HEAD 去重**：避免 `edit-gate` 与 `review-pack` 在同一干净提交上重复扫描。

### 1.2 实战暴露的 5 个真实摩擦（v8 彻底根治）
1. **正则误杀（`b27f69e`）**：报错文案 `'perspective fit ('` 命中测试跳过正则 `fit(`，被迫改英文文案 → **印证 v8 零正则、结构化检查的铁律**；
2. **机械净断言计数（`af1cdfc`）**：重构精简断言触发 `-8/+7` 门禁弱化误报，逼出无意义凑数提交 → **v8 直接删除该机械计数启发式**；
3. **散文空打回**：出现多条 `mustFixCount: 0` 的 `review.changes`，破坏 R2+ 增量追踪 → **v8 拒绝无结构化阻塞项的 `changes` 判决**；
4. **反复全量慢测**：`c4-tokens-cli-crossplatform` 5 次重跑 120s 全量测试 → **由 v8 `draft` 快车道 + `exclude-non-code` 与按需范围验证根治**；
5. **本地 Issue 漏自动关闭**：`#34`/`#37` 合并后仍留 `OPEN` → **v8 `local-driver` 合入事务内原子闭单**。

---

## 2. 差点被一刀切丢掉的 8 颗 v7 高价值明珠（全部轻量化抢救进 v8）

| # | 被抢救的 v7 明珠 | 在 v8 中的极简落点（~代码量） | 为什么绝不能丢 |
| --- | --- | --- | --- |
| **1** | **防重踩坑记忆 `deadEnds[]`**（`session-topics.mjs`） | 放入 `kernel.sqlite` `runs` / `scratchpad` JSON（~30L，通用任意领域） | 换会话或上下文压缩后，AI 不再反复走进已被证伪的死胡同 |
| **2** | **R2+ `git range-diff` 增量审查范围锁**（`review-pack.mjs`） | `verify-gates/` 审查上下文投影（~80L） | Anthropic 实证最有效的审查收敛法：R2+ 仅审新改行 ±3 行，彻底杜绝 50 轮挑刺死循环 |
| **3** | **停滞熔断的 1 次 `--hypothesis` 重置权**（`review-stagnation.mjs`） | `kernel/graph.mjs` 熔断器（~25L） | 同因连撞 2 次熔断时允许换 1 次明确新假设再试，再撞才停机找人，更丝滑且防死循环 |
| **4** | **`[minor]`/`[nit]` 禁止拒审**（`critique-diff.mjs`） | `kernel/policy.mjs` 判决校验（~15L） | 机械堵死审查者拿代码风格小毛病卡死合并 |
| **5** | **`--adopt-dirty` 脏主干 SHA-256 原子急救**（`flow-adopt-dirty.mjs`） | `capabilities/git-sandbox/`（~120L） | 人或 AI 不小心在 `main` 写了代码时，先 ZIP 备份 + 拷入工作树 + 100% SHA-256 校验通过后才清理 `main`，永不丢代码 |
| **6** | **无锁并发雷达 `concurrency-radar` + `serial-by-overlap`** | `capabilities/git-sandbox/` + `graph.mjs`（~150L） | 多工作树/多切片并行前自动识别重叠文件，无重叠并行、有重叠自动串行防冲突 |
| **7** | **倒金字塔聚合缓冲（`signals` 聚类 `>=2` 才升格 + Tier 3 过期）** | `kernel/store.mjs` 遥测查询 + 可选复盘 Skill（~80L） | 防止每遇一次小意外就往提示词/规则里加补丁，攒够同类 2 次以上才沉入架构或硬门禁 |
| **8** | **工作树依赖防回指主仓投毒 + Junction 先解绑再删**（`worktree-deps.mjs`） | `capabilities/git-sandbox/`（~100L） | 检测 Monorepo 软链与 Python editable `.pth` 若指回主仓则强制隔离（防工作树偷跑主仓旧代码）；Windows 删工作树前必先 `unlinkSync` 联接点防删穿 |

### 另保留的宝贵领域知识（做成按需加载的独立知识卡片，零核心代码负担）
- **`preForgeBaseline` 改前只读基线**（区分老仓原本就坏的测试 vs 新引入回归）；
- **发版与插件生态防坑知识卡**（`references/publish-ecosystems.md` / `plugin-ecosystems.md` / `remote-github.md` 里的 GitHub Switch A 防自锁、Obsidian `v` 标签坑、OIDC 三字段匹配、非交互 SSH/Git 环境变量等）→ 转为按需加载的独立知识 Skill，绝不写进核心代码。
