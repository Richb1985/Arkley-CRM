import test from "node:test"
import assert from "node:assert/strict"
import { createSeedState } from "../domain/sampleData.js"
import { buildRecommendationSnapshot } from "../domain/recommendation.js"

function buildSnapshotWithAdjustedBanksy(price, authentication = "COA received") {
  const state = createSeedState()
  const baseOpportunity = state.opportunities[0]
  const artworkMaster = state.artworkMasters.find(
    (item) => item.id === baseOpportunity.artworkMasterId
  )
  const opportunity = {
    ...baseOpportunity,
    askingPrice: price,
    artworkDetails: {
      ...baseOpportunity.artworkDetails,
      authentication,
    },
    flags: [],
  }

  const workingState = {
    ...state,
    opportunities: [opportunity, ...state.opportunities.slice(1)],
  }

  return buildRecommendationSnapshot({
    state: workingState,
    opportunity,
    artworkMaster,
    triggeredBy: "test",
    config: state.config,
  })
}

test("seeded incomplete opportunity returns Needs More Research", () => {
  const state = createSeedState()
  const snapshot = state.recommendationSnapshots[0]

  assert.equal(snapshot.recommendationLabel, "Needs More Research")
  assert.ok(
    snapshot.checklist.some((item) => item.title === "Verify authentication")
  )
})

test("strong margin with confirmed details returns Buy Now", () => {
  const snapshot = buildSnapshotWithAdjustedBanksy(52000)

  assert.equal(snapshot.recommendationLabel, "Buy Now")
  assert.ok(snapshot.expectedGrossMarginPct >= 30)
  assert.ok(snapshot.maximumBuyPriceGbp > snapshot.askingPriceGbp)
})

test("price above maximum but still workable returns Negotiate", () => {
  const snapshot = buildSnapshotWithAdjustedBanksy(63000)

  assert.equal(snapshot.recommendationLabel, "Negotiate")
  assert.match(snapshot.recommendationDisplay, /Negotiate below GBP/i)
})

test("weak economics produce Pass", () => {
  const state = createSeedState()
  const snapshot = state.recommendationSnapshots[1]

  assert.equal(snapshot.recommendationLabel, "Pass")
  assert.ok(snapshot.expectedGrossMarginPct < 20)
})
