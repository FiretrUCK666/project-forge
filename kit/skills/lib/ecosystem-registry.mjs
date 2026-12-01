/**
 * ecosystem-registry.mjs —— 全仓唯一的生态清单、扩展名正则、测试文件判定与语言能力基础表。
 *
 * 严格零上游依赖（仅纯 JS 数据与正则，绝不导入任何兄弟模块，保证 SCC = 0）：
 * - 未知扩展名或未知清单一律返回 `null`，绝不猜测生态，由调用方自然回退 CI/Taskfile/文件系统实证；
 * - 所有多语言扩展名正则与测试文件判定均从本模块声明表派生，杜绝跨文件手写大正则漂移。
 */

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildExtRegex(exts) {
  const uniq = [...new Set(exts.map((e) => String(e).toLowerCase()).filter(Boolean))]
  return new RegExp(`\\.(?:${uniq.map(escapeRe).join('|')})$`, 'i')
}

function buildExtSource(exts) {
  const uniq = [...new Set(exts.map((e) => String(e).toLowerCase()).filter(Boolean))]
  return uniq.map(escapeRe).join('|')
}

export const ECOSYSTEM_DEFS = Object.freeze([
  Object.freeze({
    kind: 'node',
    bucketKind: 'node',
    langScope: 'jsts',
    manifests: Object.freeze(['package.json']),
    workspaceManifests: Object.freeze(['package.json']),
    extraFiles: Object.freeze(['pnpm-workspace.yaml']),
    lockfiles: Object.freeze(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']),
    exts: Object.freeze(['js', 'mjs', 'cjs', 'mts', 'cts', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'astro']),
    coreExts: Object.freeze(['mjs', 'cjs', 'js', 'mts', 'cts', 'ts', 'tsx', 'jsx', 'vue', 'svelte']),
    ignoreDirs: Object.freeze(['node_modules', '.pnpm-store', '.yarn', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', '.turbo', 'coverage']),
    hashComments: false,
    assertionFamilies: Object.freeze(['js']),
    testPatterns: Object.freeze([/(?:^|\/)(?:tests?|__tests__|specs?|e2e)\//i, /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/i]),
  }),
  Object.freeze({
    kind: 'deno',
    bucketKind: 'deno',
    langScope: 'jsts',
    manifests: Object.freeze(['deno.json', 'deno.jsonc', 'jsr.json', 'jsr.jsonc']),
    workspaceManifests: Object.freeze(['deno.json', 'deno.jsonc', 'jsr.json', 'jsr.jsonc']),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['deno.lock']),
    exts: Object.freeze([]),
    coreExts: Object.freeze([]),
    ignoreDirs: Object.freeze(['cov']),
    hashComments: false,
    assertionFamilies: Object.freeze(['js']),
    testPatterns: Object.freeze([/_test\.(?:[cm]?[jt]sx?)$/i, /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/i]),
  }),
  Object.freeze({
    kind: 'python',
    bucketKind: 'python',
    langScope: 'python',
    manifests: Object.freeze(['pyproject.toml', 'requirements.txt', 'setup.py']),
    workspaceManifests: Object.freeze(['pyproject.toml']),
    extraFiles: Object.freeze(['setup.cfg', 'pytest.ini', 'Pipfile']),
    lockfiles: Object.freeze(['poetry.lock', 'uv.lock', 'Pipfile.lock', 'pdm.lock', 'rye.lock', 'pixi.lock']),
    filePattern: /^requirements.*\.txt$/i,
    exts: Object.freeze(['py']),
    coreExts: Object.freeze(['py']),
    ignoreDirs: Object.freeze(['.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox']),
    hashComments: true,
    assertionFamilies: Object.freeze(['python']),
    testPatterns: Object.freeze([/(?:^|\/)test_[^/]+\.py$/i, /_test\.py$/i]),
  }),
  Object.freeze({
    kind: 'java',
    bucketKind: 'java',
    langScope: 'jvm',
    manifests: Object.freeze(['pom.xml', 'build.gradle', 'build.gradle.kts']),
    workspaceManifests: Object.freeze(['pom.xml', 'build.gradle', 'build.gradle.kts']),
    extraFiles: Object.freeze(['settings.gradle', 'settings.gradle.kts', 'mvnw', 'mvnw.cmd', 'gradlew', 'gradlew.bat']),
    lockfiles: Object.freeze(['gradle.lockfile']),
    exts: Object.freeze(['java', 'kt', 'kts', 'scala', 'groovy']),
    coreExts: Object.freeze(['java', 'kt', 'kts']),
    ignoreDirs: Object.freeze(['target', 'build', '.gradle']),
    hashComments: false,
    assertionFamilies: Object.freeze(['jvm']),
    testPatterns: Object.freeze([/(?:^|\/)src\/(?:test|it)\//i, /(?:Tests?|IT)\.(?:java|kt)$/]),
  }),
  Object.freeze({
    kind: 'rust',
    bucketKind: 'rust',
    langScope: 'rust',
    manifests: Object.freeze(['Cargo.toml']),
    workspaceManifests: Object.freeze(['Cargo.toml']),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['Cargo.lock']),
    exts: Object.freeze(['rs']),
    coreExts: Object.freeze(['rs']),
    ignoreDirs: Object.freeze(['target']),
    hashComments: false,
    assertionFamilies: Object.freeze(['rust']),
    testPatterns: Object.freeze([/(?:^|\/)tests\//i, /_tests?\.rs$/i]),
  }),
  Object.freeze({
    kind: 'go',
    bucketKind: 'go',
    langScope: 'go',
    manifests: Object.freeze(['go.mod']),
    workspaceManifests: Object.freeze(['go.mod']),
    extraFiles: Object.freeze(['go.work']),
    lockfiles: Object.freeze(['go.sum']),
    exts: Object.freeze(['go']),
    coreExts: Object.freeze(['go']),
    ignoreDirs: Object.freeze(['vendor']),
    hashComments: false,
    assertionFamilies: Object.freeze(['go']),
    testPatterns: Object.freeze([/_test\.go$/i]),
  }),
  Object.freeze({
    kind: 'dotnet',
    bucketKind: 'dotnet',
    langScope: 'dotnet',
    manifests: Object.freeze([]),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['packages.lock.json']),
    suffixPattern: /\.(?:sln|slnx|csproj|fsproj|vbproj)$/i,
    workspaceSuffixPattern: /\.(?:csproj|fsproj|vbproj|sln|slnx)$/i,
    exts: Object.freeze(['cs', 'fs', 'vb']),
    coreExts: Object.freeze(['cs', 'fs']),
    ignoreDirs: Object.freeze(['bin', 'obj']),
    hashComments: false,
    assertionFamilies: Object.freeze(['dotnet']),
    testPatterns: Object.freeze([/\.Tests?\//i, /Tests?\.cs$/]),
  }),
  Object.freeze({
    kind: 'swift',
    bucketKind: 'apple',
    langScope: 'swift',
    manifests: Object.freeze(['Package.swift']),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['Package.resolved']),
    suffixPattern: /\.(?:xcodeproj|xcworkspace)$/i,
    exts: Object.freeze(['swift']),
    coreExts: Object.freeze(['swift']),
    ignoreDirs: Object.freeze(['.build', '.swiftpm', 'DerivedData', 'Pods']),
    hashComments: false,
    assertionFamilies: Object.freeze(['swift']),
    testPatterns: Object.freeze([/(?:^|\/)Tests\//i, /Tests?\.swift$/]),
  }),
  Object.freeze({
    kind: 'cpp',
    bucketKind: 'cpp',
    langScope: 'cpp',
    manifests: Object.freeze(['CMakeLists.txt', 'meson.build']),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze([]),
    exts: Object.freeze(['c', 'cc', 'cpp', 'cxx', 'h', 'hpp', 'm', 'mm']),
    coreExts: Object.freeze(['c', 'cc', 'cpp', 'h', 'hpp']),
    ignoreDirs: Object.freeze(['build', 'out']),
    hashComments: false,
    assertionFamilies: Object.freeze(['cpp']),
    testPatterns: Object.freeze([/_(?:test|unittest)\.(?:cc|cpp|c)$/i]),
  }),
  Object.freeze({
    kind: 'php',
    bucketKind: 'php',
    langScope: 'php',
    manifests: Object.freeze(['composer.json']),
    workspaceManifests: Object.freeze(['composer.json']),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['composer.lock']),
    exts: Object.freeze(['php']),
    coreExts: Object.freeze(['php']),
    ignoreDirs: Object.freeze(['vendor']),
    hashComments: false,
    assertionFamilies: Object.freeze(['php']),
    testPatterns: Object.freeze([/(?:^|\/)tests?\//i, /Test\.php$/]),
  }),
  Object.freeze({
    kind: 'ruby',
    bucketKind: 'ruby',
    langScope: 'ruby',
    manifests: Object.freeze(['Gemfile']),
    workspaceManifests: Object.freeze(['Gemfile']),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['Gemfile.lock']),
    suffixPattern: /\.gemspec$/i,
    exts: Object.freeze(['rb']),
    coreExts: Object.freeze(['rb']),
    ignoreDirs: Object.freeze(['vendor/bundle']),
    hashComments: true,
    assertionFamilies: Object.freeze(['ruby']),
    testPatterns: Object.freeze([/(?:^|\/)(?:spec|test)\//i, /_(?:spec|test)\.rb$/i]),
  }),
  Object.freeze({
    kind: 'dart',
    bucketKind: 'dart',
    langScope: 'dart',
    manifests: Object.freeze(['pubspec.yaml']),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['pubspec.lock']),
    exts: Object.freeze(['dart']),
    coreExts: Object.freeze(['dart']),
    ignoreDirs: Object.freeze(['.dart_tool', 'build']),
    hashComments: false,
    assertionFamilies: Object.freeze(['dart']),
    testPatterns: Object.freeze([/(?:^|\/)test\//i, /_test\.dart$/i]),
  }),
  Object.freeze({
    kind: 'elixir',
    bucketKind: 'elixir',
    langScope: 'elixir',
    manifests: Object.freeze(['mix.exs']),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze(['mix.lock']),
    exts: Object.freeze(['ex', 'exs']),
    coreExts: Object.freeze(['ex', 'exs']),
    ignoreDirs: Object.freeze(['_build', 'deps']),
    hashComments: true,
    assertionFamilies: Object.freeze(['elixir']),
    testPatterns: Object.freeze([/(?:^|\/)test\//i, /_test\.exs$/i]),
  }),
  Object.freeze({
    kind: 'shell',
    bucketKind: null,
    langScope: 'shell',
    manifests: Object.freeze([]),
    workspaceManifests: Object.freeze([]),
    extraFiles: Object.freeze([]),
    lockfiles: Object.freeze([]),
    exts: Object.freeze(['sh', 'bash', 'zsh', 'ps1', 'psm1', 'bat', 'cmd']),
    coreExts: Object.freeze(['sh', 'bash', 'ps1']),
    ignoreDirs: Object.freeze([]),
    hashComments: true,
    assertionFamilies: Object.freeze(['shell']),
    testPatterns: Object.freeze([/(?:^|\/)tests?\//i, /_test\.(?:sh|bash|ps1)$/i]),
  }),
])

/** 包清单探测用表（过滤纯脚本生态，保持与 profile-sniffer 既有契约一致）。 */
export const ECOSYSTEM_MANIFEST_TABLE = Object.freeze(
  ECOSYSTEM_DEFS.filter((d) => Boolean(d.bucketKind)),
)

export const ECOSYSTEM_MANIFEST_BY_KIND = Object.freeze(
  Object.fromEntries(ECOSYSTEM_MANIFEST_TABLE.map((e) => [e.kind, e])),
)

export const EXTRA_BROAD_CODE_EXTS = Object.freeze([
  'lua', 'r', 'clj', 'hs', 'erl', 'jl', 'zig', 'nim', 'sol', 'sql', 'proto',
])

export const PURE_DOC_EXTS = Object.freeze(['md', 'markdown', 'mdx', 'txt', 'rst', 'adoc', 'asciidoc'])
export const README_DOC_EXTS = Object.freeze([...PURE_DOC_EXTS, 'org'])
export const IMAGE_EXTS = Object.freeze(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'])
export const MEDIA_ASSET_EXTS = Object.freeze([
  ...IMAGE_EXTS, 'ico', 'pdf', 'woff', 'woff2', 'ttf', 'eot', 'mp4', 'webm', 'mov', 'mp3', 'wav',
])
export const CONFIG_DATA_EXTS = Object.freeze([
  'json', 'yml', 'yaml', 'toml', 'xml', 'csv', 'tsv', 'ini', 'cfg', 'lock', 'lockb', 'env', 'properties',
])
export const WEB_MARKUP_EXTS = Object.freeze(['html', 'css', 'scss', 'less', 'svg'])
export const UI_COMPONENT_EXTS = Object.freeze(['tsx', 'jsx', 'vue', 'svelte', 'astro'])
export const SCRIPT_RUNNER_EXTS = Object.freeze(['sh', 'bash', 'zsh', 'ps1', 'psm1', 'bat', 'cmd', 'py', 'mjs', 'cjs', 'js', 'ts'])
export const SPEC_ARTIFACT_EXTS = Object.freeze(['md', 'mdx', 'yml', 'yaml', 'json', 'proto', 'prisma', 'graphql', 'gql', 'sql', 'toml'])
export const ERD_SOURCE_EXTS = Object.freeze(['prisma', 'sql', 'ts', 'tsx', 'js', 'mjs', 'py', 'go', 'rs', 'java', 'kt', 'kts', 'rb'])
export const DOTNET_PROJECT_EXTS = Object.freeze(['csproj', 'fsproj', 'vbproj', 'sln', 'slnx'])

const CORE_CODE_EXTS = Object.freeze([
  ...new Set(ECOSYSTEM_DEFS.flatMap((d) => d.coreExts)),
])

const ALL_CODE_EXTS = Object.freeze([
  ...new Set([...ECOSYSTEM_DEFS.flatMap((d) => d.exts), ...EXTRA_BROAD_CODE_EXTS]),
])

/** 按扩展名映射到语言族（`jsts`/`python`/`go`/`rust`/`jvm`/`dotnet`/`ruby`/`php`/`swift`/`dart`/`cpp`/`shell`/`elixir`）。 */
export const ECO_BY_EXT = new Map(
  ECOSYSTEM_DEFS.flatMap((def) => def.exts.map((ext) => [ext, def.langScope])),
)

const ECO_KIND_BY_EXT = new Map(
  ECOSYSTEM_DEFS.flatMap((def) => def.exts.map((ext) => [ext, def.kind])),
)

const LANG_PROFILE_BY_KEY = new Map()
for (const def of ECOSYSTEM_DEFS) {
  const prof = Object.freeze({
    id: def.kind,
    eco: def.kind,
    langScope: def.langScope,
    exts: def.exts,
    hashComments: def.hashComments,
    assertionFamilies: def.assertionFamilies,
    testPatterns: def.testPatterns,
    defaultIgnoreDirs: def.ignoreDirs,
  })
  LANG_PROFILE_BY_KEY.set(def.kind, prof)
  if (!LANG_PROFILE_BY_KEY.has(def.langScope)) LANG_PROFILE_BY_KEY.set(def.langScope, prof)
  for (const ext of def.exts) LANG_PROFILE_BY_KEY.set(ext, prof)
}

export const CODE_EXT_RE = buildExtRegex(CORE_CODE_EXTS)
export const SOURCE_EXT_RE = CODE_EXT_RE
export const BROAD_CODE_EXT_RE = buildExtRegex(ALL_CODE_EXTS)
export const PURE_DOC_EXT_RE = buildExtRegex(PURE_DOC_EXTS)
export const README_DOC_EXT_RE = buildExtRegex(README_DOC_EXTS)
export const IMAGE_EXT_RE = buildExtRegex(IMAGE_EXTS)
export const MEDIA_ASSET_EXT_RE = buildExtRegex(MEDIA_ASSET_EXTS)
export const CONFIG_DATA_EXT_RE = buildExtRegex(CONFIG_DATA_EXTS)
export const DOC_OR_DATA_EXT_RE = buildExtRegex([...PURE_DOC_EXTS, ...CONFIG_DATA_EXTS, ...MEDIA_ASSET_EXTS])
export const TEXT_EXT_RE = buildExtRegex([...ALL_CODE_EXTS, ...PURE_DOC_EXTS, ...CONFIG_DATA_EXTS, ...WEB_MARKUP_EXTS])
export const REPO_PATH_EXT_RE = buildExtRegex([...CORE_CODE_EXTS, ...CONFIG_DATA_EXTS, ...PURE_DOC_EXTS, 'xml', 'gradle', 'proto', 'sql'])
export const CODE_SAFE_EXT_RE = buildExtRegex([...ALL_CODE_EXTS, 'json', 'yml', 'yaml', 'toml'])
export const UI_FILE_EXT_RE = buildExtRegex([...UI_COMPONENT_EXTS, 'html', 'css', 'scss', 'less'])
export const UI_COMPONENT_EXT_RE = buildExtRegex(UI_COMPONENT_EXTS)
export const SCRIPT_EXT_RE = buildExtRegex(SCRIPT_RUNNER_EXTS)
export const ERD_SOURCE_EXT_RE = buildExtRegex(ERD_SOURCE_EXTS)
export const SPEC_ARTIFACT_EXT_RE = buildExtRegex(SPEC_ARTIFACT_EXTS)

/** 供上下文路径正则拼接使用的单源扩展名片段（覆盖源码、配置、标记与脚本）。 */
export const CODE_AND_CONFIG_EXT_SRC = buildExtSource([
  ...ALL_CODE_EXTS, ...CONFIG_DATA_EXTS, ...WEB_MARKUP_EXTS, 'prisma', 'graphql', 'gql', 'gradle', ...DOTNET_PROJECT_EXTS,
])
export const CODE_DOC_CONFIG_EXT_SRC = buildExtSource([
  ...ALL_CODE_EXTS, ...CONFIG_DATA_EXTS, ...PURE_DOC_EXTS, ...WEB_MARKUP_EXTS, 'prisma', 'graphql', 'gql', 'gradle', ...DOTNET_PROJECT_EXTS,
])
export const SCRIPT_EXT_SRC = buildExtSource(SCRIPT_RUNNER_EXTS)
export const SCRIPT_TOKEN_RE = buildExtRegex(SCRIPT_RUNNER_EXTS)
export const ORM_MODEL_EXT_RE = new RegExp(`^(?:${buildExtSource(['ts', 'tsx', 'js', 'mjs', 'py', 'go', 'rs', 'java', 'kt', 'kts', 'rb'])})$`, 'i')
export const TYPE_CONTRACT_EXT_RE = new RegExp(`^(?:${buildExtSource(['ts', 'mts', 'cts', 'tsx', 'rs', 'go', 'java', 'kt', 'kts', 'cs', 'swift', 'py'])})$`, 'i')
export const PURE_DOC_EXT_SRC = buildExtSource(PURE_DOC_EXTS)
export const README_DOC_EXT_SRC = buildExtSource(README_DOC_EXTS)

export const TEST_PATH_CORE_SOURCE = '(?:^|\\/)(?:[Tt][Ee][Ss][Tt][Ss]?|__[Tt][Ee][Ss][Tt][Ss]__|[Ss][Pp][Ee][Cc][Ss]?|[Ee]2[Ee]|[Ss][Rr][Cc]\\/[Tt][Ee][Ss][Tt]|[Ss][Rr][Cc]\\/[Ii][Tt])\\/|\\.(?:[Tt][Ee][Ss][Tt]|[Ss][Pp][Ee][Cc])\\.[^/]+$|_[Tt][Ee][Ss][Tt]\\.[^/]+$|_[Tt][Ee][Ss][Tt]s?\\.[Rr][Ss]$|(?:^|\\/)[Tt][Ee][Ss][Tt]_[^/]+\\.[Pp][Yy]$|(?:Tests?|IT)\\.(?:java|kt|cs|swift)$|_[Uu][Nn][Ii][Tt][Tt][Ee][Ss][Tt]\\.(?:[Cc][Cc]|[Cc][Pp][Pp])$|\\.[Tt][Ee][Ss][Tt][Ss]\\/'
// 保持大小写敏感：避免 `(?:Tests?|IT).java` 误伤 `init.java` / `audit.kt`
export const TEST_FILE_RE = new RegExp(
  `^(?!(?:\\.\\/)?(?:.*\\/)?[Dd][Oo][Cc][Ss]\\/(?:[Ss][Pp][Ee][Cc][Ss]?|[Pp][Rr][Dd]|[Tt][Oo][Dd][Oo]|[Aa][Rr][Cc][Hh][Ii][Vv][Ee])\\/|.*\\.(?:[Mm][Dd][Xx]?|[Mm][Aa][Rr][Kk][Dd][Oo][Ww][Nn]|[Rr][Ss][Tt]|[Tt][Xx][Tt]|[Aa][Dd][Oo][Cc](?:[Ii][Ii][Dd][Oo][Cc])?)$)(?:.*(?:${TEST_PATH_CORE_SOURCE}))`,
)
export const FIXTURE_FILE_RE = /(?:^|\/)(?:fixtures?|__fixtures__|testdata|__mocks__)\/|(?:\.(?:fixtures?|mocks?|testdata)\.[^/]+$)|(?:^|\/)fixtures(?:-[^/]+)?\.[^/]+$|(?:^|\/)injections-data(?:-[^/]+)?\.[^/]+$/i

function normPosix(relPath) {
  return String(relPath ?? '').replace(/\\/g, '/').trim()
}

function extOfPath(relPath) {
  const norm = normPosix(relPath)
  const base = norm.slice(norm.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
}

/** 根据文件扩展名归类生态标识（未知扩展名返回 `null`，绝不猜测）。 */
export function classifyEcosystemByExt(relPath) {
  const ext = extOfPath(relPath)
  if (!ext) return null
  return ECO_KIND_BY_EXT.get(ext) ?? null
}

/** 根据清单文件名归类生态标识（`bucket: true` 返回子包桶名，未知清单返回 `null`）。 */
export function classifyEcosystemByManifest(fileName, { bucket = false } = {}) {
  const base = normPosix(fileName).split('/').pop() ?? ''
  if (!base) return null
  for (const entry of ECOSYSTEM_MANIFEST_TABLE) {
    if (entry.manifests.includes(base) || entry.extraFiles.includes(base) || entry.lockfiles.includes(base)) {
      return bucket ? entry.bucketKind : entry.kind
    }
    if (entry.filePattern?.test(base) || entry.suffixPattern?.test(base)) {
      return bucket ? entry.bucketKind : entry.kind
    }
  }
  return null
}

/** 单源判定路径是否属于测试文件（`includeFixtures: true` 时含夹具与 mock 目录）。 */
export function isTestFilePath(relPath, { includeFixtures = false } = {}) {
  const p = normPosix(relPath)
  if (!p) return false
  if (TEST_FILE_RE.test(p)) return true
  return includeFixtures ? FIXTURE_FILE_RE.test(p) : false
}

/** 单源判定路径是否属于测试或夹具文件（供静态门禁、审查与治理共用）。 */
export function isTestOrFixtureFile(relPath) {
  return isTestFilePath(relPath, { includeFixtures: true })
}

/** 单源判定路径是否为可执行测试源码（排除数据夹具目录与 JSON/YAML/TOML/CSV/SQL/XML/SNAP 等非可执行数据文件）。 */
export function isExecutableTestSourcePath(relPath) {
  const p = normPosix(relPath)
  if (!p) return false
  return isTestFilePath(p) && CODE_EXT_RE.test(p) && !FIXTURE_FILE_RE.test(p)
}

/** 按扩展名、生态 ID 或语言族查询能力档案（未知语言返回 `null`）。 */
export function getLangProfile(extOrLang) {
  const key = String(extOrLang ?? '').trim().toLowerCase().replace(/^\./, '')
  if (!key) return null
  return LANG_PROFILE_BY_KEY.get(key) ?? null
}
