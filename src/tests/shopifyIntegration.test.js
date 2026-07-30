import test from "node:test"
import assert from "node:assert/strict"
import { getShopifyIntegrationStatus } from "../lib/shopifyIntegration.js"

test("getShopifyIntegrationStatus reports missing foundation by default", () => {
  const status = getShopifyIntegrationStatus({})

  assert.equal(status.status, "needs_foundation")
  assert.equal(status.apiVersion, "2026-07")
  assert.equal(status.backfillEndpoint, "")
})

test("getShopifyIntegrationStatus reports server readiness when managed mode and store are present", () => {
  const status = getShopifyIntegrationStatus({
    VITE_APP_USE_SUPABASE: "true",
    VITE_SUPABASE_URL: "https://example.supabase.co/",
    VITE_SUPABASE_ANON_KEY: "anon-key",
    VITE_SHOPIFY_STORE_DOMAIN: "https://arkley-gallery.myshopify.com/",
  })

  assert.equal(status.status, "server_ready")
  assert.equal(status.storeDomain, "arkley-gallery.myshopify.com")
  assert.equal(
    status.backfillEndpoint,
    "https://example.supabase.co/functions/v1/shopify-backfill"
  )
  assert.equal(
    status.webhookEndpoint,
    "https://example.supabase.co/functions/v1/shopify-webhook"
  )
  assert.deepEqual(status.requiredServerSecrets, [
    "SHOPIFY_STORE_DOMAIN",
    "SHOPIFY_CLIENT_ID",
    "SHOPIFY_CLIENT_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
  ])
})
