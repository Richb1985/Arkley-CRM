import { corsHeaders, jsonResponse } from "../_shared/cors.js"
import {
  getShopifyConfig,
  recordSyncRun,
  recordSyncRunSafely,
  shopifyAdminGraphql,
} from "../_shared/shopify.js"

const PREVIEW_QUERY = `
  query ShopifyBackfillPreview($customersFirst: Int!, $productsFirst: Int!, $ordersFirst: Int!) {
    shop {
      name
      primaryDomain {
        url
      }
    }
    customers(first: $customersFirst, reverse: true, sortKey: UPDATED_AT) {
      nodes {
        id
        displayName
        firstName
        lastName
        email
        phone
        updatedAt
      }
    }
    products(first: $productsFirst, reverse: true, sortKey: UPDATED_AT) {
      nodes {
        id
        title
        handle
        status
        updatedAt
        onlineStoreUrl
        featuredImage {
          url
        }
      }
    }
    orders(first: $ordersFirst, reverse: true, sortKey: PROCESSED_AT) {
      nodes {
        id
        name
        createdAt
        processedAt
        displayFinancialStatus
        displayFulfillmentStatus
        currentTotalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        customer {
          id
          displayName
          email
          phone
        }
      }
    }
  }
`

function clampLimit(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(Math.max(Math.trunc(number), 1), 50)
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (!["GET", "POST"].includes(request.method)) {
    return jsonResponse({ ok: false, error: "Method not allowed." }, { status: 405 })
  }

  const startedAt = new Date().toISOString()

  try {
    const body =
      request.method === "POST" ? await request.json().catch(() => ({})) : {}
    const customersFirst = clampLimit(body.customersFirst, 10)
    const productsFirst = clampLimit(body.productsFirst, 10)
    const ordersFirst = clampLimit(body.ordersFirst, 10)
    const config = getShopifyConfig()

    const data = await shopifyAdminGraphql(PREVIEW_QUERY, {
      customersFirst,
      productsFirst,
      ordersFirst,
    })

    const preview = {
      shop: {
        name: data.shop?.name || "",
        primaryDomain: data.shop?.primaryDomain?.url || "",
      },
      customers: (data.customers?.nodes || []).map((customer) => ({
        id: customer.id,
        displayName: customer.displayName,
        firstName: customer.firstName || "",
        lastName: customer.lastName || "",
        email: customer.email || "",
        phone: customer.phone || "",
        updatedAt: customer.updatedAt || "",
      })),
      products: (data.products?.nodes || []).map((product) => ({
        id: product.id,
        title: product.title,
        handle: product.handle,
        status: product.status,
        updatedAt: product.updatedAt || "",
        onlineStoreUrl: product.onlineStoreUrl || "",
        featuredImageUrl: product.featuredImage?.url || "",
      })),
      orders: (data.orders?.nodes || []).map((order) => ({
        id: order.id,
        name: order.name,
        createdAt: order.createdAt || "",
        processedAt: order.processedAt || "",
        financialStatus: order.displayFinancialStatus || "",
        fulfillmentStatus: order.displayFulfillmentStatus || "",
        totalAmount: order.currentTotalPriceSet?.shopMoney?.amount || "",
        currencyCode: order.currentTotalPriceSet?.shopMoney?.currencyCode || "",
        customer: {
          id: order.customer?.id || "",
          displayName: order.customer?.displayName || "",
          email: order.customer?.email || "",
          phone: order.customer?.phone || "",
        },
      })),
    }

    await recordSyncRun({
      systemName: "shopify",
      direction: "preview",
      status: "completed",
      startedAt,
      finishedAt: new Date().toISOString(),
      resultCounts: {
        storeDomain: config.storeDomain,
        customers: preview.customers.length,
        products: preview.products.length,
        orders: preview.orders.length,
      },
    })

    return jsonResponse({
      ok: true,
      storeDomain: config.storeDomain,
      apiVersion: config.apiVersion,
      preview,
    })
  } catch (error) {
    await recordSyncRunSafely({
      systemName: "shopify",
      direction: "preview",
      status: "failed",
      startedAt,
      finishedAt: new Date().toISOString(),
      errorSummary: error.message || "Shopify backfill preview failed.",
    })

    return jsonResponse(
      {
        ok: false,
        error: error.message || "Shopify backfill preview failed.",
      },
      { status: 500 }
    )
  }
})
