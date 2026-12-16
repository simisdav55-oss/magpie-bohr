import { OPENAPI_BASE, SIGMA_PATHS, sigmaUrl } from "./config.mjs"
import { BohrError, failureText, parseObjectOrNull, portalTokenOf, sanitizeText } from "./http.mjs"

export { OPENAPI_BASE }
export const AK_LIST_URL = sigmaUrl(SIGMA_PATHS.akList)

const CHAT_PATH = "/openapi/v4/shrimp/chat"
const SESSIONS_PATH = "/openapi/v4/shrimp/sessions"

const CANCELLED = "任务已取消"
const ACCESS_KEY_MISSING = "账号缺少 OpenAPI accessKey，请重新登录"

function maskAccessKey(text) {
  return String(text ?? "").replace(/[0-9a-f]{32}/gi, (value) => `${value.slice(0, 4)}…${value.slice(-4)}`)
}

function maskedBody(text) {
  return maskAccessKey(text).slice(0, 2000)
}

function normalizedKey(value) {
  return String(value ?? "").trim()
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason ?? new BohrError(CANCELLED, { status: 499 })
}

function upstreamError(status, text) {
  const raw = maskAccessKey(sanitizeText(text, 400))
  const payload = parseObjectOrNull(text)
  const detail = failureText(payload)
  const code = String(payload?.code ?? "").trim()
  const message = detail || raw || `OpenAPI 返回 ${status}`
  return new BohrError(code ? `${message}（${code}）` : message, { status, code, body: maskedBody(text) })
}

function missingAccessKey() {
  return new BohrError(ACCESS_KEY_MISSING, { status: 401, signIn: "expired" })
}

async function request(path, { accessKey, method = "GET", body, signal, fetch: fetchImpl } = {}) {
  throwIfAborted(signal)
  const key = normalizedKey(accessKey)
  if (!key) throw missingAccessKey()
  const headers = { authorization: `Bearer ${key}`, accept: "application/json" }
  const init = { method, headers, signal }
  if (body !== undefined) {
    headers["content-type"] = "application/json"
    init.body = JSON.stringify(body)
  }
  let response
  try {
    response = await (fetchImpl ?? globalThis.fetch)(`${OPENAPI_BASE}${path}`, init)
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error
    throw new BohrError(`OpenAPI 网络连接失败：${maskAccessKey(sanitizeText(error?.message ?? error, 200))}`, {
      status: 502,
      code: "network_error",
    })
  }
  const text = await response.text().catch(() => "")
  if (!response.ok) throw upstreamError(Number(response.status) || 502, text)
  const payload = parseObjectOrNull(text)
  if (!payload) {
    throw new BohrError(`OpenAPI 响应无法解析：${maskAccessKey(sanitizeText(text, 200))}`, {
      status: 502,
      body: maskedBody(text),
    })
  }
  return { payload, text }
}

export async function readAccessKey(auth, { signal, fetch: fetchImpl } = {}) {
  const token = portalTokenOf(auth)
  if (!token) return ""
  throwIfAborted(signal)
  let response
  try {
    response = await (fetchImpl ?? globalThis.fetch)(AK_LIST_URL, {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal,
    })
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error
    return ""
  }
  const text = await response.text().catch(() => "")
  if (!response.ok) return ""
  const payload = parseObjectOrNull(text)
  const list = Array.isArray(payload?.data) ? payload.data : []
  for (const entry of list) {
    const key = normalizedKey(entry?.accessKey)
    if (key) return key
  }
  return ""
}

export async function openapiChat({ accessKey, text, agentId, sessionId, signal, fetch: fetchImpl } = {}) {
  const body = { text: String(text ?? "") }
  if (agentId) body.agentId = String(agentId)
  if (sessionId) body.sessionId = String(sessionId)
  const { payload, text: raw } = await request(CHAT_PATH, {
    accessKey,
    method: "POST",
    body,
    signal,
    fetch: fetchImpl,
  })
  const created = payload?.sessionId ? payload : payload?.data ?? payload
  const newSessionId = String(created?.sessionId ?? "").trim()
  const workflowId = String(created?.workflowId ?? "").trim()
  if (!newSessionId || !workflowId) {
    throw new BohrError(`OpenAPI 对话响应缺少 sessionId 或 workflowId：${maskAccessKey(sanitizeText(raw, 200))}`, {
      status: 502,
      body: maskedBody(raw),
    })
  }
  return { sessionId: newSessionId, workflowId }
}

export async function openapiSessions({ accessKey, signal, fetch: fetchImpl } = {}) {
  const { payload, text } = await request(SESSIONS_PATH, { accessKey, signal, fetch: fetchImpl })
  const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : null
  if (!list) {
    throw new BohrError(`OpenAPI 会话列表格式无法识别：${maskAccessKey(sanitizeText(text, 200))}`, {
      status: 502,
      body: maskedBody(text),
    })
  }
  return list
}

export async function openapiSession({ accessKey, id, signal, fetch: fetchImpl } = {}) {
  const sessionId = normalizedKey(id)
  if (!sessionId) throw new BohrError("缺少 OpenAPI 会话 id", { status: 400 })
  const { payload, text } = await request(`${SESSIONS_PATH}/${encodeURIComponent(sessionId)}`, {
    accessKey,
    signal,
    fetch: fetchImpl,
  })
  const session = payload?.session ?? payload?.data ?? payload
  if (!session || typeof session !== "object" || Array.isArray(session) || !normalizedKey(session.id)) {
    throw new BohrError(`OpenAPI 会话详情格式无法识别：${maskAccessKey(sanitizeText(text, 200))}`, {
      status: 502,
      body: maskedBody(text),
    })
  }
  return session
}
