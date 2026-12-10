# 本仓全景体检 03：`image-gen` 耦合实证与零破坏安全边界

> **TL;DR（核心结论）**
> 1. **唯一活跃下游仓**：本机所有目录中，只有 `C:\Users\FiretrUCK\.dsh\Skills\image-gen`（即用户提到的 imagine 项目）接入了 `project-forge`；`Trust Gateway`、`Novae`、`PSIO`、`玛氏` 均未接入，完全不受影响。
> 2. **版本真相**：GitHub 上 `v7.0.0` Release 停在 `2026-11-25`（`887adcb`），但 `main` 之后又合入了 **346 个提交**直到 `2026-12-04`（`3fdde91`）且未改 `SKILL.md` 版本号；`image-gen` 装配于 `2026-12-06`，实际跑的正是最新 `3fdde91` 的 **`thin-runtime` + `pf-run.mjs` 机制**，锁死指纹 `ecda854205ee3031757bfcdc673f0bbb88c2921523f242b09da5681bfb96e44a`。
> 3. **隔离已完成（2026-12-10 实测通过）**：已通过官方 `syncLockedRuntimeCache('./kit/skills', '7.0.0')` 将干净 `3fdde91` 的 `kit/skills/` 冻结至 **`C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0\`**（SHA-256 精确命中 `ecda8542...`）。在不设 `PF_RUNTIME_DIR` 下实测 `image-gen`：`resolveRuntimeDir` 命中 Level-3 `cache`、`flow status --all --json` 返回 `ok: true`、`guard --stage pre-commit` 返回退出码 `0`、`image-gen` 工作区 0 文件改动。
> 4. **后续开发红线**：仍保持 `C:\Users\FiretrUCK\.dsh\Skills\project-forge` 主目录停在 `main @ 3fdde91`（因 `C:\Users\FiretrUCK\.config\opencode\skills` 为 Junction 直连本目录），未来全部 v8 开发在独立分支/工作树进行并第一时间升版本号至 `8.0.0-alpha.1`，绝不覆写 `~/.project-forge/runtimes/7.0.0/`。

---

## 1. 本机全量项目扫描结果

| 目录 | 是否受 `project-forge` 治理 | 实证依据 |
| --- | :---: | --- |
| `C:\Users\FiretrUCK\.dsh\Skills\image-gen` | **是（正在运行！）** | `.agents/skills/.pf-manifest.json`（v3, `thin-runtime`, `7.0.0`）、`pf-run.mjs`、`.githooks/`、`.git/project-forge*`、`.worktrees/`（含今日 2 个活跃 worktree） |
| `C:\Users\FiretrUCK\Projects\Trust Gateway\trust-gateway` | 否 | 无 `.pf-manifest.json`、无 `pf-run.mjs`、无 `.githooks/`；使用独立团队技能 |
| `C:\Users\FiretrUCK\Projects\{Novae, PSIO, 玛氏}` | 否 | 无任何 `.pf-manifest.json` 或 `project-forge` 痕迹 |
| `C:\Users\FiretrUCK\.dsh\Skills\*` 其他 15 个技能 | 否 | 仅 `image-gen` 与 `project-forge` 自身含 `.pf-manifest.json` |

**文件系统关键映射**：
- `C:\Users\FiretrUCK\.config\opencode\skills` 是指向 `C:\Users\FiretrUCK\.dsh\Skills` 的 **Windows Directory Junction**。
- 因此 `C:\Users\FiretrUCK\.config\opencode\skills\project-forge` 与当前工作目录 `C:\Users\FiretrUCK\.dsh\Skills\project-forge` 是磁盘上的**同一个物理目录**。

---

## 2. `image-gen` 真实配置与运行链实证

### 2.1 清单与版本时间线
- **清单路径**：`C:\Users\FiretrUCK\.dsh\Skills\image-gen\.agents\skills\.pf-manifest.json`
- **关键字段**：
  - `mode`: `"thin-runtime"`（仓内仅放 `pf-run.mjs` + `.pf-manifest.json` + 8 份 ~7 行的薄 `SKILL.md` 桩，**零 vendored 脚本**）
  - `runtimeVersion` / `forgeVersion`: `"7.0.0"`
  - `runtimeSha256`: `"ecda854205ee3031757bfcdc673f0bbb88c2921523f242b09da5681bfb96e44a"`
  - `installedAt`: `"2026-12-05T20:15:10.137Z"`
- **Git 历史核对**：
  - `v7.0.0` Tag = `887adcb`（`2026-11-25`, PR #183）
  - `main HEAD` = `3fdde91`（`2026-12-04`, PR #340，距 `v7.0.0` Tag 超前 **346 个提交**）
  - 实测 `project-forge/kit/skills/` 当前目录树 SHA-256 **精确等于 `ecda8542...`**。
- **Git Hook 强绑定**：`image-gen/.git/config` 配了 `hooksPath = .githooks`，其 `pre-commit` 在每次 `git commit` 时直接执行 `node ".agents/skills/pf-run.mjs" guard --stage pre-commit`（失败返回 exit 2 阻断提交）。
- **当前在途工作树**：
  - `.worktrees/impl-fix-erase-decompose-psd-stroke-diff`（分支 `fix/fix-erase-decompose-psd-stroke-diff`, `local-ready`）
  - `.worktrees/review-fix-erase-decompose-psd-stroke-diff`（Round 1 `changes`）

### 2.2 `pf-run.mjs` 三级解析实测结果
只读调用 `image-gen/.agents/skills/pf-run.mjs` 的 `resolveRuntimeDir`：
1. Level 1（`vendored`）：不存在（薄模式）。
2. Level 2（`PF_RUNTIME_DIR` 环境变量）：系统全局未设置；当指向 `C:\Users\FiretrUCK\.dsh\Skills\project-forge\kit\skills` 时，**SHA-256 校验精确通过**。
3. Level 3（`C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0`）：**当前磁盘上不存在**！默认环境下直接返回 `BLOCKED_RUNTIME_MISSING (exit 3)`。

---

## 3. 破坏风险清单与 100% 零破坏隔离协议

### 什么操作会立刻弄坏 `image-gen`
1. **在主仓就地改动 `kit/skills/**` 任意 1 字节**：立即改变目录树 SHA-256，导致 `image-gen` 的全部 `pf-run.mjs` 命令和 `git commit` 钩子以 `BLOCKED_RUNTIME_SHA_MISMATCH (exit 3)` 硬阻断。
2. **在主仓就地改动 `SKILL.md`**：因为 OpenCode skills Junction 直连本目录，改动会立刻覆盖所有会话加载的全局 `project-forge` 技能说明。
3. **改了 `kit/skills/**` 却不升版本号就跑 `equip.mjs`**：会覆盖 `~/.project-forge/runtimes/7.0.0/` 并破坏所有锁死 `7.0.0 + ecda8542...` 的项目。

### 什么操作 100% 安全（零风险）
- **当前调研与架构设计期**：仅在 `docs/v8-research/` 写入与更新 Markdown 文档——不触碰 `kit/skills/`、`SKILL.md` 与任何仓外缓存，对 `image-gen` **0 字节影响**。

### 未来正式动工 v8 代码前的强制 4 步隔离协议
1. **原子冻结 v7.0.0 离线缓存**（等 `image-gen` 静默或走同盘临时目录原子 rename）：将 `3fdde91` 的干净 `kit/skills/` 完整拷贝至 `C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0\`（无符号链接），实测 `image-gen` 在不设 `PF_RUNTIME_DIR` 时 `pf-run.mjs` Level-3 校验通过且 SHA-256 精确匹配 `ecda8542...`。
2. **锁定主目录不动，建独立 v8 开发工作树**：在独立分支/worktree（如 `.worktrees/v8-arch`）里开发 v8，不污染 `main` 和 OpenCode 全局 Junction 目录。
3. **第一时间升级版本号至 `8.0.0`（或 `8.0.0-alpha.1`）**：彻底隔离新旧运行目录，永不与 `runtimes/7.0.0` 冲突。
4. **绝不主动对 `image-gen` 跑新旧迁移**：让 `image-gen` 永久平滑跑在冻结的 `7.0.0` 上，直到用户主动决定何时试水或迁移到 v8。
