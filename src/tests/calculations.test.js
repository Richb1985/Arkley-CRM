import test from "node:test"
import assert from "node:assert/strict"
import {
  calculateLandedCost,
  calculateMarginSchemeVat,
  calculateVatOutcome,
} from "../domain/calculations.js"

test("calculateLandedCost includes auction premium and carrying costs", () => {
  const result = calculateLandedCost({
    purchaseMode: "auction",
    purchasePrice: 10000,
    auctionHouse: "Forum Auctions",
    currency: "GBP",
    shippingCost: 100,
    insuranceCost: 50,
    collectionCost: 0,
    framingCost: 0,
    restorationCost: 0,
    paymentFees: 0,
    otherCosts: 0,
  })

  assert.equal(result.buyersPremium, 3000)
  assert.equal(result.totalOriginal, 13150)
  assert.equal(result.totalGbp, 13150)
})

test("calculateMarginSchemeVat uses the VAT fraction on positive margin only", () => {
  assert.equal(calculateMarginSchemeVat(12000, 10000, 20), 333.33)
  assert.equal(calculateMarginSchemeVat(9000, 10000, 20), 0)
})

test("calculateVatOutcome separates standard VAT from recoverable input VAT", () => {
  const result = calculateVatOutcome({
    salePriceInclusive: 12000,
    landedCostGbp: 8000,
    vatTreatment: "standard_vat",
    vatRate: 20,
    recoverableInputVat: 500,
    sellingCosts: 250,
  })

  assert.equal(result.outputVat, 2000)
  assert.equal(result.netRevenueAfterVat, 10000)
  assert.equal(result.netProfit, 2250)
  assert.equal(result.grossMarginPct, 18.8)
})
