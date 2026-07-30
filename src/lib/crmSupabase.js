import { supabase } from "./supabase.js"
import { createEmptyCrmState } from "../domain/crm/sampleData.js"
import { deriveOpportunityTrafficLight, normalizeOpportunityTrafficLight } from "../domain/crm/opportunityTrafficLight.js"

const CORE_TABLES = [
  "user_profiles",
  "clients",
  "client_relationships",
  "contact_methods",
  "addresses",
  "contact_restrictions",
  "sales",
  "sale_lines",
  "opportunities",
  "opportunity_signals",
  "follow_ups",
  "timeline_events",
  "audit_events",
  "saved_lists",
]

const OPTIONAL_ADMIN_TABLES = [
  "sync_runs",
  "import_batches",
  "import_rows",
  "review_items",
  "user_presence_sessions",
]
const WRITE_CHUNK_SIZE = 200
const READ_CHUNK_SIZE = 1000
const TABLE_PRIMARY_KEY_COLUMNS = {
  user_profiles: "user_id",
}

function requireSupabase() {
  if (!supabase) {
    throw new Error("Supabase client is not configured.")
  }
  return supabase
}

function chunkItems(items, size = WRITE_CHUNK_SIZE) {
  const chunks = []

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }

  return chunks
}

function normalizeUserId(value) {
  return String(value || "").trim()
}

function sanitizeUserId(value, validUserIds = null) {
  const normalized = normalizeUserId(value)
  if (!normalized) return null
  if (!(validUserIds instanceof Set)) return normalized
  return validUserIds.has(normalized) ? normalized : null
}

async function loadValidUserIds(client) {
  const { data, error } = await client.from("user_profiles").select("user_id")
  if (error) {
    throw new Error(`Failed loading user profiles: ${error.message}`)
  }

  return new Set((data || []).map((row) => normalizeUserId(row.user_id)).filter(Boolean))
}

function buildUserReferenceContext(validUserIds) {
  return {
    validUserIds,
  }
}

function sanitizeStateUserReferences(state, validUserIds) {
  const sanitizeToEmpty = (value) => sanitizeUserId(value, validUserIds) || ""

  return {
    ...state,
    clients: (state.clients || []).map((client) => ({
      ...client,
      ownerUserId: sanitizeToEmpty(client.ownerUserId),
    })),
    opportunities: (state.opportunities || []).map((opportunity) => ({
      ...opportunity,
      ownerUserId: sanitizeToEmpty(opportunity.ownerUserId),
    })),
    followUps: (state.followUps || []).map((followUp) => ({
      ...followUp,
      ownerUserId: sanitizeToEmpty(followUp.ownerUserId),
      createdByUserId: sanitizeToEmpty(followUp.createdByUserId),
    })),
    contactRestrictions: (state.contactRestrictions || []).map((restriction) => ({
      ...restriction,
      createdByUserId: sanitizeToEmpty(restriction.createdByUserId),
    })),
    timelineEvents: (state.timelineEvents || []).map((event) => ({
      ...event,
      createdByUserId: sanitizeToEmpty(event.createdByUserId),
    })),
    auditEvents: (state.auditEvents || []).map((event) => ({
      ...event,
      createdByUserId: sanitizeToEmpty(event.createdByUserId),
    })),
    sales: (state.sales || []).map((sale) => ({
      ...sale,
      matchedByUserId: sanitizeToEmpty(sale.matchedByUserId),
    })),
    importBatches: (state.importBatches || []).map((batch) => ({
      ...batch,
      uploadedByUserId: sanitizeToEmpty(batch.uploadedByUserId),
    })),
    reviewItems: (state.reviewItems || []).map((item) => ({
      ...item,
      resolvedByUserId: sanitizeToEmpty(item.resolvedByUserId),
    })),
    savedLists: (state.savedLists || []).map((savedList) => ({
      ...savedList,
      createdByUserId: sanitizeToEmpty(savedList.createdByUserId),
    })),
  }
}

function collectAddedItems(previousItems = [], nextItems = []) {
  const previousIds = new Set(previousItems.map((item) => item.id))
  return nextItems.filter((item) => !previousIds.has(item.id))
}

function collectChangedItems(previousItems = [], nextItems = []) {
  const previousById = new Map(previousItems.map((item) => [item.id, item]))
  return nextItems.filter((item) => {
    const previous = previousById.get(item.id)
    return previous && previous !== item
  })
}

async function insertRowsInChunks(client, tableName, rows) {
  if (!rows.length) return

  for (const chunk of chunkItems(rows)) {
    const { error } = await client.from(tableName).insert(chunk)
    if (error) {
      throw new Error(`Failed saving ${tableName}: ${error.message}`)
    }
  }
}

async function upsertRowsInChunks(client, tableName, rows, onConflict = "id") {
  if (!rows.length) return

  for (const chunk of chunkItems(rows)) {
    const { error } = await client.from(tableName).upsert(chunk, {
      onConflict,
      ignoreDuplicates: false,
    })
    if (error) {
      throw new Error(`Failed saving ${tableName}: ${error.message}`)
    }
  }
}

async function deleteRowsByColumnInChunks(client, tableName, columnName, values) {
  if (!values.length) return

  for (const chunk of chunkItems(values)) {
    const { error } = await client.from(tableName).delete().in(columnName, chunk)
    if (error) {
      throw new Error(`Failed deleting from ${tableName}: ${error.message}`)
    }
  }
}

async function fetchAllRows(client, tableName) {
  const rows = []
  const orderColumn = TABLE_PRIMARY_KEY_COLUMNS[tableName] || "id"

  for (let fromIndex = 0; ; fromIndex += READ_CHUNK_SIZE) {
    const toIndex = fromIndex + READ_CHUNK_SIZE - 1
    const { data, error } = await client
      .from(tableName)
      .select("*")
      .order(orderColumn, { ascending: true })
      .range(fromIndex, toIndex)

    if (error) {
      throw new Error(`Failed loading ${tableName}: ${error.message}`)
    }

    const chunk = data || []
    rows.push(...chunk)

    if (chunk.length < READ_CHUNK_SIZE) {
      break
    }
  }

  return rows
}

function mapUser(row) {
  return {
    id: row.user_id,
    name: row.display_name,
    email: row.email || "",
    role: row.role,
    isActive: row.is_active,
  }
}

function mapClient(row) {
  const rawSourceData = row.raw_source_data || {}
  const recoveryFields = rawSourceData.crmRecoveryFields || {}

  return {
    id: row.id,
    type: row.client_type,
    displayName: row.display_name,
    firstName: row.first_name,
    lastName: row.last_name,
    householdName: row.household_name,
    organisationName: row.organisation_name,
    jobTitle: row.job_title,
    ownerUserId: row.assigned_user_id || "",
    preferredContactMethod: row.preferred_contact_method,
    importanceRating: row.importance_rating,
    clientStatus: row.client_status,
    artistsOfInterest: row.artists_of_interest || [],
    stylesOfInterest: row.styles_of_interest || [],
    tags: row.tags || [],
    legacyCategories: row.legacy_categories || [],
    mailchimpStatus: row.mailchimp_status,
    emailMarketingStatus: row.email_marketing_status,
    unsubscribeDate: row.unsubscribe_date || "",
    consentSource: row.consent_source,
    consentRecordedAt: row.consent_recorded_at || "",
    doNotContact: row.do_not_contact,
    deceased: row.deceased,
    lastPersonalContactAt: row.last_personal_contact_at || "",
    nextFollowUpAt: row.next_follow_up_at || "",
    summary: row.legacy_summary || "",
    rawSourceData,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...recoveryFields,
  }
}

function mapClientRelationship(row) {
  return {
    id: row.id,
    parentClientId: row.parent_client_id,
    childClientId: row.child_client_id,
    relationshipType: row.relationship_type,
    isPrimary: row.is_primary,
    notes: row.notes || "",
  }
}

function mapContactMethod(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    type: row.method_type,
    label: row.method_label,
    value: row.value,
    isPrimary: row.is_primary,
    source: row.source || "",
  }
}

function mapAddress(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    label: row.label,
    recipientName: row.recipient_name || "",
    line1: row.line_1,
    line2: row.line_2,
    city: row.city,
    region: row.region,
    postcode: row.postcode,
    country: row.country,
    isPrimary: row.is_primary,
    source: row.source || "",
  }
}

function mapRestriction(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    channel: row.channel,
    type: row.restriction_type,
    reason: row.reason,
    source: row.source,
    sourceReference: row.source_reference || "",
    isActive: row.is_active,
    createdByUserId: row.created_by_user_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapOpportunity(row) {
  const trafficLight = normalizeOpportunityTrafficLight(
    row.traffic_light,
    deriveOpportunityTrafficLight({
      status: row.status,
      priorityBucket: row.priority_bucket,
    })
  )

  return {
    id: row.id,
    clientId: row.client_id,
    ownerUserId: row.owner_user_id || "",
    status: row.status,
    priorityBucket: row.priority_bucket,
    trafficLight,
    title: row.title,
    reasonSummary: row.reason_summary,
    relatedArtist: row.related_artist,
    relatedArtwork: row.related_artwork,
    artworkImageUrl: row.artwork_image_url,
    artworkLink: row.artwork_link,
    leadDate: row.lead_date || "",
    estimatedBudgetMin: row.estimated_budget_min,
    estimatedBudgetMax: row.estimated_budget_max,
    sourceType: row.source_type,
    sourceReference: row.source_reference,
    snoozedUntil: row.snoozed_until || "",
    closeReason: row.close_reason,
    legacyLabel: row.legacy_label,
    attributionState: row.attribution_state,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapOpportunitySignal(row) {
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    type: row.signal_type,
    strength: row.signal_strength,
    explanation: row.explanation,
    sourceSystem: row.source_system || "",
    sourceReference: row.source_reference || "",
    occurredAt: row.occurred_at,
    expiresAt: row.expires_at || "",
    createdAt: row.created_at,
  }
}

function mapSale(row) {
  return {
    id: row.id,
    clientId: row.client_id || "",
    sourceType: row.source_type || "",
    sourceReference: row.source_reference || "",
    saleDate: row.sale_date || "",
    invoiceReference: row.invoice_reference || "",
    orderReference: row.order_reference || "",
    currency: row.currency || "GBP",
    paymentStatus: row.payment_status || "",
    paymentDate: row.payment_date || "",
    salesChannel: row.sales_channel || "",
    billingSnapshot: row.billing_snapshot || {},
    shippingSnapshot: row.shipping_snapshot || {},
    notes: row.notes || "",
    matchedMethod: row.matched_method || "",
    matchedByUserId: row.matched_by_user_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapSaleLine(row) {
  return {
    id: row.id,
    saleId: row.sale_id,
    artist: row.artist || "",
    artworkTitle: row.artwork_title || "",
    artworkId: row.artwork_id || "",
    edition: row.edition || "",
    quantity: row.quantity ?? 1,
    salePrice: row.sale_price,
    discount: row.discount,
    taxTreatment: row.tax_treatment || "",
    shopifyProductId: row.shopify_product_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapFollowUp(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    opportunityId: row.opportunity_id || "",
    ownerUserId: row.owner_user_id || "",
    dueAt: row.due_at,
    method: row.method,
    reason: row.reason,
    status: row.status,
    outcome: row.outcome,
    createdByUserId: row.created_by_user_id || "",
    completedAt: row.completed_at || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapTimelineEvent(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    opportunityId: row.opportunity_id || "",
    type: row.event_type,
    actorType: row.actor_type,
    title: row.title,
    summary: row.summary,
    details: row.details || {},
    occurredAt: row.occurred_at,
    createdByUserId: row.created_by_user_id || "",
    createdAt: row.created_at,
  }
}

function mapAuditEvent(row) {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    beforeData: row.before_data || {},
    afterData: row.after_data || {},
    summary: row.summary,
    createdByUserId: row.created_by_user_id || "",
    createdAt: row.created_at,
  }
}

function mapSyncRun(row) {
  return {
    id: row.id,
    systemName: row.system_name,
    direction: row.direction || "inbound",
    status: row.status || "pending",
    startedAt: row.started_at,
    finishedAt: row.finished_at || "",
    resultCounts: row.result_counts || {},
    errorSummary: row.error_summary || "",
  }
}

function mapImportBatch(row) {
  return {
    id: row.id,
    importType: row.import_type,
    fileName: row.file_name,
    fileHash: row.file_hash,
    mapping: row.mapping || {},
    status: row.status || "uploaded",
    uploadedByUserId: row.uploaded_by_user_id || "",
    uploadedAt: row.uploaded_at,
    resultCounts: row.result_counts || {},
    reversedAt: row.reversed_at || "",
    canReverseSafely: Boolean(row.can_reverse_safely),
  }
}

function mapImportRow(row) {
  return {
    id: row.id,
    batchId: row.batch_id,
    rowNumber: row.row_number,
    rowHash: row.row_hash,
    rawValues: row.raw_values || {},
    mappedValues: row.mapped_values || {},
    outcome: row.outcome || "review_required",
    errorMessages: row.error_messages || [],
    createdRecordIds: row.created_record_ids || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapReviewItem(row) {
  return {
    id: row.id,
    batchId: row.batch_id || "",
    importRowId: row.import_row_id || "",
    reviewType: row.review_type,
    suggestedMatches: row.suggested_matches || [],
    chosenAction: row.chosen_action || "",
    resolutionNotes: row.resolution_notes || "",
    resolvedByUserId: row.resolved_by_user_id || "",
    resolvedAt: row.resolved_at || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapUserPresenceSession(row) {
  return {
    id: row.id,
    userId: row.user_id,
    sessionKey: row.session_key || "",
    startedAt: row.started_at,
    lastSeenAt: row.last_seen_at,
    endedAt: row.ended_at || "",
    endedReason: row.ended_reason || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapSavedList(row) {
  return {
    id: row.id,
    name: row.name,
    filters: row.filters || {},
    createdByUserId: row.created_by_user_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toClientRow(client, context = null) {
  const rawSourceData = client.rawSourceData || {}
  const archivedFields = {
    archivedAt: client.archivedAt || "",
    archivedReason: client.archivedReason || "",
    archivedPreviousStatus: client.archivedPreviousStatus || "",
  }

  return {
    id: client.id,
    client_type: client.type,
    display_name: client.displayName,
    first_name: client.firstName || "",
    last_name: client.lastName || "",
    household_name: client.householdName || "",
    organisation_name: client.organisationName || "",
    job_title: client.jobTitle || "",
    assigned_user_id: sanitizeUserId(client.ownerUserId, context?.validUserIds),
    preferred_contact_method: client.preferredContactMethod || "",
    importance_rating: client.importanceRating || "",
    client_status: client.clientStatus || "prospect",
    artists_of_interest: client.artistsOfInterest || [],
    styles_of_interest: client.stylesOfInterest || [],
    tags: client.tags || [],
    legacy_categories: client.legacyCategories || [],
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
      ...rawSourceData,
      crmRecoveryFields: {
        ...(rawSourceData.crmRecoveryFields || {}),
        ...archivedFields,
      },
    },
    created_at: client.createdAt,
    updated_at: client.updatedAt,
  }
}

function toClientRelationshipRow(relationship) {
  return {
    id: relationship.id,
    parent_client_id: relationship.parentClientId,
    child_client_id: relationship.childClientId,
    relationship_type: relationship.relationshipType,
    is_primary: Boolean(relationship.isPrimary),
    notes: relationship.notes || "",
  }
}

function toContactMethodRow(method) {
  return {
    id: method.id,
    client_id: method.clientId,
    method_type: method.type,
    method_label: method.label || "",
    value: method.value,
    is_primary: Boolean(method.isPrimary),
    source: method.source || "",
    created_at: method.createdAt || method.updatedAt || new Date().toISOString(),
    updated_at: method.updatedAt || method.createdAt || new Date().toISOString(),
  }
}

function toAddressRow(address) {
  return {
    id: address.id,
    client_id: address.clientId,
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
    created_at: address.createdAt || address.updatedAt || new Date().toISOString(),
    updated_at: address.updatedAt || address.createdAt || new Date().toISOString(),
  }
}

function toRestrictionRow(restriction, context = null) {
  return {
    id: restriction.id,
    client_id: restriction.clientId,
    channel: restriction.channel || "all",
    restriction_type: restriction.type,
    reason: restriction.reason || "",
    source: restriction.source || "",
    source_reference: restriction.sourceReference || "",
    is_active: restriction.isActive !== false,
    created_by_user_id: sanitizeUserId(restriction.createdByUserId, context?.validUserIds),
    created_at: restriction.createdAt || restriction.updatedAt || new Date().toISOString(),
    updated_at: restriction.updatedAt || restriction.createdAt || new Date().toISOString(),
  }
}

function toOpportunityRow(opportunity, context = null) {
  return {
    id: opportunity.id,
    client_id: opportunity.clientId,
    owner_user_id: sanitizeUserId(opportunity.ownerUserId, context?.validUserIds),
    status: opportunity.status,
    priority_bucket: opportunity.priorityBucket,
    traffic_light: normalizeOpportunityTrafficLight(
      opportunity.trafficLight,
      deriveOpportunityTrafficLight(opportunity)
    ),
    title: opportunity.title,
    reason_summary: opportunity.reasonSummary || "",
    related_artist: opportunity.relatedArtist || "",
    related_artwork: opportunity.relatedArtwork || "",
    artwork_image_url: opportunity.artworkImageUrl || "",
    artwork_link: opportunity.artworkLink || "",
    lead_date: opportunity.leadDate || null,
    estimated_budget_min: opportunity.estimatedBudgetMin ?? null,
    estimated_budget_max: opportunity.estimatedBudgetMax ?? null,
    source_type: opportunity.sourceType || "",
    source_reference: opportunity.sourceReference || "",
    snoozed_until: opportunity.snoozedUntil || null,
    close_reason: opportunity.closeReason || "",
    legacy_label: opportunity.legacyLabel || "",
    attribution_state: opportunity.attributionState || "none",
    created_at: opportunity.createdAt,
    updated_at: opportunity.updatedAt,
  }
}

function toSignalRow(signal) {
  return {
    id: signal.id,
    opportunity_id: signal.opportunityId,
    signal_type: signal.type,
    signal_strength: signal.strength,
    explanation: signal.explanation || "",
    source_system: signal.sourceSystem || "",
    source_reference: signal.sourceReference || "",
    occurred_at: signal.occurredAt,
    expires_at: signal.expiresAt || null,
    created_at: signal.createdAt || signal.occurredAt,
  }
}

function toFollowUpRow(followUp, context = null) {
  return {
    id: followUp.id,
    client_id: followUp.clientId,
    opportunity_id: followUp.opportunityId || null,
    owner_user_id: sanitizeUserId(followUp.ownerUserId, context?.validUserIds),
    due_at: followUp.dueAt,
    method: followUp.method || "manual",
    reason: followUp.reason || "",
    status: followUp.status,
    outcome: followUp.outcome || "",
    created_by_user_id: sanitizeUserId(followUp.createdByUserId, context?.validUserIds),
    completed_at: followUp.completedAt || null,
    created_at: followUp.createdAt,
    updated_at: followUp.updatedAt || followUp.createdAt,
  }
}

function toTimelineRow(event, context = null) {
  return {
    id: event.id,
    client_id: event.clientId,
    opportunity_id: event.opportunityId || null,
    event_type: event.type,
    actor_type: event.actorType || "manual",
    title: event.title,
    summary: event.summary || "",
    details: event.details || {},
    occurred_at: event.occurredAt,
    created_by_user_id: sanitizeUserId(event.createdByUserId, context?.validUserIds),
    created_at: event.createdAt || event.occurredAt,
  }
}

function toAuditRow(event, context = null) {
  return {
    id: event.id,
    entity_type: event.entityType,
    entity_id: event.entityId,
    action: event.action,
    before_data: event.beforeData || {},
    after_data: event.afterData || {},
    summary: event.summary || "",
    created_by_user_id: sanitizeUserId(event.createdByUserId, context?.validUserIds),
    created_at: event.createdAt,
  }
}

function toSavedListRow(savedList, context = null) {
  return {
    id: savedList.id,
    name: savedList.name,
    filters: savedList.filters || {},
    created_by_user_id: sanitizeUserId(savedList.createdByUserId, context?.validUserIds),
    created_at: savedList.createdAt,
    updated_at: savedList.updatedAt || savedList.createdAt,
  }
}

function toSaleRow(sale, context = null) {
  return {
    id: sale.id,
    client_id: sale.clientId || null,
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
    matched_by_user_id: sanitizeUserId(sale.matchedByUserId, context?.validUserIds),
    created_at: sale.createdAt,
    updated_at: sale.updatedAt,
  }
}

function toSaleLineRow(saleLine) {
  return {
    id: saleLine.id,
    sale_id: saleLine.saleId,
    artist: saleLine.artist || "",
    artwork_title: saleLine.artworkTitle || "",
    artwork_id: saleLine.artworkId || "",
    edition: saleLine.edition || "",
    quantity: saleLine.quantity ?? 1,
    sale_price: saleLine.salePrice ?? null,
    discount: saleLine.discount ?? null,
    tax_treatment: saleLine.taxTreatment || "",
    shopify_product_id: saleLine.shopifyProductId || "",
    created_at: saleLine.createdAt || saleLine.updatedAt || new Date().toISOString(),
    updated_at: saleLine.updatedAt || saleLine.createdAt || new Date().toISOString(),
  }
}

function toImportBatchRow(batch, context = null) {
  return {
    id: batch.id,
    import_type: batch.importType,
    file_name: batch.fileName,
    file_hash: batch.fileHash,
    mapping: batch.mapping || {},
    status: batch.status || "completed",
    uploaded_by_user_id: sanitizeUserId(batch.uploadedByUserId, context?.validUserIds),
    uploaded_at: batch.uploadedAt,
    result_counts: batch.resultCounts || {},
    can_reverse_safely: Boolean(batch.canReverseSafely),
    reversed_at: batch.reversedAt || null,
  }
}

function toImportRowRow(importRow) {
  return {
    id: importRow.id,
    batch_id: importRow.batchId,
    row_number: importRow.rowNumber,
    row_hash: importRow.rowHash,
    raw_values: importRow.rawValues || {},
    mapped_values: importRow.mappedValues || {},
    outcome: importRow.outcome || "review_required",
    error_messages: importRow.errorMessages || [],
    created_record_ids: importRow.createdRecordIds || [],
    created_at: importRow.createdAt,
    updated_at: importRow.updatedAt || importRow.createdAt,
  }
}

function toReviewItemRow(reviewItem, context = null) {
  return {
    id: reviewItem.id,
    batch_id: reviewItem.batchId || null,
    import_row_id: reviewItem.importRowId || null,
    review_type: reviewItem.reviewType,
    suggested_matches: reviewItem.suggestedMatches || [],
    chosen_action: reviewItem.chosenAction || "",
    resolution_notes: reviewItem.resolutionNotes || "",
    resolved_by_user_id: sanitizeUserId(reviewItem.resolvedByUserId, context?.validUserIds),
    resolved_at: reviewItem.resolvedAt || null,
    created_at: reviewItem.createdAt,
    updated_at: reviewItem.updatedAt || reviewItem.createdAt,
  }
}

async function insertTimelineEventIfPresent(client, event, context = null) {
  if (!event) return
  await insertRowsInChunks(client, "timeline_events", [toTimelineRow(event, context)])
}

async function tryInsertAuditEvent(client, event, context = null) {
  if (!event) return false

  const { error } = await client.from("audit_events").insert(toAuditRow(event, context))
  return !error
}

async function tryPersistImportHistory(client, { importBatch, importRows = [], reviewItems = [], auditEvent }, context = null) {
  if (!importBatch) return false

  try {
    await insertRowsInChunks(client, "import_batches", [toImportBatchRow(importBatch, context)])
    await insertRowsInChunks(client, "import_rows", importRows.map(toImportRowRow))
    await insertRowsInChunks(client, "review_items", reviewItems.map((item) => toReviewItemRow(item, context)))
    await tryInsertAuditEvent(client, auditEvent, context)
    return true
  } catch {
    return false
  }
}

export async function loadCrmStateFromSupabase({ includeAdminTables = false } = {}) {
  const client = requireSupabase()

  const coreResults = await Promise.all(
    CORE_TABLES.map(async (tableName) => {
      const data = await fetchAllRows(client, tableName)
      return [tableName, data]
    })
  )

  const optionalResults = includeAdminTables
    ? await Promise.all(
        OPTIONAL_ADMIN_TABLES.map(async (tableName) => {
          try {
            const data = await fetchAllRows(client, tableName)
            return [tableName, data]
          } catch {
            return [tableName, []]
          }
        })
      )
    : OPTIONAL_ADMIN_TABLES.map((tableName) => [tableName, []])

  const tableData = Object.fromEntries([...coreResults, ...optionalResults])

  return createEmptyCrmState({
    users: (tableData.user_profiles || []).map(mapUser),
    clients: (tableData.clients || []).map(mapClient),
    clientRelationships: (tableData.client_relationships || []).map(mapClientRelationship),
    contactMethods: (tableData.contact_methods || []).map(mapContactMethod),
    addresses: (tableData.addresses || []).map(mapAddress),
    contactRestrictions: (tableData.contact_restrictions || []).map(mapRestriction),
    sales: (tableData.sales || []).map(mapSale),
    saleLines: (tableData.sale_lines || []).map(mapSaleLine),
    opportunities: (tableData.opportunities || []).map(mapOpportunity),
    opportunitySignals: (tableData.opportunity_signals || []).map(mapOpportunitySignal),
    followUps: (tableData.follow_ups || []).map(mapFollowUp),
    timelineEvents: (tableData.timeline_events || []).map(mapTimelineEvent),
    auditEvents: (tableData.audit_events || []).map(mapAuditEvent),
    syncRuns: (tableData.sync_runs || []).map(mapSyncRun),
    savedLists: (tableData.saved_lists || []).map(mapSavedList),
    importBatches: (tableData.import_batches || []).map(mapImportBatch),
    importRows: (tableData.import_rows || []).map(mapImportRow),
    reviewItems: (tableData.review_items || []).map(mapReviewItem),
    userPresenceSessions: (tableData.user_presence_sessions || []).map(mapUserPresenceSession),
  })
}

export async function persistAddNote({ timelineEvent, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistCompleteFollowUp({
  followUp,
  clientRecord,
  opportunity,
  timelineEvent,
  auditEvent,
}) {
  const client = requireSupabase()

  const { error: followUpError } = await client
    .from("follow_ups")
    .update({
      status: followUp.status,
      outcome: followUp.outcome,
      completed_at: followUp.completedAt || null,
      updated_at: followUp.updatedAt || followUp.completedAt,
    })
    .eq("id", followUp.id)
  if (followUpError) throw new Error(followUpError.message)

  const { error: clientError } = await client
    .from("clients")
    .update({
      last_personal_contact_at: clientRecord.lastPersonalContactAt || null,
      next_follow_up_at: clientRecord.nextFollowUpAt || null,
      updated_at: clientRecord.updatedAt,
    })
    .eq("id", clientRecord.id)
  if (clientError) throw new Error(clientError.message)

  if (opportunity) {
    const { error: opportunityError } = await client
      .from("opportunities")
      .update({
        status: opportunity.status,
        updated_at: opportunity.updatedAt,
      })
      .eq("id", opportunity.id)
    if (opportunityError) throw new Error(opportunityError.message)
  }

  await persistAddNote({ timelineEvent, auditEvent })
}

export async function persistCreateFollowUp({ followUp, clientRecord, timelineEvent, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const { error: followUpError } = await client.from("follow_ups").insert(toFollowUpRow(followUp, context))
  if (followUpError) throw new Error(followUpError.message)

  const { error: clientError } = await client
    .from("clients")
    .update({
      next_follow_up_at: clientRecord.nextFollowUpAt || null,
      updated_at: clientRecord.updatedAt,
    })
    .eq("id", clientRecord.id)
  if (clientError) throw new Error(clientError.message)

  await persistAddNote({ timelineEvent, auditEvent })
}

export async function persistClientRecordUpdate({ clientRecord, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const { id: _id, ...clientUpdate } = toClientRow(clientRecord, context)
  const { error: clientError } = await client
    .from("clients")
    .update(clientUpdate)
    .eq("id", clientRecord.id)
  if (clientError) throw new Error(clientError.message)

  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistOpportunityUpdate({ opportunity, followUps = [], timelineEvent, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const { error: opportunityError } = await client
    .from("opportunities")
    .update({
      owner_user_id: sanitizeUserId(opportunity.ownerUserId, context.validUserIds),
      status: opportunity.status,
      traffic_light: normalizeOpportunityTrafficLight(
        opportunity.trafficLight,
        deriveOpportunityTrafficLight(opportunity)
      ),
      snoozed_until: opportunity.snoozedUntil || null,
      close_reason: opportunity.closeReason || "",
      updated_at: opportunity.updatedAt,
    })
    .eq("id", opportunity.id)
  if (opportunityError) throw new Error(opportunityError.message)

  for (const followUp of followUps) {
    const { error: followUpError } = await client
      .from("follow_ups")
      .update({
        status: followUp.status,
        updated_at: followUp.updatedAt || opportunity.updatedAt,
      })
      .eq("id", followUp.id)
    if (followUpError) throw new Error(followUpError.message)
  }

  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistCreateOpportunity({
  opportunity,
  signal,
  timelineEvent,
  auditEvent,
  clientRecord,
  followUp,
}) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))

  const { error: opportunityError } = await client
    .from("opportunities")
    .insert(toOpportunityRow(opportunity, context))
  if (opportunityError) throw new Error(opportunityError.message)

  const { error: signalError } = await client.from("opportunity_signals").insert(toSignalRow(signal))
  if (signalError) throw new Error(signalError.message)

  const { error: clientError } = await client
    .from("clients")
    .update({
      next_follow_up_at: clientRecord.nextFollowUpAt || null,
      updated_at: clientRecord.updatedAt,
    })
    .eq("id", clientRecord.id)
  if (clientError) throw new Error(clientError.message)

  if (followUp) {
    const { error: followUpError } = await client
      .from("follow_ups")
      .insert(toFollowUpRow(followUp, context))
    if (followUpError) throw new Error(followUpError.message)
  }

  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistCreateManualSale({
  sale,
  saleLine,
  clientRecord,
  timelineEvent,
  auditEvent,
}) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))

  const { error: saleError } = await client.from("sales").insert(toSaleRow(sale, context))
  if (saleError) throw new Error(saleError.message)

  const { error: saleLineError } = await client.from("sale_lines").insert(toSaleLineRow(saleLine))
  if (saleLineError) throw new Error(saleLineError.message)

  if (clientRecord) {
    await upsertRowsInChunks(client, "clients", [toClientRow(clientRecord, context)])
  }

  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistCreateSavedList({ savedList, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const { error: listError } = await client.from("saved_lists").insert(toSavedListRow(savedList, context))
  if (listError) throw new Error(listError.message)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistArchiveClientRecord({
  clientRecord,
  opportunities = [],
  followUps = [],
  timelineEvent,
  auditEvent,
}) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))

  await upsertRowsInChunks(client, "clients", [toClientRow(clientRecord, context)])
  await upsertRowsInChunks(client, "opportunities", opportunities.map((item) => toOpportunityRow(item, context)))
  await upsertRowsInChunks(client, "follow_ups", followUps.map((item) => toFollowUpRow(item, context)))
  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistRestoreArchivedClientRecord({ clientRecord, timelineEvent, auditEvent }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))

  await upsertRowsInChunks(client, "clients", [toClientRow(clientRecord, context)])
  await insertTimelineEventIfPresent(client, timelineEvent, context)
  await tryInsertAuditEvent(client, auditEvent, context)
}

export async function persistPermanentlyDeleteClientRecord({ clientId }) {
  const client = requireSupabase()

  await deleteRowsByColumnInChunks(client, "sales", "client_id", [clientId])

  const { error } = await client.from("clients").delete().eq("id", clientId)
  if (error) {
    throw new Error(error.message)
  }
}

export async function persistPermanentlyDeleteOpportunityRecord({ opportunityId, clientRecord = null }) {
  const client = requireSupabase()

  await deleteRowsByColumnInChunks(client, "timeline_events", "opportunity_id", [opportunityId])

  const { error: deleteError } = await client.from("opportunities").delete().eq("id", opportunityId)
  if (deleteError) {
    throw new Error(deleteError.message)
  }

  if (clientRecord) {
    const context = buildUserReferenceContext(await loadValidUserIds(client))
    const { id: _id, ...clientUpdate } = toClientRow(clientRecord, context)
    const { error: clientError } = await client.from("clients").update(clientUpdate).eq("id", clientRecord.id)
    if (clientError) {
      throw new Error(clientError.message)
    }
  }
}

export async function persistAppliedContactImport({ previousState, nextState }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const addedClients = collectAddedItems(previousState.clients, nextState.clients)
  const changedClients = collectChangedItems(previousState.clients, nextState.clients).filter(
    (item) => !addedClients.some((addedClient) => addedClient.id === item.id)
  )
  const addedContactMethods = collectAddedItems(previousState.contactMethods, nextState.contactMethods)
  const addedAddresses = collectAddedItems(previousState.addresses, nextState.addresses)
  const addedRestrictions = collectAddedItems(
    previousState.contactRestrictions,
    nextState.contactRestrictions
  )
  const addedTimelineEvents = collectAddedItems(previousState.timelineEvents, nextState.timelineEvents)
  const [importBatch] = collectAddedItems(previousState.importBatches || [], nextState.importBatches || [])
  const importRows = collectAddedItems(previousState.importRows || [], nextState.importRows || [])
  const reviewItems = collectAddedItems(previousState.reviewItems || [], nextState.reviewItems || [])
  const [auditEvent] = collectAddedItems(previousState.auditEvents || [], nextState.auditEvents || [])

  await upsertRowsInChunks(
    client,
    "clients",
    [...addedClients, ...changedClients].map((item) => toClientRow(item, context))
  )
  await insertRowsInChunks(client, "contact_methods", addedContactMethods.map(toContactMethodRow))
  await insertRowsInChunks(client, "addresses", addedAddresses.map(toAddressRow))
  await insertRowsInChunks(
    client,
    "contact_restrictions",
    addedRestrictions.map((item) => toRestrictionRow(item, context))
  )
  await insertRowsInChunks(client, "timeline_events", addedTimelineEvents.map((item) => toTimelineRow(item, context)))

  await tryPersistImportHistory(client, {
    importBatch,
    importRows,
    reviewItems,
    auditEvent,
  }, context)

  return sanitizeStateUserReferences(nextState, context.validUserIds)
}

export async function persistAppliedSalesImport({ previousState, nextState }) {
  const client = requireSupabase()
  const context = buildUserReferenceContext(await loadValidUserIds(client))
  const addedSales = collectAddedItems(previousState.sales || [], nextState.sales || [])
  const addedSaleLines = collectAddedItems(previousState.saleLines || [], nextState.saleLines || [])
  const [importBatch] = collectAddedItems(previousState.importBatches || [], nextState.importBatches || [])
  const importRows = collectAddedItems(previousState.importRows || [], nextState.importRows || [])
  const reviewItems = collectAddedItems(previousState.reviewItems || [], nextState.reviewItems || [])
  const [auditEvent] = collectAddedItems(previousState.auditEvents || [], nextState.auditEvents || [])

  await insertRowsInChunks(client, "sales", addedSales.map((item) => toSaleRow(item, context)))
  await insertRowsInChunks(client, "sale_lines", addedSaleLines.map(toSaleLineRow))

  await tryPersistImportHistory(client, {
    importBatch,
    importRows,
    reviewItems,
    auditEvent,
  }, context)

  return sanitizeStateUserReferences(nextState, context.validUserIds)
}
