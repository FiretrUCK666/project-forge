# {{PROJECT_NAME}} — 项目工程契约（每次会话自动读）

AI 新会话先读本文件，只写现状不写履历；面向人文档见 `{{PRIMARY_README}}`、`{{RELEASING_DOC}}`。账号/远端/分支/版本现场读取；**24KB 预警、上限 30KB**，长文外置 `docs/TDD.md`（若存在）或 `<subdir>/AGENTS.md`。

<!-- project-forge: begin 意图路由 -->
## 意图路由（静默触发，不反问）

命中意图时**静默读 `SKILL.md` 并先跑脚本**，不反问：

| 用户自然语言意图 | 加载本地 Skill | 先跑引擎脚本（按需传参） |
| --- | --- | --- |
{{KIT_ROUTING_ROWS}}
| 首次规范化接管 / 初始化 / 升级规范与本地技能 / 交棒 | 治理技能（`survey`/`equip`/`review`/`handoff`） | 先只读 `survey.mjs` |
<!-- project-forge: if has-custom-skills -->

### 项目自有技能（自动识别，与上方研发流并存）

命中时静默读 `SKILL.md` 执行；`equip.mjs` 与 `compose-agents.mjs` 完整保留：

{{CUSTOM_SKILLS_BLOCK}}
<!-- project-forge: endif -->
<!-- project-forge: end 意图路由 -->

<!-- project-forge: begin 行事总纲 -->
## 行事总纲与决策准则

- **准则**：治本不治标、写原则不写死、融入结构（先做 Deletion Test，能删/合单源不叠抽象）、保持清朗。
- **信任倒金字塔**：`静态门禁（类型/Schema/arch-rules） > 端到端实证（测试/smoke-verify/UI/CLI） > 独立审查 > 文档约定`；同类纠偏满 2 次沉入重构或门禁。
- **改前改后**：非平凡选型反证优先；改前查复用、并发雷达并判 `two-way`/`one-way`；无子代理按 `hostCapability: serial-fallback` 降级；改后凭实证汇报。
<!-- project-forge: end 行事总纲 -->

<!-- project-forge: begin 项目定位 -->
## 项目定位

<!-- project-forge: fill 项目定位：说清本项目解决什么问题、面向谁、对外形态及明确不做什么 -->
<!-- project-forge: end 项目定位 -->

<!-- project-forge: begin Dev Profile -->
## Dev Profile

以下键值由脚本自动读取，核对后填真实值（无则填 `none`）：

```yaml
quick-test: {{PROFILE_QUICK_TEST}}
full-test: {{PROFILE_FULL_TEST}}
smoke-verify: {{PROFILE_SMOKE_VERIFY}}
merge-gate: {{PROFILE_MERGE_GATE}}
arch-rules: {{PROFILE_ARCH_RULES}}
high-risk: {{PROFILE_HIGH_RISK}}
do-not-edit: {{PROFILE_DO_NOT_EDIT}}
```
（`arch-rules` 仅填静态 `from -> to` 禁引边或 `none`，外部架构校验命令请放入 `merge-gate`）{{PROFILE_FILL_HINT}}
<!-- project-forge: end Dev Profile -->

<!-- project-forge: begin 上下文阅读护栏 -->
## 上下文阅读护栏

- **按序定位**：`AGENTS.md` -> `docs/TDD.md`（若存在）-> {{SUBDIR_AGENTS_POINTER}} -> `doc-locate.mjs`/`repo-map.mjs` -> `flow.mjs inspect`。
- **演进跳读**：`docs/TDD.md`（若存在）按节跳读；`docs/feature-map.json`（若存在）按切片查并派生 `docs/architecture-map.html`（`no-architecture-html` 可豁免）。
- **默认不读**：`docs/archive/`、`node_modules/`、`dist/`、`build/`、`.worktrees/`、锁文件与构建缓存（`do-not-edit` 仅禁手改归档）。
<!-- project-forge: end 上下文阅读护栏 -->
<!-- project-forge: if has-exploration-strategy -->

<!-- project-forge: begin 探索策略 -->
## 探索策略

{{EXPLORATION_STRATEGY}}
<!-- project-forge: end 探索策略 -->
<!-- project-forge: endif -->

<!-- project-forge: begin 架构与关键不变量 -->
## 架构与关键不变量

### 模块与入口

<!-- project-forge: fill 模块入口：按「职责 → 入口路径」列核心模块；已维护 docs/TDD.md 时只留薄指针 -->

### 关键不变量（破坏即事故）

<!-- project-forge: fill 关键不变量：列不可破的数据格式/接口协议/包边界及权威文件 -->
<!-- project-forge: if is-monorepo -->

## 多包仓库边界（Workspace）

根层编排全局门禁，子包（{{WORKSPACE_PACKAGES}}）各自维护入口与依赖，**严禁跨子包引用未导出私有路径**；子包约定写入 `<package>/AGENTS.md`。
<!-- project-forge: endif -->
<!-- project-forge: if is-plugin-or-skill -->

## 宿主加载与分发边界

- **身份零容错**：清单与 `SKILL.md` frontmatter 必填字段严格对齐，宿主 ID 与包名**绝不混改**。
- **通道对齐**：直读仓库编译产物时同提交重建，发布附件时不入库；**禁符号链接代隔离验收**。
<!-- project-forge: endif -->
<!-- project-forge: end 架构与关键不变量 -->

<!-- project-forge: begin 构建与验证 -->
## 环境与构建验证（改完必跑，全绿才算完成）

- **运行环境**：{{RUNTIME_REQUIREMENTS}}
<!-- project-forge: if has-commands -->

```sh
{{COMMANDS}}
```
<!-- project-forge: endif -->
<!-- project-forge: if has-omitted-commands -->

{{COMMANDS_OMITTED}}
<!-- project-forge: endif -->
<!-- project-forge: if no-commands -->

本项目尚未在清单里声明标准命令。读源码后替换为真实命令（纯文档项目说明无构建步骤并删除代码块）：

<!-- project-forge: fill 构建与验证命令：填真实构建/静态检查/测试命令，一条一行 -->
```sh
# 填入真实命令后删掉上面 fill 标记
```
<!-- project-forge: endif -->

**形式门禁通过且真实运行/E2E 达标（`smoke-verify` 非 `none` 须跑通并附 `--e2e-evidence`；UI 核交互与浅深色图）才算完成**。
<!-- project-forge: end 构建与验证 -->

<!-- project-forge: begin 修改守则 -->
## 工程修改守则与硬性规范

- **范围与依赖**：改前读邻近实现并清旧逻辑；禁擅增第三方依赖。
- **测试与控频**：修缺陷 Red-Green，新判定配正反用例；编码跑 `--tier quick`，合前跑 `full-test`/`merge-gate`；禁零断言、纯 Mock 自证、`>=1s` sleep 与弱化门禁；单测超 800 行拆分。
- **注释与同步**：只写现状，**禁履历/死代码**及无故压制（`HACK`/`WORKAROUND`/`TEMP`/`@ts-ignore`/`eslint-disable`/`# type: ignore`/`# noqa`/`#[allow(`）；改导出/CLI 同步 `docs/TDD.md`（若存在）、`{{PRIMARY_README}}`、`AGENTS.md`。
- {{COMMIT_STYLE_HINT}}
<!-- project-forge: if has-bilingual-docs -->
- **多语同步**：本仓有 {{README_LIST}}，改任一须同步另一份。
<!-- project-forge: endif -->
<!-- project-forge: end 修改守则 -->

<!-- project-forge: begin 修改守则补充 -->
## 项目特有红线

<!-- project-forge: fill 项目特有红线：补充兼容性下限、性能预算等；无则删本行 -->
<!-- project-forge: end 修改守则补充 -->

<!-- project-forge: begin 版本与发布 -->
## 版本管理与回滚底线

- **提交纪律**：一实质变更一提交，写清改动与原因，不用内部编号充当说明；高风险前留存档点；产物/锁文件同提交。
<!-- project-forge: if has-remote -->
- **回滚四档**：未提交丢工作区；未推回存档点；**已推远端反向提交，禁强推改历史**；已发布发新版本。
<!-- project-forge: endif -->
<!-- project-forge: if no-remote -->
- **回滚四档**：未提交丢工作区；未并主干可重置；已并主干反向提交；已发布发递增新版本。
<!-- project-forge: endif -->
<!-- project-forge: if has-release -->

### 版本号与发版死锁防护

版本号以 `{{VERSION_SOURCE}}` 为唯一权威；**兼容性下限只上移不动**。**日常与发版分开**：
<!-- project-forge: if has-remote -->
- **日常**：推自己分支、开/改 PR 属日常（不打标签不发制品库）；合并主干、发版与改历史不可撤，强推永不自动执行。
- **发版**：不自己判断该发版，仅人明确说时按 `{{RELEASING_DOC}}` 先推 `{{RELEASE_NOTES_TARGET}}` 到 `{{DEFAULT_BRANCH}}`，再打标签回读。
<!-- project-forge: endif -->
<!-- project-forge: if no-remote -->
- **日常**：改完 -> 跑门禁 -> 提交本地分支 -> 独立审查 -> 试合并入 `{{DEFAULT_BRANCH}}`（不打标签不发制品库）。
- **发版**：不自己判断该发版，仅人明确说时按 `{{RELEASING_DOC}}` 准备 `{{RELEASE_NOTES_TARGET}}` 与递增版本。
<!-- project-forge: endif -->
<!-- project-forge: endif -->
<!-- project-forge: end 版本与发布 -->

<!-- project-forge: begin 日常协作与风险分流 -->
## 日常协作：改动怎么落地

完整参数见意图路由对应技能；核心红线：

- **第一步：身份与协同**——
<!-- project-forge: if has-remote -->
  先核对远端与源仓库，分 `maintainer`/`contributor-fork`/`clone-readonly`/`generic-git`（禁直推主干）；团队协作者先 `inspect --probe-auth`、`claim`（接管 `--takeover --reason`），守 `CODEOWNERS`/互审，入站走 `intake`。
<!-- project-forge: endif -->
<!-- project-forge: if no-remote -->
  还没有远端按 `local-only` 走本地分支与 `--detach` 试合推进主干；高风险/`one-way` 须独立审查，提案走 `intake`。
<!-- project-forge: endif -->

- **第二步：分流与三轴双环**——主调度不改源码、不代提不代合；`flow.mjs next` / `doc-plan.mjs triage` 路由：

  | 档位 | 特征 | 文档与动作 |
  | --- | --- | --- |
  | **Case 1** | 问答 / 错别字 / 单行 | 0 文档，可原地微调（`docs:`） |
  | **Case 2** | 局部缺陷，不改契约 | 0 文档，Red-Green（`fix:`） |
  | **Case 3** | `L2` 调整，不改契约 | `{{WORK_DIR}}` Todo + `doc-plan.mjs audit` |
  | **Case 4** | `L3` 跨模块/契约/高风险 | `docs/specs/` + `{{WORK_DIR}}` Todo，Critique -> `approve` |
  | **Case 5** | 冲突 `docs/TDD.md`（若存在） | **阻断先改 `docs/TDD.md`**（若存在），内审获批继续 |

  三轴正交策略（`riskTier`/`visualCheckRequired`/`faultInjectionRequired`）；`evidence.json` 拦 `quick --target` 顶替全量并由外环硬拒内环 `inner: true`；纯非高风险文档走 `outer-low-risk-doc`；Case 2-4 在隔离 `impl` 位派 `impl` 代理（Case 1 允许原地微调）。主 Agent 传 `next` 锚点，子代理首步 `flow.mjs orient` 按逻辑名载 `requiredSkills`（原生优先，无则读 `.agents/skills/<name>/SKILL.md`），后台无本地事等唤醒。

- **第三步：沙箱与 Worktree 隔离**——`commits > 0` 的 `Case >= 2` 禁脏主仓：探索用 `flow.mjs start --sandbox`（隔离沙箱不污染主仓、内环 `inner: true`），拍板后 `flow.mjs promote` 按真实差分路由；外环经 `flow.mjs start` 隔离，改后过 `edit-gate`/`review-pack`，卸前解绑依赖。

<!-- project-forge: if has-remote -->
- **第四步：认领与同步**——谁改谁跑 `claim`/`finalize`/`verify`（前置 `edit-gate --final`）/`submit --agent <id>`（禁代提，外部 PR 先扫高危）。
- **第五步：审查与合并**——**独立审查通过（`reviewPassedHead === HEAD`）且 CI 绿灯后由审查者直接合**（`merge --agent <id>`，禁自合与代合；高风险须故障注入；**弱化门禁须人点头**，退出码 4；保守仓 `merge-authority: human`；fork 禁自合）。
- **第六步：合并收尾与防乱码**——固定 7 步不调序：
  1. **把要写的东西写完，并纳入这次 PR**：Todo 完成记录与勾选归档进 `docs/archive/todo/`、`docs/specs/` 标 `implemented`、随同分支提交；
  2. 合并 PR（不勾选自动删分支）；
  3. 回读确认 `state=MERGED`；
  4. `git switch {{DEFAULT_BRANCH}} && git pull`；
  5. **先卸 worktree**：`git worktree remove <路径>`（先 `worktree-deps` 解绑共享依赖链接）；
  6. 再删本地分支：`git branch -d <分支>`（不是 `-D`）；
  7. 删远端分支前查：远端还在不在（`git ls-remote --heads origin <分支>`）、有没有下游堆叠 PR 以该分支为 base（Fork 查上游非 `OPEN`），清后 `git push origin --delete <分支>`。

  **第 5 步前先把要删的清单列出来问一次**：哪个 worktree、哪条本地分支、哪条远端分支及干净状态；**问到人点头才删**（`flow.mjs cleanup --confirm --preview-hash <hash>`）。含非 ASCII/反引号正文用临时 UTF-8 文件经 `--body-file`/`--notes-file` 传后删。

- **日常到此为止**：合并即终点，发版须人明令；本节与协作判据同提交对齐，指路只用标题名。
<!-- project-forge: endif -->
<!-- project-forge: if no-remote -->
- **第四步：认领与归档**——谁改谁跑 `claim`/`finalize`/`verify`/`submit`。
- **第五步：审查与试合**——**独立审查通过后由审查者直接合**（经 `--detach` 试合推进 `{{DEFAULT_BRANCH}}`，禁实施者自合、主调度不代合；仅弱化门禁或 `merge-authority: human` 须人确认）。
- **第六步：收尾清理**——`git switch {{DEFAULT_BRANCH}}` 核对干净状态并列清单，**问到人点头才删**（`flow.mjs cleanup --confirm --preview-hash <hash>`）。
- **日常到此为止**：本地合入 `{{DEFAULT_BRANCH}}` 即终点，发版须人明令。
- **同步不变量**：本节改动须与协作判据同提交对齐；指路只用标题名。
<!-- project-forge: endif -->
<!-- project-forge: end 日常协作与风险分流 -->

<!-- project-forge: begin 高风险路径 -->
## 高风险路径（触碰须独立审查 + 故障注入）

<!-- project-forge: fill 高风险路径：列出改错不可逆或会让门禁静默少查一项的路径 -->
<!-- project-forge: end 高风险路径 -->

<!-- project-forge: begin 改哪看哪 -->
## 改哪看哪

| 这次动了 | 必须一起看 |
| --- | --- |
| `<核心模块或公开契约>` | `docs/TDD.md`、`<对应测试与 README>` |
<!-- project-forge: if has-bilingual-docs -->
| `{{PRIMARY_README}}` | {{README_LIST}}（成对同步） |
<!-- project-forge: endif -->

<!-- project-forge: fill 改哪看哪：替换为真实联动映射（无则删示例行） -->
<!-- project-forge: end 改哪看哪 -->

<!-- project-forge: begin 取舍 -->
## 取舍

由维护者手写，脚本不碰。一行一项 `- <键名>：<选择>`（可用键名见体检「待定」项）：

```text
```

<!-- project-forge: end 取舍 -->
