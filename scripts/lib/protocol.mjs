/**
 * protocol.mjs —— 标记语法与全仓共用常量的唯一实现。
 *
 * 这个文件只回答两件事：
 *   一、本 skill 在别人的文件里留下的标记长什么样、怎么读、怎么剥；
 *   二、哪些东西是「旧版留下的」——只为了如实报告，不为了解释。
 *
 * 为什么标记语法必须是单一实现：它同时被四个脚本读写（compose 写、review 判、
 * handoff 找、preflight 验）。四处各写一份正则，改一处就有一条路径静默失效，
 * 而失效的表现是「明明有标记却说干净」——那会把不可逆动作变成默认动作。
 */

import { COMMON_SKIP_DIRS, LIKELY_DEFAULT_BRANCHES, isMacMetadataName, isMacOsJunkPath } from '../../kit/skills/lib/git-core.mjs'
import {
  UNIFIED_SKILL_NAMES,
  discoverCustomSkills,
  discoverKitSkills,
  discoverKitSkillsDetailed,
  parseSkillFrontmatter,
} from '../../kit/skills/lib/skill-discovery.mjs'
import { scanLines } from '../../kit/skills/lib/markdown-scan.mjs'

export {
  COMMON_SKIP_DIRS,
  LIKELY_DEFAULT_BRANCHES,
  UNIFIED_SKILL_NAMES,
  discoverCustomSkills,
  discoverKitSkills,
  discoverKitSkillsDetailed,
  parseSkillFrontmatter,
}

/**
 * 三态结论与「工具产物归属」两套契约的唯一真相源住在 `kit/skills/lib/`：
 * 它们是**被更多脚本共用**的那一份（勘察、体检、流转、审查四个方向都要读），
 * 而 `scripts/lib/` 只承载首次配置与升级专用逻辑。这里重导出，让安装期脚本
 * 与运行时脚本读同一份实现——两份实现会给出两个答案，而错的那个通常静默。
 */
export {
  failedVerdict,
  isOk,
  mergeVerdicts,
  needsAttention,
  okVerdict,
  unavailableVerdict,
  VERDICT_STATES,
  verdictFromError,
  verdictLabel,
} from '../../kit/skills/lib/verdict.mjs'

import {
  assessAgentsBudget,
  extractMarkerBody,
  isInlineMarkerExample,
  parseBeginMark,
  scanManagedMarkers,
} from '../../kit/skills/lib/tool-owned.mjs'

export {
  AGENTS_COMPACT_RECOMMENDED_BYTES,
  AGENTS_MANAGED_MAX_BYTES,
  AGENTS_MANAGED_WARN_BYTES,
  AGENTS_MAX_BYTES,
  AGENTS_WARN_BYTES,
  KIT_SKILL_MAX_BYTES,
  KIT_SKILL_WARN_BYTES,
  USER_FILL_REGION_IDS,
  assessAgentsBudget,
  hasRealContent,
  isToolOwnedPath,
  isToolSkeletonFile,
  isUserExtensionSlot,
  measureAgentsManagedBreakdown,
  normalizeRelPath,
  parseBeginMark,
  parseMarkerLine,
  projectOwnedPaths,
  scanManagedMarkers,
  TOOL_OWNED_PREFIXES,
  TOOL_SKELETON_FILES,
  USER_EXTENSION_SLOTS,
} from '../../kit/skills/lib/tool-owned.mjs'

/** 标记里的命名空间。所有标记都以它开头。**写入与读取都从这里取**，不各写一遍字面量。 */
export const NS = 'project-forge'

/**
 * 标记的三类用途。**只有这三类**，新增一类要同时改这里的解析、review 的判据、
 * handoff 的处置表与 `references/handoff.md`——那四处是同一个协议的四张脸。
 *
 * - `generated`：这份文件是从本 skill 的模板起步的。文件本身是项目自己的，标记只说明
 *   来历。剥掉标记即可，文件保留。
 * - `begin <id>` / `end <id>`：一段由本 skill 维护的内容。`id` 取 `file`（整份文件）
 *   或一个节名（如 `构建与验证`）。刷新时只动这一段。
 * - `fill <what>`：本 skill 填不出来的东西，必须由读代码的人补。
 *
 * 这是**唯一一份**类型清单：下面 `parseMarkers` 的正则从它拼出来，而不是另抄一遍。
 * 抄一遍的后果是「加了一类但解析不认」，而它不会有任何报错——那一类标记会被静默忽略。
 */
export const MARKER_KINDS = Object.freeze(['generated', 'begin', 'end', 'fill'])

/** 旧版留下的标记。只用于报告，不解释、不生成。 */
export const LEGACY_MARKERS = Object.freeze([
  { re: /<!--\s*project-forge:kernel:(?:start|end)\s*-->/, what: '旧版内核注入标记' },
  { re: /<!--\s*project-forge:(?:managed|upgraded)\s*-->/, what: '旧版受管节标记' },
  { re: /<!--\s*pf:(?:todo|author|if|endif|include|endscaffold|scaffold|keep|needs-summary)\b/, what: '旧版条件与待填标记' },
])

/** 旧版在目标项目里留下的东西（路径 + 一句话说明；仅匹配旧版清单/账本文件，绝不误杀目标仓 adapter.json）。 */
export const LEGACY_PATH_SPECS = Object.freeze([
  { path: '.project-forge/manifest.json', kind: 'file', what: '旧版账本清单（本 skill 早期版本的归属记录）' },
  { path: '.project-forge/ledger.json', kind: 'file', what: '旧版账本文件（本 skill 早期版本的归属记录）' },
  { path: 'scripts/review-record.mjs', kind: 'file', what: '旧版落到目标项目的审查记录脚本' },
])

/**
 * 一个文件用哪种注释语法承载标记。
 *
 * **判断依据是文件能不能安全容纳注释**，不是「我想不想标它」。许可证全文没有注释语法，
 * 所以它永远不带标记——也因此它永远不被当作痕迹：一个人手里的 LICENSE 是他自己的，
 * 删许可证是不可逆的破坏，不值得为了「清干净」去冒这个风险。
 */
export function markerSyntaxFor(file) {
  const name = String(file ?? '').toLowerCase()
  if (name.endsWith('.md') || name.endsWith('.mdx')) return 'html'
  if (name.endsWith('.yml') || name.endsWith('.yaml')) return 'hash'
  return null
}

/** 从一行里取出标记正文；不是标记行返回 undefined（委托 `tool-owned.mjs` 单源）。 */
export function markerBodyOf(line) {
  return extractMarkerBody(line, NS)
}

/** 解析一份文本里的全部标记（委托 `tool-owned.mjs:scanManagedMarkers` 单源，跳过围栏与行内反引号示例）。 */
export function parseMarkers(text, file) {
  if (markerSyntaxFor(file) === null) return []
  return scanManagedMarkers(text, { ns: NS }).markers.map((m) => ({
    body: m.body,
    kind: m.kind,
    id: m.id,
    what: m.what,
    line: m.line,
    index: m.index,
  }))
}

/** 剥掉所有围栏外、非行内举例的标记行，其余字节不动。 */
export function stripMarkers(text, file) {
  if (markerSyntaxFor(file) === null) return text
  const source = String(text ?? '')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const kept = scanLines(source.replace(/\r\n/g, '\n'))
    .filter((info) => info.inFence || isInlineMarkerExample(info.line, NS)
      || markerBodyOf(info.line) === undefined)
    .map((info) => info.raw)
  return kept.join(eol)
}

/** 找出文本里的 `begin <id>` / `end <id>` 配对区间，返回 `{ regions, broken }`（委托 `tool-owned.mjs` 单源）。 */
export function markerRegions(text, file) {
  if (markerSyntaxFor(file) === null) return { regions: [], broken: [] }
  const { regions, broken } = scanManagedMarkers(text, { ns: NS })
  return { regions, broken }
}

/** 统一分解 `AGENTS.md` 受管区、用户填充区与受管外手写正文字节（委托 `tool-owned.mjs:assessAgentsBudget` 单源）。 */
export function measureAgentsBytes(text) {
  return assessAgentsBudget(text)
}

/**
 * 读取预算。这几个数写在代码里而不是文档里，因为文档里的数字没人核。
 *
 * `SKILL_MAX_LINES` 是入口的上限：入口每多一行，每一次任务都要多付一次。
 * `FULL_READ_MAX_LINES` 是一次全量任务的必读量上限（入口 + 四篇主干参考）。
 *
 * 预算定的是**上限**，不是目标。抬上限的唯一正当理由是「新加的那几行改变了判定」；
 * 仅仅因为写得更啰嗦就越界时，改的是文档，不是这个数。
 */
export const SKILL_MAX_LINES = 200
export const SKILL_MAX_BYTES = 16 * 1024
export const REFS_MAX_LINES = 2400
export const FULL_READ_MAX_LINES = 1000
export const REF_MAX_BYTES = 32 * 1024
export const REFS_TOTAL_MAX_BYTES = 144 * 1024
export const DOC_MAX_LINE_CHARS = 600

/** 一次全量任务必读的那几篇（相对 skill 根）。preflight 用它算预算。 */
export const FULL_READ_REFS = Object.freeze([
  'references/survey.md',
  'references/version-control.md',
  'references/docs-set.md',
  'references/remote-github.md',
])

/** 工程套件预算上限（与 AGENTS_* 上限同源于 tool-owned.mjs）。 */
export const KIT_SKILL_MAX_LINES = 180
export const PF_MANIFEST_SCHEMA_VERSION = 3
export const SUPPORTED_PF_MANIFEST_VERSIONS = Object.freeze([1, 2, 3])

/**
 * 唯一 `.pf-manifest.json` 架构版本校验与内存归一化入口（兼容 v1/v2/v3，下游严禁再手写 schemaVersion 分支）。
 */
export function normalizePfManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, data: null }
  }
  const ver = Number(raw.schemaVersion)
  if (!SUPPORTED_PF_MANIFEST_VERSIONS.includes(ver)) {
    return { valid: false, data: null }
  }
  if (!raw.files || typeof raw.files !== 'object' || Array.isArray(raw.files)) {
    return { valid: false, data: null }
  }
  const rawMode = raw.mode === 'thin-runtime' || raw.mode === 'vendored' ? raw.mode : undefined
  return {
    valid: true,
    data: {
      ...raw,
      schemaVersion: ver,
      normalizedSchemaVersion: PF_MANIFEST_SCHEMA_VERSION,
      ...(rawMode ? { mode: rawMode } : {}),
      ...(typeof raw.runtimeVersion === 'string' && raw.runtimeVersion.trim() ? { runtimeVersion: raw.runtimeVersion.trim() } : {}),
      ...(typeof raw.runtimeSha256 === 'string' && raw.runtimeSha256.trim() ? { runtimeSha256: raw.runtimeSha256.trim() } : {}),
      files: raw.files,
      disabledSkills: Array.isArray(raw.disabledSkills) ? raw.disabledSkills : [],
      removedFiles: Array.isArray(raw.removedFiles)
        ? raw.removedFiles
        : (raw.removedFiles && typeof raw.removedFiles === 'object' ? raw.removedFiles : {}),
      customizedFiles: Array.isArray(raw.customizedFiles)
        ? raw.customizedFiles
        : (raw.customizedFiles && typeof raw.customizedFiles === 'object' ? raw.customizedFiles : {}),
    },
  }
}

/** 跨代升级 `AGENTS.md` 受管区块名称迁移表（旧版 ID -> 当前规范 ID，供 `compose-agents` 无损自动迁移）。 */
export const REGION_MIGRATIONS = Object.freeze({
  协作流程: '日常协作与风险分流',
  日常协作: '日常协作与风险分流',
  构建与测试: '构建与验证',
  编码规范: '修改守则',
  项目红线: '修改守则补充',
  核心原则: '行事总纲',
})

export function getKitSkills(kitSkillsRoot) {
  return Object.freeze(discoverKitSkills(kitSkillsRoot).map((s) => s.dirName))
}

export const KIT_SKILLS = getKitSkills()

/** macOS Finder / 归档器常见元数据条目名，跨全链路扫描与打包校验统一过滤。 */
export { isMacMetadataName as isMacOsMetadata, isMacOsJunkPath as isMacOsMetadataPath }

/** 受管套件清单相对路径（复用 kit/skills/lib/tool-owned.mjs 单源）。 */
export { PF_MANIFEST_REL } from '../../kit/skills/lib/tool-owned.mjs'

/** 对外产物层严禁出现的非 GitHub 托管平台或旧式版本库字样（多方言内核路径按 `MULTI_FORGE_CORE_RE` 隔离豁免）。 */
export const FORBIDDEN_PLATFORM_RE = new RegExp(
  '\\b(?:' + [
    'Git' + 'Lab',
    'Git' + 'ee',
    'Bit' + 'bucket',
    'Code' + 'berg',
    'Sub' + 'version',
    'S' + 'VN',
  ].join('|') + ')\\b',
  'i',
)

// ── 模板语法：只活在 templates/ 里，绝不落进项目文件 ──────────────────
//
// 这一节与上面那四类标记**不是同一层东西**，分开定义是刻意的：
//
//   - `begin`/`end`/`fill`/`generated` 会**留在项目文件里**，所以 `parseMarkers` 认它们，
//     `review` 判它们、`handoff` 找它们、`--clean` 剥它们；
//   - `if`/`endif` 与 `{{VAR}}` 只在**渲染之前**存在。渲染完必须一个都不剩——
//     项目文件里出现 `project-forge: if` 就说明条件求值漏了一层，`preflight` 会判红。
//
// 两者共用同一个「标记正文」提取函数（`markerBodyOf`），所以语法永远只有一份。

/**
 * 模板里可用的条件名，全部来自勘察事实。
 *
 * 加一个条件的代价是：它在模板里能改变一份契约的结构，而在每个项目上都要被求值一次。
 * 所以条件只表达**结构差异**（有没有远端、发不发布、是不是插件、有没有自有技能），不表达措辞偏好。
 * `preflight` 核对模板里用的条件名都在这个表里——写错一个字母时，那一整块会被静默丢掉。
 *
 * 成对的条件（`has-commands` / `no-commands`、`has-remote` / `no-remote`）是刻意的：
 * 一个条件只管「有」的那一侧，另一侧要么靠 `if` 里写否定（模板层多一套语法），要么靠
 * **把两种情况各自的正文分开写**。选后者，因为两种情况的正文往往不只是措辞差别——
 * 「有远端」讲的是分支与 PR，「没有远端」讲的是只有本地提交时怎么兜底。
 */
export const TEMPLATE_CONDITIONS = Object.freeze([
  'has-commands',
  'has-omitted-commands',
  'has-exploration-strategy',
  'no-commands',
  'has-remote',
  'no-remote',
  'has-release',
  'is-monorepo',
  'is-plugin-or-skill',
  'has-bilingual-docs',
  'has-custom-skills',
])

/**
 * 模板里可用的变量名。**只有这一份清单说了算**。
 *
 * 未登记的占位符让渲染**直接失败**，而不是原样留在用户文件里：留在文件里的 `{{X}}`
 * 看起来像「这里本来就该有东西」，而它其实是一个没人填的洞。
 *
 * 不写「共几个」：数量写在注释里时，加一个变量就变成一句假话，而没有任何东西会因此报错。
 * 要知道数量，数这个数组——`preflight` 也会在渲染核对时把没登记的占位符点出来。
 */
export const TEMPLATE_VARS = Object.freeze([
  'PROJECT_NAME',
  'COMMANDS',
  'COMMANDS_OMITTED',
  'EXPLORATION_STRATEGY',
  'RUNTIME_REQUIREMENTS',
  'DEFAULT_BRANCH',
  'VERSION_SOURCE',
  'RELEASING_DOC',
  'RELEASE_NOTES_TARGET',
  'WORK_DIR',
  'COMMIT_STYLE_HINT',
  'PRIMARY_README',
  'README_LIST',
  'SUBDIR_AGENTS_POINTER',
  'WORKSPACE_PACKAGES',
  'KIT_ROUTING_ROWS',
  'CUSTOM_SKILLS_BLOCK',
  'PROFILE_QUICK_TEST',
  'PROFILE_FULL_TEST',
  'PROFILE_SMOKE_VERIFY',
  'PROFILE_MERGE_GATE',
  'PROFILE_ARCH_RULES',
  'PROFILE_HIGH_RISK',
  'PROFILE_DO_NOT_EDIT',
  'PROFILE_FILL_HINT',
])

/**
 * 解析模板里的条件标记，返回按行号排列的 `{ kind, cond, line, index }`。
 *
 * `kind` 是 `if` 或 `endif`；`cond` 只有 `if` 有值。**配不上对不是这里的事**——
 * 求值器负责报「if 没有对应 endif」，这一层只做词法。
 */
export function conditionMarkers(text, file = 'template.md') {
  if (markerSyntaxFor(file) === null) return []
  const out = []
  for (const info of scanLines(String(text ?? '').replace(/\r\n/g, '\n'))) {
    if (info.inFence) continue
    const body = markerBodyOf(info.line)
    if (body === undefined) continue
    const m = /^(if|endif)\b\s*([\s\S]*)$/.exec(body)
    if (!m) continue
    out.push({ kind: m[1], cond: m[1] === 'if' ? m[2].trim() : undefined, line: info.index + 1, index: info.index })
  }
  return out
}

/** 这份文本里出现的全部占位变量名（去重、按出现顺序）。 */
export function templateVarsOf(text) {
  return [...new Set([...String(text ?? '').matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]))]
}

// ── 用户包边界 ──────────────────────────────────────────────────────
//
// 仓库里的文件分两类：**随包分发**的与**只服务本仓库**的。分野由结构与门禁共同保证，
// 不靠任何人工清单——清单要人记得改，漏一行就开始说假话。
//
// 判据落在**哪几处**上，而不是逐文件列表：那几处在一年里可能一次都不变。
// 新增自用文件只做一件事：放进已有的那几处（自用脚本进 `scripts/dev/`、工作记录进
// `docs/work/`、协作设施进 `.github/`）——那一整目录本来就不进包，不用改任何清单。

/** 不进包的目录（与 `.gitattributes` 的 `export-ignore` 对应；`kit/` 保留进用户包）。 */
export const REPO_ONLY_DIRS = Object.freeze([
  '.agents/',
  '.github/',
  'docs/',
  'scripts/dev/',
])

/** 不进包的所有目录前缀（与 `REPO_ONLY_DIRS` 同源）。 */
export const REPO_ONLY_PREFIXES = REPO_ONLY_DIRS

/** 不进包的顶层单文件。它们没有目录可以承载，只能逐条列。 */
export const REPO_ONLY_FILES = Object.freeze([
  'AGENTS.md',
  'CONTRIBUTING.md',
  'RELEASING.md',
  '.gitattributes',
  '.gitignore',
])

export function isRepoOnlyPath(rel) {
  const p = String(rel ?? '').replace(/\\/g, '/')
  if (REPO_ONLY_FILES.includes(p)) return true
  return REPO_ONLY_PREFIXES.some((d) => p.startsWith(d))
}

/**
 * 从来源地址推出可下载的接口地址。认不出返回 undefined——**不猜**。
 *
 * 两条路：先试接口路（一次请求同时给出标签与附件位置，不碰网页主机），
 * 猜不出就返回 undefined，由调用方退回网页路。
 *
 * ## 返回值只给**能直接用的地址**
 *
 * `latest` 是拼好的完整地址，调用方原样拿去请求。这一点是刻意的：接口地址由三段
 * 常量与两个路径段组成，任何一段拼错都得到一个**看起来合法、实际 404** 的地址，
 * 而 404 在调用方那里的含义是「那边没有最新发布」——一个看起来像事实的错误结论。
 * 所以拼装只在这里做一次，调用方不碰 `owner` / `name` / `base` 这些零件。
 *
 * `repo` 是归一后的 `owner/name`，只用于**比对**（这个地址是不是同一个仓库），
 * 不用于拼地址。
 */
export function apiTarget(source) {
  if (typeof source !== 'string') return undefined
  const m = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(source.trim())
  if (!m) return undefined
  const repo = `${m[1]}/${m[2]}`
  return {
    kind: 'github',
    latest: `https://api.github.com/repos/${repo}/releases/latest`,
    repo,
  }
}
