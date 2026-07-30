# Shopify Integration Scaffold

## Goal Of This First Pass

The first Shopify pass is intentionally narrow:

- confirm the store connection safely on the server
- preview recent products, customers, and orders
- receive webhook deliveries without exposing Shopify secrets in the browser
- write sync activity into `sync_runs`

This pass does not yet auto-write Shopify data into CRM clients, sales, or opportunities. It gives us the secure wiring to do that next.

## Front-End Environment Variables

Set these in the Vite deployment:

- `VITE_APP_USE_SUPABASE=true`
- `VITE_SUPABASE_URL=...`
- `VITE_SUPABASE_ANON_KEY=...`
- `VITE_SHOPIFY_STORE_DOMAIN=your-store.myshopify.com`
- `VITE_SHOPIFY_API_VERSION=2026-07`

## Supabase Edge Function Secrets

Set these in Supabase before testing the integration:

- `SHOPIFY_STORE_DOMAIN`
- `SHOPIFY_CLIENT_ID`
- `SHOPIFY_CLIENT_SECRET`
- `SHOPIFY_API_VERSION`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Notes:

- The current server helper now uses Shopify's client-credentials flow to fetch a short-lived Admin API token.
- The same app client secret is also used to verify webhook HMAC signatures.
- `SHOPIFY_ADMIN_ACCESS_TOKEN` and `SHOPIFY_WEBHOOK_SECRET` are still accepted as legacy overrides if needed during testing.

## Included Functions

### `shopify-backfill`

Purpose:

- run a safe connection test
- fetch a preview of recent Shopify records
- log the result to `sync_runs`

Current output:

- shop summary
- recent customers
- recent products
- recent orders

Recommended first call:

```bash
curl -X POST \
  "${SUPABASE_URL}/functions/v1/shopify-backfill" \
  -H "Authorization: Bearer ${SUPABASE_ANON_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"customersFirst":10,"productsFirst":10,"ordersFirst":10}'
```

### `shopify-webhook`

Purpose:

- accept Shopify webhook deliveries
- verify `X-Shopify-Hmac-Sha256`
- log the topic and basic metadata into `sync_runs`

Current behaviour:

- validates signature
- records the webhook receipt
- does not yet transform the payload into CRM tables

## Recommended First Shopify Webhooks

- `orders/create`
- `orders/updated`
- `products/create`
- `products/update`
- `customers/create`
- `customers/update`

## Next Build Step After This Scaffold

Once the connection and webhook receipts are proven, the next step should be:

1. map Shopify customers into CRM client matching
2. map Shopify orders into `sales` and `sale_lines`
3. map products/artwork links into dashboard signals and purchase history
4. create idempotency rules so repeated webhook deliveries do not duplicate CRM data
