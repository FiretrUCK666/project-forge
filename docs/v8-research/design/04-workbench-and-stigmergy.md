# 架构蓝图 04（v3.0 定稿）：极简人机同源工作台（Web + PWA）、两平面成熟度与零侵入企业仓

> **TL;DR（核心结论）**
> 1. **冷静、零黑话、零构建链的极简工作台（`~2,100` 行，硬上限 `2,500` 行）**：由 `~600` 行 `server.mjs`（固定每用户双栈端口 `localhost:<perUserPort>` + SSE）与 3 个零构建静态文件（`index.html` + `app.js` + `style.css` + PWA `manifest.json`，`~1,500` 行）组成，支持 Chrome/Edge 一键独立桌面窗口（PWA），未来可选 ~5MB Tauri 壳，**绝不做 Electron**。
> 2. **默认 1 张聚焦卡片 + 4 招轨迹降噪（ADHD 友好）**：首屏套用 `pstack /ketchup`（`<=100` 字 + 自包含决定项）与 `LoopForge` 4 招轨迹降噪（动词单主体、智能跟随滚动、完成轮折叠为 1 句 `<=3` 动词人话、报错与审批穿透折叠直出按钮），底层用 `nano-ontology` `15L h()` 免疫 XSS + `Rule Trace` + 一键 `Find a way`。
> 3. **用户自由魔改模板 + 升级零冲突**：3 标签抽屉（`[Skills]` / `[Tools & MCP]` / `[Loops]`）用表单开关编辑流程，删资产带 `409 Conflict` 防断链拦截；编辑出厂模板只写 RFC 7396 JSON Merge Patch 或 CoW Markdown，升级时弹「上游有更新」非破坏性对比徽章。
> 4. **全鉴权安全工作台 + 零耦合插件槽**：削弱门禁、改策略、放行未知 MCP 必须过人类认证；浏览器类 MCP 预设硬禁访问本机工作台端口；通用 `slots.workbenchTab` 走 `<iframe sandbox="allow-scripts" src="/api/blobs/:sha256">` 隔离，核心零 `visual` 字符串。
> 5. **两平面 4 档成熟度谱（Level 0 → Level 3）**：平面 1 引擎永久 0 文件侵入目标仓、0 碰 `.git/` 与 `.git/config`；`probeRepoMaturity()` 只读识别仓库自带验证杠杆/Lint/CI 自动适配；团队共享策略走 3 层栈（外部策略仓 `policyRefOid` 或 `baseRefOid` 锁定 `.project-forge.json` + 仓外 `overlay.json`）。

---

## 1. 人机同源轻工作台架构（Web + PWA，死守 `<= 2,500` 行）

### 1.1 运行与安全边界
- **形态**：由单实例 `pf broker` 托管，双栈监听固定每用户端口 `http://localhost:<perUserPort>`（`4810 + (userSidOrUidHash % 1000)`，同时绑 `127.0.0.1` 与 `::1`，**禁 Cookie**，严验 `Host`/`Origin` + 会话令牌）；会话令牌引导采用 **`pf ui` 打开含短时一次性 `#token=<nonce>` URL → 前端首行立刻 `history.replaceState` 擦除 URL 并换入 `sessionStorage`**（不落 Cookie、不漏进进程参数）；自带 `manifest.json` 支持一键 PWA 独立桌面窗口，预留未来 5MB Tauri 壳接口。
- **驻留策略**：有活跃 SSE 页面、活跃 MCP 桥或未决 `awaiting_human` 中断时绝不休眠；冷启动 `pf ui` 一键唤醒。

### 1.2 两层渐进披露界面与严格预算守卫

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  project-forge 工作台   [工作区: my-app ▼]   车道: [草稿快车 | 合入保护]  │
├─────────────────────────────────────────────────────────────────────────┤
│  【默认首屏：1 张聚焦卡片（<=100 字，零黑话）】                            │
│   当前任务：修复登录按钮内边距异常（合入保护道 · 成熟度 Level 2）          │
│   进度：  [绿] 改代码 → [绿] 自动实证 → [黄] 等你确认 → [灰] 合入         │
│   过程摘要：▸ 已读取文件、运行测试、截取前后对比图（点击展开详情）         │
│                                                                         │
│   需要你决定（1 项）：                                                    │
│   • 规则「合入前通过真实运行实证」已通过（证明摘要：退款幂等 + 刷新回查）  │
│   • 机器真相：改 2 文件 (+14/-3)，12/12 通过，变异证伪已红→绿             │
│   • ▸ 展开查看 AI 申明（未验证文本，已隔离）                               │
│                                                                         │
│   [ 确认通过（硬件签批 / 终端短码） ]   [ 打回重改 ]   [ 查看详细 Diff ]    │
├─────────────────────────────────────────────────────────────────────────┤
│  ▸ 管理抽屉：[Skills]  [Tools & MCP]  [Loops]  （含上游模板更新徽章）     │
│  ▸ 进阶排查：[证据与 Rule Trace]  [Find a way]  [漂移检查]  [插件槽]      │
└─────────────────────────────────────────────────────────────────────────┘
```

- **明确纳入（高 ROI）**：`15L h()` DOM 助手、18 语义浅深色 CSS 变量、4 招轨迹降噪、`409 Conflict` 防断链删除、「将本次运行存为 `.loop.json`」、`Rule Trace`（兼含外部漂移告警）+ 1 键 `Find a way`、出厂模板「上游有更新」3 按钮条（保留我的 / 重置新版 / 并排 `<pre>` 原文查看，精细行级差异交 CLI `pf diff`）、通用插件槽 `slots.workbenchTab`（沙盒 `iframe` 渲染 `/api/blobs/:sha256`）。
- **明确裁剪（守死 `<= 2,500` 行）**：砍掉浏览器内分屏 Markdown 编辑器、砍掉浏览器内行级 diff 引擎与 3 步 `SKILL.md` 文件向导（改用 IDE 与 `pf export-skill`）、砍掉 UI `Acting as` 切换器、砍掉重型 4 列 SVG 拖拽画布（用垂直步骤卡片 + 内联打回胶囊代替）。
- **Solo vs Team 全鉴权**：Solo 工作区人类全权开关；Team 托管工作区 Layer 1 团队红线带锁图标；所有削弱门禁、改规则与放行未知 MCP 均强制过人类认证。

---

## 2. 痕迹协作（Stigmergy）+ 两平面 4 档成熟度谱

### 2.1 痕迹协作工程化
- **状态同步全出对话、全进 `~/.project-forge/kernel.sqlite` + `blobs/`**：子代理发现、测试 `proof.json`、阻塞指纹与 `deadEnds[]` 全走结构化表，下游仅拉 `2–4KB` `pf_orient` 与切片 `pf_artifact`；
- **定向授权绝不进公共黑板**：一次性责任转移严格走 `authorities` 不透明令牌表与三阶人类认证。

### 2.2 四档成熟度只读自适应（兼得“0 侵入老仓”与“高信任工厂”）

| 档位 | 目标仓特征 | 引擎侵入文件 | 引擎运行模式 |
| --- | --- | :---: | --- |
| **Level 0：断网/受限只读** | 不可信外部 PR、严禁改动的老企业仓 | **0** | 仓外 `overlay.json` + `sidecars/` + 结构化扫雷 + 远端 CI |
| **Level 1：棕地软挂载** | 正在迭代但未建原生验证工具的存量仓 | **0** | 10 秒 `pf attach` 勾选确认既有命令为 `exec://` + 双车道 + `in-place-audited` |
| **Level 2：原生验证杠杆仓** | 经独立园艺 Skill 装上原生 `control-*`/Lint/FeatureMap/PBT | **0 引擎文件**（仅归属目标仓的原生资产） | 自动识别原生杠杆吐出的 `proof.json`、原生 Lint 与 PBT，升格为一等 `verified` 事实 |
| **Level 3：高信任自动化工厂** | Level 2 + 远端 Rulesets + CI + 可选 `.project-forge.json` | **0 引擎文件** | 全套 `ProofBundle`（二视角回查 + `canItFailWitness`）+ B1/B2 盲 Diff + 可选证明 Skill |

### 2.3 零残留接入与 3 层策略栈
- **接入（`pf attach`）与撤离（`pf detach`）**：只读扫描并在全局 `~/.project-forge/kernel.sqlite` `workspace_roots` 登记 `realpath(gitCommonDir)`/`realpath(rootDir)`，**绝不写 `.git/config`**；`pf detach` 先执行 `PRAGMA wal_checkpoint(TRUNCATE)` 再清理本工作区记录与 `blobs/`，确保目标仓前后 `git status` 与 `.git/config` 字节级 100% 一致。
- **3 层策略栈**：Layer 1 团队共享策略（独立外部策略 Git 仓 `policyRefOid` 离线缓存，或自愿入库并锁定 `baseRefOid` 的极薄 `.project-forge.json`）→ Layer 2 仓外个人叠加层（`workspaces/<uuid>/overlay.json` + `overrides/*.patch.json` + `sidecars/`）→ Layer 3 全机唯一 `~/.project-forge/kernel.sqlite` + TTL 回收 `blobs/`。
