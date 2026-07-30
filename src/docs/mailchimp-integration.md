# Mailchimp Integration Scaffold

## Goal Of This First Pass

The first Mailchimp pass is intentionally practical:

- read recent campaign click activity on the server
- match clickers back to existing CRM client email addresses
- identify the clicked artist or artwork from the linked page
- create or update live CRM opportunities so those leads appear on the dashboard
- write each preview or sync attempt into `sync_runs`

This pass does not yet run on a schedule. An admin can preview or sync it from the Setup screen once the secrets are in place.

## Front-End Environment Variables

No Mailchimp-specific browser secrets are required.

The front end still needs:

- `VITE_APP_USE_SUPABASE=true`
- `VITE_SUPABASE_URL=...`
- `VITE_SUPABASE_ANON_KEY=...`

## Supabase Edge Function Secrets

Set these in Supabase before testing the integration:

- `MAILCHIMP_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Optional:

- `MAILCHIMP_SERVER_PREFIX`

Notes:

- Most Mailchimp API keys already include the server prefix after the final dash, for example `us19`.
- `MAILCHIMP_SERVER_PREFIX` is only needed if the key format does not expose that suffix clearly.

## Included Function

### `mailchimp-campaign-sync`

Purpose:

- verify the signed-in CRM user is an admin
- preview recent Mailchimp click leads
- optionally write matched click leads into `opportunities` and `opportunity_signals`
- record the run in `sync_runs`

Current behaviour:

- reads recent campaign reports
- inspects clicked links
- fetches linked public artwork pages to identify artist and artwork context
- matches clickers to CRM clients by email address
- groups repeated clicks into a single client-and-artist lead
- updates the live dashboard once the sync is run from the Setup screen

## Next Build Step After This Scaffold

Once the connection is proven and the lead quality looks right, the next step should be:

1. add scheduled Mailchimp sync runs after each campaign send
2. merge Mailchimp click signals into existing active opportunities more deeply
3. store per-campaign engagement history in timeline events
4. add filters for “Mailchimp clickers today” and artist-specific campaign performance
