/**
 * credential-scan.mjs —— 敏感文件与 `.npmrc` 真实凭据正文判定单一真相原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 `scripts/lib/survey-workspace.mjs` 与
 * `kit/skills/dev-govern/scripts/govern-checks.mjs` 共用，杜绝无害工作区 `.npmrc` 配置误报。
 */

export const SECRET_FILE_RE = /^(?:\.env(?:\..+)?|\.npmrc|\.pypirc|id_(?:rsa|ed25519|ecdsa))$|\.(?:pem|key|p12|pfx|keystore)$/i
export const SAFE_ENV_RE = /^\.env\.(?:example|sample|template|defaults)$/i
export const NPMRC_FILE_RE = /^\.npmrc$/i
export const ENV_FILE_RE = /^\.env(?:\..+)?$/i

export const NPMRC_CREDENTIAL_RE = /(?:_authToken|_auth|_password|\/\/[^/\s]+\/:|\btoken\s*=|\bsecret\s*=)/i

export const TEST_FIXTURE_PATH_RE = /(?:^|\/)(?:tests?|specs?|__tests__|fixtures?|examples?|__mocks__|testdata)(?:\/|$)/i
export const COLOCATED_TEST_FILE_RE = /\.(?:test|spec)\.[A-Za-z0-9]+$/i
const ENV_PLACEHOLDER_VAL_RE = /^(?:$|""|''|<[^>\n]+>|\$\{[^}]+\}|\{\{[^}]+\}\}|(?:x+|dummy|mock|fake|placeholder|example|sample|test|changeme|replace_me|todo|none|null|true|false|\d+|localhost|127\.0\.0\.1)|(?:https?|postgres(?:ql)?|mysql|redis|mongodb):\/\/(?:[^@/\s]+@)?(?:localhost|127\.0\.0\.1|example\.com)\b[^\s]*|(?:your|my|test|demo|sample|fake|dummy|placeholder|example|mock|changeme|local|dev)[_-][a-z0-9_.-]+|[a-z0-9_.-]+[_-](?:placeholder|example|sample|dummy|mock|fake|test))$/i
const ENV_SENSITIVE_KEY_RE = /(?:secret|token|password|passwd|pwd|api[_-]?key|private[_-]?key|auth|credential|access[_-]?key)/i
const PEM_BEGIN_RE = /-----BEGIN (?:RSA |EC |OPENSSH |DSA |[A-Z ]*)?PRIVATE KEY-----/
const PEM_END_RE = /-----END (?:RSA |EC |OPENSSH |DSA |[A-Z ]*)?PRIVATE KEY-----/
const PEM_PUBLIC_OR_CERT_RE = /-----BEGIN (?:PUBLIC KEY|RSA PUBLIC KEY|EC PUBLIC KEY|CERTIFICATE|X509 CERTIFICATE|TRUSTED CERTIFICATE)-----/
export const PEM_OR_CERT_EXT_RE = /\.(?:pem|crt|cer|pub)$/i
const PUBLIC_KEY_FILE_RE = /\.pub(?:\.pem)?$/i
const NON_SECRET_REPORT_OR_CORPUS_RE = /(?:^|\/)(?:(?:trivy|sarif|sbom)(?:\/|$)|[^/]*(?:trivy|sarif|sbom)[^/]*\.(?:json|sarif|xml|txt|ya?ml|md|html|csv)$|(?:bench|benches|benchmarks|conformance|validation)(?:\/|$))|\.sarif(?:\.json)?$/i

/** 判定相对路径是否属于安全扫描报告（trivy/sarif/sbom）或 benchmark/conformance/validation 语料目录。 */
export function isNonSecretReportOrCorpusPath(relPath) {
  const norm = String(relPath ?? '').replace(/\\/g, '/')
  return NON_SECRET_REPORT_OR_CORPUS_RE.test(norm)
}

/** 判定非 PEM token 是否为低熵/重复字符占位符（如 `sk-00000000...`、`ghp_xxxx...`、`sk-12341234...`）。 */
export function isLowEntropyPlaceholderToken(matched) {
  const raw = String(matched ?? '').trim()
  if (!raw) return true
  const body = raw.replace(/^(?:github_pat_|gh[pousr]_|npm_|pypi-|sk-(?:proj-)?|AKIA)/, '')
  if (!body) return true
  const lower = body.toLowerCase()
  if (new Set(lower).size <= 3) return true
  if (/(.)\1{7,}/i.test(lower)) return true
  for (let period = 1; period <= 4; period += 1) {
    const unit = lower.slice(0, period)
    if (unit.repeat(Math.ceil(lower.length / period)).slice(0, lower.length) === lower) return true
  }
  if (/^(?:0?1234567890?){2,}\d*$/.test(lower)) return true
  return false
}

/** 判定相对路径是否属于测试目录、夹具目录或并置单测文件（`*.test.*`/`*.spec.*`）。 */
export function isTestFixturePath(relPath) {
  const norm = String(relPath ?? '').replace(/\\/g, '/')
  return TEST_FIXTURE_PATH_RE.test(norm) || COLOCATED_TEST_FILE_RE.test(norm)
}

function isTruncatedPlaceholderPem(contentText, line, relPath) {
  if (typeof contentText !== 'string' || !contentText) return false
  const norm = String(relPath ?? '').replace(/\\/g, '/')
  const base = norm.split('/').pop() ?? ''
  const isFixtureOrDevEnv = isTestFixturePath(norm) || /^\.env\.(?:test|mock|fixture|development|dev)(?:\..+)?$/i.test(base)
  if (!isFixtureOrDevEnv) return false
  if (PEM_END_RE.test(contentText)) return false
  const expanded = contentText.replace(/\r\n/g, '\n').replace(/\\n/g, '\n')
  const match = PEM_BEGIN_RE.exec(expanded)
  if (!match) return false
  const tail = expanded.slice(match.index + match[0].length)
  const tailLines = tail.split('\n')
  let bodyLen = 0
  for (const raw of tailLines) {
    const clean = raw.trim().replace(/^['"`+,\s]+|['"`,;\s]+$/g, '')
    if (!clean) {
      if (bodyLen > 0) break
      continue
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(clean)) break
    bodyLen += clean.length
    if (bodyLen >= 64) return false
  }
  return bodyLen < 64 && PEM_BEGIN_RE.test(String(line ?? ''))
}

export const SECRET_CONTENT_PATTERNS = Object.freeze([
  { label: 'GitHub classic token', zhLabel: 'GitHub 令牌', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/ },
  { label: 'GitHub fine-grained token', zhLabel: 'GitHub 细粒度令牌', re: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { label: 'npm token', zhLabel: 'npm 令牌', re: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { label: 'PyPI token', zhLabel: 'PyPI 令牌', re: /\bpypi-[A-Za-z0-9_-]{50,}\b/ },
  { label: 'AWS access key', zhLabel: 'AWS 访问密钥', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'API key sk-*', zhLabel: 'API 密钥', re: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/ },
  { label: 'PEM private key block', zhLabel: '私钥块', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |[A-Z ]*)?PRIVATE KEY-----/ },
])

export function isNpmrcFile(fileName) {
  return NPMRC_FILE_RE.test(String(fileName ?? ''))
}

export function isEnvFile(fileName) {
  return ENV_FILE_RE.test(String(fileName ?? ''))
}

/** 判定文件是否为仅允许路径元数据判定、严禁读取正文的非样例 `.env*` 凭据文件。 */
export function isMetadataOnlyEnvFile(pathOrName) {
  const base = String(pathOrName ?? '').replace(/\\/g, '/').split('/').pop() ?? ''
  return ENV_FILE_RE.test(base) && !SAFE_ENV_RE.test(base)
}

/** 识别单行模板字面量中的动态 PEM 插值构造，避免误判为真实静态私钥块。 */
export function isDynamicPemTemplateLine(line) {
  const s = String(line ?? '')
  return /-----BEGIN\b[^\n]*PRIVATE KEY-----/.test(s) && /\$\{[^}]+\}/.test(s)
}

/** 匹配单行凭据正文，自动豁免含 `${...}` 插值的动态 PEM 模板表达、低熵重复占位 token 与测试夹具中的截断 mock PEM 占位头。 */
export function matchSecretContentLine(line, { contentText, relPath } = {}) {
  const s = String(line ?? '')
  const hits = []
  const dynPem = isDynamicPemTemplateLine(s)
  for (const pat of SECRET_CONTENT_PATTERNS) {
    if (pat.label === 'PEM private key block' && dynPem) continue
    if (pat.label === 'PEM private key block') {
      if (isTruncatedPlaceholderPem(contentText, s, relPath)) continue
      if (pat.re.test(s)) hits.push(pat)
      continue
    }
    const flags = pat.re.flags.includes('g') ? pat.re.flags : `${pat.re.flags}g`
    const gRe = new RegExp(pat.re.source, flags)
    let hasRealMatch = false
    for (const m of s.matchAll(gRe)) {
      if (!isLowEntropyPlaceholderToken(m[0])) {
        hasRealMatch = true
        break
      }
    }
    if (hasRealMatch) hits.push(pat)
  }
  return hits
}

/**
 * 判定 `.env*` 测试夹具或本地开发环境文件是否为无害占位文件：
 * 仅当位于测试/夹具/并置单测路径（或 `.env.test`/`.env.development`）且正文可读、未命中真实秘钥并均为占位值时返回 `harmless: true`。
 */
export function classifyEnvFixture(relPath, contentText) {
  const norm = String(relPath ?? '').replace(/\\/g, '/')
  const base = norm.split('/').pop() ?? ''
  const isTestFixture = isTestFixturePath(norm) || /^\.env\.(?:test|mock|fixture|development|dev)(?:\..+)?$/i.test(base)
  if (!isTestFixture || typeof contentText !== 'string') {
    return { isTestFixture, harmless: false }
  }
  const lines = contentText.replace(/\r\n/g, '\n').split('\n')
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (matchSecretContentLine(line, { contentText, relPath: norm }).length > 0) {
      return { isTestFixture: true, harmless: false }
    }
    const eq = line.indexOf('=')
    if (eq > 0) {
      const key = line.slice(0, eq).replace(/^export\s+/, '').trim()
      const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      if (ENV_SENSITIVE_KEY_RE.test(key) && val && !ENV_PLACEHOLDER_VAL_RE.test(val)) {
        return { isTestFixture: true, harmless: false }
      }
    }
  }
  return { isTestFixture: true, harmless: true }
}

/**
 * 判定 `.npmrc` 正文是否仅含无害工作区配置（如 `node-linker=isolated`、`registry=...`）。
 * 跳过空行与 `#`/`;` 注释行；未提供文本时 fail-closed 返回 `false`。
 */
export function isHarmlessNpmrcContent(text) {
  if (typeof text !== 'string') return false
  const activeLines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith(';'))
  return !activeLines.some((l) => NPMRC_CREDENTIAL_RE.test(l))
}

/**
 * 判定敏感命名文件是否真正构成凭据风险：
 * `.npmrc` 仅当正文命中真实凭据模式（或文本不可读时 fail-closed）才返回 `true`；
 * 测试夹具内的 `.env*` 若正文确认为无害占位符则豁免返回 `false`。
 */
export function isSensitiveSecretFile(fileName, contentText = undefined, relPath = '') {
  const name = String(fileName ?? '')
  if (!SECRET_FILE_RE.test(name) || SAFE_ENV_RE.test(name)) return false
  if (typeof contentText === 'string' && PEM_BEGIN_RE.test(contentText)) return true
  if (PUBLIC_KEY_FILE_RE.test(name)) return false
  if (PEM_OR_CERT_EXT_RE.test(name) && typeof contentText === 'string') {
    if (PEM_PUBLIC_OR_CERT_RE.test(contentText) && !PEM_BEGIN_RE.test(contentText)) return false
  }
  if (isNpmrcFile(name)) {
    if (typeof contentText !== 'string') return true
    return !isHarmlessNpmrcContent(contentText)
  }
  if (isEnvFile(name) && typeof contentText === 'string') {
    if (classifyEnvFixture(relPath || name, contentText).harmless) return false
  }
  return true
}
