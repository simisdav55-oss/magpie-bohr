import { claimAcademicWritingPhotons } from "./src/academic-writing.mjs"
import { forward } from "./src/chat.mjs"
import { EXPORT_ACTION, exportAccountsAction } from "./src/export-accounts.mjs"
import { ERROR_TEXT, errorResponse, gatewayKeyOf, portalTokenOf, sanitizeText } from "./src/http.mjs"
import { buildMethods, importAccounts } from "./src/login.mjs"
import { GATEWAY, MAX_CONCURRENCY, PROVIDER_OPTIONS, provider, providerId } from "./src/manifest.mjs"
import { listModels } from "./src/models.mjs"
import { claimClientRegisterForCheckin, usage as readUsage } from "./src/quota.mjs"
import { completeDailyTasks, completeInviteActivity } from "./src/rewards.mjs"
import { completeNoviceTasks } from "./src/novice-tasks.mjs"

const PROVIDER_ID = providerId()

const ACTIONS = [EXPORT_ACTION]

function withActions(result) {
  return { ...result, actions: ACTIONS }
}

const USAGE_CACHE_TTL_MS = 5_000
const USAGE_CACHE_LIMIT = 64

export function server(input = {}) {
  const magpie = input?.magpie
  const usageCache = new Map()
  const auth = {
    provider: PROVIDER_ID,
    ...(MAX_CONCURRENCY ? { maxConcurrency: MAX_CONCURRENCY } : {}),
    options: PROVIDER_OPTIONS,
    methods: buildMethods({ magpie }),
    importFrom: "选择 magpie 导出的账号 JSON，或粘贴 brmToken / cookie 串",
    importFroms: {
      en: "Choose the accounts JSON magpie exported, or paste a brmToken / cookie string",
      zh: "选择 magpie 导出的账号 JSON，或粘贴 brmToken / cookie 串",
    },

    async import(texts, { signal } = {}) {
      try {
        return await importAccounts(texts, { signal })
      } catch (error) {
        return [{ type: "failed", error: sanitizeText(error?.message ?? error, 500) }]
      }
    },

    async loader(getAuth) {
      const account = await Promise.resolve().then(() => getAuth()).catch(() => null)
      return {
        baseURL: GATEWAY,
        apiKey: gatewayKeyOf(account),
        headers: {},
        fetch(input, init = {}) {
          const incoming = input instanceof Request ? input : new Request(input, init)
          return forward(incoming, { auth: account, signal: incoming.signal }).catch((error) => {
            if (error?.name === "AbortError") throw error
            return errorResponse(error)
          })
        },
      }
    },

    async usage(getAuth, _provider, usageOptions = {}) {
      const account = await Promise.resolve().then(() => getAuth()).catch(() => null)
      if (!account?.access && !account?.refresh) {
        return withActions({ error: ERROR_TEXT.signInExpired, windows: [], signIn: "expired" })
      }
      const token = portalTokenOf(account)
      const cached = token ? usageCache.get(token) : null
      if (cached && Date.now() - cached.at < USAGE_CACHE_TTL_MS) {
        return withActions({ ...cached.value, windows: cached.value.windows.map((window) => ({ ...window })) })
      }
      if (cached) usageCache.delete(token)
      try {
        const value = await readUsage({ auth: account, signal: usageOptions?.signal })
        if (token) {
          usageCache.delete(token)
          usageCache.set(token, { at: Date.now(), value: { ...value, windows: value.windows.map((window) => ({ ...window })) } })
          while (usageCache.size > USAGE_CACHE_LIMIT) usageCache.delete(usageCache.keys().next().value)
        }
        return withActions(value)
      } catch (error) {
        if (error?.signIn === "expired") {
          return withActions({ error: ERROR_TEXT.signInExpired, windows: [], signIn: "expired" })
        }
        return withActions({ error: sanitizeText(error?.message ?? error), windows: [] })
      }
    },

    async action(_getAuth, _provider, { id } = {}) {
      return exportAccountsAction({ id, providerIds: [PROVIDER_ID], env: process.env })
    },

    async checkin(getAuth, _provider, options = {}) {
      const account = await Promise.resolve().then(() => getAuth()).catch(() => null)
      const token = portalTokenOf(account)
      if (!token) return { outcome: "ineligible", message: ERROR_TEXT.keyOnlyTasks }
      const signal = options?.signal
      const describe = (error) => error?.name === "AbortError" ? "已取消" : sanitizeText(error?.message ?? error, 200)
      const [daily, novice, desktop, writing, invite] = await Promise.allSettled([
        completeDailyTasks(account, { signal }),
        completeNoviceTasks({ token, signal }),
        claimClientRegisterForCheckin(account, { signal }),
        claimAcademicWritingPhotons(account, { signal }),
        completeInviteActivity(account, { signal }),
      ])
      const parts = []
      let claimed = false
      let credit = 0
      let failed = false
      if (daily.status === "fulfilled") {
        parts.push(`每日任务：${daily.value.message}`)
        if (daily.value.claimed) {
          claimed = true
          credit += Number(daily.value.credit) || 0
        }
      } else {
        failed = true
        parts.push(`每日任务：失败（${describe(daily.reason)}）`)
      }
      if (novice.status === "fulfilled") {
        parts.push(novice.value.message)
        if ((Number(novice.value.changed) || 0) > 0 || (novice.value.rewards?.length || 0) > 0) claimed = true
        for (const reward of novice.value.rewards ?? []) {
          if (reward?.rewardType === "photon") credit += Number(reward.rewardValue) || 0
        }
      } else {
        failed = true
        parts.push(`新手任务：失败（${describe(novice.reason)}）`)
      }
      if (desktop.status === "fulfilled") {
        const value = desktop.value
        if (value.outcome === "received") {
          const amount = Number(value.amount) || 0
          claimed = true
          credit += amount
          parts.push(`客户端注册赠送：已补领${amount ? ` ${amount} 光子` : "光子"}`)
        } else if (value.outcome === "skipped") {
          parts.push("客户端注册赠送：已处理（跳过）")
        } else {
          parts.push(`客户端注册赠送：${value.message || value.outcome || "未领取"}`)
          if (value.outcome === "failed") failed = true
        }
      } else {
        failed = true
        parts.push(`客户端注册赠送：失败（${describe(desktop.reason)}）`)
      }
      if (writing.status === "fulfilled") {
        const value = writing.value
        parts.push(value.message)
        if (value.outcome === "received") {
          claimed = true
          credit += Number(value.amount) || 0
        } else if (value.outcome === "failed") {
          failed = true
        }
      } else {
        failed = true
        parts.push(`学术写作升级赠送：失败（${describe(writing.reason)}）`)
      }
      if (invite.status === "fulfilled") {
        const value = invite.value
        if (value.outcome === "triggered") {
          claimed = true
          parts.push(value.message)
        } else if (value.outcome === "failed") {
          failed = true
          parts.push(value.message)
        } else if (value.outcome === "done") {
          parts.push(value.message)
        } else {
          parts.push(`邀请活跃档：${value.reason || value.message}`)
        }
      } else {
        parts.push(`邀请活跃档：失败（${describe(invite.reason)}）`)
      }
      if (claimed) usageCache.delete(token)
      return {
        outcome: failed && !claimed ? "failed" : claimed ? "claimed" : "done",
        credit,
        message: parts.join("；"),
      }
    },
  }

  return {
    config(cfg) {
      cfg.provider ??= {}
      const existing = cfg.provider[PROVIDER_ID] ?? {}
      cfg.provider[PROVIDER_ID] = {
        ...existing,
        name: existing.name ?? provider.name,
        api: existing.api ?? provider.api,
        website: existing.website || provider.website,
      }
    },

    auth,

    provider: {
      id: PROVIDER_ID,
      async models(_provider, { auth: account } = {}) {
        return listModels({ auth: account })
      },
    },
  }
}

export default { id: PROVIDER_ID, server }
