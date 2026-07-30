import { clamp, isPresent, safeNumber } from "./utils.js"

function normalized(value) {
  return String(value || "").trim().toLowerCase()
}

function stringScore(a, b) {
  const left = normalized(a)
  const right = normalized(b)
  if (!left || !right) return 0
  if (left === right) return 1
  if (left.includes(right) || right.includes(left)) return 0.75
  return 0
}

export function detectAuctionDuplicate(newRecord, existingRecord) {
  let score = 0
  const matchingFields = []
  const conflictingFields = []

  if (normalized(newRecord.sourceUrl) && normalized(newRecord.sourceUrl) === normalized(existingRecord.sourceUrl)) {
    score += 65
    matchingFields.push("Source URL")
  }

  if (
    normalized(newRecord.sourceName) === normalized(existingRecord.sourceName) &&
    normalized(newRecord.saleOrListingDate) === normalized(existingRecord.saleOrListingDate)
  ) {
    score += 15
    matchingFields.push("Auction house + sale date")
  }

  if (
    normalized(newRecord.sourceSaleTitle) &&
    normalized(newRecord.sourceSaleTitle) === normalized(existingRecord.sourceSaleTitle)
  ) {
    score += 10
    matchingFields.push("Sale title")
  }

  if (normalized(newRecord.lotNumber) && normalized(newRecord.lotNumber) === normalized(existingRecord.lotNumber)) {
    score += 15
    matchingFields.push("Lot number")
  }

  if (normalized(newRecord.artistName) !== normalized(existingRecord.artistName)) {
    conflictingFields.push("Artist")
    score -= 30
  }

  if (normalized(newRecord.artworkTitle) !== normalized(existingRecord.artworkTitle)) {
    conflictingFields.push("Artwork title")
    score -= 10
  }

  return {
    score: clamp(score, 0, 100),
    matchingFields,
    conflictingFields,
  }
}

export function detectGalleryDuplicate(newRecord, existingRecord) {
  let score = 0
  const matchingFields = []
  const conflictingFields = []

  if (normalized(newRecord.sourceUrl) && normalized(newRecord.sourceUrl) === normalized(existingRecord.sourceUrl)) {
    score += 70
    matchingFields.push("Listing URL")
  }

  if (
    normalized(newRecord.sourceName) === normalized(existingRecord.sourceName) &&
    normalized(newRecord.artistName) === normalized(existingRecord.artistName)
  ) {
    score += 20
    matchingFields.push("Dealer + artist")
  }

  if (stringScore(newRecord.artworkTitle, existingRecord.artworkTitle) >= 0.75) {
    score += 10
    matchingFields.push("Artwork title")
  }

  if (
    safeNumber(newRecord.currentAskingPrice) &&
    safeNumber(newRecord.currentAskingPrice) === safeNumber(existingRecord.currentAskingPrice)
  ) {
    score += 10
    matchingFields.push("Current asking price")
  }

  if (normalized(newRecord.marketRegion) !== normalized(existingRecord.marketRegion)) {
    conflictingFields.push("Market region")
    score -= 5
  }

  return {
    score: clamp(score, 0, 100),
    matchingFields,
    conflictingFields,
  }
}

export function scoreArtworkMasterMatch(candidate, master) {
  let score = 0
  const reasons = []

  if (normalized(candidate.artistName) === normalized(master.artistName)) {
    score += 25
    reasons.push("Same artist")
  }

  const titleMatch = stringScore(candidate.artworkTitle, master.title)
  if (titleMatch) {
    score += 25 * titleMatch
    reasons.push(titleMatch === 1 ? "Same title" : "Similar title")
  }

  const mediumMatch = stringScore(candidate.medium, master.medium)
  if (mediumMatch) {
    score += 15 * mediumMatch
    reasons.push(mediumMatch === 1 ? "Same medium" : "Similar medium")
  }

  if (candidate.editionType && normalized(candidate.editionType) === normalized(master.editionType)) {
    score += 10
    reasons.push("Same edition type")
  }

  if (
    candidate.editionSize &&
    master.editionSize &&
    safeNumber(candidate.editionSize) === safeNumber(master.editionSize)
  ) {
    score += 10
    reasons.push("Same edition size")
  }

  if (
    candidate.signatureStatus &&
    normalized(candidate.signatureStatus) === normalized(master.signatureStatus)
  ) {
    score += 5
    reasons.push("Same signature status")
  }

  if (candidate.dimensionsText && normalized(candidate.dimensionsText) === normalized(master.dimensionsText)) {
    score += 5
    reasons.push("Same dimensions")
  }

  if (candidate.colourway && normalized(candidate.colourway) === normalized(master.colourway)) {
    score += 5
    reasons.push("Same colourway")
  }

  return {
    score: clamp(score, 0, 100),
    reasons,
  }
}

export function scorePhysicalWorkMatch(candidate, work) {
  let score = 0
  const reasons = []

  if (
    isPresent(candidate.editionNumber) &&
    normalized(candidate.editionNumber) === normalized(work.editionNumber)
  ) {
    score += 40
    reasons.push("Same edition number")
  }

  if (
    normalized(candidate.artistName || candidate.artist) ===
    normalized(work.artistName || work.artist)
  ) {
    score += 20
    reasons.push("Same artist")
  }

  if (stringScore(candidate.artworkTitle || candidate.title, work.titleOverride || work.artworkTitle) >= 0.75) {
    score += 15
    reasons.push("Same or very similar title")
  }

  if (candidate.provenanceNotes && work.provenanceNotes) {
    if (stringScore(candidate.provenanceNotes, work.provenanceNotes) >= 0.75) {
      score += 15
      reasons.push("Similar provenance")
    }
  }

  if (candidate.signatureStatus && normalized(candidate.signatureStatus) === normalized(work.signatureStatus)) {
    score += 10
    reasons.push("Same signature status")
  }

  return {
    score: clamp(score, 0, 100),
    reasons,
  }
}

export function buildDuplicateSuggestion(newRecord, existingRecord) {
  if (newRecord.recordType === "auction_result" && existingRecord.recordType === "auction_result") {
    return detectAuctionDuplicate(newRecord, existingRecord)
  }

  if (newRecord.recordType === "gallery_listing" && existingRecord.recordType === "gallery_listing") {
    return detectGalleryDuplicate(newRecord, existingRecord)
  }

  return {
    score: 0,
    matchingFields: [],
    conflictingFields: [],
  }
}
