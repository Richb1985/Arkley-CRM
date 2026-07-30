import { makeId, nowIso, safeNumber } from "./utils.js"

export function parseCsvLine(line) {
  const values = []
  let current = ""
  let inQuotes = false

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    const nextCharacter = line[index + 1]

    if (character === '"') {
      if (inQuotes && nextCharacter === '"') {
        current += '"'
        index += 1
      } else {
        inQuotes = !inQuotes
      }
      continue
    }

    if (character === "," && !inQuotes) {
      values.push(current.trim())
      current = ""
      continue
    }

    current += character
  }

  values.push(current.trim())
  return values
}

export function parseCsv(text) {
  const lines = String(text || "")
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => line.trim().length)

  if (!lines.length) return []

  const headers = parseCsvLine(lines[0]).map((header) => header.trim())

  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line)
    const row = {}
    headers.forEach((header, index) => {
      row[header] = values[index] ?? ""
    })
    return row
  })
}

function pick(row, keys, fallback = "") {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== "") return row[key]
  }
  return fallback
}

export function mapAuctionCsvRows(rows) {
  return rows.map((row) => ({
    id: makeId("market"),
    recordType: "auction_result",
    sourceName: pick(row, ["auction_house", "auctionHouse", "source_name", "sourceName"]),
    sourceSaleTitle: pick(row, ["sale_title", "saleTitle"]),
    saleOrListingDate: pick(row, ["sale_date", "saleDate", "date"]),
    sourceSaleLocation: pick(row, ["sale_location", "saleLocation"]),
    marketRegion: pick(row, ["market_region", "marketRegion"], "UK"),
    lotNumber: pick(row, ["lot_number", "lotNumber"]),
    sourceUrl: pick(row, ["source_link", "sourceLink", "url"]),
    sourceNotes: pick(row, ["source_notes", "sourceNotes", "notes"]),
    artistName: pick(row, ["artist", "artist_name", "artistName"]),
    artworkTitle: pick(row, ["artwork_title", "title", "description"]),
    artworkYear: pick(row, ["year", "artwork_year", "artworkYear"]),
    medium: pick(row, ["medium"]),
    dimensionsText: pick(row, ["dimensions", "size"]),
    editionSize: safeNumber(pick(row, ["edition_size", "editionSize"]), null),
    editionNumber: pick(row, ["edition_number", "editionNumber"]),
    editionType: pick(row, ["edition_type", "editionType"]),
    signatureStatus: pick(row, ["signature_status", "signatureStatus"]),
    colourway: pick(row, ["colourway", "variant"]),
    conditionNotes: pick(row, ["condition", "condition_notes", "conditionNotes"]),
    provenanceNotes: pick(row, ["provenance", "provenance_notes"]),
    authenticationNotes: pick(row, ["authentication", "authentication_notes"]),
    lowEstimate: safeNumber(pick(row, ["low_estimate", "lowEstimate"]), null),
    highEstimate: safeNumber(pick(row, ["high_estimate", "highEstimate"]), null),
    hammerPrice: safeNumber(pick(row, ["hammer_price", "hammerPrice"]), null),
    buyersPremium: safeNumber(pick(row, ["buyers_premium", "buyersPremium"]), null),
    totalPrice: safeNumber(
      pick(row, ["price_including_premium", "total_price", "totalPrice"]),
      null
    ),
    vatOrTax: safeNumber(pick(row, ["vat", "tax", "vat_or_tax"]), null),
    currency: pick(row, ["currency"], "GBP"),
    exchangeRate: safeNumber(pick(row, ["exchange_rate", "exchangeRate"]), 1),
    gbpValue: safeNumber(pick(row, ["gbp_equivalent", "gbpValue"]), null),
    status: pick(row, ["sale_status", "status"], "Sold"),
    importMode: "csv",
    importSource: "auction_csv",
    importReference: pick(row, ["file_name", "filename"]),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }))
}

export function mapGalleryCsvRows(rows) {
  return rows.map((row) => ({
    id: makeId("market"),
    recordType: "gallery_listing",
    sourceName: pick(row, ["gallery_name", "dealer_name", "gallery", "dealer"]),
    galleryWebsite: pick(row, ["gallery_website", "galleryWebsite", "website"]),
    sourceUrl: pick(row, ["listing_url", "listingUrl", "url"]),
    marketRegion: pick(row, ["market_region", "marketRegion"], "UK"),
    dateFirstSeen: pick(row, ["date_first_seen", "dateFirstSeen", "first_seen"]),
    dateLastChecked: pick(row, ["date_last_checked", "dateLastChecked", "last_checked"]),
    sourceNotes: pick(row, ["source_notes", "sourceNotes", "notes"]),
    artistName: pick(row, ["artist", "artist_name", "artistName"]),
    artworkTitle: pick(row, ["artwork_title", "title", "description"]),
    artworkYear: pick(row, ["year", "artwork_year", "artworkYear"]),
    medium: pick(row, ["medium"]),
    dimensionsText: pick(row, ["dimensions", "size"]),
    editionSize: safeNumber(pick(row, ["edition_size", "editionSize"]), null),
    editionNumber: pick(row, ["edition_number", "editionNumber"]),
    editionType: pick(row, ["edition_type", "editionType"]),
    signatureStatus: pick(row, ["signature_status", "signatureStatus"]),
    colourway: pick(row, ["colourway", "variant"]),
    conditionNotes: pick(row, ["condition", "condition_notes", "conditionNotes"]),
    currentAskingPrice: safeNumber(
      pick(row, ["current_asking_price", "asking_price", "currentAskingPrice"]),
      null
    ),
    originalAskingPrice: safeNumber(
      pick(row, ["original_asking_price", "originalAskingPrice"]),
      null
    ),
    currency: pick(row, ["currency"], "GBP"),
    exchangeRate: safeNumber(pick(row, ["exchange_rate", "exchangeRate"]), 1),
    gbpValue: safeNumber(pick(row, ["gbp_equivalent", "gbpValue"]), null),
    vatIncluded: pick(row, ["vat_included", "vatIncluded"], "unknown"),
    framedStatus: pick(row, ["framed_status", "framedStatus"]),
    status: pick(row, ["listing_status", "status"], "Available"),
    importMode: "csv",
    importSource: "gallery_csv",
    importReference: pick(row, ["file_name", "filename"]),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }))
}
