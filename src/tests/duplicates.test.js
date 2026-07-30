import test from "node:test"
import assert from "node:assert/strict"
import {
  buildDuplicateSuggestion,
  scoreArtworkMasterMatch,
} from "../domain/duplicates.js"

test("auction duplicate detection strongly scores matching URL, lot, and sale", () => {
  const original = {
    recordType: "auction_result",
    sourceUrl: "https://example.com/sale/123",
    sourceName: "Bonhams",
    saleOrListingDate: "2026-01-10",
    sourceSaleTitle: "Urban Art",
    lotNumber: "14",
    artistName: "Banksy",
    artworkTitle: "Girl With Balloon",
  }

  const duplicate = {
    ...original,
  }

  const result = buildDuplicateSuggestion(duplicate, original)
  assert.ok(result.score >= 90)
  assert.ok(result.matchingFields.includes("Source URL"))
  assert.ok(result.matchingFields.includes("Lot number"))
})

test("gallery duplicate detection strongly scores identical listing URL", () => {
  const original = {
    recordType: "gallery_listing",
    sourceUrl: "https://dealer.example/listing/abc",
    sourceName: "Example Dealer",
    artistName: "Invader",
    artworkTitle: "Alias Rubik Camouflage",
    currentAskingPrice: 12000,
    marketRegion: "Europe",
  }

  const duplicate = { ...original }
  const result = buildDuplicateSuggestion(duplicate, original)
  assert.ok(result.score >= 90)
  assert.ok(result.matchingFields.includes("Listing URL"))
})

test("artwork master matching prefers same artist, title, medium, size, and edition", () => {
  const candidate = {
    artistName: "Stik",
    artworkTitle: "Holding Hands",
    medium: "Lithograph in colours",
    editionSize: 250,
    editionType: "Standard",
    dimensionsText: "76 x 56 cm",
    signatureStatus: "Unsigned",
    colourway: "Blue",
  }

  const master = {
    artistName: "Stik",
    title: "Holding Hands",
    medium: "Lithograph in colours",
    editionSize: 250,
    editionType: "Standard",
    dimensionsText: "76 x 56 cm",
    signatureStatus: "Unsigned",
    colourway: "Blue",
  }

  const result = scoreArtworkMasterMatch(candidate, master)
  assert.ok(result.score >= 90)
})
