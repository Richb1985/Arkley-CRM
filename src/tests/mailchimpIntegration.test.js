import test from "node:test"
import assert from "node:assert/strict"
import { getMailchimpIntegrationStatus } from "../lib/mailchimpIntegration.js"

test("getMailchimpIntegrationStatus reports missing foundation by default", () => {
  const status = getMailchimpIntegrationStatus({})

  assert.equal(status.status, "needs_foundation")
  assert.equal(status.lookbackDays, 7)
  assert.equal(status.syncEndpoint, "")
})

test("getMailchimpIntegrationStatus reports server readiness when managed mode is available", () => {
  const status = getMailchimpIntegrationStatus({
    VITE_APP_USE_SUPABASE: "true",
    VITE_SUPABASE_URL: "https://example.supabase.co/",
    VITE_SUPABASE_ANON_KEY: "anon-key",
  })

  assert.equal(status.status, "server_ready")
  assert.equal(
    status.syncEndpoint,
    "https://example.supabase.co/functions/v1/mailchimp-campaign-sync"
  )
  assert.deepEqual(status.requiredServerSecrets, [
    "MAILCHIMP_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ])
  assert.deepEqual(status.optionalServerSecrets, ["MAILCHIMP_SERVER_PREFIX"])
})
