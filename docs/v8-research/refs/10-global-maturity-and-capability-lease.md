# 深度调研 10（Wave 4D）：两平面成熟度谱与状态门控动态能力租约（`CapabilityLease`）

> **TL;DR（核心结论）**
> 1. **彻底化解“零侵入老仓 vs 帮仓库变强”的全局张力**：严格区分 **平面 1（`project-forge` 编排内核，永久 100% 仓外 `~/.project-forge/`，零锁定）** 与 **平面 2（目标仓原生园艺与验证资产，如 `control-<app>` CLI、架构 Lint、功能地图、PBT 测试——仅在主人显式调用独立园艺 Skill 时经正常 PR 落盘，100% 归目标仓所有，卸载 `project-forge` 照样独立运行）**。
> 2. **一套引擎贯通 4 档仓库成熟度（Level 0 → Level 3）**：只读探测 `probeRepoMaturity()` 自动适配——Level 0 断网只读老仓（0 文件侵入）→ Level 1 棕地软挂载 → Level 2 仓库自带原生验证杠杆与 Lint → Level 3 高信任自动化工厂。
> 3. **通用确定性编排的终极原语——状态门控 `CapabilityLease`（动态能力租约）**：无需新增第 5 条公理，仅从当前活跃 `StepGraph` 前沿投影出 1 份 `CapabilityLease`（`allowedTools` / `pinnedTools` / `writableGlobs` / `sandboxMode`），同时投射到 **MCP 代理（`tools/list` 动态裁剪 + 调用期硬裁决）** 与 **宿主适配器（OpenCode 插件 / Claude 钩子 / Codex 分阶段切换 OS 沙盒）**。
> 4. **为什么既硬又丝滑——零仪式自动观测回执**：AI 调用 `Read` 或 `mcp://figma/get_frame` 时，宿主钩子/MCP 代理在背后**自动无感签发观测 `Fact`**（如 `read:DESIGN.md@sha256`），AI 绝不用手工打卡；在拿齐前置观测前，`Edit`/`Write` 物理不可用，一拿齐瞬间自动解锁——真正做到任何领域都能确定性执行「先看 A 再看 B、先做 A 再做 B、必须用工具 T 操作」！

---

## 1. 两平面分离 + 四档仓库成熟度谱

| 维度 | 平面 1：`project-forge` 引擎本身 | 平面 2：目标仓原生园艺与验证资产 |
| --- | --- | --- |
| **物理位置** | `~/.project-forge/` + `~/.dsh/Skills/project-forge/` | `<target-repo>/` 内符合生态习惯的目录（`scripts/`、`tests/`、CI、Lint） |
| **归属与锁定** | 归 `project-forge`；**目标仓 0 引擎文件** | 100% 归目标仓；**对 `project-forge` 零依赖** |
| **产生方式** | `pf attach` 只读挂载（绝不改目标仓） | 仅主人显式运行独立园艺 Skill（`repo-verify-lever` / `repo-arch-lint` / `repo-feature-map` / `repo-invariant-tests`）经正常 PR 产出 |
| **卸载后果** | `pf detach` 后目标仓字节级还原 | 全部脚本、Lint、测试、CI 继续永久正常工作 |

### 一套引擎无缝覆盖 Level 0 → Level 3
- **Level 0（断网/受限只读老仓）**：0 仓内文件，靠仓外 `overlay.json` + `sidecars/` + 结构化扫雷 + 远端 CI；
- **Level 1（棕地软挂载）**：0 提交引擎文件，只读接管仓库已有 `package.json`/`Makefile` 等命令为 `exec://`，走 `draft`/`integrate` 双车道；
- **Level 2（仓库原生验证杠杆与 Lint）**：自动发现仓库自带 `control-<app>`（输出 30 行 `proof.json`）、原生边界 Lint、用户视角 `FEATURE_MAP` 与 Rung 1–3 PBT 测试，自动升格为一等 `verified` 事实来源；
- **Level 3（高信任自动化工厂）**：Level 2 + 远端 Rulesets + `ProofBundle`（二视角回查 + `canFailProof`）+ B1/B2 盲 Diff + 可选窄门形式证明。

---

## 2. 状态门控 `CapabilityLease`：把“先看后做 + 指定工具”变成物理现实

### 2.1 从当前步骤图前沿自动投影 1 份租约（~120 行，不增新公理）

```ts
interface CapabilityLease {
  runId: string;
  activeNodeIds: string[];
  requiredFacts: string[];                  // 阻断下游步骤的缺失事实
  allowedTools: string[];                   // 当前合法可调工具（如 Read / mcp://figma/get_frame）
  pinnedTools: Record<string, string[]>;    // factType -> 唯一有权签发它的精确工具 ID
  writableGlobs: string[];                  // 探索/审查期为空 []，实施期仅开放目标路径
  sandboxMode: 'read-only' | 'sandbox-write' | 'external-oneway';
}
```

- **先看 X 再改 Y**：节点 `edit_ui` 声明 `requires: ["observed:read:DESIGN.md", "observed:mcp:figma/get_frame"]` → 拿齐前 `Edit`/`Write` 不在 `allowedTools` 中；
- **先做 A 再做 B（含 Skill 内部）**：任意 Skill 旁挂 `.pf.json`（或 `sidecars/`）声明 `subgraph`，外层只见 1 节点，内层每一步都受同一套 `CapabilityLease` + Merkle 上卷约束；
- **必须用工具 T 而不是 AI 瞎猜**：`pinnedTools` 锁死特定 `factType` 只能由指定工具（如 `playwright-cli`、`pytest`、`lean`、`image-gen` 残红质检脚本）签发 `verified`，散文自称一律为 `unverified-claim`。

### 2.2 零仪式自动观测回执（丝滑关键）
AI **完全不需要手工报备**“我已经读完文件了”：
- 经 `mcp-proxy.mjs` 调 MCP → 代理校验租约 → 转发并哈希结果 → **自动签发 `Fact(proof.kind: 'mcp-proxy')`**；
- 宿主内调 `Read` → 薄宿主钩子（`tool.execute.after` / `PostToolUse`）自动签发 `Fact(proof.kind: 'host-observed', subject: 'read:<path>@<sha256>')`；
- 调 `pf run` 跑脚本 → 内核验证退出码与 `proof.json` 后**自动签发 `Fact(proof.kind: 'kernel-exec')`**。
- **反官僚铁律**：`draft` 车道默认零读前置要求（除非所调 Skill 自身声明硬不变量）；`integrate` 车道按路径条件按需生效，且目标文件 SHA 未变时整个纪元内免重复读取。

### 2.3 跨宿主三档诚实投射（应对 2026 各宿主真实差异）
因 2026 现实中 Claude Code 存在忽略 `notifications/tools/list_changed` 的已知缺口（`#24195`）、Codex `PreToolUse` 为 fail-open、OpenCode V2 支持 `tool.definition` + `tool.execute.before`，因此 `CapabilityLease` **绝不单押某一项机制**，而是同步投射到：
- **Tier A（OpenCode V2 / Claude Code）**：动态工具裁剪 + `tool.execute.before`/`PreToolUse` 调用期硬拦截 + `tool.execute.after`/`PostToolUse` 自动签发观测事实 + `Stop` 钩子查完结前沿；
- **Tier B（Codex CLI）**：宿主侧 `pf mcp-bridge` 租约过滤 + **分阶段切换 OS 沙盒**（探索/审查阶段 `read-only`，实施阶段 `workspace-write`），不依赖 fail-open Hook；
- **Tier C（零 Hook 通用宿主）**：MCP 代理调用期硬拦截 + `verify-gates` 事后实证核验（诚实 Model A 边界）。
