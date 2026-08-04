import {
  ACTIVE_OPPORTUNITY_STATUSES,
  CONTACT_WARNING_TONES,
  DEFAULT_MESSAGE_TEMPLATES,
  OPPORTUNITY_WORKFLOW_STAGES,
  PRIORITY_RANK,
  SIGNAL_STRENGTH_RANK,
} from "./constants.js"
import {
  addDays,
  humanizeToken,
  makeEventId,
  nowIso,
  relativeLabel,
  sortByName,
  uniqueStrings,
} from "./utils.js"
import { deriveOpportunityTrafficLight, normalizeOpportunityTrafficLight } from "./opportunityTrafficLight.js"

function formatSourceLabel(sourceType) {
  const formatted = humanizeToken(sourceType)
  if (!formatted) return "Manual"
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

function buildManualSaleLabel({ artist = "", artworkTitle = "" }) {
  return [String(artist || "").trim(), String(artworkTitle || "").trim()].filter(Boolean).join(" · ")
}

function isFallbackDisplayName(value) {
  const normalized = String(value || "").trim()
  if (!normalized) return true
  if (normalized.includes("@")) return true
  if (normalized.replaceAll(/[^0-9]/g, "").length >= 7) return true
  return false
}

const LEGACY_IMPORTANCE_MAP = {
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  E: 1,
}

const CSV_FILTER_FIELDS = [
  "Importance rating",
  "First name",
  "Last name",
  "Telephone",
  "Email",
  "Address 1",
  "Town/City",
  "County",
  "Postcode",
  "Country",
  "Artists of interest",
  "On email list",
  "User has requested not to be emailed",
  "Mailings unsubscribed date",
  "Do not contact",
  "General information",
  "Creation date",
  "Created by",
  "Last saved",
  "Last saved by",
]

const CORE_CLIENT_FILTER_FIELDS = [
  "Consultant owner",
  "Type",
  "Client status",
  "Preferred contact method",
  "Mailchimp status",
  "Email marketing status",
  "Tags",
]

function formatCsvBoolean(value) {
  if (value === true) return "TRUE"
  if (value === false) return "FALSE"
  return ""
}

function getPrimaryContactMethodForClient(state, clientId, matcher) {
  const matches = state.contactMethods.filter(
    (contactMethod) => contactMethod.clientId === clientId && matcher(contactMethod)
  )
  return matches.find((contactMethod) => contactMethod.isPrimary) || matches[0] || null
}

function getPrimaryAddressForClient(state, clientId) {
  const matches = state.addresses.filter((address) => address.clientId === clientId)
  return matches.find((address) => address.isPrimary) || matches[0] || null
}

function getSynthesizedCsvFields(state, client) {
  const primaryEmail = getPrimaryContactMethodForClient(state, client.id, (item) => item.type === "email")
  const primaryPhone = getPrimaryContactMethodForClient(
    state,
    client.id,
    (item) => item.type === "phone" || item.type === "whatsapp" || item.type === "sms"
  )
  const primaryAddress = getPrimaryAddressForClient(state, client.id)

  return {
    "Importance rating": client.importanceRating || "",
    "First name": client.firstName || "",
    "Last name": client.lastName || "",
    Telephone: primaryPhone?.value || "",
    Email: primaryEmail?.value || "",
    "Address 1": primaryAddress?.line1 || "",
    "Town/City": primaryAddress?.city || "",
    County: primaryAddress?.region || "",
    Postcode: primaryAddress?.postcode || "",
    Country: primaryAddress?.country || "",
    "Artists of interest": (client.artistsOfInterest || []).join(", "),
    "On email list": formatCsvBoolean(client.emailMarketingStatus === "subscribed"),
    "User has requested not to be emailed": formatCsvBoolean(
      client.emailMarketingStatus === "opted_out" || client.mailchimpStatus === "unsubscribed"
    ),
    "Mailings unsubscribed date": client.unsubscribeDate || "",
    "Do not contact": formatCsvBoolean(client.doNotContact),
    "General information": client.summary || "",
    "Creation date": client.createdAt || "",
    "Created by": "",
    "Last saved": client.updatedAt || "",
    "Last saved by": "",
  }
}

function getMergedCsvFields(state, client) {
  const synthesized = getSynthesizedCsvFields(state, client)
  const imported =
    client.rawSourceData?.latestContactImport || client.rawSourceData?.importedContactRow || {}
  const merged = { ...synthesized }

  for (const [key, value] of Object.entries(imported)) {
    if (value === null || value === undefined) continue
    merged[key] = String(value)
  }

  return merged
}

function matchesWorkspaceText(value, query) {
  return String(value || "").trim().toLowerCase().includes(query)
}

function getSortTimestamp(value, fallback = 0) {
  if (!value) return fallback
  const timestamp = new Date(value).getTime()
  return Number.isNaN(timestamp) ? fallback : timestamp
}

function getNextDueFollowUpAtForClient(followUps, clientId) {
  return [...(followUps || [])]
    .filter((item) => item.clientId === clientId && item.status === "due")
    .sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt))[0]?.dueAt || ""
}

function getImportanceScore(value) {
  const trimmed = String(value || "").trim()
  if (!trimmed) return 0

  const asNumber = Number(trimmed)
  if (!Number.isNaN(asNumber)) return asNumber

  return LEGACY_IMPORTANCE_MAP[trimmed.toUpperCase()] || 0
}

function getOpportunityWorkflowStage(opportunity) {
  if (opportunity.workflowStage) {
    return opportunity.workflowStage
  }

  return ["new", "contact_due"].includes(opportunity.status)
    ? OPPORTUNITY_WORKFLOW_STAGES.LEAD_QUEUE
    : OPPORTUNITY_WORKFLOW_STAGES.PIPELINE
}

function normalizeCatalogName(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
}

function normalizeInterestValues(values = []) {
  return uniqueStrings(values.map((value) => normalizeCatalogName(value))).sort((left, right) =>
    left.localeCompare(right)
  )
}

function getClientDisplayName(client) {
  const fullName = `${client.firstName || ""} ${client.lastName || ""}`.trim()
  if (fullName && (!client.displayName || isFallbackDisplayName(client.displayName))) {
    return fullName
  }

  return (
    client.displayName ||
    client.organisationName ||
    client.householdName ||
    fullName ||
    "Unnamed client"
  )
}

function isClientArchived(client) {
  return client?.clientStatus === "archived" || Boolean(client?.archivedAt)
}

function getOpportunityContactChannels(state, clientId) {
  const contactMethods = getClientContactMethods(state, clientId)
  const email = contactMethods.find((item) => item.type === "email")?.value || ""
  const phone = contactMethods.find((item) => item.type === "phone")?.value || ""
  const whatsapp = contactMethods.find((item) => item.type === "whatsapp")?.value || phone

  return {
    email,
    phone,
    whatsapp,
  }
}

function buildOpportunityDraftMessages(opportunity, client) {
  const greetingName =
    client.type === "person"
      ? client.firstName || client.displayName
      : client.displayName.split(" & ")[0] || client.displayName

  const messageContext = {
    greetingName,
    artist: opportunity.relatedArtist || "work",
    artwork: opportunity.relatedArtwork || "available artwork",
    link: opportunity.artworkLink || "",
  }

  return {
    whatsapp: DEFAULT_MESSAGE_TEMPLATES.whatsapp(messageContext),
    emailSubject: DEFAULT_MESSAGE_TEMPLATES.emailSubject(messageContext),
    emailBody: DEFAULT_MESSAGE_TEMPLATES.emailBody(messageContext),
    sms: DEFAULT_MESSAGE_TEMPLATES.sms(messageContext),
  }
}

function buildOpportunityChannelUrls(channels, draftMessages) {
  const whatsappDigits = channels.whatsapp.replaceAll(/[^0-9]/g, "")
  return {
    whatsappUrl: whatsappDigits
      ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(draftMessages.whatsapp)}`
      : "",
    emailUrl: channels.email
      ? `mailto:${channels.email}?subject=${encodeURIComponent(draftMessages.emailSubject)}&body=${encodeURIComponent(draftMessages.emailBody)}`
      : "",
    callUrl: channels.phone ? `tel:${channels.phone}` : "",
  }
}

function buildOpportunityActionContext(state, opportunity) {
  const client = buildClientView(state, opportunity.clientId)
  const owner = getUserById(state, opportunity.ownerUserId)
  const channels = getOpportunityContactChannels(state, opportunity.clientId)
  const draftMessages = buildOpportunityDraftMessages(opportunity, client)
  const channelUrls = buildOpportunityChannelUrls(channels, draftMessages)

  return {
    client,
    owner,
    channels,
    draftMessages,
    ...channelUrls,
  }
}

function normalizeMatchSearchText(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
}

function pluralizeMatchLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

function tokenizeMatchSearchText(value) {
  return normalizeMatchSearchText(value).split(" ").filter(Boolean)
}

function hasMeaningfulTokenOverlap(leftValue, rightValue) {
  if (!leftValue || !rightValue) return false

  const rightTokens = new Set(tokenizeMatchSearchText(rightValue))
  return tokenizeMatchSearchText(leftValue).some((token) => token.length >= 4 && rightTokens.has(token))
}

function matchesNormalizedText(value, normalizedCandidate) {
  const normalizedValue = normalizeMatchSearchText(value)
  if (!normalizedValue || !normalizedCandidate) return false

  return (
    normalizedValue === normalizedCandidate ||
    normalizedValue.includes(normalizedCandidate) ||
    normalizedCandidate.includes(normalizedValue) ||
    hasMeaningfulTokenOverlap(normalizedValue, normalizedCandidate)
  )
}

function matchesAnyNormalizedText(value, normalizedCandidates = []) {
  return normalizedCandidates.some((candidate) => matchesNormalizedText(value, candidate))
}

function findArtistCatalogMatches(state, artistName) {
  const normalizedArtist = normalizeMatchSearchText(artistName)
  if (!normalizedArtist) return []

  return (state.artistCatalog || []).filter((artist) =>
    matchesNormalizedText(artist.name, normalizedArtist)
  )
}

function getArtistStyleNames(state, artistName) {
  const styleById = new Map((state.styleCatalog || []).map((style) => [style.id, style.name]))
  const matchedArtists = findArtistCatalogMatches(state, artistName)
  if (!matchedArtists.length) return []

  return uniqueStrings(
    matchedArtists
      .flatMap((artist) => artist.styleIds || [])
      .map((styleId) => normalizeCatalogName(styleById.get(styleId)))
      .filter(Boolean)
  ).sort((left, right) => left.localeCompare(right))
}

function getRelatedArtistNames(state, artistName, styleNames = []) {
  const styleById = new Map((state.styleCatalog || []).map((style) => [style.id, style.name]))
  const matchedArtists = findArtistCatalogMatches(state, artistName)
  const directArtistNames = uniqueStrings(
    [artistName, ...matchedArtists.map((artist) => normalizeCatalogName(artist.name))].filter(Boolean)
  ).sort((left, right) => left.localeCompare(right))
  const normalizedDirectArtistNames = directArtistNames.map((value) => normalizeMatchSearchText(value))
  const resolvedStyleNames = uniqueStrings(
    [...(styleNames || []), ...getArtistStyleNames(state, artistName)]
      .map((value) => normalizeCatalogName(value))
      .filter(Boolean)
  ).sort((left, right) => left.localeCompare(right))
  const normalizedStyleNames = resolvedStyleNames.map((value) => normalizeMatchSearchText(value))

  const relatedArtistNames = uniqueStrings(
    (state.artistCatalog || [])
      .filter((artist) => {
        if (matchesAnyNormalizedText(artist.name, normalizedDirectArtistNames)) {
          return true
        }

        const artistStyleNames = (artist.styleIds || [])
          .map((styleId) => normalizeCatalogName(styleById.get(styleId)))
          .filter(Boolean)

        return artistStyleNames.some((styleName) =>
          matchesAnyNormalizedText(styleName, normalizedStyleNames)
        )
      })
      .map((artist) => normalizeCatalogName(artist.name))
  ).sort((left, right) => left.localeCompare(right))

  return {
    directArtistNames,
    relatedArtistNames,
    resolvedStyleNames,
  }
}

function collectMatchedTerms(text, terms) {
  const normalizedText = normalizeMatchSearchText(text)
  if (!normalizedText) return []

  return terms.filter((term) => term && normalizedText.includes(term))
}

export function getUserById(state, userId) {
  return state.users.find((user) => user.id === userId) || null
}

function currentUserHasVisibleProfile(state, currentUser) {
  return Boolean(currentUser?.id) && state.users.some((user) => user.id === currentUser.id)
}

function canViewUnassignedRecords(state, currentUser) {
  return currentUser?.role !== "admin" && !currentUserHasVisibleProfile(state, currentUser)
}

function canAccessOwnedRecord(state, currentUser, ownerUserId) {
  if (currentUser?.role === "admin") return true
  if (!ownerUserId) return true
  if (ownerUserId === currentUser?.id) return true
  return canViewUnassignedRecords(state, currentUser) && !ownerUserId
}

export function getClientById(state, clientId) {
  return state.clients.find((client) => client.id === clientId) || null
}

export function getOpportunityById(state, opportunityId) {
  return state.opportunities.find((opportunity) => opportunity.id === opportunityId) || null
}

export function getClientLinks(state, clientId) {
  const directLinks = state.clientRelationships.filter(
    (relationship) =>
      relationship.parentClientId === clientId || relationship.childClientId === clientId
  )

  return directLinks.map((relationship) => {
    const relatedClientId =
      relationship.parentClientId === clientId
        ? relationship.childClientId
        : relationship.parentClientId

    return {
      ...relationship,
      relatedClient: getClientById(state, relatedClientId),
    }
  })
}

export function getClientWarnings(state, clientId) {
  return state.contactRestrictions
    .filter((restriction) => restriction.clientId === clientId && restriction.isActive)
    .map((restriction) => ({
      id: restriction.id,
      label: getRestrictionDisplayLabel(restriction.type),
      tone: CONTACT_WARNING_TONES[restriction.type] || "warning",
      channel: restriction.channel,
      reason: restriction.reason,
    }))
}

function getRestrictionDisplayLabel(type) {
  if (type === "mailchimp_cleaned") {
    return "check email"
  }

  return type.replaceAll("_", " ")
}

export function getClientContactMethods(state, clientId) {
  return state.contactMethods.filter((contactMethod) => contactMethod.clientId === clientId)
}

export function getClientAddresses(state, clientId) {
  return state.addresses.filter((address) => address.clientId === clientId)
}

function getLinkedClientIds(state, clientId) {
  const linkedIds = new Set([clientId])

  for (const relationship of state.clientRelationships || []) {
    if (relationship.parentClientId === clientId) {
      linkedIds.add(relationship.childClientId)
    }

    if (relationship.childClientId === clientId) {
      linkedIds.add(relationship.parentClientId)
    }
  }

  return linkedIds
}

function calculateSaleLineTotal(line) {
  const quantity = Number(line.quantity || 1)
  const salePrice = Number(line.salePrice || 0)
  const discount = Number(line.discount || 0)
  return salePrice * quantity - discount
}

function buildClientPurchaseSummary(state, clientId) {
  const purchases = getClientSales(state, clientId)
  if (!purchases.length) return null

  const totals = purchases.map((purchase) => Number(purchase.totalAmount || 0))
  const artistsPurchased = uniqueStrings(
    purchases.flatMap((purchase) => purchase.lines.map((line) => normalizeCatalogName(line.artist)))
  )
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right))

  return {
    lifetimeSpend: totals.reduce((sum, total) => sum + total, 0),
    orderCount: purchases.length,
    typicalSpendMin: Math.min(...totals),
    typicalSpendMax: Math.max(...totals),
    artistsPurchased,
  }
}

export function getClientSales(state, clientId) {
  const linkedIds = getLinkedClientIds(state, clientId)
  const sales = state.sales || []
  const saleLines = state.saleLines || []

  return sales
    .filter((sale) => sale.clientId && linkedIds.has(sale.clientId))
    .map((sale) => {
      const lines = saleLines
        .filter((line) => line.saleId === sale.id)
        .map((line) => ({
          ...line,
          lineTotal: calculateSaleLineTotal(line),
        }))

      return {
        ...sale,
        client: getClientById(state, sale.clientId),
        lines,
        totalAmount: lines.reduce((sum, line) => sum + line.lineTotal, 0),
        sourceLabel: formatSourceLabel(sale.sourceType || sale.salesChannel),
      }
    })
    .sort((left, right) => new Date(right.saleDate || right.createdAt) - new Date(left.saleDate || left.createdAt))
}

export function getClientTimeline(state, clientId) {
  return [...state.timelineEvents]
    .filter((event) => event.clientId === clientId)
    .sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt))
}

export function getClientOpportunities(state, clientId) {
  return state.opportunities.filter((opportunity) => opportunity.clientId === clientId)
}

export function getOpportunitySignals(state, opportunityId) {
  return state.opportunitySignals
    .filter((signal) => signal.opportunityId === opportunityId)
    .sort(
      (left, right) =>
        SIGNAL_STRENGTH_RANK[left.strength] - SIGNAL_STRENGTH_RANK[right.strength]
    )
}

export function getOpportunityFollowUps(state, opportunityId) {
  return state.followUps
    .filter((followUp) => followUp.opportunityId === opportunityId)
    .sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt))
}

export function getLeadQueueOpportunities(state, currentUser) {
  return state.opportunities.filter((opportunity) => {
    const client = getClientById(state, opportunity.clientId)
    if (!client || isClientArchived(client)) return false
    if (!ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)) return false
    if (opportunity.snoozedUntil && new Date(opportunity.snoozedUntil) > new Date()) return false
    if (getOpportunityWorkflowStage(opportunity) !== OPPORTUNITY_WORKFLOW_STAGES.LEAD_QUEUE) return false
    if (!canAccessOwnedRecord(state, currentUser, opportunity.ownerUserId)) return false
    return true
  })
}

export function getPipelineOpportunities(state, currentUser) {
  return state.opportunities.filter((opportunity) => {
    const client = getClientById(state, opportunity.clientId)
    if (!client || isClientArchived(client)) return false
    if (!ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)) return false
    if (getOpportunityWorkflowStage(opportunity) !== OPPORTUNITY_WORKFLOW_STAGES.PIPELINE) return false
    if (!canAccessOwnedRecord(state, currentUser, opportunity.ownerUserId)) return false
    return true
  })
}

export function buildDashboardItems(state, currentUser) {
  const opportunities = getLeadQueueOpportunities(state, currentUser)
  const items = opportunities.map((opportunity) => {
    const { client, owner, channels, draftMessages, whatsappUrl, emailUrl, callUrl } =
      buildOpportunityActionContext(state, opportunity)
    const signals = getOpportunitySignals(state, opportunity.id)
    const dueFollowUp = getOpportunityFollowUps(state, opportunity.id).find(
      (followUp) => followUp.status === "due"
    )
    const warnings = getClientWarnings(state, client.id)
    const strongestSignal = signals[0]
    const dueDate = dueFollowUp?.dueAt || client.nextFollowUpAt || opportunity.leadDate

    let category = opportunity.priorityBucket
    if (dueFollowUp && new Date(dueFollowUp.dueAt) <= new Date()) {
      category = "urgent"
    }
    if (warnings.some((warning) => warning.tone === "danger" && warning.channel === "all")) {
      category = "low"
    }

    return {
      id: opportunity.id,
      opportunityId: opportunity.id,
      clientId: client.id,
      clientName: client.displayName,
      clientType: client.type,
      preferredContactMethod: client.preferredContactMethod,
      importanceRating: client.importanceRating || "",
      ownerUserId: opportunity.ownerUserId,
      ownerName: owner?.name || "Unassigned",
      title: opportunity.title,
      reasonSummary: opportunity.reasonSummary,
      explanation:
        strongestSignal?.explanation || opportunity.reasonSummary || "Manual opportunity",
      relatedArtist: opportunity.relatedArtist,
      relatedArtwork: opportunity.relatedArtwork,
      artworkImageUrl: opportunity.artworkImageUrl,
      artworkLink: opportunity.artworkLink,
      leadDate: opportunity.leadDate,
      dueAt: dueDate,
      dueLabel: relativeLabel(dueDate),
      lastContactAt: client.lastPersonalContactAt,
      status: opportunity.status,
      sourceLabel: formatSourceLabel(opportunity.sourceType),
      warnings,
      recommendedAction: dueFollowUp?.reason || "Review and prepare personalised outreach.",
      workflowStage: getOpportunityWorkflowStage(opportunity),
      draftMessages,
      email: channels.email,
      phone: channels.phone,
      whatsapp: channels.whatsapp,
      whatsappUrl,
      emailUrl,
      callUrl,
      category,
      priorityRank: PRIORITY_RANK[category] ?? PRIORITY_RANK.low,
      signalStrengthRank: SIGNAL_STRENGTH_RANK[strongestSignal?.strength || "weak"],
      dueFollowUpId: dueFollowUp?.id || "",
    }
  })

  return items.sort((left, right) => {
    if (left.priorityRank !== right.priorityRank) {
      return left.priorityRank - right.priorityRank
    }
    if (left.signalStrengthRank !== right.signalStrengthRank) {
      return left.signalStrengthRank - right.signalStrengthRank
    }
    return new Date(left.dueAt) - new Date(right.dueAt)
  })
}

export function buildArtistClientSuggestions(
  state,
  currentUser,
  { artistName = "", artworkTitle = "", styleNames = [] } = {}
) {
  const normalizedArtist = normalizeMatchSearchText(artistName)
  const normalizedArtwork = normalizeMatchSearchText(artworkTitle)
  const { directArtistNames, relatedArtistNames, resolvedStyleNames } = getRelatedArtistNames(
    state,
    artistName,
    styleNames
  )
  const normalizedDirectArtistNames = directArtistNames.map((value) => normalizeMatchSearchText(value))
  const normalizedRelatedArtistNames = relatedArtistNames.map((value) =>
    normalizeMatchSearchText(value)
  )
  const normalizedPeerArtistNames = normalizedRelatedArtistNames.filter(
    (value) => !normalizedDirectArtistNames.includes(value)
  )
  const normalizedStyleSet = new Set(resolvedStyleNames.map((value) => normalizeMatchSearchText(value)))
  const textTerms = uniqueStrings(
    [artistName, artworkTitle]
      .map((value) => normalizeCatalogName(value))
      .filter(Boolean)
      .map((value) => normalizeMatchSearchText(value))
  )
  const relatedTextTerms = uniqueStrings([
    ...normalizedPeerArtistNames,
    ...[...normalizedStyleSet],
  ])

  if (!normalizedArtist && !normalizedArtwork) {
    return []
  }

  return buildClientList(state, currentUser)
    .filter((client) => !isClientArchived(client))
    .map((client) => {
      const clientView = buildClientView(state, client.id)
      const reasons = []
      let score = 0

      const matchingSaleLines = (clientView.purchases || []).flatMap((purchase) =>
        purchase.lines
          .filter((line) => matchesAnyNormalizedText(line.artist, normalizedDirectArtistNames))
          .map((line) => ({
            ...line,
            saleId: purchase.id,
          }))
      )

      const relatedArtistSaleLines = (clientView.purchases || []).flatMap((purchase) =>
        purchase.lines
          .filter((line) => matchesAnyNormalizedText(line.artist, normalizedPeerArtistNames))
          .map((line) => ({
            ...line,
            saleId: purchase.id,
          }))
      )

      if (matchingSaleLines.length) {
        const matchingOrderCount = new Set(matchingSaleLines.map((line) => line.saleId)).size
        const matchingSpend = matchingSaleLines.reduce(
          (sum, line) => sum + Number(line.lineTotal || 0),
          0
        )

        score += 140 + matchingOrderCount * 18 + Math.min(40, matchingSaleLines.length * 6)
        reasons.push({
          id: `${client.id}-purchase-history`,
          label: normalizedArtist
            ? `Bought ${artistName} before`
            : "Purchased similar work before",
          detail: `${pluralizeMatchLabel(matchingOrderCount, "order")} · ${pluralizeMatchLabel(
            matchingSaleLines.length,
            "work"
          )}`,
          tone: "positive",
        })

        if (matchingSpend > 0) {
          score += Math.min(30, Math.round(matchingSpend / 5000))
        }
      }

      const matchedRelatedArtistNames = uniqueStrings(
        relatedArtistSaleLines.map((line) => normalizeCatalogName(line.artist)).filter(Boolean)
      ).sort((left, right) => left.localeCompare(right))

      if (relatedArtistSaleLines.length) {
        const relatedOrderCount = new Set(relatedArtistSaleLines.map((line) => line.saleId)).size
        score += 78 + relatedOrderCount * 10 + Math.min(24, relatedArtistSaleLines.length * 4)
        reasons.push({
          id: `${client.id}-related-artist-purchase-history`,
          label: "Bought related artists in the same style",
          detail: `${matchedRelatedArtistNames.join(", ")} · ${pluralizeMatchLabel(
            relatedOrderCount,
            "order"
          )}`,
          tone: "info",
        })
      }

      const matchedArtistInterests = (clientView.artistsOfInterest || []).filter(
        (value) => matchesAnyNormalizedText(value, normalizedDirectArtistNames)
      )

      if (matchedArtistInterests.length) {
        score += 90
        reasons.push({
          id: `${client.id}-artist-interest`,
          label: `${artistName} is already an interest`,
          detail: "Recorded on the client file.",
          tone: "brand",
        })
      }

      const matchedRelatedArtistInterests = (clientView.artistsOfInterest || []).filter((value) =>
        matchesAnyNormalizedText(value, normalizedPeerArtistNames)
      )

      if (matchedRelatedArtistInterests.length) {
        score += 44 + matchedRelatedArtistInterests.length * 6
        reasons.push({
          id: `${client.id}-related-artist-interest`,
          label: "Interested in related artists",
          detail: uniqueStrings(matchedRelatedArtistInterests).join(", "),
          tone: "info",
        })
      }

      const matchedStyleNames = (clientView.stylesOfInterest || []).filter((value) =>
        matchesAnyNormalizedText(value, [...normalizedStyleSet])
      )

      if (matchedStyleNames.length) {
        score += 55 + matchedStyleNames.length * 8
        reasons.push({
          id: `${client.id}-style-interest`,
          label: "Style match",
          detail: matchedStyleNames.join(", "),
          tone: "info",
        })
      }

      const timelineMatches = (clientView.timeline || []).filter((event) =>
        collectMatchedTerms([event.title, event.summary].filter(Boolean).join(" "), textTerms).length
      )

      if (timelineMatches.length) {
        score += Math.min(48, timelineMatches.length * 12)
        reasons.push({
          id: `${client.id}-timeline-match`,
          label: "Notes or timeline mention this artist",
          detail: `${pluralizeMatchLabel(timelineMatches.length, "mention")} across recorded activity.`,
          tone: "warning",
        })
      }

      const relatedTimelineMatches = (clientView.timeline || []).filter((event) => {
        const joinedText = [event.title, event.summary].filter(Boolean).join(" ")
        return (
          !collectMatchedTerms(joinedText, textTerms).length &&
          collectMatchedTerms(joinedText, relatedTextTerms).length
        )
      })

      if (relatedTimelineMatches.length) {
        score += Math.min(28, relatedTimelineMatches.length * 7)
        reasons.push({
          id: `${client.id}-related-timeline-match`,
          label: "Notes mention related artist or style",
          detail: `${pluralizeMatchLabel(relatedTimelineMatches.length, "mention")} across recorded activity.`,
          tone: "neutral",
        })
      }

      const opportunityMatches = (clientView.opportunities || []).filter((opportunity) =>
        collectMatchedTerms(
          [
            opportunity.relatedArtist,
            opportunity.relatedArtwork,
            opportunity.title,
            opportunity.reasonSummary,
          ]
            .filter(Boolean)
            .join(" "),
          textTerms
        ).length
      )

      if (opportunityMatches.length) {
        const activeOpportunityMatches = opportunityMatches.filter((opportunity) =>
          ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)
        )

        score += activeOpportunityMatches.length ? 70 + activeOpportunityMatches.length * 10 : 38
        reasons.push({
          id: `${client.id}-opportunity-match`,
          label: activeOpportunityMatches.length
            ? "Already has live interest around this artist"
            : "Historic opportunity match",
          detail: `${pluralizeMatchLabel(opportunityMatches.length, "opportunity")} mention this artist or work.`,
          tone: activeOpportunityMatches.length ? "positive" : "neutral",
        })
      }

      const relatedOpportunityMatches = (clientView.opportunities || []).filter((opportunity) => {
        const joinedText = [
          opportunity.relatedArtist,
          opportunity.relatedArtwork,
          opportunity.title,
          opportunity.reasonSummary,
        ]
          .filter(Boolean)
          .join(" ")

        return (
          !collectMatchedTerms(joinedText, textTerms).length &&
          collectMatchedTerms(joinedText, relatedTextTerms).length
        )
      })

      if (relatedOpportunityMatches.length) {
        const activeRelatedOpportunityMatches = relatedOpportunityMatches.filter((opportunity) =>
          ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)
        )

        score += activeRelatedOpportunityMatches.length
          ? 42 + activeRelatedOpportunityMatches.length * 8
          : 24
        reasons.push({
          id: `${client.id}-related-opportunity-match`,
          label: activeRelatedOpportunityMatches.length
            ? "Live opportunity in a related artist or style"
            : "Historic related artist match",
          detail: `${pluralizeMatchLabel(
            relatedOpportunityMatches.length,
            "opportunity"
          )} connect through linked artists or styles.`,
          tone: activeRelatedOpportunityMatches.length ? "info" : "neutral",
        })
      }

      if (clientView.doNotContact) {
        score -= 80
        reasons.push({
          id: `${client.id}-restriction`,
          label: "Contact restriction on file",
          detail: "Review the warnings before reaching out.",
          tone: "danger",
        })
      }

      if (clientView.deceased) {
        score -= 200
        reasons.push({
          id: `${client.id}-deceased`,
          label: "Deceased",
          detail: "Keep on file only.",
          tone: "danger",
        })
      }

      if (score <= 0 || !reasons.length) {
        return null
      }

      const artistPurchaseCount = matchingSaleLines.length
      const artistPurchaseOrderCount = new Set(matchingSaleLines.map((line) => line.saleId)).size
      const artistPurchaseSpend = matchingSaleLines.reduce(
        (sum, line) => sum + Number(line.lineTotal || 0),
        0
      )
      const relatedArtistPurchaseCount = relatedArtistSaleLines.length
      const relatedArtistPurchaseOrderCount = new Set(
        relatedArtistSaleLines.map((line) => line.saleId)
      ).size
      const matchCategory =
        clientView.doNotContact || clientView.deceased
          ? "low"
          : score >= 200
            ? "urgent"
            : score >= 125
              ? "high"
              : "medium"

      return {
        clientId: clientView.id,
        displayName: clientView.displayName,
        clientType: clientView.type,
        ownerUserId: clientView.ownerUserId || "",
        ownerName: clientView.owner?.name || "Unassigned",
        importanceRating: clientView.importanceRating || "",
        preferredContactMethod: clientView.preferredContactMethod || "",
        lifetimeSpend: Number(clientView.lifetimeSpend || 0),
        orderCount: Number(clientView.orderCount || 0),
        lastPersonalContactAt: clientView.lastPersonalContactAt || "",
        nextFollowUpAt: clientView.nextFollowUpAt || "",
        warnings: clientView.warnings || [],
        doNotContact: Boolean(clientView.doNotContact),
        deceased: Boolean(clientView.deceased),
        artistPurchaseCount,
        artistPurchaseOrderCount,
        artistPurchaseSpend,
        relatedArtistPurchaseCount,
        relatedArtistPurchaseOrderCount,
        matchedRelatedArtistNames,
        matchedStyleNames,
        noteMatchCount: timelineMatches.length + relatedTimelineMatches.length,
        opportunityMatchCount: opportunityMatches.length + relatedOpportunityMatches.length,
        score,
        category: matchCategory,
        reasons,
      }
    })
    .filter(Boolean)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score
      }

      if (left.doNotContact !== right.doNotContact) {
        return Number(left.doNotContact) - Number(right.doNotContact)
      }

      if (right.artistPurchaseSpend !== left.artistPurchaseSpend) {
        return right.artistPurchaseSpend - left.artistPurchaseSpend
      }

      const rightImportance = getImportanceScore(right.importanceRating)
      const leftImportance = getImportanceScore(left.importanceRating)
      if (rightImportance !== leftImportance) {
        return rightImportance - leftImportance
      }

      return left.displayName.localeCompare(right.displayName)
    })
}

export function buildClientView(state, clientId) {
  const client = getClientById(state, clientId)
  if (!client) return null
  const purchaseSummary = buildClientPurchaseSummary(state, clientId)
  const opportunities = getClientOpportunities(state, clientId).map((opportunity) => {
    const recentSignal = [...state.opportunitySignals]
      .filter((signal) => signal.opportunityId === opportunity.id)
      .sort((left, right) => new Date(right.occurredAt || 0) - new Date(left.occurredAt || 0))[0]

    return {
      ...opportunity,
      trafficLight: deriveOpportunityTrafficLight(opportunity),
      recentSignal: recentSignal || null,
    }
  })

  return {
    ...client,
    displayName: getClientDisplayName(client),
    ...(purchaseSummary || {}),
    warnings: getClientWarnings(state, clientId),
    contactMethods: getClientContactMethods(state, clientId),
    addresses: getClientAddresses(state, clientId),
    purchases: getClientSales(state, clientId),
    links: getClientLinks(state, clientId),
    opportunities,
    timeline: getClientTimeline(state, clientId),
    owner: getUserById(state, client.ownerUserId),
    isArchived: isClientArchived(client),
  }
}

export function buildOpportunityView(state, opportunityId) {
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return null
  const { client, owner, channels, draftMessages, whatsappUrl, emailUrl, callUrl } =
    buildOpportunityActionContext(state, opportunity)
  const followUps = getOpportunityFollowUps(state, opportunity.id)
  const signals = getOpportunitySignals(state, opportunity.id)
  const nextFollowUp = followUps.find((followUp) => followUp.status === "due") || null

  return {
    ...opportunity,
    trafficLight: deriveOpportunityTrafficLight(opportunity),
    client,
    owner,
    followUps,
    signals,
    nextFollowUp,
    workflowStage: getOpportunityWorkflowStage(opportunity),
    channels,
    draftMessages,
    whatsappUrl,
    emailUrl,
    callUrl,
  }
}

export function updateClientRecord(state, { clientId, updates, userId }) {
  const client = getClientById(state, clientId)
  if (!client) return state

  const timestamp = nowIso()
  const normalizedUpdates = {
    ...(Object.hasOwn(updates, "ownerUserId")
      ? {
          ownerUserId: updates.ownerUserId || "",
        }
      : {}),
    ...(Object.hasOwn(updates, "preferredContactMethod")
      ? {
          preferredContactMethod: String(updates.preferredContactMethod || "").trim(),
        }
      : {}),
    ...(Object.hasOwn(updates, "importanceRating")
      ? {
          importanceRating: String(updates.importanceRating || "").trim(),
        }
      : {}),
    ...(Object.hasOwn(updates, "artistsOfInterest")
      ? {
          artistsOfInterest: normalizeInterestValues(updates.artistsOfInterest),
        }
      : {}),
    ...(Object.hasOwn(updates, "stylesOfInterest")
      ? {
          stylesOfInterest: normalizeInterestValues(updates.stylesOfInterest),
        }
      : {}),
  }

  const changedFields = Object.keys(normalizedUpdates).filter((key) => {
    const previous = Array.isArray(client[key]) ? client[key].join("|") : String(client[key] || "")
    const next = Array.isArray(normalizedUpdates[key])
      ? normalizedUpdates[key].join("|")
      : String(normalizedUpdates[key] || "")
    return previous !== next
  })

  if (!changedFields.length) return state

  const nextClient = {
    ...client,
    ...normalizedUpdates,
    updatedAt: timestamp,
  }

  const nextState = {
    ...state,
    clients: state.clients.map((item) => (item.id === clientId ? nextClient : item)),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "client",
    entityId: clientId,
    action: "updated",
    beforeData: Object.fromEntries(changedFields.map((key) => [key, client[key]])),
    afterData: Object.fromEntries(changedFields.map((key) => [key, nextClient[key]])),
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Client record updated: ${changedFields
      .map((field) => humanizeToken(field))
      .join(", ")}.`,
  })
}

export function archiveClientRecord(state, { clientId, userId, reason = "" }) {
  const client = getClientById(state, clientId)
  if (!client || isClientArchived(client)) return state

  const timestamp = nowIso()
  const archiveReason = String(reason || "").trim() || "Archived from the active client list."
  const nextClientStatus =
    client.clientStatus && client.clientStatus !== "archived" ? client.clientStatus : "prospect"

  let nextState = {
    ...state,
    clients: state.clients.map((item) =>
      item.id === clientId
        ? {
            ...item,
            clientStatus: "archived",
            archivedAt: timestamp,
            archivedReason: archiveReason,
            archivedPreviousStatus: nextClientStatus,
            nextFollowUpAt: "",
            updatedAt: timestamp,
          }
        : item
    ),
    opportunities: state.opportunities.map((item) =>
      item.clientId === clientId && ACTIVE_OPPORTUNITY_STATUSES.has(item.status)
        ? {
            ...item,
            status: "closed",
            closeReason: `Client archived. ${archiveReason}`.trim(),
            updatedAt: timestamp,
          }
        : item
    ),
    followUps: state.followUps.map((item) =>
      item.clientId === clientId && (item.status === "due" || item.status === "snoozed")
        ? {
            ...item,
            status: "cancelled",
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId,
    opportunityId: "",
    type: "client_archived",
    actorType: "manual",
    title: "Client archived",
    summary: archiveReason,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "client",
    entityId: clientId,
    action: "archived",
    beforeData: {
      clientStatus: client.clientStatus || "",
      archivedAt: client.archivedAt || "",
    },
    afterData: {
      clientStatus: "archived",
      archivedAt: timestamp,
      archivedReason: archiveReason,
    },
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Client archived from the active working list.",
  })
}

export function restoreArchivedClientRecord(state, { clientId, userId }) {
  const client = getClientById(state, clientId)
  if (!client || !isClientArchived(client)) return state

  const timestamp = nowIso()
  const restoredStatus = client.archivedPreviousStatus || "prospect"

  let nextState = {
    ...state,
    clients: state.clients.map((item) =>
      item.id === clientId
        ? {
            ...item,
            clientStatus: restoredStatus,
            archivedAt: "",
            archivedReason: "",
            archivedPreviousStatus: "",
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId,
    opportunityId: "",
    type: "client_restored",
    actorType: "manual",
    title: "Client restored",
    summary: "Returned to the active client list.",
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "client",
    entityId: clientId,
    action: "restored",
    beforeData: {
      clientStatus: client.clientStatus || "",
      archivedAt: client.archivedAt || "",
    },
    afterData: {
      clientStatus: restoredStatus,
      archivedAt: "",
    },
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Client restored to the active working list.",
  })
}

export function permanentlyDeleteClientRecord(state, { clientId, userId }) {
  const client = getClientById(state, clientId)
  if (!client) return state

  const timestamp = nowIso()
  const deletedOpportunityIds = new Set(
    (state.opportunities || []).filter((item) => item.clientId === clientId).map((item) => item.id)
  )
  const deletedSaleIds = new Set(
    (state.sales || []).filter((item) => item.clientId === clientId).map((item) => item.id)
  )
  const deletedFollowUpIds = new Set(
    (state.followUps || [])
      .filter((item) => item.clientId === clientId || deletedOpportunityIds.has(item.opportunityId))
      .map((item) => item.id)
  )

  const nextState = {
    ...state,
    clients: (state.clients || []).filter((item) => item.id !== clientId),
    clientRelationships: (state.clientRelationships || []).filter(
      (item) => item.parentClientId !== clientId && item.childClientId !== clientId
    ),
    contactMethods: (state.contactMethods || []).filter((item) => item.clientId !== clientId),
    addresses: (state.addresses || []).filter((item) => item.clientId !== clientId),
    contactRestrictions: (state.contactRestrictions || []).filter((item) => item.clientId !== clientId),
    sales: (state.sales || []).filter((item) => item.clientId !== clientId),
    saleLines: (state.saleLines || []).filter((item) => !deletedSaleIds.has(item.saleId)),
    opportunities: (state.opportunities || []).filter((item) => item.clientId !== clientId),
    opportunitySignals: (state.opportunitySignals || []).filter(
      (item) => !deletedOpportunityIds.has(item.opportunityId)
    ),
    followUps: (state.followUps || []).filter(
      (item) => item.clientId !== clientId && !deletedOpportunityIds.has(item.opportunityId)
    ),
    timelineEvents: (state.timelineEvents || []).filter(
      (item) => item.clientId !== clientId && !deletedOpportunityIds.has(item.opportunityId)
    ),
    auditEvents: (state.auditEvents || []).filter((item) => {
      if (item.entityType === "client" && item.entityId === clientId) return false
      if (item.entityType === "opportunity" && deletedOpportunityIds.has(item.entityId)) return false
      if (item.entityType === "follow_up" && deletedFollowUpIds.has(item.entityId)) return false
      return true
    }),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "client",
    entityId: clientId,
    action: "permanently_deleted",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Client permanently deleted from CRM.",
  })
}

export function resolveReviewItem(state, { reviewItemId, userId, chosenAction = "reviewed", note = "" }) {
  const reviewItem = (state.reviewItems || []).find((item) => item.id === reviewItemId)
  if (!reviewItem || reviewItem.resolvedAt) return state

  const timestamp = nowIso()
  const resolutionNotes = [reviewItem.resolutionNotes, String(note || "").trim()].filter(Boolean).join(" | ")
  const nextReviewItem = {
    ...reviewItem,
    chosenAction,
    resolutionNotes,
    resolvedByUserId: userId,
    resolvedAt: timestamp,
    updatedAt: timestamp,
  }

  const nextState = {
    ...state,
    reviewItems: (state.reviewItems || []).map((item) => (item.id === reviewItemId ? nextReviewItem : item)),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "review_item",
    entityId: reviewItemId,
    action: "resolved",
    beforeData: {
      chosenAction: reviewItem.chosenAction,
      resolvedAt: reviewItem.resolvedAt,
      resolutionNotes: reviewItem.resolutionNotes,
    },
    afterData: {
      chosenAction: nextReviewItem.chosenAction,
      resolvedAt: nextReviewItem.resolvedAt,
      resolutionNotes: nextReviewItem.resolutionNotes,
    },
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Import review item marked as reviewed.",
  })
}

export function resolveReviewBatch(
  state,
  { batchId, userId, chosenAction = "kept_as_is", note = "" }
) {
  const reviewItems = (state.reviewItems || []).filter((item) => item.batchId === batchId && !item.resolvedAt)
  if (!reviewItems.length) return state

  const batch = (state.importBatches || []).find((item) => item.id === batchId)
  const timestamp = nowIso()
  const trimmedNote = String(note || "").trim()

  const nextState = {
    ...state,
    reviewItems: (state.reviewItems || []).map((item) => {
      if (item.batchId !== batchId || item.resolvedAt) return item

      const resolutionNotes = [item.resolutionNotes, trimmedNote].filter(Boolean).join(" | ")

      return {
        ...item,
        chosenAction,
        resolutionNotes,
        resolvedByUserId: userId,
        resolvedAt: timestamp,
        updatedAt: timestamp,
      }
    }),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "import_batch",
    entityId: batchId,
    action: "review_resolved",
    beforeData: {
      openReviewItems: reviewItems.length,
    },
    afterData: {
      openReviewItems: 0,
      chosenAction,
    },
    createdAt: timestamp,
    createdByUserId: userId,
    summary: batch?.fileName
      ? `Review queue completed for ${batch.fileName}.`
      : "Import review queue completed.",
  })
}

export function createStyleCatalogItem(state, { name, userId }) {
  const normalizedName = normalizeCatalogName(name)
  if (!normalizedName) return state

  if (
    (state.styleCatalog || []).some(
      (item) => normalizeCatalogName(item.name).toLowerCase() === normalizedName.toLowerCase()
    )
  ) {
    return state
  }

  const timestamp = nowIso()
  const nextStyle = {
    id: makeEventId("style"),
    name: normalizedName,
  }

  const nextState = {
    ...state,
    styleCatalog: [...(state.styleCatalog || []), nextStyle].sort((left, right) =>
      left.name.localeCompare(right.name)
    ),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "style_catalog",
    entityId: nextStyle.id,
    action: "created",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Style added: ${normalizedName}.`,
  })
}

export function saveArtistCatalogItem(state, { artistId = "", name, styleIds = [], userId }) {
  const normalizedName = normalizeCatalogName(name)
  if (!normalizedName) return state

  const timestamp = nowIso()
  const normalizedStyleIds = uniqueStrings(styleIds.filter(Boolean))
  const existingArtist = (state.artistCatalog || []).find((item) => item.id === artistId) || null

  if (
    !existingArtist &&
    (state.artistCatalog || []).some(
      (item) => normalizeCatalogName(item.name).toLowerCase() === normalizedName.toLowerCase()
    )
  ) {
    return state
  }

  const nextArtist = existingArtist
    ? {
        ...existingArtist,
        name: normalizedName,
        styleIds: normalizedStyleIds,
      }
    : {
        id: makeEventId("artist"),
        name: normalizedName,
        styleIds: normalizedStyleIds,
      }

  const nextState = {
    ...state,
    artistCatalog: existingArtist
      ? state.artistCatalog
          .map((item) => (item.id === existingArtist.id ? nextArtist : item))
          .sort((left, right) => left.name.localeCompare(right.name))
      : [...(state.artistCatalog || []), nextArtist].sort((left, right) => left.name.localeCompare(right.name)),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "artist_catalog",
    entityId: nextArtist.id,
    action: existingArtist ? "updated" : "created",
    beforeData: existingArtist || {},
    afterData: nextArtist,
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `${existingArtist ? "Artist updated" : "Artist added"}: ${normalizedName}.`,
  })
}

function hasUsableSignatureTraits(traits) {
  if (!traits || typeof traits !== "object") return false

  return [
    "aspectRatio",
    "inkDensity",
    "widthCoverage",
    "heightCoverage",
    "centerY",
    "slant",
    "strokeBreaks",
    "strokeComplexity",
  ].every((key) => Number.isFinite(Number(traits[key])))
}

export function createAuthenticityReference(
  state,
  { artistName, label, provenance = "", previewDataUrl = "", traits, sourceFileName = "", createdByUserId }
) {
  const normalizedArtistName = normalizeCatalogName(artistName)
  const normalizedLabel = normalizeCatalogName(label) || "Verified signature"

  if (!normalizedArtistName || !previewDataUrl || !hasUsableSignatureTraits(traits)) {
    return state
  }

  const timestamp = nowIso()
  const nextReference = {
    id: makeEventId("auth_ref"),
    artistName: normalizedArtistName,
    label: normalizedLabel,
    provenance: String(provenance || "").trim(),
    previewDataUrl,
    traits: {
      aspectRatio: Number(traits.aspectRatio),
      inkDensity: Number(traits.inkDensity),
      widthCoverage: Number(traits.widthCoverage),
      heightCoverage: Number(traits.heightCoverage),
      centerY: Number(traits.centerY),
      slant: Number(traits.slant),
      strokeBreaks: Number(traits.strokeBreaks),
      strokeComplexity: Number(traits.strokeComplexity),
    },
    sourceFileName: String(sourceFileName || "").trim(),
    createdAt: timestamp,
    createdByUserId,
  }

  const nextState = {
    ...state,
    authenticityReferences: [nextReference, ...(state.authenticityReferences || [])],
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "authenticity_reference",
    entityId: nextReference.id,
    action: "created",
    createdAt: timestamp,
    createdByUserId,
    summary: `Verified signature added for ${normalizedArtistName}.`,
  })
}

export function createAuthenticityReview(
  state,
  {
    artistName,
    label,
    candidatePreviewDataUrl = "",
    candidateTraits,
    score,
    confidenceScore,
    confidenceLabel,
    findings = [],
    topMatches = [],
    createdByUserId,
  }
) {
  const normalizedArtistName = normalizeCatalogName(artistName)
  const normalizedLabel = normalizeCatalogName(label) || "Candidate signature check"

  if (!normalizedArtistName || !candidatePreviewDataUrl || !hasUsableSignatureTraits(candidateTraits)) {
    return state
  }

  const timestamp = nowIso()
  const nextReview = {
    id: makeEventId("auth_review"),
    artistName: normalizedArtistName,
    label: normalizedLabel,
    candidatePreviewDataUrl,
    candidateTraits: {
      aspectRatio: Number(candidateTraits.aspectRatio),
      inkDensity: Number(candidateTraits.inkDensity),
      widthCoverage: Number(candidateTraits.widthCoverage),
      heightCoverage: Number(candidateTraits.heightCoverage),
      centerY: Number(candidateTraits.centerY),
      slant: Number(candidateTraits.slant),
      strokeBreaks: Number(candidateTraits.strokeBreaks),
      strokeComplexity: Number(candidateTraits.strokeComplexity),
    },
    score: Number(score) || 0,
    confidenceScore: Number(confidenceScore) || 0,
    confidenceLabel: String(confidenceLabel || "").trim() || "No library",
    findings: uniqueStrings(findings.map((item) => String(item || "").trim()).filter(Boolean)),
    topMatches: topMatches.slice(0, 3).map((match) => ({
      referenceId: match.referenceId || match.id || "",
      label: String(match.label || "").trim(),
      score: Number(match.score) || 0,
    })),
    createdAt: timestamp,
    createdByUserId,
  }

  const nextState = {
    ...state,
    authenticityReviews: [nextReview, ...(state.authenticityReviews || [])],
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "authenticity_review",
    entityId: nextReview.id,
    action: "created",
    createdAt: timestamp,
    createdByUserId,
    summary: `Signature check saved for ${normalizedArtistName}.`,
  })
}

function appendTimeline(state, event) {
  return {
    ...state,
    timelineEvents: [event, ...state.timelineEvents],
  }
}

function appendAudit(state, event) {
  return {
    ...state,
    auditEvents: [event, ...state.auditEvents],
  }
}

export function addClientNote(state, { clientId, opportunityId = "", summary, createdByUserId }) {
  if (!summary.trim()) return state
  const timestamp = nowIso()
  let nextState = appendTimeline(state, {
    id: makeEventId("timeline"),
    clientId,
    opportunityId,
    type: "note",
    actorType: "manual",
    title: "Note added",
    summary: summary.trim(),
    occurredAt: timestamp,
    createdByUserId,
  })

  nextState = appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "client",
    entityId: clientId,
    action: "note_added",
    createdAt: timestamp,
    createdByUserId,
    summary: "Note added to client record.",
  })

  return nextState
}

export function createManualSale(state, input) {
  const client = getClientById(state, input.clientId)
  if (!client) return state

  const timestamp = nowIso()
  const artist = normalizeCatalogName(input.artist)
  const artworkTitle = String(input.artworkTitle || "").trim()
  const edition = String(input.edition || "").trim()
  const quantity = Math.max(1, Number(input.quantity || 1))
  const salePrice = Number(input.salePrice || 0)
  const discountInput =
    input.discount === "" || input.discount === null || input.discount === undefined
      ? null
      : Number(input.discount)
  const discount = Number.isFinite(discountInput) ? discountInput : null

  if ((!artist && !artworkTitle) || !Number.isFinite(salePrice) || salePrice <= 0) {
    return state
  }

  const saleId = makeEventId("sale")
  const saleLineId = makeEventId("sale_line")
  const saleDate = String(input.saleDate || "").trim() || timestamp.slice(0, 10)
  const paymentStatus = String(input.paymentStatus || "paid").trim() || "paid"
  const paymentDate = String(input.paymentDate || "").trim() || (paymentStatus === "paid" ? saleDate : "")
  const salesChannel = String(input.salesChannel || "gallery").trim() || "gallery"
  const notes = String(input.notes || "").trim()
  const address = getPrimaryAddressForClient(state, client.id)
  const clientDisplayName = getClientDisplayName(client)
  const saleLabel = buildManualSaleLabel({ artist, artworkTitle }) || "Artwork purchase"

  const sale = {
    id: saleId,
    clientId: client.id,
    sourceType: "manual_entry",
    sourceReference: "",
    saleDate,
    invoiceReference: String(input.invoiceReference || "").trim(),
    orderReference: String(input.orderReference || "").trim(),
    currency: String(input.currency || "GBP").trim() || "GBP",
    paymentStatus,
    paymentDate,
    salesChannel,
    billingSnapshot: {
      name: clientDisplayName,
      postcode: address?.postcode || "",
      country: address?.country || "",
    },
    shippingSnapshot: {
      name: clientDisplayName,
      postcode: address?.postcode || "",
      country: address?.country || "",
    },
    notes,
    matchedMethod: "manual_entry",
    matchedByUserId: input.createdByUserId || "",
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  const saleLine = {
    id: saleLineId,
    saleId,
    artist,
    artworkTitle,
    artworkId: "",
    edition,
    quantity,
    salePrice,
    discount,
    taxTreatment: String(input.taxTreatment || "").trim(),
    shopifyProductId: "",
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  let nextState = {
    ...state,
    sales: [...(state.sales || []), sale],
    saleLines: [...(state.saleLines || []), saleLine],
    clients: (state.clients || []).map((item) =>
      item.id === client.id
        ? {
            ...item,
            clientStatus: isClientArchived(item) ? item.clientStatus : "customer",
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: client.id,
    opportunityId: "",
    type: "purchase_recorded",
    actorType: "manual",
    title: "Purchase recorded",
    summary: `${saleLabel} recorded manually.`,
    occurredAt: timestamp,
    createdByUserId: input.createdByUserId,
  })

  nextState = appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "sale",
    entityId: saleId,
    action: "created",
    createdAt: timestamp,
    createdByUserId: input.createdByUserId,
    summary: `Manual purchase recorded for ${clientDisplayName}.`,
  })

  return nextState
}

export function completeFollowUp(state, { followUpId, outcome, completedByUserId }) {
  const timestamp = nowIso()
  const followUp = state.followUps.find((item) => item.id === followUpId)
  if (!followUp) return state

  let nextState = {
    ...state,
    followUps: state.followUps.map((item) =>
      item.id === followUpId
        ? {
            ...item,
            status: "completed",
            outcome,
            completedAt: timestamp,
          }
        : item
    ),
    clients: state.clients.map((client) =>
      client.id === followUp.clientId
        ? {
            ...client,
            lastPersonalContactAt: timestamp,
            nextFollowUpAt: "",
            updatedAt: timestamp,
          }
        : client
    ),
    opportunities: state.opportunities.map((item) =>
      item.id === followUp.opportunityId
        ? {
            ...item,
            status:
              getOpportunityWorkflowStage(item) === OPPORTUNITY_WORKFLOW_STAGES.LEAD_QUEUE &&
              (item.status === "new" || item.status === "contact_due")
                ? "contacted"
                : item.status,
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: followUp.clientId,
    opportunityId: followUp.opportunityId,
    type: "follow_up_completed",
    actorType: "manual",
    title: "Follow-up completed",
    summary: outcome || "Follow-up completed.",
    occurredAt: timestamp,
    createdByUserId: completedByUserId,
  })

  nextState = appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "follow_up",
    entityId: followUpId,
    action: "completed",
    createdAt: timestamp,
    createdByUserId: completedByUserId,
    summary: "Follow-up marked as completed.",
  })

  return nextState
}

export function snoozeOpportunity(state, { opportunityId, days, userId }) {
  const timestamp = nowIso()
  const snoozedUntil = addDays(timestamp, days)
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  let nextState = {
    ...state,
    clients: state.clients.map((item) =>
      item.id === opportunity.clientId
        ? {
            ...item,
            nextFollowUpAt: getNextDueFollowUpAtForClient(
              state.followUps.map((followUp) =>
                followUp.opportunityId === opportunityId && (followUp.status === "due" || followUp.status === "snoozed")
                  ? {
                      ...followUp,
                      status: "cancelled",
                    }
                  : followUp
              ),
              opportunity.clientId
            ),
            updatedAt: timestamp,
          }
        : item
    ),
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            status: "follow_up_later",
            snoozedUntil,
            updatedAt: timestamp,
          }
        : item
    ),
    followUps: state.followUps.map((item) =>
      item.opportunityId === opportunityId && item.status === "due"
        ? {
            ...item,
            status: "snoozed",
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "opportunity_snoozed",
    actorType: "manual",
    title: "Opportunity snoozed",
    summary: `Snoozed until ${snoozedUntil.slice(0, 10)}.`,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "snoozed",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Opportunity snoozed for ${days} days.`,
  })
}

export function dismissOpportunity(state, { opportunityId, userId }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  let nextState = {
    ...state,
    clients: state.clients.map((item) =>
      item.id === opportunity.clientId
        ? {
            ...item,
            nextFollowUpAt: getNextDueFollowUpAtForClient(
              state.followUps.map((followUp) =>
                followUp.opportunityId === opportunityId && followUp.status === "due"
                  ? {
                      ...followUp,
                      status: "cancelled",
                    }
                  : followUp
              ),
              opportunity.clientId
            ),
            updatedAt: timestamp,
          }
        : item
    ),
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            status: "closed",
            closeReason: "Dismissed as unsuitable",
            updatedAt: timestamp,
          }
        : item
    ),
    followUps: state.followUps.map((item) =>
      item.opportunityId === opportunityId && item.status === "due"
        ? {
            ...item,
            status: "cancelled",
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "opportunity_dismissed",
    actorType: "manual",
    title: "Recommendation dismissed",
    summary: "Dismissed as unsuitable for now.",
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "dismissed",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Opportunity dismissed.",
  })
}

export function markOpportunityAsDeadLead(state, { opportunityId, userId, reason = "" }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  const closeReason = String(reason || "").trim() || "Did not go ahead for now."

  let nextState = {
    ...state,
    clients: state.clients.map((item) =>
      item.id === opportunity.clientId
        ? {
            ...item,
            nextFollowUpAt: getNextDueFollowUpAtForClient(
              state.followUps.map((followUp) =>
                followUp.opportunityId === opportunityId && (followUp.status === "due" || followUp.status === "snoozed")
                  ? {
                      ...followUp,
                      status: "cancelled",
                    }
                  : followUp
              ),
              opportunity.clientId
            ),
            updatedAt: timestamp,
          }
        : item
    ),
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            status: "not_interested",
            closeReason,
            updatedAt: timestamp,
          }
        : item
    ),
    followUps: state.followUps.map((item) =>
      item.opportunityId === opportunityId && (item.status === "due" || item.status === "snoozed")
        ? {
            ...item,
            status: "cancelled",
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "opportunity_marked_dead",
    actorType: "manual",
    title: "Opportunity marked as dead lead",
    summary: closeReason,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "marked_dead_lead",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Opportunity marked as a dead lead and removed from active work.",
  })
}

export function permanentlyDeleteOpportunityRecord(state, { opportunityId, userId }) {
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  const timestamp = nowIso()
  const deletedFollowUpIds = new Set(
    (state.followUps || []).filter((item) => item.opportunityId === opportunityId).map((item) => item.id)
  )

  const nextState = {
    ...state,
    clients: (state.clients || []).map((item) =>
      item.id === opportunity.clientId
        ? {
            ...item,
            nextFollowUpAt: getNextDueFollowUpAtForClient(
              (state.followUps || []).filter((followUp) => followUp.opportunityId !== opportunityId),
              opportunity.clientId
            ),
            updatedAt: timestamp,
          }
        : item
    ),
    opportunities: (state.opportunities || []).filter((item) => item.id !== opportunityId),
    opportunitySignals: (state.opportunitySignals || []).filter(
      (item) => item.opportunityId !== opportunityId
    ),
    followUps: (state.followUps || []).filter((item) => item.opportunityId !== opportunityId),
    timelineEvents: (state.timelineEvents || []).filter((item) => item.opportunityId !== opportunityId),
    auditEvents: (state.auditEvents || []).filter((item) => {
      if (item.entityType === "opportunity" && item.entityId === opportunityId) return false
      if (item.entityType === "follow_up" && deletedFollowUpIds.has(item.entityId)) return false
      return true
    }),
  }

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "permanently_deleted",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Opportunity permanently deleted from CRM.",
  })
}

export function reassignOpportunity(state, { opportunityId, ownerUserId, userId }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state
  const owner = getUserById(state, ownerUserId)

  let nextState = {
    ...state,
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            ownerUserId,
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "owner_changed",
    actorType: "manual",
    title: "Opportunity reassigned",
    summary: `Assigned to ${owner?.name || "new owner"}.`,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "reassigned",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Opportunity reassigned to ${owner?.name || "new owner"}.`,
  })
}

export function updateOpportunityStatus(state, { opportunityId, status, userId }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  let nextState = {
    ...state,
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            status,
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "status_change",
    actorType: "manual",
    title: "Opportunity status updated",
    summary: `Status set to ${status.replaceAll("_", " ")}.`,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "status_updated",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Opportunity status updated to ${status}.`,
  })
}

export function updateOpportunityTrafficLight(state, { opportunityId, trafficLight, userId }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  const currentTrafficLight = normalizeOpportunityTrafficLight(opportunity.trafficLight, "")
  const normalizedTrafficLight = normalizeOpportunityTrafficLight(
    trafficLight,
    deriveOpportunityTrafficLight(opportunity)
  )

  if (normalizedTrafficLight === currentTrafficLight) {
    return state
  }

  let nextState = {
    ...state,
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            trafficLight: normalizedTrafficLight,
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "opportunity_priority_changed",
    actorType: "manual",
    title: "Opportunity lead strength updated",
    summary: `Lead strength set to ${normalizedTrafficLight}.`,
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "traffic_light_updated",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: `Opportunity lead strength updated to ${normalizedTrafficLight}.`,
  })
}

export function promoteLeadToOpportunity(state, { opportunityId, userId }) {
  const timestamp = nowIso()
  const opportunity = getOpportunityById(state, opportunityId)
  if (!opportunity) return state

  let nextState = {
    ...state,
    opportunities: state.opportunities.map((item) =>
      item.id === opportunityId
        ? {
            ...item,
            workflowStage: OPPORTUNITY_WORKFLOW_STAGES.PIPELINE,
            status: item.status === "offer_sent" ? item.status : "interested",
            updatedAt: timestamp,
          }
        : item
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: opportunity.clientId,
    opportunityId,
    type: "lead_promoted",
    actorType: "manual",
    title: "Lead moved to pipeline",
    summary: "Positive response recorded. This lead is now an active opportunity.",
    occurredAt: timestamp,
    createdByUserId: userId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "promoted_to_pipeline",
    createdAt: timestamp,
    createdByUserId: userId,
    summary: "Lead moved from the dashboard queue into the opportunity pipeline.",
  })
}

export function createFollowUp(state, followUp) {
  const timestamp = nowIso()
  const nextFollowUp = {
    id: makeEventId("follow"),
    status: "due",
    outcome: "",
    completedAt: "",
    createdAt: timestamp,
    ...followUp,
  }

  let nextState = {
    ...state,
    followUps: [...state.followUps, nextFollowUp],
    clients: state.clients.map((client) =>
      client.id === followUp.clientId
        ? {
            ...client,
            nextFollowUpAt: followUp.dueAt,
            updatedAt: timestamp,
          }
        : client
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: followUp.clientId,
    opportunityId: followUp.opportunityId,
    type: "follow_up_created",
    actorType: "manual",
    title: "Follow-up created",
    summary: followUp.reason,
    occurredAt: timestamp,
    createdByUserId: followUp.createdByUserId,
  })

  return appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "follow_up",
    entityId: nextFollowUp.id,
    action: "created",
    createdAt: timestamp,
    createdByUserId: followUp.createdByUserId,
    summary: "Follow-up created.",
  })
}

export function buildClientList(state, currentUser) {
  const visibleClients =
    currentUser.role === "admin"
      ? state.clients
      : state.clients.filter((client) => canAccessOwnedRecord(state, currentUser, client.ownerUserId))

  return sortByName(
    visibleClients.map((client) => ({
      ...client,
      displayName: getClientDisplayName(client),
    })),
    (client) => client.displayName
  )
}

export function buildClientWorkspaceRows(state, currentUser) {
  return buildClientList(state, currentUser).map((client) => {
    const owner = getUserById(state, client.ownerUserId)
    const warnings = getClientWarnings(state, client.id)
    const primaryEmail = getPrimaryContactMethodForClient(state, client.id, (item) => item.type === "email")
    const primaryPhone = getPrimaryContactMethodForClient(
      state,
      client.id,
      (item) => item.type === "phone" || item.type === "whatsapp" || item.type === "sms"
    )
    const primaryAddress = getPrimaryAddressForClient(state, client.id)
    const opportunities = getClientOpportunities(state, client.id)
    const activeOpportunities = opportunities.filter((opportunity) =>
      ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)
    )
    const leadQueueCount = activeOpportunities.filter(
      (opportunity) => getOpportunityWorkflowStage(opportunity) === OPPORTUNITY_WORKFLOW_STAGES.LEAD_QUEUE
    ).length
    const pipelineOpportunityCount = activeOpportunities.filter(
      (opportunity) => getOpportunityWorkflowStage(opportunity) === OPPORTUNITY_WORKFLOW_STAGES.PIPELINE
    ).length
    const dueFollowUp = state.followUps
      .filter((followUp) => followUp.clientId === client.id && followUp.status === "due")
      .sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt))[0]

    const csvFields = getMergedCsvFields(state, client)
    const filterValues = {
      "Consultant owner": owner?.name || "",
      Type: humanizeToken(client.type),
      "Client status": client.clientStatus || "",
      "Preferred contact method": client.preferredContactMethod || "",
      "Mailchimp status": client.mailchimpStatus || "",
      "Email marketing status": client.emailMarketingStatus || "",
      Tags: (client.tags || []).join(", "),
      ...csvFields,
    }

    const searchText = [
      client.displayName,
      client.firstName,
      client.lastName,
      client.householdName,
      client.organisationName,
      client.jobTitle,
      owner?.name,
      primaryEmail?.value,
      primaryPhone?.value,
      primaryAddress?.line1,
      primaryAddress?.city,
      primaryAddress?.postcode,
      ...(client.artistsOfInterest || []),
      ...(client.tags || []),
      ...Object.values(filterValues),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()

    return {
      id: client.id,
      clientId: client.id,
      displayName: client.displayName,
      subtitle:
        client.organisationName ||
        client.householdName ||
        client.jobTitle ||
        humanizeToken(client.type),
      ownerName: owner?.name || "Unassigned",
      ownerUserId: client.ownerUserId || "",
      type: client.type,
      clientStatus: client.clientStatus || "",
      importanceRating: client.importanceRating || "",
      preferredContactMethod: client.preferredContactMethod || "",
      primaryEmail: primaryEmail?.value || "",
      primaryPhone: primaryPhone?.value || "",
      city: primaryAddress?.city || "",
      county: primaryAddress?.region || "",
      postcode: primaryAddress?.postcode || "",
      country: primaryAddress?.country || "",
      artistsOfInterestLabel: (client.artistsOfInterest || []).join(", "),
      tagsLabel: (client.tags || []).join(", "),
      mailchimpStatus: client.mailchimpStatus || "",
      emailMarketingStatus: client.emailMarketingStatus || "",
      doNotContact: Boolean(client.doNotContact),
      deceased: Boolean(client.deceased),
      isArchived: isClientArchived(client),
      warningCount: warnings.length,
      warnings,
      lastPersonalContactAt: client.lastPersonalContactAt || "",
      nextFollowUpAt: dueFollowUp?.dueAt || client.nextFollowUpAt || "",
      dueFollowUpReason: dueFollowUp?.reason || "",
      activeOpportunityCount: pipelineOpportunityCount,
      leadQueueCount,
      workItemCount: pipelineOpportunityCount + leadQueueCount,
      activeOpportunityTitle:
        activeOpportunities.find(
          (opportunity) => getOpportunityWorkflowStage(opportunity) === OPPORTUNITY_WORKFLOW_STAGES.PIPELINE
        )?.title ||
        activeOpportunities.find(
          (opportunity) => getOpportunityWorkflowStage(opportunity) === OPPORTUNITY_WORKFLOW_STAGES.LEAD_QUEUE
        )?.title ||
        "",
      csvFields,
      filterValues,
      searchText,
    }
  })
}

export function getClientFilterFieldOptions(state, currentUser) {
  const rows = buildClientWorkspaceRows(state, currentUser)
  const dynamicFields = new Set()

  rows.forEach((row) => {
    Object.keys(row.filterValues).forEach((key) => dynamicFields.add(key))
  })

  const ordered = [...CORE_CLIENT_FILTER_FIELDS, ...CSV_FILTER_FIELDS]
  const extra = [...dynamicFields].filter((field) => !ordered.includes(field)).sort()

  return [...ordered, ...extra].map((field) => ({
    id: field,
    label: field,
  }))
}

export function filterClientWorkspaceRows(rows, filters = {}) {
  const search = String(filters.search || "").trim().toLowerCase()
  const quickFilter = filters.quickFilter || "all"
  const ownerUserId = filters.ownerUserId || ""
  const type = filters.type || ""
  const importance = filters.importance || ""
  const doNotContactFilter = filters.doNotContact || "any"
  const fieldFilters = (filters.fieldFilters || []).filter(
    (filter) => filter.field && String(filter.value || "").trim()
  )

  return rows.filter((row) => {
    if (search && !row.searchText.includes(search)) return false
    if (ownerUserId && ownerUserId !== "all" && row.ownerUserId !== ownerUserId) return false
    if (type && row.type !== type) return false
    if (importance && row.importanceRating !== importance) return false
    if (doNotContactFilter === "yes" && !row.doNotContact) return false
    if (doNotContactFilter === "no" && row.doNotContact) return false

    if (quickFilter === "archived") {
      if (!row.isArchived) return false
    } else if (row.isArchived) {
      return false
    }

    if (quickFilter === "top_prospects" && !row.workItemCount && !row.nextFollowUpAt) return false
    if (quickFilter === "customers" && row.clientStatus !== "customer") return false
    if (quickFilter === "prospects" && row.clientStatus !== "prospect") return false
    if (quickFilter === "restricted" && !row.doNotContact && !row.warningCount) return false

    return fieldFilters.every((filter) =>
      matchesWorkspaceText(row.filterValues[filter.field], String(filter.value).trim().toLowerCase())
    )
  })
}

export function sortClientWorkspaceRows(rows, sortBy = "importance") {
  return [...rows].sort((left, right) => {
    if (sortBy === "next_follow_up") {
      return (
        getSortTimestamp(left.nextFollowUpAt, Number.MAX_SAFE_INTEGER) -
        getSortTimestamp(right.nextFollowUpAt, Number.MAX_SAFE_INTEGER)
      )
    }

    if (sortBy === "last_contact") {
      return (
        getSortTimestamp(right.lastPersonalContactAt, 0) -
        getSortTimestamp(left.lastPersonalContactAt, 0)
      )
    }

    if (sortBy === "open_opportunities") {
      return right.workItemCount - left.workItemCount
    }

    if (sortBy === "client_name") {
      return left.displayName.localeCompare(right.displayName)
    }

    if (sortBy === "recently_updated") {
      return (
        getSortTimestamp(right.csvFields["Last saved"] || right.nextFollowUpAt, 0) -
        getSortTimestamp(left.csvFields["Last saved"] || left.nextFollowUpAt, 0)
      )
    }

    const leftImportance = getImportanceScore(left.importanceRating)
    const rightImportance = getImportanceScore(right.importanceRating)
    if (leftImportance !== rightImportance) return rightImportance - leftImportance

    if (left.workItemCount !== right.workItemCount) {
      return right.workItemCount - left.workItemCount
    }

    return left.displayName.localeCompare(right.displayName)
  })
}

export function getFollowUpQueue(state, currentUser) {
  return state.followUps
    .filter((followUp) => {
      if (followUp.status !== "due") return false
      const client = getClientById(state, followUp.clientId)
      if (!client || isClientArchived(client)) return false
      if (!canAccessOwnedRecord(state, currentUser, followUp.ownerUserId)) return false
      return true
    })
    .map((followUp) => {
      const client = getClientById(state, followUp.clientId)
      const opportunity = getOpportunityById(state, followUp.opportunityId)
      const owner = getUserById(state, followUp.ownerUserId)
      return {
        ...followUp,
        client,
        opportunity,
        owner,
      }
    })
    .sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt))
}

export function searchClients(state, currentUser, filters) {
  const search = String(filters.search || "").trim().toLowerCase()
  const ownerFilter = filters.ownerUserId || ""
  const clientStatus = filters.clientStatus || ""
  const type = filters.type || ""
  const doNotContactFilter = filters.doNotContact || "any"

  return buildClientList(state, currentUser).filter((client) => {
    if (clientStatus === "archived") {
      if (!isClientArchived(client)) return false
    } else if (isClientArchived(client)) {
      return false
    }

    if (ownerFilter && ownerFilter !== "me" && client.ownerUserId !== ownerFilter) return false
    if (ownerFilter === "me" && client.ownerUserId !== currentUser.id) return false
    if (clientStatus && client.clientStatus !== clientStatus) return false
    if (type && client.type !== type) return false
    if (doNotContactFilter === "yes" && !client.doNotContact) return false
    if (doNotContactFilter === "no" && client.doNotContact) return false

    if (!search) return true

    const contactValues = getClientContactMethods(state, client.id)
      .map((item) => item.value.toLowerCase())
      .join(" ")

    const haystack = [
      client.displayName,
      client.firstName,
      client.lastName,
      client.householdName,
      client.organisationName,
      client.jobTitle,
      ...client.artistsOfInterest,
      ...client.stylesOfInterest,
      ...client.tags,
      contactValues,
    ]
      .join(" ")
      .toLowerCase()

    return haystack.includes(search)
  })
}

export function createSavedList(state, { name, filters, createdByUserId }) {
  const timestamp = nowIso()
  const savedList = {
    id: makeEventId("list"),
    name,
    filters,
    createdByUserId,
    createdAt: timestamp,
  }

  return {
    ...state,
    savedLists: [...(state.savedLists || []), savedList],
    auditEvents: [
      {
        id: makeEventId("audit"),
        entityType: "saved_list",
        entityId: savedList.id,
        action: "created",
        createdAt: timestamp,
        createdByUserId,
        summary: `Saved list created: ${name}.`,
      },
      ...state.auditEvents,
    ],
  }
}

export function createOpportunity(state, input) {
  const timestamp = nowIso()
  const opportunityId = makeEventId("opp")
  const priorityBucket =
    input.sourceType === "direct_enquiry"
      ? "urgent"
      : input.sourceType === "phone_call" || input.sourceType === "whatsapp_conversation"
        ? "high"
        : "medium"

  const trafficLight = normalizeOpportunityTrafficLight(
    input.trafficLight,
    deriveOpportunityTrafficLight({
      status: input.status || "new",
      priorityBucket,
    })
  )

  const opportunity = {
    id: opportunityId,
    clientId: input.clientId,
    ownerUserId: input.ownerUserId,
    workflowStage: input.workflowStage || OPPORTUNITY_WORKFLOW_STAGES.PIPELINE,
    status: input.status || "new",
    priorityBucket,
    trafficLight,
    title: input.title,
    reasonSummary: input.reasonSummary,
    relatedArtist: input.relatedArtist || "",
    relatedArtwork: input.relatedArtwork || "",
    artworkImageUrl: input.artworkImageUrl || "",
    artworkLink: input.artworkLink || "",
    leadDate: input.leadDate || timestamp,
    estimatedBudgetMin: input.estimatedBudgetMin || null,
    estimatedBudgetMax: input.estimatedBudgetMax || null,
    sourceType: input.sourceType || "manual",
    sourceReference: input.sourceReference || "",
    snoozedUntil: "",
    closeReason: "",
    legacyLabel: input.legacyLabel || "",
    attributionState: "none",
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  const signal = {
    id: makeEventId("signal"),
    opportunityId,
    type: input.sourceType || "manual",
    strength:
      input.sourceType === "direct_enquiry"
        ? "very_strong"
        : input.sourceType === "phone_call" || input.sourceType === "whatsapp_conversation"
          ? "strong"
          : "medium",
    explanation: input.reasonSummary,
    occurredAt: opportunity.leadDate,
    expiresAt: addDays(opportunity.leadDate, 7),
  }

  let nextState = {
    ...state,
    opportunities: [...state.opportunities, opportunity],
    opportunitySignals: [...state.opportunitySignals, signal],
    clients: state.clients.map((client) =>
      client.id === input.clientId
        ? {
            ...client,
            nextFollowUpAt: input.initialFollowUpAt || client.nextFollowUpAt,
            updatedAt: timestamp,
          }
        : client
    ),
  }

  nextState = appendTimeline(nextState, {
    id: makeEventId("timeline"),
    clientId: input.clientId,
    opportunityId,
    type: "opportunity_created",
    actorType: "manual",
    title: "Opportunity created",
    summary: input.reasonSummary,
    occurredAt: timestamp,
    createdByUserId: input.createdByUserId,
  })

  nextState = appendAudit(nextState, {
    id: makeEventId("audit"),
    entityType: "opportunity",
    entityId: opportunityId,
    action: "created",
    createdAt: timestamp,
    createdByUserId: input.createdByUserId,
    summary: `Opportunity created: ${input.title}.`,
  })

  if (input.initialFollowUpAt && input.initialFollowUpReason) {
    nextState = createFollowUp(nextState, {
      clientId: input.clientId,
      opportunityId,
      ownerUserId: input.ownerUserId,
      dueAt: input.initialFollowUpAt,
      method: input.initialFollowUpMethod || "manual",
      reason: input.initialFollowUpReason,
      createdByUserId: input.createdByUserId,
    })
  }

  return nextState
}
