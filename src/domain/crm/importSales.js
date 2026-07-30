import { parseCsvText } from "./importContacts.js"
import { makeEventId, nowIso, uniqueStrings } from "./utils.js"

export const SAFE_DEMO_SALES_IMPORT_LIMIT = 5000

export const SALES_IMPORT_TARGETS = [
  "source_reference",
  "sale_date",
  "invoice_reference",
  "order_reference",
  "client_name",
  "billing_name",
  "billing_organisation",
  "billing_address_line_1",
  "billing_address_line_2",
  "billing_city",
  "billing_region",
  "billing_postcode",
  "billing_country",
  "shipping_name",
  "shipping_organisation",
  "shipping_address_line_1",
  "shipping_address_line_2",
  "shipping_city",
  "shipping_region",
  "shipping_postcode",
  "shipping_country",
  "email",
  "artist",
  "artwork_title",
  "artwork_id",
  "edition",
  "currency",
  "sale_amount",
  "payment_paid_flag",
  "payment_date",
  "unpaid_amount",
  "sales_channel",
  "sales_person",
  "notes",
  "raw_only",
  "ignore",
]

const HEADER_MAP = new Map([
  ["id", "source_reference"],
  ["date", "sale_date"],
  ["inv. #", "invoice_reference"],
  ["stock #", "order_reference"],
  ["sold to", "client_name"],
  ["sold to name", "billing_name"],
  ["sold to organisation", "billing_organisation"],
  ["sold to address line1", "billing_address_line_1"],
  ["sold to address line2", "billing_address_line_2"],
  ["sold to town", "billing_city"],
  ["sold to state", "billing_region"],
  ["sold to postcode", "billing_postcode"],
  ["sold to country", "billing_country"],
  ["ship to name", "shipping_name"],
  ["ship to organisation", "shipping_organisation"],
  ["ship to address line1", "shipping_address_line_1"],
  ["ship to address line2", "shipping_address_line_2"],
  ["ship to town", "shipping_city"],
  ["ship to state", "shipping_region"],
  ["ship to postcode", "shipping_postcode"],
  ["ship to country", "shipping_country"],
  ["email address", "email"],
  ["artist", "artist"],
  ["description", "artwork_title"],
  ["artwork id", "artwork_id"],
  ["edition number", "edition"],
  ["currency", "currency"],
  ["sale £", "sale_amount"],
  ["sale €", "sale_amount"],
  ["sale $", "sale_amount"],
  ["sale price (local currency)", "sale_amount"],
  ["gallery fully paid", "payment_paid_flag"],
  ["date invoice fully paid", "payment_date"],
  ["unpaid amount", "unpaid_amount"],
  ["sold by", "sales_person"],
  ["notes", "notes"],
])

function hashString(value) {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index)
    hash |= 0
  }
  return `h${Math.abs(hash)}`
}

function normalizeHeader(header) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
}

function normalizeText(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
}

function normalizeMatchText(value) {
  return normalizeText(value).toLowerCase()
}

function normalizeEmail(value) {
  return normalizeText(value).toLowerCase()
}

function normalizeBoolean(value) {
  const raw = normalizeMatchText(value)
  if (!raw) return null
  if (["true", "yes", "1", "y"].includes(raw)) return true
  if (["false", "no", "0", "n"].includes(raw)) return false
  return null
}

function isValidDate(value) {
  if (!value) return true
  return !Number.isNaN(new Date(value).getTime())
}

function isValidEmail(value) {
  if (!value) return true
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim())
}

function parseNumber(value) {
  if (value === null || value === undefined) return null
  const cleaned = String(value).replaceAll(/[^0-9.-]/g, "")
  if (!cleaned) return null
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeCurrency(value) {
  const raw = normalizeMatchText(value)
  if (!raw) return "GBP"
  if (raw === "£" || raw === "gbp") return "GBP"
  if (raw === "€" || raw === "eur") return "EUR"
  if (raw === "$" || raw === "usd") return "USD"
  return raw.toUpperCase()
}

function normalizePostcode(value) {
  const raw = normalizeText(value).toUpperCase()
  if (!raw) return ""

  const postcodeMatch = raw.match(/[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}/)
  if (postcodeMatch) {
    return postcodeMatch[0].replace(/\s+/g, "")
  }

  return raw.replace(/\s+/g, "")
}

function buildCombinedAddressText(values = []) {
  return values
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join("\n")
}

function getClientCandidateNames(client) {
  return uniqueStrings(
    [
      client.displayName,
      client.householdName,
      client.organisationName,
      `${client.firstName || ""} ${client.lastName || ""}`.trim(),
    ]
      .map((value) => normalizeMatchText(value))
      .filter(Boolean)
  )
}

function getPrimaryAddressMap(state) {
  const map = new Map()

  for (const address of state.addresses || []) {
    if (!address?.clientId) continue
    const existing = map.get(address.clientId)
    if (!existing || address.isPrimary) {
      map.set(address.clientId, address)
    }
  }

  return map
}

function getRelatedClientIds(state, clientId) {
  const linkedIds = new Set([clientId])

  for (const relationship of state.clientRelationships || []) {
    if (relationship.parentClientId === clientId) {
      linkedIds.add(relationship.childClientId)
    }
    if (relationship.childClientId === clientId) {
      linkedIds.add(relationship.parentClientId)
    }
  }

  return [...linkedIds]
}

function buildMappedSaleRow(rawValues, mappings) {
  const mapped = {
    sourceReference: "",
    saleDate: "",
    invoiceReference: "",
    orderReference: "",
    clientName: "",
    billingName: "",
    billingOrganisation: "",
    billingAddressLine1: "",
    billingAddressLine2: "",
    billingCity: "",
    billingRegion: "",
    billingPostcode: "",
    billingCountry: "",
    shippingName: "",
    shippingOrganisation: "",
    shippingAddressLine1: "",
    shippingAddressLine2: "",
    shippingCity: "",
    shippingRegion: "",
    shippingPostcode: "",
    shippingCountry: "",
    email: "",
    artist: "",
    artworkTitle: "",
    artworkId: "",
    edition: "",
    currency: "GBP",
    saleAmount: null,
    paymentPaidFlag: null,
    paymentDate: "",
    unpaidAmount: null,
    paymentStatus: "",
    salesChannel: "",
    salesPerson: "",
    notes: "",
    rawOnly: {},
  }

  for (const [header, value] of Object.entries(rawValues)) {
    const target = mappings[header] || "raw_only"
    const trimmed = String(value || "").trim()

    if (target === "ignore") continue
    if (target === "raw_only") {
      if (trimmed) mapped.rawOnly[header] = trimmed
      continue
    }
    if (!trimmed) continue

    if (target === "source_reference") mapped.sourceReference = trimmed
    else if (target === "sale_date") mapped.saleDate = trimmed
    else if (target === "invoice_reference") mapped.invoiceReference = trimmed
    else if (target === "order_reference") mapped.orderReference = trimmed
    else if (target === "client_name") mapped.clientName = trimmed
    else if (target === "billing_name") mapped.billingName = trimmed
    else if (target === "billing_organisation") mapped.billingOrganisation = trimmed
    else if (target === "billing_address_line_1") mapped.billingAddressLine1 = trimmed
    else if (target === "billing_address_line_2") mapped.billingAddressLine2 = trimmed
    else if (target === "billing_city") mapped.billingCity = trimmed
    else if (target === "billing_region") mapped.billingRegion = trimmed
    else if (target === "billing_postcode") mapped.billingPostcode = trimmed
    else if (target === "billing_country") mapped.billingCountry = trimmed
    else if (target === "shipping_name") mapped.shippingName = trimmed
    else if (target === "shipping_organisation") mapped.shippingOrganisation = trimmed
    else if (target === "shipping_address_line_1") mapped.shippingAddressLine1 = trimmed
    else if (target === "shipping_address_line_2") mapped.shippingAddressLine2 = trimmed
    else if (target === "shipping_city") mapped.shippingCity = trimmed
    else if (target === "shipping_region") mapped.shippingRegion = trimmed
    else if (target === "shipping_postcode") mapped.shippingPostcode = trimmed
    else if (target === "shipping_country") mapped.shippingCountry = trimmed
    else if (target === "email") mapped.email = trimmed
    else if (target === "artist") mapped.artist = trimmed
    else if (target === "artwork_title") mapped.artworkTitle = trimmed
    else if (target === "artwork_id") mapped.artworkId = trimmed
    else if (target === "edition") mapped.edition = trimmed
    else if (target === "currency") mapped.currency = normalizeCurrency(trimmed)
    else if (target === "sale_amount") {
      const parsed = parseNumber(trimmed)
      if (parsed !== null) mapped.saleAmount = parsed
    } else if (target === "payment_paid_flag") mapped.paymentPaidFlag = normalizeBoolean(trimmed)
    else if (target === "payment_date") mapped.paymentDate = trimmed
    else if (target === "unpaid_amount") mapped.unpaidAmount = parseNumber(trimmed)
    else if (target === "sales_channel") mapped.salesChannel = trimmed
    else if (target === "sales_person") mapped.salesPerson = trimmed
    else if (target === "notes") mapped.notes = trimmed
  }

  if (!mapped.billingName) {
    mapped.billingName = mapped.clientName
  }
  if (!mapped.clientName) {
    mapped.clientName =
      mapped.billingName || mapped.shippingName || mapped.billingOrganisation || mapped.shippingOrganisation
  }
  if (!mapped.billingPostcode) {
    mapped.billingPostcode = normalizePostcode(
      buildCombinedAddressText([
        mapped.billingAddressLine1,
        mapped.billingAddressLine2,
        mapped.billingCity,
        mapped.billingRegion,
      ])
    )
  } else {
    mapped.billingPostcode = normalizePostcode(mapped.billingPostcode)
  }
  if (!mapped.shippingPostcode) {
    mapped.shippingPostcode = normalizePostcode(
      buildCombinedAddressText([
        mapped.shippingAddressLine1,
        mapped.shippingAddressLine2,
        mapped.shippingCity,
        mapped.shippingRegion,
      ])
    )
  } else {
    mapped.shippingPostcode = normalizePostcode(mapped.shippingPostcode)
  }

  if (!mapped.paymentStatus) {
    if (mapped.paymentPaidFlag === true || mapped.paymentDate) {
      mapped.paymentStatus = "paid"
    } else if (mapped.unpaidAmount && mapped.unpaidAmount > 0) {
      mapped.paymentStatus = "unpaid"
    } else if (mapped.paymentPaidFlag === false) {
      mapped.paymentStatus = "unpaid"
    }
  }

  return mapped
}

function buildRowKey(row) {
  return `${row.rowNumber}:${row.rowHash}`
}

function buildSaleGroupKey(row) {
  const sourceKey =
    row.mappedValues.invoiceReference ||
    row.mappedValues.orderReference ||
    row.mappedValues.sourceReference ||
    `row-${row.rowNumber}`

  return [
    row.match?.clientId || "",
    sourceKey,
    row.mappedValues.saleDate || "",
    row.mappedValues.currency || "GBP",
  ].join("|")
}

function buildSaleSnapshot(mappedValues, kind) {
  if (kind === "shipping") {
    return {
      name: mappedValues.shippingName || mappedValues.clientName,
      organisation: mappedValues.shippingOrganisation,
      line1: mappedValues.shippingAddressLine1,
      line2: mappedValues.shippingAddressLine2,
      city: mappedValues.shippingCity,
      region: mappedValues.shippingRegion,
      postcode: mappedValues.shippingPostcode,
      country: mappedValues.shippingCountry,
      email: mappedValues.email,
    }
  }

  return {
    name: mappedValues.billingName || mappedValues.clientName,
    organisation: mappedValues.billingOrganisation,
    line1: mappedValues.billingAddressLine1,
    line2: mappedValues.billingAddressLine2,
    city: mappedValues.billingCity,
    region: mappedValues.billingRegion,
    postcode: mappedValues.billingPostcode,
    country: mappedValues.billingCountry,
    email: mappedValues.email,
  }
}

function findExistingMatch(state, mappedRow) {
  const email = normalizeEmail(mappedRow.email)
  if (email) {
    const contactMethod = (state.contactMethods || []).find(
      (item) => item.type === "email" && normalizeEmail(item.value) === email
    )
    if (contactMethod) {
      return { matchType: "exact_email", clientId: contactMethod.clientId }
    }
  }

  const candidateNames = uniqueStrings(
    [
      mappedRow.clientName,
      mappedRow.billingName,
      mappedRow.shippingName,
      mappedRow.billingOrganisation,
      mappedRow.shippingOrganisation,
    ]
      .map((value) => normalizeMatchText(value))
      .filter(Boolean)
  )

  if (!candidateNames.length) return null

  const candidatePostcodes = uniqueStrings(
    [mappedRow.billingPostcode, mappedRow.shippingPostcode].map((value) => normalizePostcode(value)).filter(Boolean)
  )
  const addressByClient = getPrimaryAddressMap(state)

  const matchesByName = (state.clients || []).filter((client) => {
    const clientNames = getClientCandidateNames(client)
    return candidateNames.some((name) => clientNames.includes(name))
  })

  if (candidatePostcodes.length) {
    const postcodeMatches = matchesByName.filter((client) => {
      const relatedPostcodes = getRelatedClientIds(state, client.id)
        .map((relatedClientId) => normalizePostcode(addressByClient.get(relatedClientId)?.postcode))
        .filter(Boolean)

      return relatedPostcodes.some((postcode) => candidatePostcodes.includes(postcode))
    })

    if (postcodeMatches.length === 1) {
      return { matchType: "exact_name_postcode", clientId: postcodeMatches[0].id }
    }

    if (postcodeMatches.length > 1) {
      return {
        matchType: "ambiguous_name_postcode",
        clientIds: postcodeMatches.map((client) => client.id),
      }
    }
  }

  if (matchesByName.length === 1) {
    return { matchType: "possible_name_only", clientId: matchesByName[0].id }
  }

  if (matchesByName.length > 1) {
    return {
      matchType: "ambiguous_name_only",
      clientIds: matchesByName.map((client) => client.id),
    }
  }

  return null
}

function buildReviewReason(match) {
  if (!match) return "No existing client match found."
  if (match.matchType === "possible_name_only") {
    return "Possible existing client matched by name only."
  }
  if (match.matchType === "ambiguous_name_postcode") {
    return "Multiple clients matched the same name and postcode."
  }
  if (match.matchType === "ambiguous_name_only") {
    return "Multiple clients matched the same name."
  }
  return ""
}

function buildSaleGroups(rowResults) {
  const groups = new Map()

  for (const row of rowResults) {
    if (row.outcome !== "linked" || !row.match?.clientId || !row.saleGroupKey) continue

    const existing = groups.get(row.saleGroupKey)
    if (existing) {
      existing.rows.push(row)
      existing.notes = uniqueStrings([existing.notes, row.mappedValues.notes]).join("\n\n")
      existing.sourceReferences = uniqueStrings([
        ...existing.sourceReferences,
        row.mappedValues.sourceReference || `row-${row.rowNumber}`,
      ])
      if (!existing.paymentDate && row.mappedValues.paymentDate) {
        existing.paymentDate = row.mappedValues.paymentDate
      }
      if (!existing.paymentStatus && row.mappedValues.paymentStatus) {
        existing.paymentStatus = row.mappedValues.paymentStatus
      }
      continue
    }

    groups.set(row.saleGroupKey, {
      groupKey: row.saleGroupKey,
      clientId: row.match.clientId,
      matchedMethod: row.match.matchType,
      saleDate: row.mappedValues.saleDate,
      invoiceReference: row.mappedValues.invoiceReference,
      orderReference: row.mappedValues.orderReference,
      currency: row.mappedValues.currency || "GBP",
      paymentStatus: row.mappedValues.paymentStatus,
      paymentDate: row.mappedValues.paymentDate,
      salesChannel: row.mappedValues.salesChannel || "historical_csv",
      salesPerson: row.mappedValues.salesPerson,
      notes: row.mappedValues.notes,
      sourceReferences: [row.mappedValues.sourceReference || `row-${row.rowNumber}`],
      billingSnapshot: buildSaleSnapshot(row.mappedValues, "billing"),
      shippingSnapshot: buildSaleSnapshot(row.mappedValues, "shipping"),
      rows: [row],
    })
  }

  return [...groups.values()]
}

export function getSalesImportRowLabel(row) {
  return (
    row.mappedValues.clientName ||
    row.mappedValues.email ||
    row.mappedValues.invoiceReference ||
    `Row ${row.rowNumber}`
  )
}

export function suggestSalesMappings(headers) {
  return Object.fromEntries(
    headers.map((header) => {
      const target = HEADER_MAP.get(normalizeHeader(header)) || "raw_only"
      return [header, target]
    })
  )
}

export function buildSalesImportPreview({ text, fileName, mappings, state, currentUserId }) {
  const parsed = parseCsvText(text)
  const effectiveMappings = mappings || suggestSalesMappings(parsed.headers)
  const fileHash = hashString(text)
  const duplicateFile = (state.importBatches || []).find(
    (batch) => batch.fileHash === fileHash && batch.importType === "sales" && !batch.reversedAt
  )
  const seenLineKeys = new Set()

  const rowResults = parsed.rows.map((row) => {
    const mapped = buildMappedSaleRow(row.values, effectiveMappings)
    const errors = []
    const warnings = []
    const reviewReasons = []

    if (!mapped.saleDate) {
      errors.push("No sale date found.")
    } else if (!isValidDate(mapped.saleDate)) {
      errors.push("Invalid sale date.")
    }

    if (mapped.paymentDate && !isValidDate(mapped.paymentDate)) {
      errors.push("Invalid payment date.")
    }

    if (mapped.saleAmount === null) {
      errors.push("No sale amount found.")
    } else if (mapped.saleAmount <= 0) {
      errors.push("Sale amount must be greater than zero.")
    }

    if (!mapped.clientName && !mapped.email) {
      errors.push("No usable client identity found.")
    }

    if (!mapped.artist && !mapped.artworkTitle && !mapped.invoiceReference) {
      errors.push("No artwork or invoice reference found.")
    }

    if (mapped.email && !isValidEmail(mapped.email)) {
      warnings.push("Email address could not be used for exact matching.")
    }

    const match = findExistingMatch(state, mapped)
    const reviewReason = buildReviewReason(match)
    if (reviewReason) {
      reviewReasons.push(reviewReason)
    }

    const duplicateLineKey = [
      normalizeMatchText(mapped.clientName || mapped.email),
      mapped.invoiceReference || mapped.orderReference || mapped.sourceReference,
      normalizeMatchText(mapped.artworkId || mapped.artworkTitle),
    ].join("|")
    if (duplicateLineKey.replaceAll("|", "")) {
      if (seenLineKeys.has(duplicateLineKey)) {
        reviewReasons.push("Possible duplicate sale row inside this file.")
      }
      seenLineKeys.add(duplicateLineKey)
    }

    if (!mapped.invoiceReference) {
      warnings.push("No invoice reference found; this will import as a standalone order.")
    }
    if (mapped.paymentStatus === "unpaid") {
      warnings.push("Invoice still shows as unpaid.")
    }

    let outcome = "linked"
    if (errors.length) outcome = "rejected"
    else if (!match || reviewReasons.length) outcome = "review_required"

    const saleGroupKey = outcome === "linked" && match?.clientId ? buildSaleGroupKey({ rowNumber: row.rowNumber, rowHash: hashString(JSON.stringify(row.values)), mappedValues: mapped, match }) : ""

    return {
      rowNumber: row.rowNumber,
      rowHash: hashString(JSON.stringify(row.values)),
      rawValues: row.values,
      mappedValues: mapped,
      match,
      outcome,
      errors,
      warnings,
      reviewReasons,
      saleGroupKey,
    }
  })

  const saleGroups = buildSaleGroups(rowResults)
  const matchedClients = new Set(
    rowResults.filter((row) => row.outcome === "linked" && row.match?.clientId).map((row) => row.match.clientId)
  )

  const summary = {
    totalRows: rowResults.length,
    linked: rowResults.filter((row) => row.outcome === "linked").length,
    reviewRequired: rowResults.filter((row) => row.outcome === "review_required").length,
    rejected: rowResults.filter((row) => row.outcome === "rejected").length,
    linkedOrders: saleGroups.length,
    matchedClients: matchedClients.size,
    duplicateFile: Boolean(duplicateFile),
  }

  return {
    importType: "sales",
    fileName,
    fileHash,
    headers: parsed.headers,
    mappings: effectiveMappings,
    rowResults,
    saleGroups,
    summary,
    duplicateFile,
    createdByUserId: currentUserId,
    createdAt: nowIso(),
  }
}

export function applySalesImport(state, preview) {
  const timestamp = nowIso()
  const batchId = makeEventId("batch")
  const importBatch = {
    id: batchId,
    importType: "sales",
    fileName: preview.fileName,
    fileHash: preview.fileHash,
    mapping: preview.mappings,
    status: "completed",
    uploadedByUserId: preview.createdByUserId,
    uploadedAt: timestamp,
    resultCounts: preview.summary,
    reversedAt: "",
    canReverseSafely: true,
  }

  const createdSales = []
  const createdSaleLines = []
  const importRows = []
  const reviewItems = []
  const saleIdsByGroup = new Map()
  const lineIdsByRow = new Map()

  for (const group of preview.saleGroups || []) {
    const saleId = makeEventId("sale")
    saleIdsByGroup.set(group.groupKey, saleId)

    createdSales.push({
      id: saleId,
      clientId: group.clientId,
      sourceType: "historical_csv",
      sourceReference: group.sourceReferences.join(" | "),
      saleDate: group.saleDate,
      invoiceReference: group.invoiceReference,
      orderReference: group.orderReference,
      currency: group.currency || "GBP",
      paymentStatus: group.paymentStatus || "",
      paymentDate: group.paymentDate || "",
      salesChannel: group.salesChannel || "historical_csv",
      billingSnapshot: group.billingSnapshot,
      shippingSnapshot: group.shippingSnapshot,
      notes: group.notes || "",
      matchedMethod: group.matchedMethod,
      matchedByUserId: preview.createdByUserId,
      createdAt: timestamp,
      updatedAt: timestamp,
    })

    for (const row of group.rows) {
      const lineId = makeEventId("sale-line")
      lineIdsByRow.set(buildRowKey(row), lineId)

      createdSaleLines.push({
        id: lineId,
        saleId,
        artist: row.mappedValues.artist,
        artworkTitle: row.mappedValues.artworkTitle,
        artworkId: row.mappedValues.artworkId,
        edition: row.mappedValues.edition,
        quantity: 1,
        salePrice: Number(row.mappedValues.saleAmount || 0),
        discount: 0,
        taxTreatment: "",
        shopifyProductId: "",
      })
    }
  }

  for (const row of preview.rowResults) {
    const createdRecordIds = []

    if (row.outcome === "linked" && row.saleGroupKey) {
      const saleId = saleIdsByGroup.get(row.saleGroupKey)
      const lineId = lineIdsByRow.get(buildRowKey(row))
      if (saleId) createdRecordIds.push(saleId)
      if (lineId) createdRecordIds.push(lineId)
    }

    if (row.outcome === "review_required") {
      reviewItems.push({
        id: makeEventId("review"),
        batchId,
        importRowId: "",
        reviewType: "sales_client_match_review",
        suggestedMatches: row.match ? [row.match] : [],
        chosenAction: "",
        resolutionNotes: row.reviewReasons.join(" | "),
        resolvedByUserId: "",
        resolvedAt: "",
        createdAt: timestamp,
        updatedAt: timestamp,
      })
    }

    importRows.push({
      id: makeEventId("importrow"),
      batchId,
      rowNumber: row.rowNumber,
      rowHash: row.rowHash,
      rawValues: row.rawValues,
      mappedValues: row.mappedValues,
      outcome: row.outcome,
      errorMessages: [...row.errors, ...row.reviewReasons],
      createdRecordIds,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  }

  reviewItems.forEach((item, index) => {
    const row = importRows.find(
      (candidate) =>
        candidate.outcome === "review_required" &&
        !reviewItems.slice(0, index).some((entry) => entry.importRowId === candidate.id)
    )
    if (row) item.importRowId = row.id
  })

  return {
    ...state,
    importBatches: [...(state.importBatches || []), importBatch],
    sales: [...(state.sales || []), ...createdSales],
    saleLines: [...(state.saleLines || []), ...createdSaleLines],
    importRows: [...(state.importRows || []), ...importRows],
    reviewItems: [...(state.reviewItems || []), ...reviewItems],
    auditEvents: [
      {
        id: makeEventId("audit"),
        entityType: "import_batch",
        entityId: batchId,
        action: "completed",
        beforeData: {},
        afterData: preview.summary,
        summary: `Sales import completed for ${preview.fileName}.`,
        createdByUserId: preview.createdByUserId,
        createdAt: timestamp,
      },
      ...state.auditEvents,
    ],
  }
}

export function reverseSalesImport(state, batchId) {
  const batch = (state.importBatches || []).find((item) => item.id === batchId)
  if (!batch || batch.importType !== "sales" || !batch.canReverseSafely || batch.reversedAt) return state

  const batchRows = (state.importRows || []).filter((row) => row.batchId === batchId)
  const createdIds = new Set(batchRows.flatMap((row) => row.createdRecordIds || []))
  const timestamp = nowIso()

  return {
    ...state,
    importBatches: state.importBatches.map((item) =>
      item.id === batchId
        ? {
            ...item,
            status: "reversed",
            reversedAt: timestamp,
          }
        : item
    ),
    sales: (state.sales || []).filter((item) => !createdIds.has(item.id)),
    saleLines: (state.saleLines || []).filter(
      (item) => !createdIds.has(item.id) && !createdIds.has(item.saleId)
    ),
    auditEvents: [
      {
        id: makeEventId("audit"),
        entityType: "import_batch",
        entityId: batchId,
        action: "reversed",
        beforeData: {},
        afterData: {},
        summary: `Sales import batch ${batch.fileName} was reversed.`,
        createdByUserId: "",
        createdAt: timestamp,
      },
      ...state.auditEvents,
    ],
  }
}
