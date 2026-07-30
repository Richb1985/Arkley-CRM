# Setup And Deployment Notes

## Required Credentials And Environment Variables

The current build supports a local demo mode by default. To activate managed services, supply:

- `VITE_APP_USE_SUPABASE=true`
- `VITE_SUPABASE_URL=...`
- `VITE_SUPABASE_ANON_KEY=...`
- `VITE_SHOPIFY_STORE_DOMAIN=your-store.myshopify.com`
- `VITE_SHOPIFY_API_VERSION=2026-07` (optional, defaults to `2026-07`)

Server-side Shopify secrets should be stored in Supabase Edge Functions rather than exposed in the Vite app:

- `SHOPIFY_STORE_DOMAIN`
- `SHOPIFY_CLIENT_ID`
- `SHOPIFY_CLIENT_SECRET`
- `SUPABASE_SERVICE_ROLE_KEY`

The live Shopify scaffold now prefers the client-credentials flow. `SHOPIFY_ADMIN_ACCESS_TOKEN` and `SHOPIFY_WEBHOOK_SECRET` remain optional legacy overrides if you ever need them for a fallback test.

Server-side Mailchimp secrets should also stay in Supabase Edge Functions:

- `MAILCHIMP_API_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

If the Mailchimp API key does not include the data-center suffix clearly, add:

- `MAILCHIMP_SERVER_PREFIX`

## Supabase Production Setup

1. Create a Supabase project in a preferred UK region where available. Use an EU region if UK is not available for the chosen account or plan.
2. Apply [`schema.sql`](/Users/barrybizzle/simple-crm/src/supabase/schema.sql:1) to the production database.
3. Create a private storage bucket named `art-app-files`.
4. Enable:
   - email/password login
   - password reset by email
   - TOTP MFA
5. Disable public sign-up. Use invitations or admin-created users only.
6. Configure row-level security policies for all production tables.
7. Configure storage policies so authenticated invited users can only access permitted files.
8. Store all secrets in deployment environment variables, not in source files.
9. If Shopify is being connected, add the Edge Function secrets before testing any live sync.

## Deployment Target

The front end is a Vite SPA and can be deployed to a managed static host.

Recommended production split:

- Front end: managed static hosting
- Auth, Postgres, storage: Supabase
- Server-side integrations and webhooks: Supabase Edge Functions

Static assets may be globally cached, but sensitive business data should remain in the approved UK or EU Supabase region.

## MFA Notes

The UI already includes:

- password login
- password reset trigger
- TOTP MFA challenge handling
- TOTP enrollment screen in settings

Live MFA behaviour still depends on Supabase project settings and live user provisioning.

## Backups And Recovery

Production rollout should include:

- automatic database backups
- secure backup storage
- documented restore test
- storage bucket recovery approach
- audit-log review for sensitive actions

## Version 1 Live-Environment Checklist

- Provision Supabase project
- Apply schema
- Create storage bucket
- Enable auth providers and MFA
- Add first invited user
- Set deployment environment variables
- Deploy front end
- Verify:
  - login
  - MFA challenge
  - password reset
  - uploads
  - recommendation generation
  - CSV imports
  - buy flow to inventory
  - Shopify backfill preview
  - Shopify webhook delivery
  - Mailchimp campaign preview
  - Mailchimp click-lead sync
