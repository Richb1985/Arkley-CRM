const SHOPIFY_DEFAULT_API_VERSION = "2026-07"

function trimTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "")
}

function normalizeStoreDomain(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
}

export function getShopifyIntegrationStatus(env = {}) {
  const supabaseUrl = trimTrailingSlash(env.VITE_SUPABASE_URL || "")
  const storeDomain = normalizeStoreDomain(env.VITE_SHOPIFY_STORE_DOMAIN || "")
  const apiVersion = String(env.VITE_SHOPIFY_API_VERSION || "").trim() || SHOPIFY_DEFAULT_API_VERSION
  const managedModeEnabled =
    env.VITE_APP_USE_SUPABASE === "true" && Boolean(env.VITE_SUPABASE_URL) && Boolean(env.VITE_SUPABASE_ANON_KEY)
  const functionsBaseUrl = supabaseUrl ? `${supabaseUrl}/functions/v1` : ""

  let status = "needs_foundation"
  let tone = "warning"
  let label = "Needs setup"
  let summary = "Supabase managed mode must be enabled before a secure Shopify connection can be used."

  if (managedModeEnabled && !storeDomain) {
    status = "needs_store_domain"
    label = "Add store domain"
    summary = "Managed mode is ready, but the Shopify store domain has not been added to the front-end setup yet."
  } else if (!managedModeEnabled && storeDomain) {
    status = "needs_managed_mode"
    label = "Enable managed mode"
    summary = "The Shopify store domain is set, but live managed mode is still off."
  } else if (managedModeEnabled && storeDomain) {
    status = "server_ready"
    tone = "positive"
    label = "Server scaffold ready"
    summary =
      "The client-side foundation is in place. Add server-side Shopify secrets in Supabase before running the backfill preview or webhooks."
  }

  return {
    status,
    tone,
    label,
    summary,
    managedModeEnabled,
    storeDomain,
    apiVersion,
    functionsBaseUrl,
    backfillEndpoint: functionsBaseUrl ? `${functionsBaseUrl}/shopify-backfill` : "",
    webhookEndpoint: functionsBaseUrl ? `${functionsBaseUrl}/shopify-webhook` : "",
    requiredServerSecrets: [
      "SHOPIFY_STORE_DOMAIN",
      "SHOPIFY_CLIENT_ID",
      "SHOPIFY_CLIENT_SECRET",
      "SUPABASE_SERVICE_ROLE_KEY",
    ],
  }
}

export { SHOPIFY_DEFAULT_API_VERSION }
