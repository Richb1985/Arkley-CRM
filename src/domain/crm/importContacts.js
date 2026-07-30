import { CLIENT_TYPES } from "./constants.js"
import { makeEventId, nowIso, uniqueStrings } from "./utils.js"

export const SAFE_DEMO_CONTACT_IMPORT_LIMIT = 5000

export const CONTACT_IMPORT_TARGETS = [
  "first_name",
  "last_name",
  "telephone",
  "email",
  "address_line_1",
  "city",
  "county",
  "postcode",
  "country",
  "artists_of_interest",
  "importance_rating",
  "email_list_status",
  "email_opt_out",
  "unsubscribe_date",
  "do_not_contact",
  "general_information",
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
  "tag",
  "legacy_note",
  "raw_only",
  "ignore",
]

const HEADER_MAP = new Map([
  ["importance rating", "importance_rating"],
  ["first name", "first_name"],
  ["first_name", "first_name"],
  ["last name", "last_name"],
  ["last_name", "last_name"],
  ["telephone", "telephone"],
  ["phone", "telephone"],
  ["email", "email"],
  ["address 1", "address_line_1"],
  ["address_1", "address_line_1"],
  ["town/city", "city"],
  ["town_city", "city"],
  ["county", "county"],
  ["postcode", "postcode"],
  ["country", "country"],
  ["artists of interest", "artists_of_interest"],
  ["tags", "artists_of_interest"],
  ["on email list", "email_list_status"],
  ["user has requested not to be emailed", "email_opt_out"],
  ["email_opt_out", "email_opt_out"],
  ["mailings unsubscribed date", "unsubscribe_date"],
  ["mailings_unsubscribed_date", "unsubscribe_date"],
  ["do not contact", "do_not_contact"],
  ["do_not_contact", "do_not_contact"],
  ["general information", "general_information"],
  ["general_information", "general_information"],
  ["notes", "general_information"],
  ["creation date", "created_at"],
  ["created_at", "created_at"],
  ["created by", "created_by"],
  ["last saved", "updated_at"],
  ["updated_at", "updated_at"],
  ["last saved by", "updated_by"],
])

function isFallbackDisplayName(value) {
  const normalized = String(value || "").trim()
  if (!normalized) return true
  if (normalized.includes("@")) return true
  if (normalized.replaceAll(/[^0-9]/g, "").length >= 7) return true
  return false
}

function hashString(value) {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index)
    hash |= 0
  }
  return `h${Math.abs(hash)}`
}

function normalizeBoolean(value) {
  const raw = String(value || "").trim().toLowerCase()
  if (!raw) return null
  if (["true", "yes", "1", "y"].includes(raw)) return true
  if (["false", "no", "0", "n"].includes(raw)) return false
  return null
}

function isValidEmail(value) {
  if (!value) return true
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim())
}

function parseDateInput(value) {
  const raw = String(value || "").trim()
  if (!raw) return null

  const nativeDate = new Date(raw)
  if (!Number.isNaN(nativeDate.getTime())) return nativeDate

  const slashMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\sT](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (slashMatch) {
    const [, firstPart, secondPart, yearPart, hourPart = "0", minutePart = "0", secondPartTime = "0"] =
      slashMatch
    const firstNumber = Number(firstPart)
    const secondNumber = Number(secondPart)
    const yearNumber = Number(yearPart)
    const hourNumber = Number(hourPart)
    const minuteNumber = Number(minutePart)
    const secondNumberTime = Number(secondPartTime)

    const candidateMonth =
      firstNumber > 12 && secondNumber <= 12 ? secondNumber : firstNumber
    const candidateDay =
      firstNumber > 12 && secondNumber <= 12 ? firstNumber : secondNumber

    const parsed = new Date(
      Date.UTC(yearNumber, candidateMonth - 1, candidateDay, hourNumber, minuteNumber, secondNumberTime)
    )

    if (
      parsed.getUTCFullYear() === yearNumber &&
      parsed.getUTCMonth() === candidateMonth - 1 &&
      parsed.getUTCDate() === candidateDay
    ) {
      return parsed
    }
  }

  return null
}

function isValidDate(value) {
  if (!value) return true
  return Boolean(parseDateInput(value))
}

function normalizePhone(value) {
  return String(value || "").replaceAll(/[^0-9+]/g, "")
}

function hasUsableEmail(value) {
  return Boolean(value) && isValidEmail(value)
}

function splitInterestList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
}

function getValidDateOrBlank(value) {
  const parsed = parseDateInput(value)
  return parsed ? parsed.toISOString() : ""
}

function parseCsvLine(line) {
  const values = []
  let current = ""
  let insideQuotes = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    const next = line[index + 1]

    if (char === '"') {
      if (insideQuotes && next === '"') {
        current += '"'
        index += 1
      } else {
        insideQuotes = !insideQuotes
      }
      continue
    }

    if (char === "," && !insideQuotes) {
      values.push(current)
      current = ""
      continue
    }

    current += char
  }

  values.push(current)
  return values
}

export function parseCsvText(text) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  const lines = []
  let current = ""
  let insideQuotes = false

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index]
    const next = normalized[index + 1]

    if (char === '"') {
      if (insideQuotes && next === '"') {
        current += '""'
        index += 1
      } else {
        insideQuotes = !insideQuotes
        current += char
      }
      continue
    }

    if (char === "\n" && !insideQuotes) {
      lines.push(current)
      current = ""
      continue
    }

    current += char
  }

  if (current) lines.push(current)
  const [headerLine, ...rowLines] = lines.filter((line) => line.trim().length > 0)
  const headers = parseCsvLine(headerLine || "").map((header) => header.trim())
  if (!headers.length || headers.every((header) => !header)) {
    throw new Error("No column headings were found in this CSV file.")
  }
  const rows = rowLines.map((line, index) => {
    const values = parseCsvLine(line)
    const row = {}
    headers.forEach((header, headerIndex) => {
      row[header] = String(values[headerIndex] || "").trim()
    })
    return {
      rowNumber: index + 2,
      values: row,
    }
  })

  return { headers, rows }
}

export function getContactImportRowLabel(row) {
  return (
    `${row.mappedValues.firstName} ${row.mappedValues.lastName}`.trim() ||
    row.mappedValues.email ||
    row.mappedValues.telephone ||
    `Row ${row.rowNumber}`
  )
}

export function suggestContactMappings(headers) {
  return Object.fromEntries(
    headers.map((header) => {
      const target = HEADER_MAP.get(header.trim().toLowerCase()) || "raw_only"
      return [header, target]
    })
  )
}

function buildMappedRow(rawValues, mappings) {
  const mapped = {
    firstName: "",
    lastName: "",
    email: "",
    telephone: "",
    addressLine1: "",
    city: "",
    county: "",
    postcode: "",
    country: "",
    artistsOfInterest: [],
    importanceRating: "",
    emailMarketingStatus: "",
    mailchimpStatus: "",
    unsubscribeDate: "",
    doNotContact: false,
    generalInformation: "",
    createdAt: "",
    createdBy: "",
    updatedAt: "",
    updatedBy: "",
    tags: [],
    legacyNotes: [],
    rawOnly: {},
  }

  for (const [header, value] of Object.entries(rawValues)) {
    const target = mappings[header] || "raw_only"
    const trimmed = String(value || "").trim()
    if (!trimmed && target !== "raw_only") continue

    if (target === "first_name") mapped.firstName = trimmed
    else if (target === "last_name") mapped.lastName = trimmed
    else if (target === "email") mapped.email = trimmed
    else if (target === "telephone") mapped.telephone = normalizePhone(trimmed)
    else if (target === "address_line_1") mapped.addressLine1 = trimmed
    else if (target === "city") mapped.city = trimmed
    else if (target === "county") mapped.county = trimmed
    else if (target === "postcode") mapped.postcode = trimmed
    else if (target === "country") mapped.country = trimmed
    else if (target === "artists_of_interest") mapped.artistsOfInterest = splitInterestList(trimmed)
    else if (target === "importance_rating") mapped.importanceRating = trimmed
    else if (target === "email_list_status") {
      const emailList = normalizeBoolean(trimmed)
      mapped.emailMarketingStatus = emailList === true ? "subscribed" : emailList === false ? "not_on_list" : ""
      if (emailList === true) mapped.mailchimpStatus = "subscribed"
    } else if (target === "email_opt_out") {
      const optedOut = normalizeBoolean(trimmed)
      if (optedOut === true) {
        mapped.emailMarketingStatus = "opted_out"
        mapped.mailchimpStatus = "unsubscribed"
      }
    } else if (target === "unsubscribe_date") mapped.unsubscribeDate = trimmed
    else if (target === "do_not_contact") mapped.doNotContact = normalizeBoolean(trimmed) === true
    else if (target === "general_information") mapped.generalInformation = trimmed
    else if (target === "created_at") mapped.createdAt = trimmed
    else if (target === "created_by") mapped.createdBy = trimmed
    else if (target === "updated_at") mapped.updatedAt = trimmed
    else if (target === "updated_by") mapped.updatedBy = trimmed
    else if (target === "tag") mapped.tags.push(trimmed === "TRUE" ? header : `${header}: ${trimmed}`)
    else if (target === "legacy_note") mapped.legacyNotes.push(`${header}: ${trimmed}`)
    else if (target === "raw_only") mapped.rawOnly[header] = trimmed
  }

  return mapped
}

function findExistingMatch(state, mappedRow) {
  const email = mappedRow.email.trim().toLowerCase()
  const phone = normalizePhone(mappedRow.telephone)
  const fullName = `${mappedRow.firstName} ${mappedRow.lastName}`.trim().toLowerCase()
  const postcode = mappedRow.postcode.trim().toLowerCase()

  if (email) {
    const contactMethod = state.contactMethods.find(
      (item) => item.type === "email" && String(item.value).trim().toLowerCase() === email
    )
    if (contactMethod) return { matchType: "exact_email", clientId: contactMethod.clientId }
  }

  if (phone) {
    const contactMethod = state.contactMethods.find(
      (item) => item.type !== "email" && normalizePhone(item.value) === phone
    )
    if (contactMethod) return { matchType: "exact_phone", clientId: contactMethod.clientId }
  }

  if (fullName && postcode) {
    const addressByClient = new Map(state.addresses.map((address) => [address.clientId, address]))
    const client = state.clients.find((item) => {
      const candidateName = item.displayName.trim().toLowerCase()
      const address = addressByClient.get(item.id)
      return (
        candidateName === fullName &&
        String(address?.postcode || "").trim().toLowerCase() === postcode
      )
    })

    if (client) return { matchType: "possible_name_postcode", clientId: client.id }
  }

  return null
}

export function buildContactImportPreview({ text, fileName, mappings, state, currentUserId }) {
  const parsed = parseCsvText(text)
  const effectiveMappings = mappings || suggestContactMappings(parsed.headers)
  const fileHash = hashString(text)
  const duplicateFile = (state.importBatches || []).find(
    (batch) => batch.fileHash === fileHash && batch.importType === "contacts" && !batch.reversedAt
  )

  const seenEmails = new Set()
  const seenPhones = new Set()

  const rowResults = parsed.rows.map((row) => {
    const mapped = buildMappedRow(row.values, effectiveMappings)
    const errors = []
    const warnings = []
    const reviewReasons = []

    if (!mapped.firstName && !mapped.lastName && !mapped.email && !mapped.telephone) {
      errors.push("No usable contact identity found.")
    }

    if (!isValidEmail(mapped.email)) {
      warnings.push("Invalid email address kept out of contact methods.")
    }

    if (!isValidDate(mapped.unsubscribeDate)) {
      warnings.push("Invalid unsubscribe date ignored.")
    }

    if (!isValidDate(mapped.createdAt)) {
      warnings.push("Invalid creation date replaced on import.")
    }

    if (!isValidDate(mapped.updatedAt)) {
      warnings.push("Invalid last-saved date ignored.")
    }

    const emailKey = mapped.email.trim().toLowerCase()
    const phoneKey = normalizePhone(mapped.telephone)

    if (emailKey) {
      if (seenEmails.has(emailKey)) {
        reviewReasons.push("Duplicate email inside this file.")
      }
      seenEmails.add(emailKey)
    }

    if (phoneKey) {
      if (seenPhones.has(phoneKey)) {
        reviewReasons.push("Duplicate phone inside this file.")
      }
      seenPhones.add(phoneKey)
    }

    const match = findExistingMatch(state, mapped)
    if (match?.matchType === "possible_name_postcode") {
      reviewReasons.push("Possible existing contact matched by name and postcode.")
    }

    let outcome = "create"
    if (errors.length) outcome = "rejected"
    else if (reviewReasons.length) outcome = "review_required"
    else if (match?.matchType === "exact_email" || match?.matchType === "exact_phone") outcome = "update"

    if (mapped.mailchimpStatus === "unsubscribed") {
      warnings.push("Email unsubscribed status detected.")
    }
    if (mapped.doNotContact) {
      warnings.push("Do not contact flag detected.")
    }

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
    }
  })

  const summary = {
    totalRows: rowResults.length,
    create: rowResults.filter((row) => row.outcome === "create").length,
    update: rowResults.filter((row) => row.outcome === "update").length,
    reviewRequired: rowResults.filter((row) => row.outcome === "review_required").length,
    rejected: rowResults.filter((row) => row.outcome === "rejected").length,
    duplicateFile: Boolean(duplicateFile),
  }

  return {
    importType: "contacts",
    fileName,
    fileHash,
    headers: parsed.headers,
    mappings: effectiveMappings,
    rowResults,
    summary,
    duplicateFile,
    createdByUserId: currentUserId,
    createdAt: nowIso(),
  }
}

function mergeClient(existingClient, mappedRow, rawValues) {
  const mappedDisplayName =
    `${mappedRow.firstName} ${mappedRow.lastName}`.trim() || mappedRow.email || mappedRow.telephone
  const shouldUpgradeDisplayName =
    mappedDisplayName &&
    (!existingClient.displayName || isFallbackDisplayName(existingClient.displayName))

  return {
    ...existingClient,
    firstName: existingClient.firstName || mappedRow.firstName,
    lastName: existingClient.lastName || mappedRow.lastName,
    displayName:
      (shouldUpgradeDisplayName ? mappedDisplayName : "") ||
      existingClient.displayName ||
      mappedDisplayName ||
      existingClient.displayName,
    preferredContactMethod:
      existingClient.preferredContactMethod || (mappedRow.telephone ? "phone" : mappedRow.email ? "email" : ""),
    importanceRating: mappedRow.importanceRating || existingClient.importanceRating,
    artistsOfInterest: uniqueStrings([
      ...(existingClient.artistsOfInterest || []),
      ...(mappedRow.artistsOfInterest || []),
    ]),
    tags: uniqueStrings([...(existingClient.tags || []), ...(mappedRow.tags || [])]),
    emailMarketingStatus:
      mappedRow.emailMarketingStatus || existingClient.emailMarketingStatus,
    mailchimpStatus: mappedRow.mailchimpStatus || existingClient.mailchimpStatus,
    unsubscribeDate: mappedRow.unsubscribeDate || existingClient.unsubscribeDate,
    doNotContact: Boolean(existingClient.doNotContact || mappedRow.doNotContact),
    summary: existingClient.summary || mappedRow.generalInformation,
    rawSourceData: {
      ...(existingClient.rawSourceData || {}),
      latestContactImport: rawValues,
    },
    updatedAt: nowIso(),
  }
}

function hasActiveRestriction(state, clientId, type, channel) {
  return state.contactRestrictions.some(
    (restriction) =>
      restriction.clientId === clientId &&
      restriction.type === type &&
      restriction.channel === channel &&
      restriction.isActive
  )
}

function hasMatchingAddress(state, clientId, mappedRow) {
  return state.addresses.some((address) => {
    if (address.clientId !== clientId) return false
    return (
      String(address.line1 || "").trim().toLowerCase() ===
        String(mappedRow.addressLine1 || "").trim().toLowerCase() &&
      String(address.city || "").trim().toLowerCase() ===
        String(mappedRow.city || "").trim().toLowerCase() &&
      String(address.postcode || "").trim().toLowerCase() ===
        String(mappedRow.postcode || "").trim().toLowerCase()
    )
  })
}

export function applyContactImport(state, preview) {
  const timestamp = nowIso()
  const batchId = makeEventId("batch")
  const importBatch = {
    id: batchId,
    importType: "contacts",
    fileName: preview.fileName,
    fileHash: preview.fileHash,
    mapping: preview.mappings,
    status: "completed",
    uploadedByUserId: preview.createdByUserId,
    uploadedAt: timestamp,
    resultCounts: preview.summary,
    reversedAt: "",
    canReverseSafely: preview.summary.update === 0,
  }

  let nextState = {
    ...state,
    importBatches: [...(state.importBatches || []), importBatch],
  }

  const importRows = []
  const reviewItems = []
  const createdIdsByBatch = []

  for (const row of preview.rowResults) {
    const recordIds = []
    let outcome = row.outcome

    if (row.outcome === "create") {
      const clientId = makeEventId("client")
      const client = {
        id: clientId,
        type: CLIENT_TYPES.PERSON,
        displayName:
          `${row.mappedValues.firstName} ${row.mappedValues.lastName}`.trim() ||
          row.mappedValues.email ||
          row.mappedValues.telephone,
        firstName: row.mappedValues.firstName,
        lastName: row.mappedValues.lastName,
        householdName: "",
        organisationName: "",
        jobTitle: "",
        ownerUserId: preview.createdByUserId,
        preferredContactMethod: row.mappedValues.telephone ? "phone" : row.mappedValues.email ? "email" : "",
        importanceRating: row.mappedValues.importanceRating,
        clientStatus: "prospect",
        artistsOfInterest: row.mappedValues.artistsOfInterest,
        stylesOfInterest: [],
        tags: row.mappedValues.tags,
        legacyCategories: [],
        mailchimpStatus: row.mappedValues.mailchimpStatus,
        emailMarketingStatus: row.mappedValues.emailMarketingStatus,
        unsubscribeDate: row.mappedValues.unsubscribeDate,
        consentSource: "",
        consentRecordedAt: "",
        doNotContact: row.mappedValues.doNotContact,
        deceased: false,
        lastPersonalContactAt: "",
        nextFollowUpAt: "",
        summary: row.mappedValues.generalInformation || "",
        rawSourceData: {
          importedContactRow: row.rawValues,
        },
        createdAt: getValidDateOrBlank(row.mappedValues.createdAt) || timestamp,
        updatedAt: getValidDateOrBlank(row.mappedValues.updatedAt) || timestamp,
      }

      nextState.clients = [...nextState.clients, client]
      recordIds.push(clientId)
      createdIdsByBatch.push(clientId)

      if (hasUsableEmail(row.mappedValues.email)) {
        const contactMethodId = makeEventId("contact")
        nextState.contactMethods = [
          ...nextState.contactMethods,
          {
            id: contactMethodId,
            clientId,
            type: "email",
            label: "Primary",
            value: row.mappedValues.email,
            isPrimary: true,
            source: "contact_import",
          },
        ]
        recordIds.push(contactMethodId)
        createdIdsByBatch.push(contactMethodId)
      }

      if (row.mappedValues.telephone) {
        const contactMethodId = makeEventId("contact")
        nextState.contactMethods = [
          ...nextState.contactMethods,
          {
            id: contactMethodId,
            clientId,
            type: "phone",
            label: "Primary",
            value: row.mappedValues.telephone,
            isPrimary: !row.mappedValues.email,
            source: "contact_import",
          },
        ]
        recordIds.push(contactMethodId)
        createdIdsByBatch.push(contactMethodId)
      }

      if (row.mappedValues.addressLine1 || row.mappedValues.city || row.mappedValues.postcode) {
        const addressId = makeEventId("address")
        nextState.addresses = [
          ...nextState.addresses,
          {
            id: addressId,
            clientId,
            label: "Imported",
            recipientName: client.displayName,
            line1: row.mappedValues.addressLine1,
            line2: "",
            city: row.mappedValues.city,
            region: row.mappedValues.county,
            postcode: row.mappedValues.postcode,
            country: row.mappedValues.country,
            isPrimary: true,
            source: "contact_import",
          },
        ]
        recordIds.push(addressId)
        createdIdsByBatch.push(addressId)
      }

      if (row.mappedValues.doNotContact) {
        const restrictionId = makeEventId("restriction")
        nextState.contactRestrictions = [
          ...nextState.contactRestrictions,
          {
            id: restrictionId,
            clientId,
            channel: "all",
            type: "do_not_contact",
            reason: "Imported from contact CSV.",
            source: "contact_import",
            sourceReference: preview.fileName,
            isActive: true,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ]
        recordIds.push(restrictionId)
        createdIdsByBatch.push(restrictionId)
      }

      if (row.mappedValues.mailchimpStatus === "unsubscribed") {
        const restrictionId = makeEventId("restriction")
        nextState.contactRestrictions = [
          ...nextState.contactRestrictions,
          {
            id: restrictionId,
            clientId,
            channel: "email",
            type: "mailchimp_unsubscribed",
            reason: "Imported unsubscribe information from contact CSV.",
            source: "contact_import",
            sourceReference: preview.fileName,
            isActive: true,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ]
        recordIds.push(restrictionId)
        createdIdsByBatch.push(restrictionId)
      }

      if (row.mappedValues.generalInformation || row.mappedValues.legacyNotes.length) {
        const eventId = makeEventId("timeline")
        nextState.timelineEvents = [
          {
            id: eventId,
            clientId,
            opportunityId: "",
            type: "import_note",
            actorType: "import",
            title: "Imported legacy note",
            summary: [row.mappedValues.generalInformation, ...row.mappedValues.legacyNotes]
              .filter(Boolean)
              .join("\n\n"),
            details: {
              source: preview.fileName,
            },
            occurredAt:
              getValidDateOrBlank(row.mappedValues.updatedAt) ||
              getValidDateOrBlank(row.mappedValues.createdAt) ||
              timestamp,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
          },
          ...nextState.timelineEvents,
        ]
        recordIds.push(eventId)
        createdIdsByBatch.push(eventId)
      }
    } else if (row.outcome === "update" && row.match?.clientId) {
      nextState.clients = nextState.clients.map((client) =>
        client.id === row.match.clientId
          ? mergeClient(client, row.mappedValues, row.rawValues)
          : client
      )

      const existingMethods = nextState.contactMethods.filter((item) => item.clientId === row.match.clientId)
      if (hasUsableEmail(row.mappedValues.email)) {
        const exists = existingMethods.some(
          (item) => item.type === "email" && item.value.trim().toLowerCase() === row.mappedValues.email.trim().toLowerCase()
        )
        if (!exists) {
          nextState.contactMethods = [
            ...nextState.contactMethods,
            {
              id: makeEventId("contact"),
              clientId: row.match.clientId,
              type: "email",
              label: "Imported",
              value: row.mappedValues.email,
              isPrimary: false,
              source: "contact_import",
            },
          ]
        }
      }

      if (row.mappedValues.telephone) {
        const normalized = normalizePhone(row.mappedValues.telephone)
        const exists = existingMethods.some(
          (item) => item.type !== "email" && normalizePhone(item.value) === normalized
        )
        if (!exists) {
          nextState.contactMethods = [
            ...nextState.contactMethods,
            {
              id: makeEventId("contact"),
              clientId: row.match.clientId,
              type: "phone",
              label: "Imported",
              value: row.mappedValues.telephone,
              isPrimary: false,
              source: "contact_import",
            },
          ]
        }
      }

      if (
        (row.mappedValues.addressLine1 || row.mappedValues.city || row.mappedValues.postcode) &&
        !hasMatchingAddress(nextState, row.match.clientId, row.mappedValues)
      ) {
        nextState.addresses = [
          ...nextState.addresses,
          {
            id: makeEventId("address"),
            clientId: row.match.clientId,
            label: "Imported",
            recipientName:
              nextState.clients.find((client) => client.id === row.match.clientId)?.displayName || "",
            line1: row.mappedValues.addressLine1,
            line2: "",
            city: row.mappedValues.city,
            region: row.mappedValues.county,
            postcode: row.mappedValues.postcode,
            country: row.mappedValues.country,
            isPrimary: false,
            source: "contact_import",
          },
        ]
      }

      if (
        row.mappedValues.doNotContact &&
        !hasActiveRestriction(nextState, row.match.clientId, "do_not_contact", "all")
      ) {
        nextState.contactRestrictions = [
          ...nextState.contactRestrictions,
          {
            id: makeEventId("restriction"),
            clientId: row.match.clientId,
            channel: "all",
            type: "do_not_contact",
            reason: "Imported from contact CSV.",
            source: "contact_import",
            sourceReference: preview.fileName,
            isActive: true,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ]
      }

      if (
        row.mappedValues.mailchimpStatus === "unsubscribed" &&
        !hasActiveRestriction(nextState, row.match.clientId, "mailchimp_unsubscribed", "email")
      ) {
        nextState.contactRestrictions = [
          ...nextState.contactRestrictions,
          {
            id: makeEventId("restriction"),
            clientId: row.match.clientId,
            channel: "email",
            type: "mailchimp_unsubscribed",
            reason: "Imported unsubscribe information from contact CSV.",
            source: "contact_import",
            sourceReference: preview.fileName,
            isActive: true,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ]
      }

      if (row.mappedValues.generalInformation || row.mappedValues.legacyNotes.length) {
        nextState.timelineEvents = [
          {
            id: makeEventId("timeline"),
            clientId: row.match.clientId,
            opportunityId: "",
            type: "import_note",
            actorType: "import",
            title: "Imported legacy note",
            summary: [row.mappedValues.generalInformation, ...row.mappedValues.legacyNotes]
              .filter(Boolean)
              .join("\n\n"),
            details: {
              source: preview.fileName,
            },
            occurredAt:
              getValidDateOrBlank(row.mappedValues.updatedAt) ||
              getValidDateOrBlank(row.mappedValues.createdAt) ||
              timestamp,
            createdByUserId: preview.createdByUserId,
            createdAt: timestamp,
          },
          ...nextState.timelineEvents,
        ]
      }
    } else if (row.outcome === "review_required") {
      reviewItems.push({
        id: makeEventId("review"),
        batchId,
        importRowId: "",
        reviewType: "contact_duplicate_review",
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
      outcome,
      errorMessages: [...row.errors, ...row.reviewReasons],
      createdRecordIds: recordIds,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  }

  reviewItems.forEach((item, index) => {
    const row = importRows.find((candidate) => candidate.outcome === "review_required" && !reviewItems.slice(0, index).some((entry) => entry.importRowId === candidate.id))
    if (row) item.importRowId = row.id
  })

  nextState.importRows = [...(nextState.importRows || []), ...importRows]
  nextState.reviewItems = [...(nextState.reviewItems || []), ...reviewItems]
  nextState.auditEvents = [
    {
      id: makeEventId("audit"),
      entityType: "import_batch",
      entityId: batchId,
      action: "completed",
      beforeData: {},
      afterData: preview.summary,
      summary: `Contact import completed for ${preview.fileName}.`,
      createdByUserId: preview.createdByUserId,
      createdAt: timestamp,
    },
    ...nextState.auditEvents,
  ]

  return nextState
}

export function reverseContactImport(state, batchId) {
  const batch = (state.importBatches || []).find((item) => item.id === batchId)
  if (!batch || !batch.canReverseSafely || batch.reversedAt) return state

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
    clients: state.clients.filter((item) => !createdIds.has(item.id)),
    contactMethods: state.contactMethods.filter((item) => !createdIds.has(item.id) && !createdIds.has(item.clientId)),
    addresses: state.addresses.filter((item) => !createdIds.has(item.id) && !createdIds.has(item.clientId)),
    contactRestrictions: state.contactRestrictions.filter(
      (item) => !createdIds.has(item.id) && !createdIds.has(item.clientId)
    ),
    timelineEvents: state.timelineEvents.filter(
      (item) => !createdIds.has(item.id) && !createdIds.has(item.clientId)
    ),
    auditEvents: [
      {
        id: makeEventId("audit"),
        entityType: "import_batch",
        entityId: batchId,
        action: "reversed",
        beforeData: {},
        afterData: {},
        summary: `Import batch ${batch.fileName} was reversed.`,
        createdByUserId: "",
        createdAt: timestamp,
      },
      ...state.auditEvents,
    ],
  }
}
