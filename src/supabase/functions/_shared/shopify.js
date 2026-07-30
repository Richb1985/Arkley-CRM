import { createClient } from "jsr:@supabase/supabase-js@2"

const DEFAULT_API_VERSION = "2026-07"
const ACCESS_TOKEN_REFRESH_BUFFER_MS = 60 * 1000
const clientCredentialsTokenCache = new Map()

function requireEnv(name) {
  const value = Deno.env.get(name)
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

function normalizeStoreDomain(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
}

function byteArrayToBase64(bytes) {
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false

  let mismatch = 0
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }

  return mismatch === 0
}

export function getShopifyConfig() {
  const storeDomain = normalizeStoreDomain(requireEnv("SHOPIFY_STORE_DOMAIN"))
  const adminAccessToken = Deno.env.get("SHOPIFY_ADMIN_ACCESS_TOKEN") || ""
  const clientId = Deno.env.get("SHOPIFY_CLIENT_ID") || ""
  const clientSecret = Deno.env.get("SHOPIFY_CLIENT_SECRET") || ""
  const webhookSecret = Deno.env.get("SHOPIFY_WEBHOOK_SECRET") || clientSecret

  if (!adminAccessToken && (!clientId || !clientSecret)) {
    throw new Error(
      "Missing Shopify credentials. Set SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET, or use SHOPIFY_ADMIN_ACCESS_TOKEN for legacy compatibility."
    )
  }

  if (!webhookSecret) {
    throw new Error(
      "Missing Shopify webhook secret. Set SHOPIFY_CLIENT_SECRET, or override with SHOPIFY_WEBHOOK_SECRET if needed."
    )
  }

  return {
    storeDomain,
    authMode: adminAccessToken ? "static_admin_token" : "client_credentials",
    adminAccessToken,
    clientId,
    clientSecret,
    webhookSecret,
    apiVersion: Deno.env.get("SHOPIFY_API_VERSION") || DEFAULT_API_VERSION,
  }
}

async function getClientCredentialsAccessToken({ storeDomain, clientId, clientSecret }) {
  const cacheKey = `${storeDomain}:${clientId}`
  const cachedToken = clientCredentialsTokenCache.get(cacheKey)

  if (cachedToken && cachedToken.expiresAt > Date.now() + ACCESS_TOKEN_REFRESH_BUFFER_MS) {
    return cachedToken.accessToken
  }

  const response = await fetch(`https://${storeDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    }),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.access_token) {
    const detail = payload?.error_description || payload?.error || payload?.errors || response.statusText
    throw new Error(`Shopify token request failed with ${response.status}: ${detail || "Unknown error"}.`)
  }

  const expiresInSeconds = Number(payload.expires_in) || 86399
  clientCredentialsTokenCache.set(cacheKey, {
    accessToken: payload.access_token,
    expiresAt: Date.now() + expiresInSeconds * 1000,
  })

  return payload.access_token
}

export async function getShopifyAdminAccessToken(config = getShopifyConfig()) {
  if (config.adminAccessToken) {
    return config.adminAccessToken
  }

  return getClientCredentialsAccessToken(config)
}

export async function shopifyAdminGraphql(query, variables = {}) {
  const config = getShopifyConfig()
  const adminAccessToken = await getShopifyAdminAccessToken(config)
  const { storeDomain, apiVersion } = config
  const response = await fetch(`https://${storeDomain}/admin/api/${apiVersion}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": adminAccessToken,
    },
    body: JSON.stringify({ query, variables }),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(`Shopify request failed with ${response.status}.`)
  }
  if (payload?.errors?.length) {
    throw new Error(`Shopify GraphQL returned errors: ${payload.errors.map((item) => item.message).join(" | ")}`)
  }

  return payload?.data || {}
}

export function getSupabaseServiceClient() {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"))
}

export async function recordSyncRun({
  systemName = "shopify",
  direction = "inbound",
  status = "pending",
  startedAt = new Date().toISOString(),
  finishedAt = new Date().toISOString(),
  resultCounts = {},
  errorSummary = "",
}) {
  const supabase = getSupabaseServiceClient()
  const { error } = await supabase.from("sync_runs").insert({
    system_name: systemName,
    direction,
    status,
    started_at: startedAt,
    finished_at: finishedAt,
    result_counts: resultCounts,
    error_summary: errorSummary,
  })

  if (error) {
    throw new Error(`Failed writing sync run: ${error.message}`)
  }
}

export async function recordSyncRunSafely(input) {
  try {
    await recordSyncRun(input)
  } catch (error) {
    console.error("Could not record sync run", error)
  }
}

export function getWebhookHeaders(request) {
  return {
    hmac: request.headers.get("X-Shopify-Hmac-Sha256") || "",
    topic: request.headers.get("X-Shopify-Topic") || "",
    shopDomain: request.headers.get("X-Shopify-Shop-Domain") || "",
    webhookId: request.headers.get("X-Shopify-Webhook-Id") || "",
  }
}

export async function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader) return false

  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody))
  const expected = byteArrayToBase64(new Uint8Array(signature))

  return timingSafeEqual(expected, signatureHeader)
}

export { DEFAULT_API_VERSION }
