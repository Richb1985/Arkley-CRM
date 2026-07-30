import { corsHeaders, jsonResponse } from "../_shared/cors.js"
import {
  getShopifyConfig,
  getWebhookHeaders,
  recordSyncRun,
  recordSyncRunSafely,
  verifyWebhookSignature,
} from "../_shared/shopify.js"

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, { status: 405 })
  }

  const startedAt = new Date().toISOString()
  const rawBody = await request.text()

  try {
    const config = getShopifyConfig()
    const { hmac, topic, shopDomain, webhookId } = getWebhookHeaders(request)

    const verified = await verifyWebhookSignature(rawBody, hmac, config.webhookSecret)
    if (!verified) {
      await recordSyncRunSafely({
        systemName: "shopify",
        direction: "webhook",
        status: "failed",
        startedAt,
        finishedAt: new Date().toISOString(),
        resultCounts: {
          topic,
          shopDomain,
          webhookId,
        },
        errorSummary: "Invalid Shopify webhook signature.",
      })

      return jsonResponse({ ok: false, error: "Invalid webhook signature." }, { status: 401 })
    }

    const payload = rawBody ? JSON.parse(rawBody) : {}
    const resourceId =
      payload?.admin_graphql_api_id || payload?.id || payload?.order_id || payload?.product_id || ""

    await recordSyncRun({
      systemName: "shopify",
      direction: "webhook",
      status: "completed",
      startedAt,
      finishedAt: new Date().toISOString(),
      resultCounts: {
        topic,
        shopDomain,
        webhookId,
        resourceId,
        payloadBytes: rawBody.length,
      },
    })

    return jsonResponse({ ok: true, received: true })
  } catch (error) {
    await recordSyncRunSafely({
      systemName: "shopify",
      direction: "webhook",
      status: "failed",
      startedAt,
      finishedAt: new Date().toISOString(),
      errorSummary: error.message || "Shopify webhook handling failed.",
    })

    return jsonResponse(
      {
        ok: false,
        error: error.message || "Shopify webhook handling failed.",
      },
      { status: 500 }
    )
  }
})
