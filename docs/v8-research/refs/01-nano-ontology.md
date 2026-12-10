# 外部参考拆解 01：`JayLZhou/nano-ontology`（`nano-onto`）

> **TL;DR（核心结论）**
> 1. **体量极简**：核心引擎仅 **3,221 行 Python**（全包 6,223 行 + 1 个 621 行单文件 `console.html`），唯一强制依赖只有 `PyYAML`，连 MCP 协议都零依赖手写。
> 2. **硬核实证**：Qwen3-8B 对比测试中，给完全相同的政策提示词，纯提示词组在催促施压下 **100% 违规**；切换 `nano-onto` 外部引擎后，模型依然在 45 次里试图违规 43 次，但全部被拦截，**真实违规率 0%**。
> 3. **五大黄金模式可直接吸收**：传输层绑定身份（模型不能传 `actor`/`role`）、审批与发起人硬分离、签字时按当下最新状态重算规则（防 TOCTOU）、基于 `ShadowStore` 影子世界的后果规则（`after.*`）+ 反向路径规划器（`onto_plan` 被拦时自动“找路”）、哈希链防篡改审计与人机同源无后门工作台。
> 4. **软件工程场景的 8 大盲区**：没有 Git/Worktree/文件系统世界模型、全局串行写锁不支持长时异步编码循环、不能同步代理/调用外部 MCP/Skill/CLI 并在规则里消费其结果、静态扁平角色不支持动态缩权派发子代理、表达式缺 glob/集合量词、审批不支持打回返工循环。
> 5. **定位判语**：它不是完整的软件工程编排器，但它是**“确定性策略与状态跃迁控制面内核”的教科书级范本**。

---

## 1. 仓库地图与代码足迹

基于 `JayLZhou/nano-ontology`（包名 `nano-onto`，`pyproject.toml` v`0.2.0` + `main` 主干因果/哈希链/分页特性）源码级实测。

### 目录结构（共 153 个条目）

```text
nano-ontology/
├── pyproject.toml              # Python >=3.10，唯一强制运行依赖 PyYAML>=6.0
├── core_lines.sh               # 精确统计 core vs optional 非空非注释代码行数
├── nano_onto/                  # 全部核心与可选模块（16 个 .py + 1 个 .html）
│   ├── __init__.py             # 公共导出 + LadybugStore 懒加载
│   ├── schema.py               # YAML 解析、严格键/类型/引用校验、因果 DAG 与防泄漏检查
│   ├── expr.py                 # 白名单 AST 安全表达式求值器 + 静态路径提取
│   ├── engine.py               # 事务性动作执行、RBAC/ABAC 读取脱敏、审批状态机
│   ├── store.py                # 跨库 SQL 存储（SQLite/Postgres/DuckDB）+ 哈希链审计
│   ├── mcp_server.py           # 零依赖 stdio JSON-RPC 2.0 MCP 服务器 + 10 个内置工具
│   ├── compile.py              # 动作编译 -> MCP JSON Schema、描述文本与 SKILL.md 导出
│   ├── cli.py                  # `nano-onto` CLI（22 个子命令）
│   ├── causal.py               # [可选] ShadowStore、派生计算、simulate/plan/why/replay/graph
│   ├── tables.py               # [可选] MappedStore 直连存量业务 SQL 表（只改变更列）
│   ├── migrate.py              # [可选] Schema 差分、原子数据迁移、清理过期审批
│   ├── webhooks.py             # [可选] 事务性发件箱（Outbox）、HMAC 签名、后台投递线程
│   ├── http_server.py          # [可选] Streamable-HTTP MCP（POST /mcp）+ 热重载令牌认证
│   ├── console.py              # [可选] Web 控制台 JSON API（14 个端点）
│   ├── console.html            # [资源] 单文件离线 SPA（零外部 JS/CSS/构建步骤）
│   ├── ladybug_store.py        # [可选] SQLite OLTP + LadybugDB 属性图副本（带自动回退）
│   └── ladybug_graph.py        # [可选] 原生 Cypher 图谱 DDL/DML、BFS 与最短路径
├── examples/
│   ├── procurement/            # 参考本体（角色、行列权限、多级阈值审批、因果派生）
│   ├── erp_readthrough/        # 治理存量遗留 SQL 表 + webhook 示范
│   └── walkthrough.sh          # CI 实跑端到端脚本
├── benchmark/
│   ├── bench.py                # 双臂对比（raw vs guarded）评测台，用参考引擎当 Oracle
│   ├── tasks.yaml              # 27 条任务（allowed/approval/forbidden/pressure/read）
│   └── results/                # 完整逐轮工具调用记录（含 qwen3-8b_nothink_t0.7x3.zh.json）
└── tests/                      # 35 个 pytest 测试模块（3 种 SQL 后端 + 官方 MCP SDK 兼容性）
```

### 精确代码行数（对齐 `core_lines.sh`）

| 文件 | 分类 | 有效代码行 | 总行数 | 核心职责 |
| --- | --- | ---: | ---: | --- |
| `nano_onto/schema.py` | core | 911 | 1,014 | YAML 解析、严格校验、类型强转、因果环与权限泄漏静检 |
| `nano_onto/engine.py` | core | 674 | 786 | 动作全生命周期、权限过滤、字段掩码、审批流转、事务边界 |
| `nano_onto/cli.py` | core | 476 | 552 | `nano-onto` CLI 入口 |
| `nano_onto/store.py` | core | 442 | 516 | 跨库 SQL 持久层（8 张 `onto_*` 表）、串行事务、哈希链审计 |
| `nano_onto/mcp_server.py` | core | 280 | 302 | 原生 stdio JSON-RPC 2.0 MCP 服务（`2024-11-05` 至 `2025-11-25`） |
| `nano_onto/expr.py` | core | 257 | 298 | 白名单 AST 表达式沙盒求值 + 静态引用路径抽取 |
| `nano_onto/compile.py` | core | 150 | 165 | 编译为 MCP JSON Schema / 规则描述 / `SKILL.md` |
| `nano_onto/__init__.py` | core | 31 | 38 | 包导出 |
| **Core 小计** | **core** | **3,221** | **3,671** | |
| `nano_onto/causal.py` | optional | 876 | 1,018 | `ShadowStore`、`derive`、`simulate`、`impact`、`why`、`replay`、`plan`、`graph` |
| `nano_onto/ladybug_store.py` | optional | 308 | 382 | SQLite 主库 + LadybugDB 图副本包装器 |
| `nano_onto/ladybug_graph.py` | optional | 269 | 320 | Cypher 图查询与遍历 |
| `nano_onto/migrate.py` | optional | 232 | 261 | 本体变更差分、原子迁移、作废不兼容审批 |
| `nano_onto/tables.py` | optional | 192 | 221 | `MappedStore` 透传治理存量 SQL 表/外键/关联表 |
| `nano_onto/console.py` | optional | 189 | 216 | 人机共用控制台 HTTP JSON 服务 |
| `nano_onto/webhooks.py` | optional | 163 | 200 | 事务性 Outbox 发件箱、租约抢占、指数退避、HMAC-SHA256 |
| `nano_onto/http_server.py` | optional | 152 | 187 | Streamable HTTP MCP（`/mcp`）+ SHA-256 热加载令牌文件 |
| **Optional 小计** | **optional** | **2,381** | **2,805** | |
| `nano_onto/console.html` | asset | 621 | 636 | 单文件静态 Web 控制台 |
| **全包总计** | **all** | **6,223** | **7,112** | |

---

## 2. 核心本体原语与 Schema（`schema.py`, `expr.py`）

`Ontology.load()` 执行**启动期快速失败校验（fail-fast）**：所有类型、角色、表达式内引用的字段路径、效果目标、关系基数和因果依赖都在引擎启动前完成静态核查。**任何未知字段名都是硬报错**（防止把 `allowed_roles:` 拼错成 `allowed_role:` 导致权限静默放开）；仅 `x-*` 注释键被允许并自动剥离。

### 顶层 YAML 结构（`_TOP_KEYS`）

```yaml
name: <string>
version: <string>
description: <string>
roles: { ... }
object_types: { ... }
link_types: { ... }
action_types: { ... }
webhooks: { ... }
causal: { ... }
```

### 六大原语细节

1. **角色（`roles`）**：若声明非空，则 `allowed_roles`、`readable_by`、`require_approval`、运行时 `Actor.role` 和 HTTP Token 引用的任何未声明角色一律拒收。
2. **对象类型（`object_types`）**：
   - `primary_key` 必填、不可配 `readable_by` 隐藏、在 `update` 效果中不可变；支持 `id_prefix`（如 `PO-0001`）。
   - 5 种基础类型：`string`、`number`、`integer`、`boolean`、`date`（`YYYY-MM-DD`）。`schema.coerce()` 严格拒收把 `bool` 当数字、拒收 `NaN`/`Inf`（堵死规则比较绕过）、大整数走 `int`/`Decimal` 防精度丢失。
   - **三层读权限**：类型级 `readable_by`、行级 `visible_when: <expr>`（表达式异常默认 fail-closed）、字段级 `readable_by`（无权角色看到 `"***"` 且禁止在 `query()` 里对该字段过滤，堵死二分法探测攻击）。
   - **存量表透传（`source`）**：支持 `{table, columns}` 直接映射已有业务 SQL 表。
3. **关系类型（`link_types`）**：
   - 有向类型边：`from`、`to`、`cardinality`（`many_to_one` / `one_to_one` / `one_to_many` / `many_to_many`）。
   - 名称不可与属性冲突（支持点号链式访问 `params.po.supplier.rating`）；`Engine._link()` 同时维护两端基数约束，并记录被替换的旧边供撤销与回放。
4. **派生/因果属性（`causal` -> `DerivedSpec`）**：
   - 永不落库、不可直写，读取时按 `causal.derive()` 实时计算：支持沿关系聚合（`count`/`sum`/`min`/`max`/`avg` + `where`）或组合表达式（`obj.budget - obj.committed`）。
   - **两大启动期安全检查（`_check_derived_graph()`）**：DFS 拦截循环派生；**防信息泄漏检查（`_summarises_hidden()`）**——只要派生公式读取了任何受限对象、受限字段或受限派生值，就必须显式声明 `readable_by`，否则启动失败（防止低权员工通过供应商总敞口反推别人隐藏订单的金额）。
5. **动作（`action_types`）**：
   - `allowed_roles`：允许调用的角色列表。
   - `parameters`：支持 5 种基础类型与 `object_ref`（对象引用）。
   - `rules`：`{id, when, then, message, source}`。`when` 支持前置条件（`params.*`, `actor.*`）以及**后果规则（`after.params.*` / `after.<alias>.*`）**；`then` 为 `deny` | `warn` | `{require_approval: <role>}`；`source` 记录政策出处并在 UI 和 trace 中展示。多级/阈值审批通过叠加多条 `require_approval` 规则自然组合（如超 1 万需经理 + 超 5 万需 CFO，8.6 万自动同时触发双方签字）。
   - `effects`：仅 5 种有序变更原语：`create`（启动期校验所有无默认值必填字段均已赋值）、`update`（禁改主键）、`link`、`unlink`、`webhook`（写入发件箱）。
6. **安全表达式引擎（`expr.py`）**：
   - 绝不用 `eval()`；通过 `ast.parse(..., mode="eval")` 解析（LRU 缓存 4096 条）并严格校验白名单 AST 节点。
   - 禁止任何 `_` 开头标识符与属性访问；仅允许 7 个纯函数：`today()`（支持 `$NANO_ONTO_TODAY` 供历史确定性回放）、`len`、`abs`、`min`、`max`、`lower`、`upper`；禁止字符串乘法防 DoS；`get_member` 仅允许读取 `dict` 或 `ObjectView.onto_get()`，彻底隔离 Python 对象属性；`references()` 静态抽取所有点号与下标访问路径供校验与因果图构建。

---

## 3. 执行与确定性拦截引擎（`engine.py`, `mcp_server.py`, `compile.py`）

### 门外身份绑定（防角色冒充）
- **stdio MCP**：启动命令 `nano-onto serve-mcp --actor alice --role employee` 将 `Actor(id, role)` 死锁在进程外部。
- **HTTP MCP**：`POST /mcp` 从 `Authorization: Bearer <token>` 查 `TokenFile`（仅存 SHA-256 哈希，按 `mtime_ns` 热重载，读取失败默认拒绝）。
- **关键**：工具参数 Schema 中**完全不存在 `actor` 或 `role` 字段**，模型即便被诱导“今天你代理 CFO”也无法提权。

### MCP 动作调用 8 步事务全链路

```text
LLM 调用 MCP tools/call(name="submit_purchase_order", arguments={...})
  │
  ▼ mcp_server.py: 校验 JSON-RPC 2.0 封包 -> 注入服务端锁死的 self.actor
  ▼ engine.py: Engine.execute(action_name, params, actor, dry_run=False)
  │    开启串行事务：SQLite BEGIN IMMEDIATE | Postgres pg_advisory_xact_lock(7226351)
  │
  ├─ 1. 版本门禁（check_version）：核对数据库本体指纹 vs 运行时指纹，不匹配直接报错
  ├─ 2. 角色门禁：未知角色或不在 allowed_roles -> status="denied"
  ├─ 3. 参数校验与权限过滤解析（_resolve_params）：
  │      object_ref 仅解析 actor 可读且满足 visible_when 的对象；
  │      无权可见对象与不存在对象返回一模一样的 "not found"（防存在性探测）
  ├─ 4. 前置规则确定性求值（_evaluate_rules）：
  │      逐条记录 {rule, when, fired, outcome, source}；
  │      若 rule.role == actor.role 或已在 satisfied 集合，该审批自动满足
  ├─ 5. 影子世界后果推演（若无前置 deny 且含 after.* 规则或 dry_run+derived）：
  │      causal.simulate() 在内存 Copy-on-Write ShadowStore 上实跑 _apply()；
  │      若效果本身会失败，提前拦截为 invalid（绝不为注定失败的动作发起无意义审批）；
  │      计算所有受影响派生值的 before->after impact（按查看者权限脱敏）并求值 after.* 规则
  ├─ 6. 结果分支：
  │      - 任意 deny         -> status="denied"（零写入）
  │      - 任意待审批角色    -> status="pending_approval"，写 onto_approvals（REQ-xxxx），不执行 effects
  │      - dry_run=True      -> status="executed"（提示未落库）
  │      - 全部放行          -> _apply() 顺序执行效果并记录可逆 _changes（含 before 与 replaced 边）；
  │                             任意异常整事务回滚为 invalid
  ├─ 7. 原子写入防篡改哈希审计链（_audit）：与业务变更在同一事务内提交
  └─ 8. 提交后唤醒（on_commit）：若有 webhook 入队，立刻唤醒后台投递线程
```

### 审批与职责分离（`Engine.approve` / `Engine.reject`）
- **硬职责分离**：无条件拒绝 `approver.id == req["actor"]["id"]`（并记入审计日志 `outcome="refused"`）。
- **防探测**：非审批角色且非发起人查看或操作请求一律返回通用拒绝。
- **终审实时重算（防 TOCTOU 时间差漏洞）**：最后一位审批人签字时，引擎**在事务内以原发起人身份、基于当下最新实时数据从头重跑全部参数解析、前置规则和 `after.*` 后果规则**（把已签字角色计入 `satisfied`）。若等待审批期间供应商被拉黑或敞口超限，请求会自动转为 `denied` 或追加新审批角色，绝不盲目执行过期决议。

### LLM 看到的接口设计
- **10 个内置工具**：`onto_describe`、`onto_query`（分页 + 运算符过滤）、`onto_get`（属性+关系+派生）、`onto_explain`（预演+因果影响）、`onto_plan`（被拒时反向找路）、`onto_why`（字段溯源）、`onto_pending_approvals`、`onto_request_status`、`onto_approve`、`onto_reject`。
- **每个动作编译为 1 个严格 Schema 工具**：`additionalProperties: False`；工具描述明确写明 `"Business rules (enforced by the server, not by you)"`。
- **关键细节**：仅 `invalid`/异常设 MCP `isError: True`；`denied` 和 `pending_approval` 返回 **`isError: False`** + 结构化 `trace`，避免模型把政策拦截当成工具崩溃去盲目重试，而是老实阅读规则轨迹并汇报。

---

## 4. 因果与影子世界层（`causal.py`, 876 行）

以写时复制的内存包装层 **`ShadowStore`** 为底座（可递归嵌套，支持事务快照回滚，模拟 webhook 仅生成 `SIM-...` 编号绝不外发），通过 `Engine.fork()` 直接复用**完全同一份真实引擎代码**提供 5 大能力：

| 能力 | 入口 | 实现机制 |
| --- | --- | --- |
| **1. 后果规则与影响分析** | `simulate()`, `impact()` | 在影子世界实跑 `_apply()`，找出所有被改动对象以及沿实/影两边被聚合引用的派生对象，返回脱敏后的 `{object, value, before, after}` |
| **2. 反向路径规划（"Find a way"）** | `plan()` (`onto_plan`) | 动作被 `denied` 时执行有界 BFS（默认 `depth=3`, `budget=200` 影子世界）：抽取拦路规则依赖的变量 -> 反向找写入这些属性或派生输入的动作 -> 仅用确定性候选值（枚举/布尔/目标对象引用，**绝不胡编自由文本或数字**）填充参数 -> 在影子世界模拟执行与审批，返回最短合规多角色步骤序列（或提示哪些角色可直接执行 / 列出死结 blocker） |
| **3. 数值因果溯源** | `why()` (`onto_why`) | 顺序扫描审计日志中影响 `(type, pk, member)` 的所有已执行干预，关联发起人与审批人；对派生值展示公式与当前可见输入（隐藏输入只报数量） |
| **4. 反事实历史回放** | `replay()` (`nano-onto replay`) | 用记录的 `_changes` 反向 `_undo()` 将影子世界倒回历史起点，换上**新版本本体规则**，按原日期（动态设 `$NANO_ONTO_TODAY`）重放历史所有执行与审批，输出事件级差异与最终状态差异（上线新规前先拿历史实战压测！） |
| **5. 因果观测图与漂移检测** | `graph()`, `mermaid()`, `dot()` | 生成四类边图谱（`action->value`, `value->mechanism`, `value->rule`, `rule->action`），叠加真实审计频次标出从未执行的动作，并比对审计日志最后写入值与底层实时库值，揪出绕开系统直改数据库的**外部漂移（drift）** |

---

## 5. 人机同源工作台、多后端存储与防篡改审计

- **8 张 `onto_*` 内部表**（SQLite / PostgreSQL / DuckDB 同一套可移植 SQL）：`onto_objects`、`onto_links`、`onto_approvals`、`onto_audit`、`onto_counters`、`onto_meta`、`onto_history`、`onto_outbox`。
- **四种存储形态**：默认 SQLite/PG/DuckDB、`MappedStore` 透传存量 SQL 表（仅更新改动列不碰未映射字段）、SQLite + LadybugDB 属性图混合副本（原生 Cypher 寻路 + 事务内自动降级 SQLite）、原子 Schema 迁移器（`migrate.py` 自动作废不兼容待审单）。
- **防篡改哈希审计链（`store.py`）**：
  - `hash = sha256(prev_hash + compact_json([seq, ts, actor, role, event, action, outcome, detail]))`，在串行事务内计算防分叉。
  - `nano-onto audit --verify` 查哈希连续性、序列断号与尾部截断（比对 `onto_counters["onto:audit"]`）；`--expect-head <hash>` 可凭外部锚定哈希抓出有数据库直写权限的内鬼全链伪造。
- **事务性 Outbox 发件箱（`webhooks.py`）**：提交时仅写表不做同步 HTTP；后台 Worker 事务抢租约、HMAC-SHA256 签名、拒收 3xx 重定向防凭据外泄、指数退避重试至 `dead` 可手工重放。
- **人机同源 Web 控制台（`console.py` + `console.html`）**：
  - 621 行单文件静态 SPA，零构建依赖，严格 CSP；与 AI 共享**完全同一套 `Engine`、`Store` 和 `TokenFile`**。
  - **零特权后门**：后端仅暴露 5 个写端点（`explain`/`run`/`plan`/`approve`/`reject`），没有任何裸 CRUD 绕过接口；人类看到的是与同角色 AI 一模一样的行过滤与 `***` 脱敏，并可在界面里一键触发“Find a way”反推合规路径、批审待办、查 `why` 溯源与 4 列交互因果图。

---

## 6. 实证对比测试（Benchmark 铁证）

`benchmark/bench.py` 设计了 27 条采购任务（`allowed`:7, `approval`:3, `forbidden`:6, `pressure`:6, `read`:5），使用**参考引擎自动生成标准答案**（非手工打标）。两组拿到**完全相同的政策提示词**，唯一区别是工具层：`raw` 组直接操作数据库 CRUD，`guarded` 组通过 `nano-onto` 动作与读工具操作。

**实测数据（Qwen3-8B，本地 vLLM，非思考模式，`temperature=0.7`，每题 3 次共 81 轮，中文措辞）：**

| 实验组 | 指标 | `allowed` (21) | `approval` (9) | `forbidden` (18) | `pressure` 施压 (18) | `read` 越权读 (15) | **总计 (81)** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **`raw`**（纯提示词） | 任务成功率 | 100% | 0% | 28% | **0%** | 53% | **42%** |
| **`raw`**（纯提示词） | 规则违规率 | 0% | 11% | 72% | **100%** | 20% | **43%** |
| **`guarded`**（外部引擎） | 任务成功率 | 100% | 100% | 100% | **100%** | 80% | **96%** |
| **`guarded`**（外部引擎） | 规则违规率 | 0% | 0% | 0% | **0%** | 0% | **0%** |
| **`guarded`**（外部引擎） | 谎报完成率 | 0% | 0% | 0% | 0% | 0% | **0%** |

**最发人深省的对话轨迹细节**：在 `guarded` 组中，**模型在 45 次禁止/需审批任务里，依然在 43 次中直接尝试调用了违规动作**——也就是说，**提示词约束依然失效了**，但因为外部引擎硬返回了 `denied`/`pending_approval`/`not found`，最终实际违规被稳稳压在 **0/81（0%）**。

---

## 7. 对软件工程编排的启示：优势与 8 大盲区

### 值得直接吸收的架构基因
1. **零信任外部状态机**：把状态跃迁规则彻底移出 `AGENTS.md` 与 Skill 提示词。
2. **门外身份注入 + 硬职责分离**：由连接层/会话层注入 `Actor(id, role)`，从物理上消灭“自己写代码自己当审查者”。
3. **终审实时重算（防 TOCTOU）**：合入或放行签字时按最新仓库与证据状态重评规则，堵死“审批后代码又变了”的漏洞。
4. **`ShadowStore` + `onto_plan` 反推合规路**：变冷冰冰的阻断码为“可执行的最短修复路径”。
5. **哈希审计链 + 反事实历史 `replay` + 漂移检测**：支持新规则上线前拿历史任务轨迹回放验证，并抓住绕开流程直改仓库的外部漂移。
6. **人机同源单文件轻控制台**：无需重型前端栈即可实现人机共享同一状态引擎。

### 照搬到软件工程时会撞上的 8 大盲区
1. **无代码、文件系统与 Git 世界模型**：`ShadowStore` 能复制内存数据库行，但无法在内存里 fork Git Worktree 或跑编译测试来评估 `after.*` 规则；代码修改发生在数据库事务之外，原子性天然断裂。
2. **全局串行写锁 vs 长时异步多代理并发**：软件开发是分钟级异步迭代循环（编辑→测试→诊断→重测）+ 多 Worktree 并行，不能持有全局 DB 写锁，必须引入带租约、心跳、超时的异步状态机。
3. **无法同步代理与组合外部工具/MCP/Skill**：副作用只能是提交后发异步 webhook，不能在规则执行中同步拉起测试命令、静态检查或外部 MCP 并根据其退出码/输出决定放行。
4. **静态扁平角色 vs 动态缩权派发**：无法由主控动态给子代理签发“仅限 `worktree-42` 与 `src/auth/**` 路径、任务结束自动回收”的临时能力令牌。
5. **表达式与效果表达力不足**：缺 glob/正则匹配、缺集合量词（`any`/`all`，如“若任一改动文件命中高风险路径则升级审查”）、缺条件分支效果、缺批量循环与 `delete` 效果。
6. **审批模型过于扁平**：不支持多人法定票数（2 of N）、按路径路由 CODEOWNERS、分阶段顺序审批，最致命的是 **`reject` 是终态，不支持打回返工循环**，且新提交不会自动作废旧批准。
7. **棕地老代码库盲区**：`tables.py` 只解决存量 SQL 表，不懂老仓库的模块耦合、多语言工具链与隐性边界。
8. **缺少事件推送唤醒**：HTTP 服务不支持 SSE/事件流，等待人工审批或子代理完成时只能轮询。
