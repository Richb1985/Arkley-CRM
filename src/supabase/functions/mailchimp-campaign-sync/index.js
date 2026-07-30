import { corsHeaders, jsonResponse } from "../_shared/cors.js"
import {
  HttpError,
  MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT,
  MAILCHIMP_DEFAULT_LINK_LIMIT,
  MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
  MAILCHIMP_DEFAULT_MEMBER_LIMIT,
  applyMailchimpCampaignSync,
  prepareMailchimpCampaignSync,
  requireAdminUser,
} from "../_shared/mailchimp.js"
import { recordSyncRun, recordSyncRunSafely } from "../_shared/shopify.js"

async function readJsonBody(request) {
  try {
    return await request.json()
  } catch {
    return {}
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, { status: 405 })
  }

  const startedAt = new Date().toISOString()
  const body = await readJsonBody(request)
  const mode = body.mode === "sync" ? "sync" : "preview"

  try {
    await requireAdminUser(request)

    const preparedSync = await prepareMailchimpCampaignSync({
      lookbackDays: body.lookbackDays ?? MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
      recentCampaignCount: body.recentCampaignCount ?? MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT,
      maxClickedLinksPerCampaign:
        body.maxClickedLinksPerCampaign ?? MAILCHIMP_DEFAULT_LINK_LIMIT,
      maxMembersPerLink: body.maxMembersPerLink ?? MAILCHIMP_DEFAULT_MEMBER_LIMIT,
    })

    if (mode === "sync") {
      await applyMailchimpCampaignSync(preparedSync)
    }

    const finishedAt = new Date().toISOString()

    await recordSyncRun({
      systemName: "mailchimp",
      direction: mode,
      status: "completed",
      startedAt,
      finishedAt,
      resultCounts: {
        campaignsScanned: preparedSync.scannedCampaigns,
        linksReviewed: preparedSync.scannedLinks,
        matchedArtworkLinks: preparedSync.matchedArtworkLinks,
        matchedClients: preparedSync.matchedClients,
        unmatchedClickers: preparedSync.unmatchedClickers,
        opportunitiesCreated: mode === "sync" ? preparedSync.opportunitiesCreated : 0,
        opportunitiesUpdated: mode === "sync" ? preparedSync.opportunitiesUpdated : 0,
      },
    })

    return jsonResponse({
      ok: true,
      mode,
      summary: {
        campaignsScanned: preparedSync.scannedCampaigns,
        linksReviewed: preparedSync.scannedLinks,
        matchedArtworkLinks: preparedSync.matchedArtworkLinks,
        matchedClients: preparedSync.matchedClients,
        unmatchedClickers: preparedSync.unmatchedClickers,
        opportunitiesCreated: preparedSync.opportunitiesCreated,
        opportunitiesUpdated: preparedSync.opportunitiesUpdated,
      },
      campaigns: preparedSync.campaignSummaries,
      leads: preparedSync.previewLeads.slice(0, 25),
    })
  } catch (error) {
    const finishedAt = new Date().toISOString()
    const status = error instanceof HttpError ? error.status : 500

    await recordSyncRunSafely({
      systemName: "mailchimp",
      direction: mode,
      status: "failed",
      startedAt,
      finishedAt,
      errorSummary: error?.message || "Mailchimp campaign sync failed.",
    })

    return jsonResponse(
      {
        ok: false,
        error: error?.message || "Mailchimp campaign sync failed.",
      },
      { status }
    )
  }
})
