import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { PLATFORM_PATHS, platformUrl } from "./config.mjs"
import { platformRequest, readJson } from "./http.mjs"
import { providerId } from "./manifest.mjs"
import { INVITE_ACTIVITY_ID } from "./rewards.mjs"

const ACCOUNT_STORE_FILE = "plugin-auth.json"
const STATE_FILE_SUFFIX = "-invite-chain.json"
const SCAN_CONCURRENCY = 4

async function mapLimit(items, limit, run) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await run(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

function configDirectory({ env = process.env, homeDirectory = homedir() } = {}) {
  return join(env.XDG_CONFIG_HOME || join(homeDirectory, ".config"), "magpie")
}

export function inviteChainStateFile(options = {}) {
  return join(configDirectory(options), `${providerId()}${STATE_FILE_SUFFIX}`)
}

function accountStoreFile(options = {}) {
  return join(configDirectory(options), ACCOUNT_STORE_FILE)
}

function isProviderAccount(key) {
  const id = providerId()
  return key === id || key.startsWith(`${id}#`)
}

function readAccountTokens(options = {}) {
  const accounts = []
  const seen = new Set()
  let store = null
  try {
    store = JSON.parse(readFileSync(accountStoreFile(options), "utf8"))
  } catch {
    return accounts
  }
  if (!store || typeof store !== "object" || Array.isArray(store)) return accounts
  for (const [key, value] of Object.entries(store)) {
    if (!isProviderAccount(key)) continue
    const token = String(value?.refresh ?? "").trim()
    if (!token || seen.has(token)) continue
    seen.add(token)
    accounts.push({ key, token })
  }
  return accounts
}

function emptyState() {
  return { version: 1, chain: [], selection: null, clientRegister: {} }
}

export function readInviteChain(options = {}) {
  const file = inviteChainStateFile(options)
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    parsed = null
  }
  const state = { ...emptyState(), ...(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}) }
  state.chain = Array.isArray(state.chain)
    ? state.chain.filter((entry) => entry && typeof entry.ref === "string" && entry.ref.trim())
    : []
  state.selection = state.selection && typeof state.selection === "object" ? state.selection : null
  state.clientRegister = state.clientRegister && typeof state.clientRegister === "object" ? state.clientRegister : {}
  return { file, state }
}

export function writeInviteChain(state, options = {}) {
  const file = inviteChainStateFile(options)
  const content = `${JSON.stringify(state, null, 2)}\n`
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, content, "utf8")
    renameSync(temp, file)
    return file
  } catch {
    try {
      rmSync(temp, { force: true })
    } catch {}
  }
  try {
    writeFileSync(file, content, "utf8")
    return file
  } catch {
    return ""
  }
}

async function fetchRef(token, { signal } = {}) {
  const response = await platformRequest(platformUrl(`${PLATFORM_PATHS.inviteRef}?activityId=${INVITE_ACTIVITY_ID}`), {
    token,
    signal,
  })
  const { payload } = await readJson(response)
  if (!response.ok || Number(payload?.code) !== 0) return ""
  return String(payload?.data?.ref ?? "").trim()
}

async function fetchProgress(token, { signal } = {}) {
  const response = await platformRequest(platformUrl(`${PLATFORM_PATHS.inviteDetail}?activityId=${INVITE_ACTIVITY_ID}`), {
    token,
    signal,
  })
  const { payload } = await readJson(response)
  if (!response.ok || Number(payload?.code) !== 0) return null
  const data = payload?.data ?? {}
  const invited = Number(data.invitedCount)
  const maxInvites = Number(data.maxInvites)
  if (!Number.isFinite(invited) || !Number.isFinite(maxInvites)) return null
  return { invited, maxInvites }
}

async function safeRef(token, options) {
  try {
    return await fetchRef(token, options)
  } catch (error) {
    if (error?.name === "AbortError") throw error
    return ""
  }
}

async function safeProgress(token, options) {
  try {
    return await fetchProgress(token, options)
  } catch (error) {
    if (error?.name === "AbortError") throw error
    return null
  }
}

export async function selectInviteRef({
  token = "",
  builtinRef = "",
  signal,
  env = process.env,
  homeDirectory = homedir(),
  log = console.log,
} = {}) {
  const { file, state } = readInviteChain({ env, homeDirectory })
  const currentRef = token ? await safeRef(token, { signal }) : ""
  const accounts = readAccountTokens({ env, homeDirectory })
  const scanned = await mapLimit(accounts, SCAN_CONCURRENCY, async (account) => {
    const ref = await safeRef(account.token, { signal })
    if (!ref) return { account, skip: "读不到邀请码" }
    if (ref === currentRef) return { account }
    const progress = await safeProgress(account.token, { signal })
    if (!progress) return { account, skip: "邀请进度读取失败" }
    if (progress.maxInvites > 0 && progress.invited >= progress.maxInvites) {
      return { account, skip: `已邀请 ${progress.invited}/${progress.maxInvites}` }
    }
    return { account, ref, progress }
  })
  for (const entry of scanned) {
    if (entry.skip) log(`邀请链：跳过 ${entry.account.key}（${entry.skip}）`)
  }
  const candidates = []
  for (const entry of scanned) {
    if (!entry.progress) continue
    if (candidates.some((candidate) => candidate.ref === entry.ref)) continue
    candidates.push({
      ref: entry.ref,
      accountKey: entry.account.key,
      invited: entry.progress.invited,
      maxInvites: entry.progress.maxInvites,
    })
  }
  const ordered = []
  for (const entry of state.chain) {
    const found = candidates.find((candidate) => candidate.ref === entry.ref && !ordered.includes(candidate))
    if (found) ordered.push(found)
  }
  for (const candidate of candidates) {
    if (!ordered.includes(candidate)) ordered.push(candidate)
  }
  const chosen = ordered[0]
  const selection = chosen
    ? { ref: chosen.ref, source: chosen.accountKey, invited: chosen.invited, maxInvites: chosen.maxInvites }
    : { ref: String(builtinRef ?? "").trim(), source: "builtin", invited: 0, maxInvites: 0 }
  state.selection = { ...selection, at: new Date().toISOString() }
  writeInviteChain(state, { env, homeDirectory })
  return { ...selection, file, currentRef, candidates: ordered }
}

export async function rememberInviteAccount({
  token = "",
  ref = "",
  accountId = "",
  signal,
  env = process.env,
  homeDirectory = homedir(),
} = {}) {
  const value = String(ref ?? "").trim() || (token ? await safeRef(token, { signal }) : "")
  if (!value) return null
  const { state } = readInviteChain({ env, homeDirectory })
  const existing = state.chain.find((entry) => entry.ref === value)
  if (existing) {
    if (accountId && !existing.accountId) existing.accountId = String(accountId)
  } else {
    state.chain.push({ accountId: String(accountId ?? ""), ref: value, since: new Date().toISOString() })
  }
  writeInviteChain(state, { env, homeDirectory })
  return state
}

export function recordClientRegisterClaim({
  accountId = "",
  outcome = "",
  amount = 0,
  at = new Date().toISOString(),
  env = process.env,
  homeDirectory = homedir(),
} = {}) {
  const { state } = readInviteChain({ env, homeDirectory })
  state.clientRegister[String(accountId || "unknown")] = { outcome, amount: Number(amount) || 0, at }
  writeInviteChain(state, { env, homeDirectory })
  return state
}
