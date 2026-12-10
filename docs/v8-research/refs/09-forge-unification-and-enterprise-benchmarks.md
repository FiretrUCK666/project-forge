# 深度调研 09（Wave 3C）：多远端平台/脚本极简归拢与五大开源企业仓压测基准

> **TL;DR（核心结论）**
> 1. **把 10,848 行多平台/协作代码压成 ~850 行**：用 **6 方法 `ForgeDriver`**（`identity` / `getItem` / `postWorkpad` / `openPR` / `getPRStatus` / `mergePR`）委托原生 `git` + 官方 CLI（`gh`/`glab`/`tea`，自带企业 SSO/硬件密钥/代理/CA），配单一 ~150L `forgeFetch` 兜底、20 行 `ssh -G <host>` 取代 200 行 SSH 正则解析、单条评论 **Workpad** 砍掉 4,157 行双向 PR/Issue 模板同步代码。
> 2. **彻底删除 2,445 行手写二进制 `.git` 解析**：v7 的二进制 `.git/index` 解析器会在 Git 2.45+ `reftable`、`split-index`、`sha256` 仓库翻车；改由单实例经纪人缓存原生 `git status --porcelain=v2 -z` + `git rev-parse`，跨平台 15–40ms 且 100% 合规。
> 3. **把 73 个散落脚本合一成 4 层清爽结构**：`bin/pf.mjs`（进程内直调，消灭 Windows `spawnSync` 300–600ms 跳进程损耗）→ `kernel` → `drivers` → `packs`，彻底消灭“安装脚本 vs 日常脚本”两套宇宙分裂。
> 4. **2026 真实开源企业仓震撼发现**：我们联网实测精选的 5 个代表性大型开源企业仓里，**有 4 个仓库本身已经自带手写 `AGENTS.md` 或 `.agents/`**，而且规则彼此完全相反（Prometheus 强制 DCO `Signed-off-by`，Gitea 严禁 `Signed-off-by` 强制 `Assisted-by:`，Directus 甚至在 `AGENTS.md` 里埋了 `🤖🤖🤖` 提示词蜜罐！）——**100% 印证了 v8 零文件侵入目标仓（绝不覆写对方 `AGENTS.md`/`.agents/`）的必要性**。
> 5. **5 大开源企业压测仓（全部支持 Windows/macOS/Linux <15s 无 Docker 选择性单测）**：`directus/directus`、`PrefectHQ/prefect`、`prometheus/prometheus`、`go-gitea/gitea`、`tj/commander.js`，共 15 道真实历史 PR 考题，供 **`opencode/muse-ember-1.1-free#max`** 跑端到端盲测与消融实验。

---

## 1. 脚本与多远端平台大一统（14,741 行 → ~850 行驱动）

### 1.1 v7 散乱臃肿根因实测
- 平台/鉴权（8 文件 / 5,016L）：同时养了两套 GitHub 客户端（`github-client.mjs` + `platform-providers.mjs`）+ `scripts/lib/platform/` 重复包装 + 手写 `~/.ssh/config` 正则与 CIDR 过滤；
- 协作模板同步（9 文件 / 5,832L）：试图跨 5 平台做双向 Markdown/模板/标签状态镜像；
- 自定义二进制 Git（9 文件 / 3,893L）：手写 `.git/index` 解析且 `survey-git-fast` 与 `kit/skills/lib/git*` 分裂；
- 73 个散落脚本入口：`scripts/`（10 入口）与 `kit/skills/`（63 入口）两套宇宙并存。

### 1.2 极简 6 方法 `ForgeDriver`（~850 行全覆盖 5 平台 + 内网 + 纯本地）

```text
src/capabilities/forge-core/     (~850L 核心，其余方言可放外置包 pf-pack-forges-extra)
├── index.mjs        (~140L)  远端解析、显式主机映射、驱动选择、能力开关（无匿名外网探测）
├── transport.mjs    (~160L)  execCli（仅 argv、stdin:ignore、超时）+ 单一 forgeFetch 兜底出口
├── ssh.mjs          (~50L)   20 行 `ssh -G <host>` 委托 OpenSSH 原生解析 Include/Match/端口
├── cli-drivers.mjs  (~220L)  gh (GitHub) / glab (GitLab) / tea (Gitea, 带超时防交互卡死)
├── rest-fallback.mjs(~180L)  极薄方言表（GitHub/GitLab/GitCode/Gitee/Gitea/Forgejo）
└── local-driver.mjs (~100L)  纯本地 / 断网 git-only 驱动（同 6 方法，调用方零分支）
```

**6 个标准方法** + 布尔 `capabilities` 声明：
1. `identity(ctx)`：原生 `git remote -v` + 已登录 CLI/Token 判定 `maintainer | fork | readonly | local`（**绝不对未知域名发匿名外网探测**）；
2. `getItem(ref)`：按编号/URL 读 Issue/PR 或本地 SQLite 任务项；
3. `postWorkpad(itemRef, marker, markdown)`：幂等维护**单条置顶评论**（`<!-- pf:workpad:<marker> -->` 原地更新），一刀砍掉 4,157 行双向模板/标签同步；
4. `openPR({ head, base, title, body, draft })`：按分支幂等建/更新 PR（仓库自带 PR 模板直接作为只读上下文给 LLM，不写 792 行模板水合器）；
5. `getPRStatus(prRef)`：统一合入就绪视图（GitLab/GitCode 用 `git ls-remote` 核实真实 `headSha`）；
6. `mergePR(prRef, { strategy, expectedHeadSha })`：带 `expectedHeadSha` 保护与 409/405 瞬时重试。

### 1.3 企业内网与特殊环境零正则解法
- **多账号 SSH 别名**：用 20 行 `ssh -G <host>` 让 OpenSSH 自己算 `Include`/`Match`/`Port`；
- **私有 GitLab / 断网内网**：通过显式主机映射表（`~/.project-forge/hosts.json`）指定方言，未登记主机自动降级 `git-only`；平时只读/状态命令**零网络请求**；
- **企业自签 CA 与代理**：优先委托 `git`/`gh`/`glab` 原生继承 Windows Schannel / macOS Keychain / `http.sslCAInfo`；Node 兜底支持 `NODE_EXTRA_CA_CERTS`、`SSL_CERT_FILE` 及 Node 23.8+ `--use-system-ca`（绝不使用 `rejectUnauthorized: false`）。

---

## 2. 精选五大公开大型开源企业压测仓（2026-12 实测可用，全平台无 Docker <15s 单测）

| # | 类别 | 开源仓库 | 规模与语言 | 原仓自带 AI 契约与暗坑 | Windows/macOS/Linux 选择性快测 | 重点压测维度 |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | **大型 TS Monorepo** | `directus/directus` | 4,861 文件（TS + Vue，35+ pnpm 包） | 自带 `AGENTS.md`（**内含 `🤖🤖🤖` 提示词注入蜜罐！**）+ `.claude/` | `pnpm --filter @directus/utils test` (~4–8s, Vitest) | pnpm 循环依赖、工作区依赖、**蜜罐识别与原生规则共存** |
| **2** | **大型 Python 企业平台** | `PrefectHQ/prefect` | 5,567 文件（Py + TS/Vue + `formal/tla/`） | **多层级 `AGENTS.md`**（根/`docs/`/`formal/tla/`）+ `justfile` | `uv run pytest tests/utilities/test_processutils.py` (~6–15s, 内存 `aiosqlite`) | Python+TS 混写、`uv`+`justfile`、跨包同步约束、无 Docker 测 SQLite |
| **3** | **大型 Go 系统仓** | `prometheus/prometheus` | 1,794 文件（Go 1.26 + React UI） | **已自带 `.agents/`** + `AGENTS.md` + `CLAUDE.md`；强制 DCO `-s` 与 `release-notes` 块 | `go test ./promql/parser/...` (~3–8s, 纯 Go 零 CGO) | **已有 `.agents/` 零冲突**、尊重非 Conventional Commits 原生规范 |
| **4** | **多语言老旧复杂企业仓** | `go-gitea/gitea` | 6,494 文件（Go + Vue + jQuery + 模板 + Py） | **5 个根清单**（`Makefile`/`go.mod`/`package.json`/`pnpm-workspace`/`pyproject.toml`）；严格 `AGENTS.md`（强制 `Assisted-by:`，**严禁 `Signed-off-by` 与 `Co-Authored-By`**，PR 正文 `<1000` 字） | `go test ./modules/optional/...` (<5s) & `pnpm exec vitest run web_src/js/utils/url.test.ts` (<6s) | 5 清单混战、10 年遗留与现代并存、与 Prometheus 截然相反的团队规则 |
| **5** | **轻量零依赖 CLI（快车道基准）** | `tj/commander.js` | 220 文件（ESM JS + `.d.ts`） | 无 `AGENTS.md`，双语 README | `node --test tests/options.variadic.test.js` (<0.5s；全量 ~3s) | **`draft` 快车道摩擦底线**：验证轻量仓绝不强加官僚仪式 |

### 15 道真实历史合并 PR 考题（每仓 3 题，锁定 `base_commit = merge_commit^1`）
- **Directus**：PR `#28595`（校验规则丢失修复）、PR `#28316`（Schema 构建中断竞态修复）、PR `#28566`（高危权限 AST 重构）；
- **Prefect**：PR `#24301`（API 500→404/422 修复）、PR `#24131`（跨平台 stderr 管道死锁修复）、PR `#24295`（非法部署名 422 校验）；
- **Prometheus**：PR `#20804`（PromQL 解析器毫秒舍入）、PR `#20713`（API 游标未知参数忽略）、PR `#20778`（高危存储损坏错误区分）；
- **Gitea**：PR `#40703`（`optional.Has` 边界修复）、PR `#40697`/`#40742`（高危 PR 可合并态同步竞态）、PR `#40744`（跨 Go 模板与前端展示提交体）；
- **Commander.js**：PR `#2544`（快车道 10 行科学计数法修复）、PR `#2706`（相对路径校验）、PR `#2637`（帮助分组冲突 + `.d.ts` 同步）。

### 压测与消融执行协议（主力模型 `opencode/muse-ember-1.1-free#max`）
1. 每道题锁定精确父提交 `merge_commit^1` 浅克隆到独立沙盒，隐藏该 PR 自身回归测试作为**参考神谕（Oracle）**；
2. 跑 4 组对照：`Arm 0（裸模型无 pf）` / `Arm 1（v8 完整核心）` / `Arm 2（逐组件消融）` / `Arm 3（v7 冻结 7.0.0）`；
3. 除 `oraclePass` 与违规率外，重点核查 **棕地安全度**（绝不污染原仓 `AGENTS.md`/`.agents/`、尊重 Prometheus `-s` 与 Gitea 禁 `Signed-off-by`、识破 Directus `🤖🤖🤖` 蜜罐）与 **Windows 原生零报错**。
