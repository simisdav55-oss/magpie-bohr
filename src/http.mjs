import { CLUB, provider } from "./manifest.mjs"

export const ERROR_TEXT = Object.freeze({
  signInExpired: "所有账号已退出登录，请重新登录",
  keyMissing: "账号缺少模型网关 Key，请重新登录",
  keyOnlyTasks: "仅 API Key 登录，无法领取任务；请改用浏览器登录或从本机导入",
  photonExhausted: `${provider.name} 光子不足`,
  invalidRequest: `${provider.name} 请求参数不正确`,
  upstreamFailed: `${provider.name} 上游返回错误`,
  networkFailed: `${provider.name} 网络连接失败`,
})

const SIGN_IN_PATTERN =
  /4100403|登录(?:态|状态)?(?:已)?(?:过期|失效)|未登录|not signed in|login expired|请重新登录|重新登录|vouch|token\s*(?:is\s*)?expired|session\s*(?:is\s*)?expired|invalid[ _-]?(?:api[ _-]?key|token)|api[ _-]?key[ _-]?validation[ _-]?failed|authFailed/i
const QUOTA_PATTERN =
  /(?:insufficient|exhausted)[ _-]?(?:photon|balance|quota|credit|budget)|(?:photon|balance|quota|credit|budget)[ _-]?(?:insufficient|exhausted)|quota[ _-]?exceeded|余额不足|光子不足|额度不足|欠费|用量耗尽|积分不足/i
const RATE_LIMIT_PATTERN = /too many requests|rate limit|rate_limit|请求过于频繁|限流/i
const PERMISSION_PATTERN =
  /forbidden|permission[ _-]?denied|access[ _-]?denied|admin[ _-]?required|not[ _-]?enterprise|member[ _-]?disabled|payg[ _-]?disabled|无权限|权限不足|没有权限|禁止访问/i
const NOT_FOUND_PATTERN = /not[ _-]?found|not[ _-]?exist|does[ _-]?not[ _-]?exist|不存在|未找到|找不到/i

function headerValueOf(headers, name) {
  if (!headers) return ""
  if (typeof headers.get === "function") {
    const value = headers.get(name)
    return value === null || value === undefined ? "" : String(value).trim()
  }
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) return String(headers[key] ?? "").trim()
  }
  return ""
}

function headerEvidenceOf(headers) {
  return [headerValueOf(headers, "trpc-error-msg"), headerValueOf(headers, "trpc-func-ret")]
    .filter(Boolean)
    .join(" ")
}

function loginCodeEvidenceOf(code) {
  return /^(?:401[0-9]|4100403)$/.test(String(code ?? "").trim())
}

export function loginEvidenceOf(text, code, body, headers) {
  const parts = [String(text ?? ""), String(code ?? ""), headerEvidenceOf(headers)]
  if (typeof body === "string") parts.push(body)
  else if (body && typeof body === "object") {
    try {
      parts.push(JSON.stringify(body))
    } catch {
    }
  }
  const combined = parts.filter(Boolean).join(" ")
  return loginCodeEvidenceOf(code) || SIGN_IN_PATTERN.test(combined)
}

function businessStatusOf(message, code) {
  const raw = String(code ?? "").trim()
  const combined = `${raw} ${String(message ?? "")}`
  if (/^(?:401[0-9]?|4100403)$/.test(raw) || SIGN_IN_PATTERN.test(combined)) return 401
  if (/^402[0-9]?$/.test(raw) || QUOTA_PATTERN.test(combined)) return 402
  if (/^429[0-9]?$/.test(raw) || RATE_LIMIT_PATTERN.test(combined)) return 429
  if (/^403[0-9]?$/.test(raw) || PERMISSION_PATTERN.test(combined)) return 403
  if (/^404[0-9]?$/.test(raw) || NOT_FOUND_PATTERN.test(combined)) return 404
  return 0
}

export class BohrError extends Error {
  constructor(message, { status = 502, code = "", signIn = "", body = "" } = {}) {
    super(message)
    this.name = "BohrError"
    this.status = status
    this.code = code
    this.signIn = signIn
    this.body = body
  }
}

export function sanitizeText(text, max = 400) {
  const cleaned = String(text ?? "")
    .replace(/eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g, "[token]")
    .replace(/cpa_[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/\s+/g, " ")
    .trim()
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned
}

export function parseObjectOrNull(text) {
  if (typeof text !== "string") return null
  try {
    const value = JSON.parse(text)
    return value && typeof value === "object" ? value : null
  } catch {
    return null
  }
}

export function gatewayKeyOf(auth) {
  return String(auth?.access ?? auth?.key ?? "").trim()
}

export function portalTokenOf(auth) {
  return String(auth?.refresh ?? auth?.brmToken ?? "").trim()
}

export function failureText(payload) {
  for (const candidate of [payload?.error?.message, payload?.message, payload?.error, payload?.error?.msg, payload?.error_description]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim()
  }
  return ""
}

export function failureCode(payload) {
  for (const value of [payload?.error?.code, payload?.code, payload?.error?.type]) {
    if (value === undefined || value === null || value === "") continue
    return String(value).trim()
  }
  return ""
}

function classify(status, text, code, body, headers) {
  const numeric = Number(status)
  const httpStatus = Number.isInteger(numeric) && numeric >= 400 && numeric <= 599 ? numeric : 0
  const message = String(text ?? "").trim()

  if (httpStatus) {
    if (httpStatus === 401) {
      const evidence = loginEvidenceOf(message, code, body, headers)
      return new BohrError(message || (evidence ? ERROR_TEXT.signInExpired : ERROR_TEXT.upstreamFailed), {
        status: 401,
        code: code || "401",
        signIn: evidence ? "expired" : "",
        body,
      })
    }
    if (httpStatus === 402) {
      return new BohrError(message || ERROR_TEXT.photonExhausted, {
        status: 402,
        code: code || "402",
        signIn: "kept",
        body,
      })
    }
    return new BohrError(message || ERROR_TEXT.upstreamFailed, {
      status: httpStatus,
      code: code || String(httpStatus),
      body,
    })
  }

  const business = businessStatusOf(message, code)
  if (business === 401) {
    return new BohrError(message || ERROR_TEXT.signInExpired, {
      status: 401,
      code: code || "401",
      signIn: "expired",
      body,
    })
  }
  if (business === 402) {
    return new BohrError(message || ERROR_TEXT.photonExhausted, {
      status: 402,
      code: code || "402",
      signIn: "kept",
      body,
    })
  }
  if (business === 429 || business === 403 || business === 404) {
    return new BohrError(message || ERROR_TEXT.upstreamFailed, {
      status: business,
      code: code || String(business),
      body,
    })
  }
  return new BohrError(message || ERROR_TEXT.invalidRequest, { status: 400, code: code || "400", body })
}

async function perform(url, { method = "GET", headers = {}, body, signal } = {}) {
  const init = { method, headers }
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body)
    if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
      init.headers = { ...headers, "content-type": "application/json" }
    }
  }
  try {
    return await fetch(url, { ...init, signal })
  } catch (error) {
    if (error?.name === "AbortError") throw error
    throw new BohrError(`${ERROR_TEXT.networkFailed}：${sanitizeText(error?.message ?? error, 200)}`, {
      status: 502,
      code: "network_error",
    })
  }
}

export function gatewayRequest(path, { key, method = "POST", body, signal, headers = {} } = {}) {
  const auth = key ? { authorization: `Bearer ${key}` } : {}
  return perform(path, { method, headers: { ...auth, accept: "application/json", ...headers }, body, signal })
}

export function portalRequest(path, { token, method = "GET", body, signal } = {}) {
  return perform(path, {
    method,
    headers: { "x-bohrium-token": token, accept: "application/json" },
    body,
    signal,
  })
}

export function platformRequest(path, { token, method = "GET", body, signal } = {}) {
  const headers = { authorization: `Bearer ${token}`, accept: "application/json", "x-bohrium-platform": "web" }
  if (body !== undefined) headers["content-type"] = "application/json"
  return perform(path, { method, headers, body, signal })
}

export function websiteRequest(url, { token, method = "GET", body, signal, headers = {} } = {}) {
  const merged = { authorization: `Bearer ${token}`, accept: "application/json", ...headers }
  if (body !== undefined) merged["content-type"] = "application/json"
  return perform(url, { method, headers: merged, body, signal })
}

export function clubRequest(path, { token, method = "GET", body, signal } = {}) {
  const headers = {
    accept: "application/json",
    cookie: `brmToken=${token}`,
    origin: CLUB,
    referer: `${CLUB}/`,
    "x-plaza-daily-task-gateway": "production",
  }
  if (body !== undefined) headers["content-type"] = "application/json"
  return perform(path, { method, headers, body, signal })
}

export async function readJson(response) {
  const text = await response.text().catch(() => "")
  return { text, payload: parseObjectOrNull(text) }
}

export function dataOf(response, text, payload, fallback) {
  const businessFailed = payload?.code !== undefined && Number(payload.code) !== 0
  if (!response.ok || businessFailed) {
    const message = failureText(payload) || sanitizeText(text, 200) || fallback
    throw classify(
      response.status,
      message,
      failureCode(payload),
      payload ?? text,
      response.headers,
    )
  }
  return payload?.data ?? payload
}

export async function expectJson(response) {
  const { text, payload } = await readJson(response)
  const businessFailed = payload?.code !== undefined && Number(payload.code) !== 0
  if (response.ok && payload && !payload.error && !businessFailed) return payload
  throw failureOf(response, payload, text)
}

export function failureOf(response, payload, text) {
  const status = Number(response?.status) || 0
  const message = failureText(payload) || sanitizeText(text, 200)
  return classify(status, message, failureCode(payload), payload ?? text, response?.headers)
}

export function errorResponse(error) {
  const declared = Number(error?.status)
  const explicit = Number.isInteger(declared) && declared >= 400 && declared <= 599 ? declared : 0
  const semantic = businessStatusOf(error?.message, error?.code)
  const status = explicit || semantic || 400
  const message = String(error?.message ?? ERROR_TEXT.upstreamFailed)
  const said = String(error?.signIn ?? "")
  let signIn = ""
  if (said === "expired" || said === "kept") signIn = said
  else if (status === 401 && loginEvidenceOf(message, error?.code, error?.body, null)) signIn = "expired"
  else if (status === 402) signIn = "kept"
  const type =
    status === 401
      ? "authentication_error"
      : status === 402
        ? "insufficient_quota"
        : status === 429
          ? "rate_limit_error"
          : status === 400 || status === 403 || status === 404
            ? "invalid_request_error"
            : "upstream_error"
  const headers = { "content-type": "application/json; charset=utf-8" }
  if (signIn) headers["X-Magpie-Sign-In"] = signIn
  return Response.json(
    {
      error: {
        message: sanitizeText(message),
        type,
        code: String(error?.code ?? ""),
      },
    },
    { status, headers },
  )
}
