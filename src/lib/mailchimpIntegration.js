import { supabase } from "./supabase.js"

const MAILCHIMP_DEFAULT_LOOKBACK_DAYS = 7

function trimTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "")
}

export function getMailchimpIntegrationStatus(env = {}) {
  const supabaseUrl = trimTrailingSlash(env.VITE_SUPABASE_URL || "")
  const managedModeEnabled =
    env.VITE_APP_USE_SUPABASE === "true" && Boolean(env.VITE_SUPABASE_URL) && Boolean(env.VITE_SUPABASE_ANON_KEY)
  const functionsBaseUrl = supabaseUrl ? `${supabaseUrl}/functions/v1` : ""

  let status = "needs_foundation"
  let tone = "warning"
  let label = "Needs setup"
  let summary = "Supabase managed mode must be enabled before Mailchimp click activity can be synced safely."

  if (managedModeEnabled) {
    status = "server_ready"
    tone = "positive"
    label = "Server scaffold ready"
    summary =
      "The client-side foundation is in place. Add the Mailchimp API key in Supabase before previewing or syncing click activity into the CRM dashboard."
  }

  return {
    status,
    tone,
    label,
    summary,
    managedModeEnabled,
    lookbackDays: MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
    functionsBaseUrl,
    syncEndpoint: functionsBaseUrl ? `${functionsBaseUrl}/mailchimp-campaign-sync` : "",
    requiredServerSecrets: [
      "MAILCHIMP_API_KEY",
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
    ],
    optionalServerSecrets: ["MAILCHIMP_SERVER_PREFIX"],
  }
}

export async function runMailchimpCampaignSync({
  mode = "preview",
  lookbackDays = MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
  recentCampaignCount = 4,
  maxClickedLinksPerCampaign = 12,
  maxMembersPerLink = 100,
} = {}) {
  if (!supabase) {
    throw new Error("Supabase managed mode is not enabled in this CRM session.")
  }

  const integration = getMailchimpIntegrationStatus(import.meta.env)
  if (!integration.syncEndpoint) {
    throw new Error("The Mailchimp sync endpoint is not available until managed mode is configured.")
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession()

  if (sessionError) {
    throw new Error(sessionError.message || "Could not verify the signed-in CRM session.")
  }

  if (!session?.access_token) {
    throw new Error("The CRM session has expired. Please sign in again before running Mailchimp sync.")
  }

  const response = await fetch(integration.syncEndpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mode: mode === "sync" ? "sync" : "preview",
      lookbackDays,
      recentCampaignCount,
      maxClickedLinksPerCampaign,
      maxMembersPerLink,
    }),
  })

  const payload = await response.json().catch(() => null)

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || "Mailchimp sync could not be completed.")
  }

  return payload
}

export { MAILCHIMP_DEFAULT_LOOKBACK_DAYS }
