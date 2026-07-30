import { DEFAULT_CONFIG } from "./constants.js"
import {
  buildComparableSummary,
  calculateLandedCost,
  calculateMarketInsights,
  calculateResaleProbabilities,
  determineResearchChecklist,
  estimateConfidence,
  estimateRetailPrice,
  estimateTradePrice,
  findMaximumPurchasePrice,
  getPriceValue,
  projectDeal,
  scoreOpportunity,
} from "./calculations.js"
import { clamp, isPresent, makeId, nowIso, roundCurrency, roundNumber, safeNumber } from "./utils.js"

function normalize(value) {
  return String(value || "").trim().toLowerCase()
}

function dateWeight(value) {
  if (!value) return 0.5
  const saleDate = new Date(value)
  if (Number.isNaN(saleDate.getTime())) return 0.5
  const now = Date.now()
  const monthsAgo = (now - saleDate.getTime()) / (1000 * 60 * 60 * 24 * 30.5)
  if (monthsAgo <= 12) return 1
  if (monthsAgo <= 24) return 0.85
  if (monthsAgo <= 36) return 0.7
  return 0.55
}

function regionWeight(value, config) {
  return value === "UK" ? safeNumber(config.weighting.uk) : safeNumber(config.weighting.overseas)
}

function scoreComparable(opportunity, artworkMaster, record, config = DEFAULT_CONFIG) {
  const reference = artworkMaster || {
    artistName: opportunity.artistName,
    title: opportunity.titleOrDescription,
    medium: opportunity.artworkDetails?.medium,
    editionSize: opportunity.artworkDetails?.editionSize,
    editionType: opportunity.artworkDetails?.editionType,
    dimensionsText: opportunity.artworkDetails?.dimensionsText,
    signatureStatus: opportunity.artworkDetails?.signatureStatus,
    colourway: opportunity.artworkDetails?.colourway,
  }

  let similarity = 0
  const reasons = []

  if (normalize(record.artistName) === normalize(reference.artistName)) {
    similarity += 22
    reasons.push("Same artist")
  }

  if (normalize(record.artworkTitle) === normalize(reference.title)) {
    similarity += 24
    reasons.push("Same title/image")
  } else if (
    normalize(record.artworkTitle).includes(normalize(reference.title)) ||
    normalize(reference.title).includes(normalize(record.artworkTitle))
  ) {
    similarity += 16
    reasons.push("Similar title")
  }

  if (normalize(record.medium) === normalize(reference.medium)) {
    similarity += 12
    reasons.push("Same medium")
  }

  if (safeNumber(record.editionSize) && safeNumber(reference.editionSize)) {
    if (safeNumber(record.editionSize) === safeNumber(reference.editionSize)) {
      similarity += 10
      reasons.push("Same edition size")
    } else if (
      Math.abs(safeNumber(record.editionSize) - safeNumber(reference.editionSize)) <= 25
    ) {
      similarity += 6
      reasons.push("Similar edition size")
    }
  }

  if (normalize(record.editionType) === normalize(reference.editionType)) {
    similarity += 8
    reasons.push("Same edition type")
  }

  if (normalize(record.signatureStatus) === normalize(reference.signatureStatus)) {
    similarity += 8
    reasons.push("Same signature status")
  }

  if (normalize(record.dimensionsText) === normalize(reference.dimensionsText)) {
    similarity += 8
    reasons.push("Same dimensions")
  }

  if (normalize(record.colourway) && normalize(record.colourway) === normalize(reference.colourway)) {
    similarity += 4
    reasons.push("Same colourway")
  }

  if (normalize(record.conditionNotes) && normalize(opportunity.artworkDetails?.condition)) {
    if (normalize(record.conditionNotes) === normalize(opportunity.artworkDetails?.condition)) {
      similarity += 4
      reasons.push("Condition aligned")
    }
  }

  const baseWeight = (similarity / 100) * dateWeight(record.saleOrListingDate || record.dateFirstSeen) * regionWeight(record.marketRegion, config)
  let group = "Weak comparables"

  if (similarity >= 90) {
    group = "Exact matches"
  } else if (similarity >= 75) {
    group = "Very strong comparables"
  } else if (similarity >= 55) {
    group = "Reasonable comparables"
  }

  return {
    marketRecordId: record.id,
    similarityScore: roundNumber(clamp(similarity, 0, 100), 0),
    weightScore: roundNumber(baseWeight, 3),
    comparableGroup: group,
    rationale: reasons.join(", ") || "Limited overlap",
  }
}

function getManualDecision(opportunity, marketRecordId) {
  return (
    opportunity.manualComparableSelections?.find(
      (item) => item.marketRecordId === marketRecordId
    ) || null
  )
}

function applyComparableDecision(score, decision) {
  if (!decision) {
    return {
      ...score,
      inclusionState: score.comparableGroup === "Weak comparables" ? "excluded" : "included",
      note: "",
    }
  }

  const multiplier = decision.relevanceAdjustment
    ? clamp(1 + safeNumber(decision.relevanceAdjustment) / 100, 0.2, 2)
    : 1

  return {
    ...score,
    weightScore: roundNumber(score.weightScore * multiplier, 3),
    inclusionState: decision.state === "excluded" ? "excluded" : "included",
    comparableGroup:
      decision.state === "excluded" ? "Excluded comparables" : score.comparableGroup,
    note: decision.note || "",
  }
}

function buildComparableSet({
  opportunity,
  artworkMaster,
  marketRecords,
  config = DEFAULT_CONFIG,
}) {
  const candidateRecords = marketRecords.filter((record) => {
    if (artworkMaster?.id && record.artworkMasterId === artworkMaster.id) return true
    return normalize(record.artistName) === normalize(opportunity.artistName)
  })

  return candidateRecords
    .map((record) => {
      const scored = scoreComparable(opportunity, artworkMaster, record, config)
      const manualDecision = getManualDecision(opportunity, record.id)
      return {
        ...record,
        ...applyComparableDecision(scored, manualDecision),
      }
    })
    .sort((left, right) => right.weightScore - left.weightScore)
}

function groupComparables(comparables) {
  return {
    includedAuctionComparables: comparables.filter(
      (item) => item.recordType === "auction_result" && item.inclusionState === "included"
    ),
    includedGalleryComparables: comparables.filter(
      (item) => item.recordType === "gallery_listing" && item.inclusionState === "included"
    ),
    excludedComparables: comparables.filter((item) => item.inclusionState === "excluded"),
  }
}

function buildExplanation({
  opportunity,
  label,
  askingPriceGbp,
  maximumBuyPriceGbp,
  landedCostGbp,
  retailValueGbp,
  tradeValueGbp,
  netProfitGbp,
  grossMarginPct,
  marketInsights,
}) {
  const auctionRangeLow = marketInsights.lowestAuctionPrice
  const auctionRangeHigh = marketInsights.highestAuctionPrice
  const marketSentence = `Recent UK-led comparables suggest an auction range of GBP ${auctionRangeLow.toLocaleString("en-GB")} to GBP ${auctionRangeHigh.toLocaleString("en-GB")}.`
  const costSentence = `At the current price of GBP ${askingPriceGbp.toLocaleString("en-GB")}, the estimated landed cost is GBP ${landedCostGbp.toLocaleString("en-GB")}.`
  const retailSentence = `A realistic retail listing price is around GBP ${retailValueGbp.toLocaleString("en-GB")}, with trade value nearer GBP ${tradeValueGbp.toLocaleString("en-GB")}.`
  const actionSentence =
    label === "Negotiate"
      ? `The work is worth pursuing, but only below GBP ${maximumBuyPriceGbp.toLocaleString("en-GB")}.`
      : label === "Buy Now"
        ? `The current price sits inside the buy range and supports an attractive margin.`
        : label === "Fair Value"
          ? `The price is broadly fair, but there is limited buying edge at present.`
          : label === "Pass"
            ? `The current price is too high relative to the likely return after costs.`
            : `More evidence is needed before relying on the valuation.`
  const profitSentence = `Expected net profit is about GBP ${netProfitGbp.toLocaleString("en-GB")}, or ${grossMarginPct.toFixed(1)}% gross margin after costs and VAT assumptions.`

  return [marketSentence, costSentence, retailSentence, profitSentence, actionSentence].join(" ")
}

function determineLabel({
  confidenceScore,
  askingPriceGbp,
  maximumBuyPriceGbp,
  grossMarginPct,
  marketInsights,
  config,
  checklist,
}) {
  const strongMargin = safeNumber(config.marginTargets.strongBuy)
  const acceptableMargin = safeNumber(config.marginTargets.acceptable)
  const priceRatio = maximumBuyPriceGbp
    ? askingPriceGbp / maximumBuyPriceGbp
    : 999

  if (confidenceScore < 60 || checklist.some((item) => item.importance === "Essential")) {
    return "Needs More Research"
  }

  if (askingPriceGbp <= maximumBuyPriceGbp && grossMarginPct >= strongMargin) {
    return "Buy Now"
  }

  if (
    askingPriceGbp <= maximumBuyPriceGbp &&
    grossMarginPct >= acceptableMargin &&
    marketInsights.sellThroughRate >= 60
  ) {
    return "Fair Value"
  }

  if (priceRatio > 1 && grossMarginPct >= acceptableMargin * 0.8) {
    return "Negotiate"
  }

  return "Pass"
}

export function buildRecommendationSnapshot({
  state,
  opportunity,
  artworkMaster,
  triggeredBy = "manual_analysis",
  config = DEFAULT_CONFIG,
}) {
  const comparables = buildComparableSet({
    opportunity,
    artworkMaster,
    marketRecords: state.marketRecords,
    config,
  })
  const { includedAuctionComparables, includedGalleryComparables, excludedComparables } =
    groupComparables(comparables)
  const relatedPhysicalWorks = state.physicalWorks.filter(
    (work) => work.artworkMasterId && work.artworkMasterId === artworkMaster?.id
  )
  const priorSales = relatedPhysicalWorks.filter(
    (work) => work.sale?.status === "Sold" && safeNumber(work.sale?.finalSalePriceGbp) > 0
  )
  const marketInsights = calculateMarketInsights(
    [...includedAuctionComparables, ...includedGalleryComparables],
    new Date()
  )
  const confidence = estimateConfidence({
    opportunity,
    artworkMaster,
    usedAuctionComparables: includedAuctionComparables,
    usedGalleryComparables: includedGalleryComparables,
    priorSales,
  })
  const checklist = determineResearchChecklist({
    opportunity,
    artworkMaster,
    usedAuctionComparables: includedAuctionComparables,
    usedGalleryComparables: includedGalleryComparables,
    confidenceScore: confidence.score,
  })

  const weightedAuctionEstimate = roundCurrency(
    weightedMedianOrAverage(includedAuctionComparables)
  )
  const retailValueGbp = estimateRetailPrice({
    includedGalleryComparables,
    priorSales,
    includedAuctionComparables,
    marketInsights,
  })
  const tradeValueGbp = estimateTradePrice(weightedAuctionEstimate, retailValueGbp)
  const expectedSellingPrice = roundCurrency(
    weightedAverageSalePrice(retailValueGbp, tradeValueGbp, marketInsights)
  )

  const askingPriceGbp = calculateLandedCost(
    {
      ...opportunity.costInputs,
      purchasePrice: opportunity.askingPrice,
      currency: opportunity.currency,
    },
    config
  ).purchasePrice

  const maximumBuyPriceGbp = findMaximumPurchasePrice({
    costInputs: {
      ...opportunity.costInputs,
      purchaseMode: opportunity.costInputs?.purchaseMode || "private",
      currency: opportunity.currency,
      auctionHouse: opportunity.costInputs?.auctionHouse || opportunity.auctionHouse,
      vatTreatment: opportunity.costInputs?.vatTreatment || "not_vat_registered",
    },
    expectedSellingPrice,
    targetMarginPct: config.marginTargets.acceptable,
    sellingCosts:
      safeNumber(opportunity.costInputs?.sellingCosts) || safeNumber(config.costDefaults.sellingCosts),
    config,
  })

  const projection = projectDeal({
    purchasePrice: safeNumber(opportunity.askingPrice),
    costInputs: {
      ...opportunity.costInputs,
      purchaseMode: opportunity.costInputs?.purchaseMode || "private",
      currency: opportunity.currency,
      auctionHouse: opportunity.costInputs?.auctionHouse || opportunity.auctionHouse,
      vatTreatment: opportunity.costInputs?.vatTreatment || "not_vat_registered",
      shippingCost: opportunity.costInputs?.shippingCost,
      collectionCost: opportunity.costInputs?.collectionCost,
      insuranceCost: opportunity.costInputs?.insuranceCost,
      framingCost: opportunity.costInputs?.framingCost,
      restorationCost: opportunity.costInputs?.restorationCost,
      paymentFees: opportunity.costInputs?.paymentFees,
      otherCosts: opportunity.costInputs?.otherCosts,
      otherAuctionCharges: opportunity.costInputs?.otherAuctionCharges,
      buyersPremium: opportunity.costInputs?.buyersPremium,
      vatOnPremium: opportunity.costInputs?.vatOnPremium,
      vatOnHammer: opportunity.costInputs?.vatOnHammer,
      standardVatRate: opportunity.costInputs?.standardVatRate || config.vatRules.standardRate,
      qualifyingMarginPurchasePrice: opportunity.costInputs?.qualifyingMarginPurchasePrice,
      recoverableInputVat: opportunity.costInputs?.recoverableInputVat,
    },
    expectedSellingPrice,
    sellingCosts:
      safeNumber(opportunity.costInputs?.sellingCosts) || safeNumber(config.costDefaults.sellingCosts),
    config,
  })

  const resaleProbabilities = calculateResaleProbabilities({
    sellThroughRate: marketInsights.sellThroughRate,
    currentSupply: marketInsights.currentSupply,
    trend12: marketInsights.trend12,
    grossMarginPct: projection.grossMarginPct,
  })

  const label = determineLabel({
    confidenceScore: confidence.score,
    askingPriceGbp: safeNumber(opportunity.askingPrice),
    maximumBuyPriceGbp,
    grossMarginPct: projection.grossMarginPct,
    marketInsights,
    config,
    checklist,
  })

  const opportunityScore = scoreOpportunity({
    grossMarginPct: projection.grossMarginPct,
    confidenceScore: confidence.score,
    trend12: marketInsights.trend12,
    sellThroughRate: marketInsights.sellThroughRate,
    currentSupply: marketInsights.currentSupply,
    askingPriceGbp: safeNumber(opportunity.askingPrice),
    maximumBuyPriceGbp,
  })

  const comparableSummary = buildComparableSummary(comparables)
  const explanation = buildExplanation({
    opportunity,
    label,
    askingPriceGbp: safeNumber(opportunity.askingPrice),
    maximumBuyPriceGbp,
    landedCostGbp: projection.landed.totalGbp,
    retailValueGbp,
    tradeValueGbp,
    netProfitGbp: projection.netProfit,
    grossMarginPct: projection.grossMarginPct,
    marketInsights,
  })

  return {
    id: makeId("snapshot"),
    opportunityId: opportunity.id,
    createdAt: nowIso(),
    triggeredBy,
    recommendationLabel: label,
    recommendationDisplay:
      label === "Negotiate"
        ? `Negotiate below GBP ${maximumBuyPriceGbp.toLocaleString("en-GB")}`
        : label,
    opportunityScore,
    confidenceScore: confidence.score,
    confidenceReasons: confidence.reasons,
    askingPriceGbp: safeNumber(opportunity.askingPrice),
    maximumBuyPriceGbp,
    estimatedAuctionValueGbp: weightedAuctionEstimate,
    estimatedTradeValueGbp: tradeValueGbp,
    estimatedRetailValueGbp: retailValueGbp,
    expectedSellingPriceGbp: expectedSellingPrice,
    landedCostGbp: projection.landed.totalGbp,
    vatDueGbp: projection.vatDue,
    netRevenueAfterVatGbp: projection.netRevenueAfterVat,
    expectedNetProfitGbp: projection.netProfit,
    expectedGrossMarginPct: projection.grossMarginPct,
    expectedRoiPct: projection.roiPct,
    resaleProbability3m: resaleProbabilities.threeMonth,
    resaleProbability6m: resaleProbabilities.sixMonth,
    resaleProbability12m: resaleProbabilities.twelveMonth,
    marketTrend12: marketInsights.trend12,
    marketTrend36: marketInsights.trend36,
    marketTemperature: marketInsights.marketTemperature,
    sellThroughRate: marketInsights.sellThroughRate,
    currentSupply: marketInsights.currentSupply,
    explanation,
    checklist,
    comparableSummary,
    assumptions: {
      vatTreatment: opportunity.costInputs?.vatTreatment || "not_vat_registered",
      targetMarginPct: config.marginTargets.acceptable,
      exchangeRate: opportunity.costInputs?.exchangeRate || 1,
      selectedComparableCount: comparableSummary.usedCount,
    },
    comparables: comparables.map((record) => ({
      marketRecordId: record.id,
      inclusionState: record.inclusionState,
      comparableGroup: record.comparableGroup,
      similarityScore: record.similarityScore,
      weightScore: record.weightScore,
      rationale: record.note ? `${record.rationale}. ${record.note}` : record.rationale,
    })),
  }
}

function weightedMedianOrAverage(records) {
  if (!records.length) return 0
  const values = records
    .map((record) => ({
      value: getPriceValue(record),
      weight: record.weightScore,
    }))
    .filter((record) => record.value > 0 && record.weight > 0)

  if (!values.length) return 0

  if (values.length < 3) {
    return roundCurrency(
      values.reduce((sum, record) => sum + record.value, 0) / values.length
    )
  }

  const totalWeight = values.reduce((sum, record) => sum + record.weight, 0)
  let cumulative = 0
  const sorted = values.slice().sort((left, right) => left.value - right.value)
  for (const entry of sorted) {
    cumulative += entry.weight
    if (cumulative >= totalWeight / 2) {
      return roundCurrency(entry.value)
    }
  }
  return roundCurrency(sorted.at(-1)?.value || 0)
}

function weightedAverageSalePrice(retailValue, tradeValue, marketInsights) {
  if (!retailValue && !tradeValue) return 0
  const supplyPenalty = marketInsights.currentSupply >= 6 ? 0.9 : 1
  const trendSupport = marketInsights.trend12 > 0 ? 1.03 : 0.98
  return roundCurrency(
    ((retailValue * 0.65 + tradeValue * 0.35) || retailValue || tradeValue) *
      supplyPenalty *
      trendSupport
  )
}
