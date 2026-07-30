import { DEFAULT_CONFIG } from "./constants.js"
import {
  average,
  clamp,
  daysBetween,
  isPresent,
  median,
  roundCurrency,
  roundNumber,
  safeNumber,
  weightedAverage,
  weightedMedian,
} from "./utils.js"

export function getExchangeRate(currency, exchangeRate, config = DEFAULT_CONFIG) {
  if (!currency || currency === "GBP") return 1
  if (safeNumber(exchangeRate)) return safeNumber(exchangeRate)
  return safeNumber(config.exchangeRates[currency], 1)
}

export function convertToGbp(amount, currency = "GBP", exchangeRate = 1, config = DEFAULT_CONFIG) {
  const numeric = safeNumber(amount)
  if (!numeric) return 0
  const rate = getExchangeRate(currency, exchangeRate, config)
  return roundCurrency(numeric * rate)
}

export function calculateTieredFee(amount, tiers = []) {
  let remaining = safeNumber(amount)
  let previousUpperBound = 0
  let total = 0

  for (const tier of tiers) {
    if (remaining <= 0) break

    const upperBound = Number.isFinite(tier.upTo) ? tier.upTo : Infinity
    const bandSize = Math.min(remaining, upperBound - previousUpperBound)
    if (bandSize > 0) {
      total += bandSize * (safeNumber(tier.rate) / 100)
      remaining -= bandSize
    }

    previousUpperBound = upperBound
  }

  if (remaining > 0 && tiers.length) {
    total += remaining * (safeNumber(tiers.at(-1).rate) / 100)
  }

  return roundCurrency(total)
}

export function calculateBuyersPremium(purchasePrice, auctionHouse, config = DEFAULT_CONFIG) {
  const tiers =
    config.auctionHousePremiums[auctionHouse] || config.auctionHousePremiums.Default
  return calculateTieredFee(purchasePrice, tiers)
}

export function calculateLandedCost(inputs, config = DEFAULT_CONFIG) {
  const purchasePrice = safeNumber(inputs.purchasePrice || inputs.hammerPrice)
  const currency = inputs.currency || "GBP"
  const exchangeRate = getExchangeRate(currency, inputs.exchangeRate, config)
  const buyersPremium =
    inputs.buyersPremium !== undefined && inputs.buyersPremium !== null
      ? safeNumber(inputs.buyersPremium)
      : inputs.purchaseMode === "auction"
        ? calculateBuyersPremium(purchasePrice, inputs.auctionHouse, config)
        : 0

  const vatOnPremium = safeNumber(inputs.vatOnPremium)
  const vatOnHammer = safeNumber(inputs.vatOnHammer)
  const otherAuctionCharges = safeNumber(inputs.otherAuctionCharges)
  const shippingCost = safeNumber(inputs.shippingCost, config.costDefaults.shipping)
  const collectionCost = safeNumber(inputs.collectionCost, config.costDefaults.collection)
  const insuranceCost = safeNumber(inputs.insuranceCost, config.costDefaults.insurance)
  const framingCost = safeNumber(inputs.framingCost, config.costDefaults.framing)
  const restorationCost = safeNumber(inputs.restorationCost, config.costDefaults.restoration)
  const paymentFees = safeNumber(inputs.paymentFees, config.costDefaults.paymentFees)
  const otherCosts = safeNumber(inputs.otherCosts, config.costDefaults.otherCosts)

  const totalOriginal = roundCurrency(
    purchasePrice +
      buyersPremium +
      vatOnPremium +
      vatOnHammer +
      otherAuctionCharges +
      shippingCost +
      collectionCost +
      insuranceCost +
      framingCost +
      restorationCost +
      paymentFees +
      otherCosts
  )

  return {
    purchasePrice,
    buyersPremium,
    vatOnPremium,
    vatOnHammer,
    otherAuctionCharges,
    shippingCost,
    collectionCost,
    insuranceCost,
    framingCost,
    restorationCost,
    paymentFees,
    otherCosts,
    totalOriginal,
    totalGbp: convertToGbp(totalOriginal, currency, exchangeRate, config),
    exchangeRate,
    currency,
  }
}

export function calculateMarginSchemeVat(salePriceInclusive, qualifyingPurchasePrice, vatRate = 20) {
  const margin = Math.max(0, safeNumber(salePriceInclusive) - safeNumber(qualifyingPurchasePrice))
  const fraction = safeNumber(vatRate) / (100 + safeNumber(vatRate))
  return roundCurrency(margin * fraction)
}

export function calculateVatOutcome({
  salePriceInclusive,
  landedCostGbp,
  vatTreatment,
  vatRate = 20,
  qualifyingMarginPurchasePrice,
  recoverableInputVat = 0,
  sellingCosts = 0,
}) {
  const salePrice = safeNumber(salePriceInclusive)
  const landedCost = safeNumber(landedCostGbp)
  const sellingCostValue = safeNumber(sellingCosts)
  const recoverableVat = safeNumber(recoverableInputVat)

  if (vatTreatment === "margin_scheme") {
    const vatDue = calculateMarginSchemeVat(
      salePrice,
      safeNumber(qualifyingMarginPurchasePrice),
      vatRate
    )
    const netRevenueAfterVat = roundCurrency(salePrice - vatDue)
    const netProfit = roundCurrency(netRevenueAfterVat - landedCost - sellingCostValue)
    return {
      vatDue,
      outputVat: vatDue,
      netRevenueAfterVat,
      netProfit,
      grossMarginPct: salePrice ? roundNumber((netProfit / salePrice) * 100, 1) : 0,
      roiPct: landedCost ? roundNumber((netProfit / landedCost) * 100, 1) : 0,
    }
  }

  if (vatTreatment === "standard_vat") {
    const vatFraction = safeNumber(vatRate) / (100 + safeNumber(vatRate))
    const outputVat = roundCurrency(salePrice * vatFraction)
    const netRevenueAfterVat = roundCurrency(salePrice - outputVat)
    const adjustedCostBase = roundCurrency(Math.max(0, landedCost - recoverableVat))
    const netProfit = roundCurrency(netRevenueAfterVat - adjustedCostBase - sellingCostValue)
    return {
      vatDue: outputVat,
      outputVat,
      netRevenueAfterVat,
      netProfit,
      grossMarginPct: salePrice ? roundNumber((netProfit / salePrice) * 100, 1) : 0,
      roiPct: adjustedCostBase ? roundNumber((netProfit / adjustedCostBase) * 100, 1) : 0,
    }
  }

  const netRevenueAfterVat = roundCurrency(salePrice)
  const netProfit = roundCurrency(netRevenueAfterVat - landedCost - sellingCostValue)

  return {
    vatDue: 0,
    outputVat: 0,
    netRevenueAfterVat,
    netProfit,
    grossMarginPct: salePrice ? roundNumber((netProfit / salePrice) * 100, 1) : 0,
    roiPct: landedCost ? roundNumber((netProfit / landedCost) * 100, 1) : 0,
  }
}

export function projectDeal({
  purchasePrice,
  costInputs,
  expectedSellingPrice,
  sellingCosts = 0,
  config = DEFAULT_CONFIG,
}) {
  const landed = calculateLandedCost(
    {
      ...costInputs,
      purchasePrice,
    },
    config
  )

  const vatResult = calculateVatOutcome({
    salePriceInclusive: expectedSellingPrice,
    landedCostGbp: landed.totalGbp,
    vatTreatment: costInputs.vatTreatment,
    vatRate: costInputs.standardVatRate || config.vatRules.standardRate,
    qualifyingMarginPurchasePrice:
      costInputs.qualifyingMarginPurchasePrice || convertToGbp(
        purchasePrice,
        costInputs.currency || "GBP",
        landed.exchangeRate,
        config
      ),
    recoverableInputVat: costInputs.recoverableInputVat,
    sellingCosts,
  })

  return {
    landed,
    ...vatResult,
    expectedSellingPrice: roundCurrency(expectedSellingPrice),
  }
}

export function findMaximumPurchasePrice({
  costInputs,
  expectedSellingPrice,
  targetMarginPct,
  sellingCosts = 0,
  config = DEFAULT_CONFIG,
}) {
  const targetMargin = safeNumber(targetMarginPct) / 100
  let low = 0
  let high = safeNumber(expectedSellingPrice)
  let best = 0

  for (let index = 0; index < 24; index += 1) {
    const midpoint = (low + high) / 2
    const projection = projectDeal({
      purchasePrice: midpoint,
      costInputs,
      expectedSellingPrice,
      sellingCosts,
      config,
    })

    const margin = safeNumber(projection.grossMarginPct) / 100
    if (margin >= targetMargin) {
      best = midpoint
      low = midpoint
    } else {
      high = midpoint
    }
  }

  return roundCurrency(best)
}

export function classifyTrend(percentChange) {
  const value = safeNumber(percentChange)
  if (value >= 12) return "Hot"
  if (value >= 4) return "Rising"
  if (value > -4) return "Stable"
  if (value > -12) return "Cooling"
  return "Weak"
}

export function calculateTrend(valuesRecent, valuesPrior) {
  if (!valuesRecent.length || !valuesPrior.length) return 0
  const recentMedian = median(valuesRecent)
  const priorMedian = median(valuesPrior)
  if (!priorMedian) return 0
  return roundNumber(((recentMedian - priorMedian) / priorMedian) * 100, 1)
}

export function calculateSellThrough(records) {
  const auctionRecords = records.filter((record) => record.recordType === "auction_result")
  const soldCount = auctionRecords.filter((record) => normalizedSaleStatus(record.status) === "sold").length
  const attemptedCount = auctionRecords.filter((record) =>
    ["sold", "unsold", "withdrawn"].includes(normalizedSaleStatus(record.status))
  ).length
  if (!attemptedCount) return 0
  return roundNumber((soldCount / attemptedCount) * 100, 1)
}

function normalizedSaleStatus(status) {
  return String(status || "").trim().toLowerCase()
}

export function getPriceValue(record) {
  const candidate =
    record.recordType === "gallery_listing"
      ? record.currentAskingPrice || record.gbpValue
      : record.totalPrice || record.hammerPrice || record.gbpValue
  return safeNumber(record.gbpValue || candidate)
}

export function calculateMarketInsights(records, now = new Date()) {
  const soldAuctionRecords = records.filter(
    (record) =>
      record.recordType === "auction_result" &&
      normalizedSaleStatus(record.status) === "sold" &&
      getPriceValue(record) > 0
  )

  const galleryListings = records.filter((record) => record.recordType === "gallery_listing")
  const prices = soldAuctionRecords.map(getPriceValue).filter(Boolean)
  const twelveMonthsAgo = new Date(now)
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12)
  const twentyFourMonthsAgo = new Date(now)
  twentyFourMonthsAgo.setMonth(twentyFourMonthsAgo.getMonth() - 24)
  const thirtySixMonthsAgo = new Date(now)
  thirtySixMonthsAgo.setMonth(thirtySixMonthsAgo.getMonth() - 36)

  const recent12 = soldAuctionRecords
    .filter((record) => new Date(record.saleOrListingDate || record.createdAt) >= twelveMonthsAgo)
    .map(getPriceValue)
  const prior12 = soldAuctionRecords
    .filter((record) => {
      const date = new Date(record.saleOrListingDate || record.createdAt)
      return date >= twentyFourMonthsAgo && date < twelveMonthsAgo
    })
    .map(getPriceValue)
  const recent36 = soldAuctionRecords
    .filter((record) => new Date(record.saleOrListingDate || record.createdAt) >= thirtySixMonthsAgo)
    .map(getPriceValue)
  const prior36 = soldAuctionRecords
    .filter((record) => {
      const date = new Date(record.saleOrListingDate || record.createdAt)
      return date < thirtySixMonthsAgo
    })
    .map(getPriceValue)

  const trend12 = calculateTrend(recent12, prior12)
  const trend36 = calculateTrend(recent36, prior36.length ? prior36 : prior12)
  const sellThrough = calculateSellThrough(records)
  const currentSupply = galleryListings.filter(
    (record) => normalizedSaleStatus(record.status) === "available"
  ).length
  const averageTimeToSell = average(
    galleryListings
      .filter((record) => record.status === "Sold" && record.dateFirstSeen && record.dateLastChecked)
      .map((record) => daysBetween(record.dateFirstSeen, record.dateLastChecked))
  )

  return {
    averageAuctionPrice: roundCurrency(average(prices)),
    medianAuctionPrice: roundCurrency(median(prices)),
    highestAuctionPrice: roundCurrency(Math.max(0, ...prices)),
    lowestAuctionPrice: roundCurrency(prices.length ? Math.min(...prices) : 0),
    recentAuctionCount: soldAuctionRecords.length,
    galleryComparableCount: galleryListings.length,
    sellThroughRate: sellThrough,
    trend12,
    trend36,
    marketTemperature: classifyTrend((trend12 + trend36) / 2),
    currentSupply,
    averageTimeToSell: roundNumber(averageTimeToSell || 0, 0),
    latestAuctionResult: soldAuctionRecords
      .slice()
      .sort((left, right) => new Date(right.saleOrListingDate) - new Date(left.saleOrListingDate))[0],
  }
}

export function estimateRetailPrice({
  includedGalleryComparables,
  priorSales,
  includedAuctionComparables,
  marketInsights,
}) {
  const galleryValues = includedGalleryComparables.map(getPriceValue).filter(Boolean)
  const priorSaleValues = priorSales
    .map((record) => safeNumber(record.sale?.finalSalePriceGbp))
    .filter(Boolean)
  const auctionValues = includedAuctionComparables.map(getPriceValue).filter(Boolean)
  const trendMultiplier = 1 + safeNumber(marketInsights?.trend12) / 200
  const auctionRetailFallback = roundCurrency(median(auctionValues) * 1.18 * trendMultiplier)

  if (galleryValues.length && priorSaleValues.length) {
    return roundCurrency(
      weightedAverage([
        { value: median(galleryValues), weight: 0.5 },
        { value: median(priorSaleValues), weight: 0.3 },
        { value: auctionRetailFallback, weight: 0.2 },
      ])
    )
  }

  if (galleryValues.length) {
    return roundCurrency(
      weightedAverage([
        { value: median(galleryValues), weight: 0.7 },
        { value: auctionRetailFallback, weight: 0.3 },
      ])
    )
  }

  if (priorSaleValues.length) {
    return roundCurrency(
      weightedAverage([
        { value: median(priorSaleValues), weight: 0.65 },
        { value: auctionRetailFallback, weight: 0.35 },
      ])
    )
  }

  return auctionRetailFallback
}

export function estimateTradePrice(auctionEstimate, retailEstimate) {
  if (!auctionEstimate && !retailEstimate) return 0
  if (!auctionEstimate) return roundCurrency(retailEstimate * 0.72)
  if (!retailEstimate) return roundCurrency(auctionEstimate * 1.08)
  return roundCurrency(weightedAverage([
    { value: auctionEstimate, weight: 0.6 },
    { value: retailEstimate * 0.78, weight: 0.4 },
  ]))
}

export function calculateResaleProbabilities({
  sellThroughRate,
  currentSupply,
  trend12,
  grossMarginPct,
}) {
  const sellThrough = safeNumber(sellThroughRate)
  const trend = safeNumber(trend12)
  const supplyPenalty = currentSupply * 3
  const marginSupport = safeNumber(grossMarginPct) * 0.6

  const sixMonthBase = clamp(15 + sellThrough * 0.45 + trend * 0.6 + marginSupport - supplyPenalty, 5, 95)
  const threeMonth = clamp(sixMonthBase - 15, 3, 90)
  const sixMonth = clamp(sixMonthBase, 8, 95)
  const twelveMonth = clamp(sixMonthBase + 18, 20, 98)

  return {
    threeMonth: roundNumber(threeMonth, 0),
    sixMonth: roundNumber(sixMonth, 0),
    twelveMonth: roundNumber(twelveMonth, 0),
  }
}

export function scoreOpportunity({
  grossMarginPct,
  confidenceScore,
  trend12,
  sellThroughRate,
  currentSupply,
  askingPriceGbp,
  maximumBuyPriceGbp,
}) {
  const marginScore = clamp((safeNumber(grossMarginPct) / 40) * 35, 0, 35)
  const confidenceComponent = clamp((safeNumber(confidenceScore) / 100) * 20, 0, 20)
  const trendComponent = clamp((safeNumber(trend12) + 20) * 0.6, 0, 20)
  const liquidityComponent = clamp((safeNumber(sellThroughRate) / 100) * 15, 0, 15)
  const priceEdgeRaw =
    maximumBuyPriceGbp > 0
      ? ((safeNumber(maximumBuyPriceGbp) - safeNumber(askingPriceGbp)) / safeNumber(maximumBuyPriceGbp)) * 100
      : 0
  const priceEdgeComponent = clamp(priceEdgeRaw * 0.8, -10, 15)
  const supplyComponent = clamp(10 - safeNumber(currentSupply) * 1.5, 0, 10)

  return roundNumber(
    marginScore +
      confidenceComponent +
      trendComponent +
      liquidityComponent +
      priceEdgeComponent +
      supplyComponent,
    0
  )
}

export function buildComparableSummary(comparables) {
  const used = comparables.filter((item) => item.inclusionState === "included")
  const excluded = comparables.filter((item) => item.inclusionState === "excluded")
  return {
    usedCount: used.length,
    excludedCount: excluded.length,
    averageWeight: roundNumber(average(used.map((item) => item.weightScore)), 2),
  }
}

export function estimateConfidence({
  opportunity,
  artworkMaster,
  usedAuctionComparables,
  usedGalleryComparables,
  priorSales,
}) {
  let score = 0
  const reasons = []

  const requiredFields = [
    opportunity.artistName || artworkMaster?.artistName,
    opportunity.titleOrDescription || artworkMaster?.title,
    opportunity.askingPrice,
    opportunity.artworkDetails?.medium || artworkMaster?.medium,
    opportunity.artworkDetails?.dimensionsText || artworkMaster?.dimensionsText,
    opportunity.artworkDetails?.signatureStatus || artworkMaster?.signatureStatus,
  ]

  const completeness = requiredFields.filter(isPresent).length / requiredFields.length
  score += completeness * 35
  reasons.push({
    label: "Key artwork and pricing fields",
    impact: roundNumber(completeness * 35, 0),
    status: completeness >= 0.8 ? "good" : "weak",
  })

  const auctionWeight = clamp(
    usedAuctionComparables.reduce((sum, item) => sum + safeNumber(item.weightScore), 0) * 18,
    0,
    35
  )
  score += auctionWeight
  reasons.push({
    label: "Auction evidence quality",
    impact: roundNumber(auctionWeight, 0),
    status: auctionWeight >= 18 ? "good" : "weak",
  })

  const galleryContribution = usedGalleryComparables.length ? 8 : 0
  const priorSalesContribution = priorSales.length ? 7 : 0
  score += galleryContribution + priorSalesContribution
  reasons.push({
    label: "Retail and own-sales support",
    impact: galleryContribution + priorSalesContribution,
    status: galleryContribution + priorSalesContribution >= 8 ? "good" : "weak",
  })

  const conditionConfirmed = isPresent(opportunity.artworkDetails?.condition)
  const authConfirmed = isPresent(opportunity.artworkDetails?.authentication)
  const provenanceConfirmed = isPresent(opportunity.artworkDetails?.provenance)
  const conditionConfidence = (conditionConfirmed ? 5 : 0) + (authConfirmed ? 3 : 0) + (provenanceConfirmed ? 2 : 0)
  score += conditionConfidence
  reasons.push({
    label: "Condition, authentication, provenance",
    impact: conditionConfidence,
    status: conditionConfidence >= 7 ? "good" : "weak",
  })

  const ukComparables = [...usedAuctionComparables, ...usedGalleryComparables].filter(
    (item) => item.marketRegion === "UK"
  ).length
  if (ukComparables) {
    score += 5
  }
  reasons.push({
    label: "UK market relevance",
    impact: ukComparables ? 5 : 0,
    status: ukComparables ? "good" : "weak",
  })

  return {
    score: roundNumber(clamp(score, 0, 100), 0),
    reasons,
  }
}

export function determineResearchChecklist({
  opportunity,
  artworkMaster,
  usedAuctionComparables,
  usedGalleryComparables,
  confidenceScore,
}) {
  const checklist = []

  function addItem(title, reason, importance, confidenceGain) {
    checklist.push({
      title,
      reason,
      importance,
      confidenceGain,
    })
  }

  if (!artworkMaster?.id) {
    addItem(
      "Confirm artwork master match",
      "The recommendation should anchor to a confirmed artwork master before relying on comparable analysis.",
      "Essential",
      15
    )
  }

  if (usedAuctionComparables.length < 2) {
    addItem(
      "Add stronger auction comparables",
      "Two strong auction comparables are the minimum evidence level for a confident recommendation.",
      "Essential",
      12
    )
  }

  if (!usedGalleryComparables.length) {
    addItem(
      "Add gallery asking-price comparables",
      "Retail comparables improve the retail estimate and reveal current market supply.",
      "Optional",
      8
    )
  }

  if (!isPresent(opportunity.artworkDetails?.condition)) {
    addItem(
      "Obtain a condition report",
      "Condition materially affects comparable reliability and resale probability.",
      "Essential",
      10
    )
  }

  if (!isPresent(opportunity.artworkDetails?.editionNumber)) {
    addItem(
      "Confirm edition number",
      "Edition number helps validate whether the work is the same physical piece and improves pricing accuracy.",
      "Optional",
      6
    )
  }

  if (!isPresent(opportunity.artworkDetails?.authentication)) {
    addItem(
      "Verify authentication",
      "Authentication affects both resale confidence and risk.",
      "Essential",
      10
    )
  }

  if (!isPresent(opportunity.costInputs?.shippingCost) && !isPresent(opportunity.costInputs?.collectionCost)) {
    addItem(
      "Confirm shipping or collection cost",
      "Landed cost needs a realistic delivery assumption before the maximum buy price can be trusted.",
      "Optional",
      4
    )
  }

  if (confidenceScore >= 60 && !checklist.length) {
    addItem(
      "Review overseas market context",
      "The recommendation is usable, but broader context could improve conviction if you are considering an aggressive offer.",
      "Optional",
      3
    )
  }

  return checklist
}
