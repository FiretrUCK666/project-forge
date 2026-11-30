# 交棒、自净化与状态校验

## 何时读本文件

当项目治理配置完毕准备交还维护者日常开发、或需要退场验证、清理受管标记与临时产物、以及重入升级 `.agents/skills/` 套装时读完本文件。

## 一、交棒 vs 撤销（两件完全不同的事）

- **交棒**留下这个项目长出来的真能力：`AGENTS.md`（带意图路由与 Dev Profile）、`docs/` 四层文档（含 `docs/feature-map.json`）、`.agents/skills/` 本地研发技能套装、`.gitignore`/`.gitattributes` 与按平台能力适配的工作流模板（GitHub 仓含 `.github/workflows/`，`local-only`/`generic-git` 仓跳过）——仅剥掉一次性托管标记并清除未收尾的临时产物。
- **绝不做成「撤销」**：不要把刚替项目配好的 `AGENTS.md`、`.agents/skills/` 或门禁脚本一并删光，让项目回到未治理前。

## 二、四档退出码与验证命令

执行以下命令确认当前工程是否仍有未收口的临时引导标记或残留临时文件：

```sh
node "<本 skill 目录>/scripts/handoff.mjs" <目标目录> [--verify | --scan] [--json]
```

**四档退出码**语义（调用方必须按码分流，绝不把 `3` 误看成 `0`）：

- `0`：干净——无未清理引导标记、无损坏标记、无遗留临时文件（保留 `.agents/skills/` 时保留 `.pf-manifest.json` 不计为痕迹）；
- `1`：仍需处理——尚存引导占位、损坏受管标记或待收口临时残留；
- `3`：扫描发生截断——目录过深、文件超限或未识别符号链接导致未扫完，**严禁当作通过**（`.worktrees/`、合法依赖及非工具已跟踪/忽略软链自动跳过）；
- `4`：不适用——当前目标是 `project-forge` 自身源码仓库（`templates/` 与 `references/` 标记属于工具源码，不适用交棒清理）。

## 三、托管 Skill 套装升级与退役自净化

日常研发流技能套装由 `equip.mjs` 从本工具 `kit/skills/` 统一装配至 `<目标目录>/.agents/skills/`，并通过 `.agents/skills/.pf-manifest.json`（`schemaVersion: 3`，兼容 `v1/v2/v3`，记录 `files`、`disabledSkills`、`removedFiles`、`customizedFiles`、`pendingConflicts`、`agentsRegions` 与 `removedAgentsRegions`）实现幂等与跨月重入安全升级（文本统一按 LF 写入，校验兼容 CRLF/LF 归一等价）：

| 本地文件现场状态 | `equip.mjs` 执行动作 | 安全边界 |
| --- | --- | --- |
| 目标文件尚不存在（且不在墓碑中） | 复制写入并登记新 SHA256 | 统一完整装配全部已落盘研发技能 |
| 用户已删除的整套技能或单文件 | 记入 `disabledSkills` / `removedFiles` 墓碑并跳过 | **绝不擅自恢复**；仅在显式传 `--restore [pathOrSkill]` 时找回 |
| 当前哈希 === 旧 manifest 哈希 | 无损升级为新版（`diskHash === src.sha256` 自动收敛） | 同哈希跳过保幂等，修复中断导致的基线漂移 |
| 已通过 `--adopt-custom` 登记定制 | 登记进 `customizedFiles`；上游未变时 `--check` 返回 `0` | 仅对显式豁免定制文件放行基线检查；上游变动同样走三方融合，无法自动合并时写入 `pendingConflicts` 并显式裁决 |
| 未豁免且当前哈希 !== 旧哈希 | 非脚本改动触发三方合并（无冲突自动融合）；冲突保留本地版本不覆盖 | 冲突写入 `pendingConflicts` 与仓外冲突目录并**硬阻断 `--check`**，待人裁决或 `--adopt-custom` 豁免 |
| 新版已移除的退役托管文件 | 未改 -> **自动物理删除并移出 manifest**；已改 -> 保留标 `orphaned-modified` | 绝不误删用户手改资产 |
| 用户自建的 `.agents/skills/<custom>/` | **永远不碰、不扫进清理名单** | 严守边界，不侵占项目私有扩展 |

注：`equip.mjs` 与 `compose-agents.mjs` 在修改已有非空文件前均动态通过 `scripts/backup.mjs` 在仓外（`<gitCommonDir>/project-forge-backups/`、`PF_BACKUP_DIR` 或 `~/.project-forge/backups/`）保留最多 5 份 `.zip` 快照（兼容读取与恢复历史 `.tar.gz`）并**永久钉住最新一份 `pre-forge` 初始基线**不被滚动淘汰（`--no-backup` 可跳过，零变动时不冗余备份，可用 `backup.mjs restore` 回滚且零污染工作区）。`compose-agents.mjs` 同样核对 `.pf-manifest.json` 的 `agentsRegions` 与 `removedAgentsRegions`，缺失基线时对既有非空区段默认 `protect` 跳过。

## 四、交棒前四步清单

1. **契约、装配与治理自检**：确认 `compose-agents.mjs <项目> --check`、`equip.mjs <项目> --check`（定制文件已登记 `--adopt-custom` 后同样通过）、`review.mjs <项目>` 与按需 `govern-audit.mjs`（支持基线增量与 `--changed` 模式）均达标，且 `AGENTS.md` 处于体积预算内（`<= 30KB`，建议 `< 24KB`）；
2. **清理临时标记（可选）**：若不再保留 `AGENTS.md` 上的受管引导注释，跑 `compose-agents.mjs <项目> --clean`（写前先经 `backup.mjs` 快照，只剥标记行、正文一字不动）；若项目继续使用 `.agents/skills/` 日常研发套件，**保留 `.agents/skills/.pf-manifest.json` 供后续升档与 `--check` 使用**（`handoff.mjs` 不将其计为残留痕迹）；若要彻底脱离工具追踪，再显式删除该清单文件；
3. **验证无残留**：跑 `handoff.mjs <项目> --verify` 确认退出码为 `0`（或本工具源码自扫 `4`；仓外备份目录与 `.worktrees/` 共享依赖挂载不触发误报或截断）；
4. **遗留工作树提示**：若 `.worktrees/` 下仍有已合任务的残留目录，**按 `merged` / `squash_or_rebase_merged` / `no_own_commits` / `unmerged` 四态列出清单并请人确认后通过 `flow.mjs cleanup --confirm --preview-hash <hash>` 先解绑共享依赖再卸除**，绝不擅自硬删。

**补充说明（S4 -> Day-2 存量技术债衔接，可选）**：初次接管收尾后，可提示维护者按需运行一轮 `.agents/skills/dev-govern/scripts/govern-audit.mjs audit` / `plan --write-todo` / `issues --apply-issues`，把初次勘察中识别出的原仓存量技术债、契约漂移与 `preForgeBaseline` 基线测试失败结构化转为目标仓首批 Issue（支持 GitHub 与无远端 `local-only` / `generic-git` 本地工单）或 `docs/todo/` 清单，无缝转入 Day-2 研发自迭代（并可配合 `dev-iterate` 持续补齐集成/E2E/性能测试）。
