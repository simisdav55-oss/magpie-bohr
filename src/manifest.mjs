import { readFileSync } from "node:fs"

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const providers = manifest.magpie?.providers
const providerKey = providers && typeof providers === "object" ? Object.keys(providers)[0] : ""
if (!providerKey) throw new Error("package.json 缺少 magpie.providers，插件无法启动")

export const provider = providers[providerKey]

function requiredText(value, name) {
  const text = String(value ?? "").trim()
  if (!text) throw new Error(`package.json magpie.providers.${providerKey}.${name} 不能为空，插件无法启动`)
  return text
}

function origin(value, name) {
  return requiredText(value, name).replace(/\/+$/, "")
}

export const GATEWAY = origin(provider.api, "api")
export const PORTAL = origin(provider.portal, "portal")
export const PLATFORM = origin(provider.platform, "platform")
export const CLUB = origin(provider.club, "club")
export const SB_CLOUD = origin(provider.sbCloud, "sbCloud")
export const WEBSITE = origin(provider.website, "website")

export function providerId() {
  return requiredText(provider.id, "id")
}

export const PROVIDER_OPTIONS = Array.isArray(provider.options) ? provider.options : []
export const PROVIDER_INVITE_CODE = String(provider.inviteCode ?? "").trim()
export const MAX_CONCURRENCY = manifest.magpie?.maxConcurrency

function optionDefault(key) {
  const entry = PROVIDER_OPTIONS.find((option) => option?.key === key)
  return entry?.default === true
}

export function optionOf(magpie, key) {
  if (typeof magpie?.option !== "function") return optionDefault(key)
  try {
    const value = magpie.option(providerId(), key)
    return value === undefined || value === null ? optionDefault(key) : value === true
  } catch {
    return optionDefault(key)
  }
}
