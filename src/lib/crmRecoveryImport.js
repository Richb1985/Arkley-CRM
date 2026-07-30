import { deriveOpportunityTrafficLight, normalizeOpportunityTrafficLight } from "../domain/crm/opportunityTrafficLight.js"
import { supabase } from "./supabase.js"

const VALID_CLIENT_TYPES = new Set(["person", "household", "organisation"])
const VALID_CONTACT_METHOD_TYPES = new Set(["email", "phone", "whatsapp", "sms"])
const VALID_OPPORTUNITY_STATUSES = new Set([
  "new",
  "contact_due",
  "contacted",
  "interested",
  "offer_sent",
  "follow_up_later",
  "no_response",
  "not_interested",
  "sold",
  "closed",
])
const VALID_FOLLOW_UP_METHODS = new Set(["whatsapp", "email", "sms", "phone", "manual"])
const VALID_FOLLOW_UP_STATUSES = new Set(["due", "completed", "cancelled", "snoozed"])
const VALID_RESTRICTION_CHANNELS = new Set(["all", "email", "phone", "whatsapp", "sms", "post"])
const VALID_RESTRICTION_TYPES = new Set([
  "do_not_contact",
  "deceased",
  "mailchimp_unsubscribed",
  "mailchimp_cleaned",
  "mailchimp_suppressed",
  "uncertain_consent",
  "phone_do_not_call",
  "whatsapp_do_not_contact",
  "sms_do_not_contact",
])
const VALID_TIMELINE_ACTOR_TYPES = new Set(["manual", "system", "import", "sync"])

const IMPORT_BATCH_SIZE = 200

function requireSupabase() {
  if (!supabase) {
    throw new Error("Supabase client is not configured.")
  }
  return supabase
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "").trim()
  )
}

function hash32(value, seed) {
  let hash = seed >>> 0
  const input = String(value || "")

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return (hash >>> 0).toString(16).padStart(8, "0")
}

function deterministicUuid(namespace, legacyId) {
  const source = `${namespace}:${String(legacyId || "")}`
  const hex = [
    hash32(source, 0x811c9dc5),
    hash32(source, 0x9e3779b1),
    hash32(source, 0x85ebca77),
    hash32(source, 0xc2b2ae3d),
  ].join("")

  const part1 = hex.slice(0, 8)
  const part2 = hex.slice(8, 12)
  const part3 = ((Number.parseInt(hex.slice(12, 16), 16) & 0x0fff) | 0x5000).toString(16).padStart(4, "0")
  const part4 = ((Number.parseInt(hex.slice(16, 20), 16) & 0x3fff) | 0x8000).toString(16).padStart(4, "0")
  const part5 = hex.slice(20, 32)

  return `${part1}-${part2}-${part3}-${part4}-${part5}`
}

function createIdMapper(namespace) {
  const cache = new Map()

  return (legacyId) => {
    const normalized = String(legacyId || "").trim()
    if (!normalized) {
      return deterministicUuid(namespace, `${namespace}-blank`)
    }

    if (isUuid(normalized)) {
      return normalized.toLowerCase()
    }

    if (!cache.has(normalized)) {
      cache.set(normalized, deterministicUuid(namespace, normalized))
    }

    return cache.get(normalized)
  }
}

function compactObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== "" && entry !== null && entry !== undefined)
  )
}

function toNullableNumber(value) {
  if (value === "" || value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeStringArray(values) {
  return Array.isArray(values) ? values.filter(Boolean).map((value) => String(value)) : []
}

function chunk(items, size) {
  const chunks = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

async function upsertInBatches(client, tableName, rows, onConflict = "id") {
  if (!rows.length) return

  for (const batch of chunk(rows, IMPORT_BATCH_SIZE)) {
    const { error } = await client.from(tableName).upsert(batch, { onConflict })
    if (error) {
      throw new Error(`Failed importing ${tableName}: ${error.message}`)
    }
  }
}

function buildUserResolver(recoveredUsers, liveProfiles, currentUserId) {
  const remainingByRole = {
    admin: liveProfiles.filter((profile) => profile.role === "admin" && profile.is_active !== false),
    sales: liveProfiles.filter((profile) => profile.role === "sales" && profile.is_active !== false),
  }

  const matchedProfileIds = new Set()
  const resolved = new Map()

  for (const user of recoveredUsers || []) {
    const legacyId = String(user?.id || "").trim()
    if (!legacyId) continue

    const byId = liveProfiles.find((profile) => profile.user_id === legacyId)
    if (byId) {
      resolved.set(legacyId, byId.user_id)
      matchedProfileIds.add(byId.user_id)
      continue
    }

    const normalizedName = String(user?.name || "").trim().toLowerCase()
    const byName = liveProfiles.find(
      (profile) =>
        !matchedProfileIds.has(profile.user_id) &&
        String(profile.display_name || "").trim().toLowerCase() === normalizedName
    )
    if (byName) {
      resolved.set(legacyId, byName.user_id)
      matchedProfileIds.add(byName.user_id)
      continue
    }

    const roleKey = user?.role === "admin" ? "admin" : "sales"
    const nextRoleProfile = remainingByRole[roleKey].find((profile) => !matchedProfileIds.has(profile.user_id))
    if (nextRoleProfile) {
      resolved.set(legacyId, nextRoleProfile.user_id)
      matchedProfileIds.add(nextRoleProfile.user_id)
      continue
    }

    resolved.set(legacyId, currentUserId)
  }

  return (legacyUserId) => {
    const normalized = String(legacyUserId || "").trim()
    if (!normalized) return null
    if (resolved.has(normalized)) return resolved.get(normalized)
    if (isUuid(normalized) && liveProfiles.some((profile) => profile.user_id === normalized)) {
      return normalized.toLowerCase()
    }
    return currentUserId
  }
}

function getClientRecoveryFields(client, mapClientId) {
  return compactObject({
    legacyId: client.id,
    preferredContactPersonClientId: client.preferredContactPersonClientId
      ? mapClientId(client.preferredContactPersonClientId)
      : "",
    mainContactClientId: client.mainContactClientId ? mapClientId(client.mainContactClientId) : "",
    archivedAt: client.archivedAt || "",
    archivedReason: client.archivedReason || "",
    archivedPreviousStatus: client.archivedPreviousStatus || "",
    importedLifetimeSpend: toNullableNumber(client.lifetimeSpend),
    importedOrderCount: toNullableNumber(client.orderCount),
    importedTypicalSpendMin: toNullableNumber(client.typicalSpendMin),
    importedTypicalSpendMax: toNullableNumber(client.typicalSpendMax),
    importedArtistsPurchased: normalizeStringArray(client.artistsPurchased),
  })
}

function buildClientRows(clients, resolveUserId, mapClientId) {
  return (clients || []).map((client) => ({
    id: mapClientId(client.id),
    client_type: VALID_CLIENT_TYPES.has(client.type) ? client.type : "person",
    display_name: client.displayName || `${client.firstName || ""} ${client.lastName || ""}`.trim() || "Unnamed client",
    first_name: client.firstName || "",
    last_name: client.lastName || "",
    household_name: client.householdName || "",
    organisation_name: client.organisationName || "",
    job_title: client.jobTitle || "",
    assigned_user_id: resolveUserId(client.ownerUserId),
    preferred_contact_method: client.preferredContactMethod || "",
    importance_rating: String(client.importanceRating || ""),
    client_status: client.clientStatus || "prospect",
    artists_of_interest: normalizeStringArray(client.artistsOfInterest),
    styles_of_interest: normalizeStringArray(client.stylesOfInterest),
    tags: normalizeStringArray(client.tags),
    legacy_categories: normalizeStringArray(client.legacyCategories),
    mailchimp_status: client.mailchimpStatus || "",
    email_marketing_status: client.emailMarketingStatus || "",
    unsubscribe_date: client.unsubscribeDate || null,
    consent_source: client.consentSource || "",
    consent_recorded_at: client.consentRecordedAt || null,
    do_not_contact: Boolean(client.doNotContact),
    deceased: Boolean(client.deceased),
    last_personal_contact_at: client.lastPersonalContactAt || null,
    next_follow_up_at: client.nextFollowUpAt || null,
    legacy_summary: client.summary || "",
    raw_source_data: {
      ...(client.rawSourceData || {}),
      crmRecoveryFields: getClientRecoveryFields(client, mapClientId),
    },
    created_at: client.createdAt || new Date().toISOString(),
    updated_at: client.updatedAt || client.createdAt || new Date().toISOString(),
  }))
}

function buildClientRelationshipRows(relationships, mapRelationshipId, mapClientId) {
  return (relationships || []).map((relationship) => ({
    id: mapRelationshipId(relationship.id),
    parent_client_id: mapClientId(relationship.parentClientId),
    child_client_id: mapClientId(relationship.childClientId),
    relationship_type: relationship.relationshipType || "related",
    is_primary: Boolean(relationship.isPrimary),
    notes: relationship.notes || "",
  }))
}

function buildContactMethodRows(contactMethods, mapContactMethodId, mapClientId) {
  return (contactMethods || []).map((contactMethod) => {
    const inferredType =
      VALID_CONTACT_METHOD_TYPES.has(contactMethod.type)
        ? contactMethod.type
        : String(contactMethod.value || "").includes("@")
          ? "email"
          : "phone"

    return {
      id: mapContactMethodId(contactMethod.id),
      client_id: mapClientId(contactMethod.clientId),
      method_type: inferredType,
      method_label: contactMethod.label || "",
      value: String(contactMethod.value || ""),
      is_primary: Boolean(contactMethod.isPrimary),
      source: contactMethod.source || "",
    }
  })
}

function buildAddressRows(addresses, mapAddressId, mapClientId) {
  return (addresses || []).map((address) => ({
    id: mapAddressId(address.id),
    client_id: mapClientId(address.clientId),
    label: address.label || "",
    recipient_name: address.recipientName || "",
    line_1: address.line1 || "",
    line_2: address.line2 || "",
    city: address.city || "",
    region: address.region || "",
    postcode: address.postcode || "",
    country: address.country || "",
    is_primary: Boolean(address.isPrimary),
    source: address.source || "",
  }))
}

function buildRestrictionRows(restrictions, resolveUserId, mapRestrictionId, mapClientId) {
  return (restrictions || [])
    .filter((restriction) => VALID_RESTRICTION_TYPES.has(restriction.type || ""))
    .map((restriction) => ({
      id: mapRestrictionId(restriction.id),
      client_id: mapClientId(restriction.clientId),
      channel: VALID_RESTRICTION_CHANNELS.has(restriction.channel) ? restriction.channel : "all",
      restriction_type: restriction.type,
      reason: restriction.reason || "",
      source: restriction.source || "",
      source_reference: restriction.sourceReference || "",
      is_active: Boolean(restriction.isActive ?? true),
      created_by_user_id: resolveUserId(restriction.createdByUserId),
      created_at: restriction.createdAt || new Date().toISOString(),
      updated_at: restriction.updatedAt || restriction.createdAt || new Date().toISOString(),
    }))
}

function buildSaleRows(sales, resolveUserId, mapSaleId, mapClientId) {
  return (sales || []).map((sale) => ({
    id: mapSaleId(sale.id),
    client_id: sale.clientId ? mapClientId(sale.clientId) : null,
    source_type: sale.sourceType || "",
    source_reference: sale.sourceReference || "",
    sale_date: sale.saleDate || null,
    invoice_reference: sale.invoiceReference || "",
    order_reference: sale.orderReference || "",
    currency: sale.currency || "GBP",
    payment_status: sale.paymentStatus || "",
    payment_date: sale.paymentDate || null,
    sales_channel: sale.salesChannel || "",
    billing_snapshot: sale.billingSnapshot || {},
    shipping_snapshot: sale.shippingSnapshot || {},
    notes: sale.notes || "",
    matched_method: sale.matchedMethod || "",
    matched_by_user_id: resolveUserId(sale.matchedByUserId),
    created_at: sale.createdAt || new Date().toISOString(),
    updated_at: sale.updatedAt || sale.createdAt || new Date().toISOString(),
  }))
}

function buildSaleLineRows(saleLines, mapSaleLineId, mapSaleId) {
  return (saleLines || []).map((saleLine) => ({
    id: mapSaleLineId(saleLine.id),
    sale_id: mapSaleId(saleLine.saleId),
    artist: saleLine.artist || "",
    artwork_title: saleLine.artworkTitle || "",
    artwork_id: saleLine.artworkId || "",
    edition: saleLine.edition || "",
    quantity: Number(saleLine.quantity || 1),
    sale_price: toNullableNumber(saleLine.salePrice),
    discount: toNullableNumber(saleLine.discount),
    tax_treatment: saleLine.taxTreatment || "",
    shopify_product_id: saleLine.shopifyProductId || "",
    created_at: saleLine.createdAt || new Date().toISOString(),
    updated_at: saleLine.updatedAt || saleLine.createdAt || new Date().toISOString(),
  }))
}

function buildOpportunityRows(opportunities, resolveUserId, mapOpportunityId, mapClientId) {
  return (opportunities || []).map((opportunity) => ({
    id: mapOpportunityId(opportunity.id),
    client_id: mapClientId(opportunity.clientId),
    owner_user_id: resolveUserId(opportunity.ownerUserId),
    status: VALID_OPPORTUNITY_STATUSES.has(opportunity.status) ? opportunity.status : "new",
    priority_bucket: opportunity.priorityBucket || "medium",
    traffic_light: normalizeOpportunityTrafficLight(
      opportunity.trafficLight,
      deriveOpportunityTrafficLight(opportunity)
    ),
    title: opportunity.title || opportunity.relatedArtwork || "Untitled opportunity",
    reason_summary: opportunity.reasonSummary || "",
    related_artist: opportunity.relatedArtist || "",
    related_artwork: opportunity.relatedArtwork || "",
    artwork_image_url: opportunity.artworkImageUrl || "",
    artwork_link: opportunity.artworkLink || "",
    lead_date: opportunity.leadDate || null,
    estimated_budget_min: toNullableNumber(opportunity.estimatedBudgetMin),
    estimated_budget_max: toNullableNumber(opportunity.estimatedBudgetMax),
    source_type: opportunity.sourceType || "",
    source_reference: opportunity.sourceReference || "",
    snoozed_until: opportunity.snoozedUntil || null,
    close_reason: opportunity.closeReason || "",
    legacy_label: opportunity.legacyLabel || "",
    attribution_state: opportunity.attributionState || "none",
    created_at: opportunity.createdAt || new Date().toISOString(),
    updated_at: opportunity.updatedAt || opportunity.createdAt || new Date().toISOString(),
  }))
}

function buildOpportunitySignalRows(signals, mapSignalId, mapOpportunityId) {
  return (signals || []).map((signal) => ({
    id: mapSignalId(signal.id),
    opportunity_id: mapOpportunityId(signal.opportunityId),
    signal_type: signal.type || "manual_signal",
    signal_strength: signal.strength || "weak",
    explanation: signal.explanation || "",
    source_system: signal.sourceSystem || "",
    source_reference: signal.sourceReference || "",
    occurred_at: signal.occurredAt || new Date().toISOString(),
    expires_at: signal.expiresAt || null,
    created_at: signal.createdAt || signal.occurredAt || new Date().toISOString(),
  }))
}

function buildFollowUpRows(followUps, resolveUserId, mapFollowUpId, mapClientId, mapOpportunityId) {
  return (followUps || []).map((followUp) => ({
    id: mapFollowUpId(followUp.id),
    client_id: mapClientId(followUp.clientId),
    opportunity_id: followUp.opportunityId ? mapOpportunityId(followUp.opportunityId) : null,
    owner_user_id: resolveUserId(followUp.ownerUserId),
    due_at: followUp.dueAt || new Date().toISOString(),
    method: VALID_FOLLOW_UP_METHODS.has(followUp.method) ? followUp.method : "manual",
    reason: followUp.reason || "",
    status: VALID_FOLLOW_UP_STATUSES.has(followUp.status) ? followUp.status : "due",
    outcome: followUp.outcome || "",
    created_by_user_id: resolveUserId(followUp.createdByUserId),
    completed_at: followUp.completedAt || null,
    created_at: followUp.createdAt || new Date().toISOString(),
    updated_at: followUp.updatedAt || followUp.createdAt || new Date().toISOString(),
  }))
}

function buildTimelineRows(timelineEvents, resolveUserId, mapTimelineId, mapClientId, mapOpportunityId) {
  return (timelineEvents || []).map((event) => ({
    id: mapTimelineId(event.id),
    client_id: mapClientId(event.clientId),
    opportunity_id: event.opportunityId ? mapOpportunityId(event.opportunityId) : null,
    event_type: event.type || "note",
    actor_type: VALID_TIMELINE_ACTOR_TYPES.has(event.actorType) ? event.actorType : "manual",
    title: event.title || "Timeline event",
    summary: event.summary || "",
    details: event.details || {},
    occurred_at: event.occurredAt || new Date().toISOString(),
    created_by_user_id: resolveUserId(event.createdByUserId),
    created_at: event.createdAt || event.occurredAt || new Date().toISOString(),
  }))
}

function buildSavedListRows(savedLists, resolveUserId, mapSavedListId) {
  return (savedLists || []).map((savedList) => ({
    id: mapSavedListId(savedList.id),
    name: savedList.name || "Recovered list",
    filters: savedList.filters || {},
    created_by_user_id: resolveUserId(savedList.createdByUserId),
    created_at: savedList.createdAt || new Date().toISOString(),
    updated_at: savedList.updatedAt || savedList.createdAt || new Date().toISOString(),
  }))
}

function buildImportBatchRows(importBatches, resolveUserId, mapImportBatchId) {
  return (importBatches || []).map((batch) => ({
    id: mapImportBatchId(batch.id),
    import_type: batch.importType || "contacts",
    file_name: batch.fileName || "Recovered import",
    file_hash: batch.fileHash || deterministicUuid("file-hash", batch.id || batch.fileName || "batch"),
    mapping: batch.mapping || {},
    status: batch.status || "uploaded",
    uploaded_by_user_id: resolveUserId(batch.uploadedByUserId),
    uploaded_at: batch.uploadedAt || new Date().toISOString(),
    result_counts: batch.resultCounts || {},
    can_reverse_safely: Boolean(batch.canReverseSafely),
    reversed_at: batch.reversedAt || null,
  }))
}

function buildImportRowRows(importRows, mapImportRowId, mapImportBatchId) {
  return (importRows || []).map((row) => ({
    id: mapImportRowId(row.id),
    batch_id: mapImportBatchId(row.batchId),
    row_number: Number(row.rowNumber || 0),
    row_hash: row.rowHash || deterministicUuid("row-hash", row.id || row.rowNumber || "row"),
    raw_values: row.rawValues || {},
    mapped_values: row.mappedValues || {},
    outcome: row.outcome || "review_required",
    error_messages: normalizeStringArray(row.errorMessages),
    created_record_ids: Array.isArray(row.createdRecordIds) ? row.createdRecordIds : [],
    created_at: row.createdAt || new Date().toISOString(),
    updated_at: row.updatedAt || row.createdAt || new Date().toISOString(),
  }))
}

function buildReviewItemRows(reviewItems, resolveUserId, mapReviewItemId, mapImportBatchId, mapImportRowId) {
  return (reviewItems || []).map((item) => ({
    id: mapReviewItemId(item.id),
    batch_id: item.batchId ? mapImportBatchId(item.batchId) : null,
    import_row_id: item.importRowId ? mapImportRowId(item.importRowId) : null,
    review_type: item.reviewType || "manual_review",
    suggested_matches: item.suggestedMatches || [],
    chosen_action: item.chosenAction || "",
    resolution_notes: item.resolutionNotes || "",
    resolved_by_user_id: resolveUserId(item.resolvedByUserId),
    resolved_at: item.resolvedAt || null,
    created_at: item.createdAt || new Date().toISOString(),
    updated_at: item.updatedAt || item.createdAt || new Date().toISOString(),
  }))
}

export async function importRecoveredDemoStateToSupabase(recoveredState) {
  const client = requireSupabase()
  const {
    data: { session },
    error: sessionError,
  } = await client.auth.getSession()

  if (sessionError) {
    throw new Error(sessionError.message)
  }

  if (!session?.user?.id) {
    throw new Error("Sign into the live CRM first, then run the recovery import.")
  }

  const { data: liveProfiles, error: profileError } = await client
    .from("user_profiles")
    .select("user_id, display_name, role, is_active")

  if (profileError) {
    throw new Error(profileError.message)
  }

  const currentProfile =
    (liveProfiles || []).find((profile) => profile.user_id === session.user.id) || null
  const isAdmin = currentProfile?.role === "admin"
  const resolveUserId = buildUserResolver(recoveredState.users || [], liveProfiles || [], session.user.id)

  const mapClientId = createIdMapper("client")
  const mapRelationshipId = createIdMapper("client-relationship")
  const mapContactMethodId = createIdMapper("contact-method")
  const mapAddressId = createIdMapper("address")
  const mapRestrictionId = createIdMapper("contact-restriction")
  const mapSaleId = createIdMapper("sale")
  const mapSaleLineId = createIdMapper("sale-line")
  const mapOpportunityId = createIdMapper("opportunity")
  const mapSignalId = createIdMapper("opportunity-signal")
  const mapFollowUpId = createIdMapper("follow-up")
  const mapTimelineId = createIdMapper("timeline-event")
  const mapSavedListId = createIdMapper("saved-list")
  const mapImportBatchId = createIdMapper("import-batch")
  const mapImportRowId = createIdMapper("import-row")
  const mapReviewItemId = createIdMapper("review-item")

  const rows = {
    clients: buildClientRows(recoveredState.clients, resolveUserId, mapClientId),
    clientRelationships: buildClientRelationshipRows(
      recoveredState.clientRelationships,
      mapRelationshipId,
      mapClientId
    ),
    contactMethods: buildContactMethodRows(recoveredState.contactMethods, mapContactMethodId, mapClientId),
    addresses: buildAddressRows(recoveredState.addresses, mapAddressId, mapClientId),
    contactRestrictions: buildRestrictionRows(
      recoveredState.contactRestrictions,
      resolveUserId,
      mapRestrictionId,
      mapClientId
    ),
    sales: buildSaleRows(recoveredState.sales, resolveUserId, mapSaleId, mapClientId),
    saleLines: buildSaleLineRows(recoveredState.saleLines, mapSaleLineId, mapSaleId),
    opportunities: buildOpportunityRows(
      recoveredState.opportunities,
      resolveUserId,
      mapOpportunityId,
      mapClientId
    ),
    opportunitySignals: buildOpportunitySignalRows(
      recoveredState.opportunitySignals,
      mapSignalId,
      mapOpportunityId
    ),
    followUps: buildFollowUpRows(
      recoveredState.followUps,
      resolveUserId,
      mapFollowUpId,
      mapClientId,
      mapOpportunityId
    ),
    timelineEvents: buildTimelineRows(
      recoveredState.timelineEvents,
      resolveUserId,
      mapTimelineId,
      mapClientId,
      mapOpportunityId
    ),
    savedLists: buildSavedListRows(recoveredState.savedLists, resolveUserId, mapSavedListId),
    importBatches: buildImportBatchRows(recoveredState.importBatches, resolveUserId, mapImportBatchId),
    importRows: buildImportRowRows(recoveredState.importRows, mapImportRowId, mapImportBatchId),
    reviewItems: buildReviewItemRows(
      recoveredState.reviewItems,
      resolveUserId,
      mapReviewItemId,
      mapImportBatchId,
      mapImportRowId
    ),
  }

  await upsertInBatches(client, "clients", rows.clients)
  await upsertInBatches(client, "client_relationships", rows.clientRelationships)
  await upsertInBatches(client, "contact_methods", rows.contactMethods)
  await upsertInBatches(client, "addresses", rows.addresses)
  await upsertInBatches(client, "contact_restrictions", rows.contactRestrictions)
  await upsertInBatches(client, "sales", rows.sales)
  await upsertInBatches(client, "sale_lines", rows.saleLines)
  await upsertInBatches(client, "opportunities", rows.opportunities)
  await upsertInBatches(client, "opportunity_signals", rows.opportunitySignals)
  await upsertInBatches(client, "follow_ups", rows.followUps)
  await upsertInBatches(client, "timeline_events", rows.timelineEvents)
  await upsertInBatches(client, "saved_lists", rows.savedLists)

  if (isAdmin) {
    await upsertInBatches(client, "import_batches", rows.importBatches)
    await upsertInBatches(client, "import_rows", rows.importRows)
    await upsertInBatches(client, "review_items", rows.reviewItems)
  }

  return {
    profileRole: currentProfile?.role || "sales",
    sessionEmail: session.user.email || "",
    isAdmin,
    importedCounts: {
      clients: rows.clients.length,
      contactMethods: rows.contactMethods.length,
      addresses: rows.addresses.length,
      contactRestrictions: rows.contactRestrictions.length,
      sales: rows.sales.length,
      saleLines: rows.saleLines.length,
      opportunities: rows.opportunities.length,
      opportunitySignals: rows.opportunitySignals.length,
      followUps: rows.followUps.length,
      timelineEvents: rows.timelineEvents.length,
      savedLists: rows.savedLists.length,
      importBatches: isAdmin ? rows.importBatches.length : 0,
      importRows: isAdmin ? rows.importRows.length : 0,
      reviewItems: isAdmin ? rows.reviewItems.length : 0,
    },
  }
}
