import { useEffect, useState } from "react"
import { DEFAULT_CONFIG } from "../domain/constants.js"
import { buildDuplicateSuggestion, scoreArtworkMasterMatch } from "../domain/duplicates.js"
import { buildRecommendationSnapshot } from "../domain/recommendation.js"
import { loadAppState, resetAppState, saveAppState } from "../lib/persistence.js"
import { makeId, nowIso, slugify, unique } from "../domain/utils.js"

function appendEvent(state, entityType, entityId, eventType, title, notes = "", extra = {}) {
  return {
    ...state,
    timelineEvents: [
      ...state.timelineEvents,
      {
        id: makeId("event"),
        entityType,
        entityId,
        eventType,
        title,
        notes,
        eventAt: nowIso(),
        createdAt: nowIso(),
        ...extra,
      },
    ],
  }
}

function updateOpportunityInState(state, opportunityId, updater) {
  return {
    ...state,
    opportunities: state.opportunities.map((opportunity) =>
      opportunity.id === opportunityId
        ? {
            ...updater(opportunity),
            updatedAt: nowIso(),
          }
        : opportunity
    ),
  }
}

function withRecommendation(state, opportunityId, triggeredBy) {
  const opportunity = state.opportunities.find((item) => item.id === opportunityId)
  if (!opportunity) return state
  const artworkMaster = state.artworkMasters.find(
    (item) => item.id === opportunity.artworkMasterId
  )
  const snapshot = buildRecommendationSnapshot({
    state,
    opportunity,
    artworkMaster,
    triggeredBy,
    config: state.config || DEFAULT_CONFIG,
  })
  const opportunities = state.opportunities.map((item) =>
    item.id === opportunityId
      ? {
          ...item,
          currentRecommendationId: snapshot.id,
          flags: unique([
            ...item.flags.filter((flag) => flag !== "Needs more research"),
            ...(snapshot.recommendationLabel === "Needs More Research"
              ? ["Needs more research"]
              : []),
          ]),
          updatedAt: nowIso(),
        }
      : item
  )
  return {
    ...state,
    opportunities,
    recommendationSnapshots: [...state.recommendationSnapshots, snapshot],
    timelineEvents: [
      ...state.timelineEvents,
      {
        id: makeId("event"),
        entityType: "opportunity",
        entityId: opportunityId,
        eventType: "recommendation_generated",
        title:
          triggeredBy === "recommendation_updated"
            ? "Recommendation updated"
            : "Recommendation generated",
        notes: snapshot.explanation,
        eventAt: snapshot.createdAt,
        createdAt: snapshot.createdAt,
        financialPayload: {
          recommendationLabel: snapshot.recommendationLabel,
          askingPriceGbp: snapshot.askingPriceGbp,
          maximumBuyPriceGbp: snapshot.maximumBuyPriceGbp,
          estimatedRetailValueGbp: snapshot.estimatedRetailValueGbp,
          expectedNetProfitGbp: snapshot.expectedNetProfitGbp,
        },
      },
    ],
  }
}

function ensureArtist(state, artistName) {
  const trimmed = String(artistName || "").trim()
  if (!trimmed) return { state, artist: null }
  const existing = state.artists.find(
    (artist) => artist.name.toLowerCase() === trimmed.toLowerCase()
  )
  if (existing) return { state, artist: existing }

  const artist = {
    id: makeId("artist"),
    name: trimmed,
    slug: slugify(trimmed),
    notes: "",
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }

  return {
    state: {
      ...state,
      artists: [...state.artists, artist],
    },
    artist,
  }
}

function maybeLinkArtworkMaster(state, record) {
  const candidates = state.artworkMasters
    .map((master) => ({
      master,
      score: scoreArtworkMasterMatch(record, master),
    }))
    .sort((left, right) => right.score.score - left.score.score)

  const best = candidates[0]
  if (best?.score.score >= 90) {
    return {
      ...record,
      artworkMasterId: best.master.id,
      comparableStrength: record.comparableStrength || "strong",
      matchConfidence: best.score.score,
      matchConfirmed: false,
    }
  }
  return record
}

function addDuplicateReviewIfNeeded(state, record) {
  const candidates = state.marketRecords.filter(
    (existing) => existing.recordType === record.recordType
  )
  const suggestions = candidates
    .map((existing) => ({
      existing,
      result: buildDuplicateSuggestion(record, existing),
    }))
    .filter((item) => item.result.score >= 75)
    .sort((left, right) => right.result.score - left.result.score)

  if (!suggestions.length) return { state, record }

  const topSuggestion = suggestions[0]
  const duplicateReview = {
    id: makeId("dup"),
    recordType: record.recordType,
    newRecordId: record.id,
    existingRecordId: topSuggestion.existing.id,
    reviewKind:
      topSuggestion.result.score >= 90 ? "exact_duplicate" : "possible_duplicate",
    confidenceScore: topSuggestion.result.score,
    matchingFields: topSuggestion.result.matchingFields,
    conflictingFields: topSuggestion.result.conflictingFields,
    recommendedAction:
      topSuggestion.result.score >= 90 ? "Confirm duplicate and merge" : "Review later",
    decision: "pending",
    decisionNotes: "",
    createdAt: nowIso(),
  }

  return {
    state: {
      ...state,
      duplicateReviews: [...state.duplicateReviews, duplicateReview],
    },
    record: {
      ...record,
      excludedFromAnalysis: topSuggestion.result.score >= 90,
    },
  }
}

function createPhysicalWorkFromOpportunity(opportunity, artworkMaster) {
  return {
    id: makeId("work"),
    artistId: opportunity.artistId || artworkMaster?.artistId || "",
    artistName: opportunity.artistName,
    artworkMasterId: opportunity.artworkMasterId || "",
    artworkTitle: artworkMaster?.title || opportunity.titleOrDescription,
    originatingOpportunityId: opportunity.id,
    status: "Purchase Agreed",
    titleOverride: artworkMaster?.title || opportunity.titleOrDescription,
    editionNumber: opportunity.artworkDetails?.editionNumber || "",
    signatureStatus: opportunity.artworkDetails?.signatureStatus || "",
    conditionNotes: opportunity.artworkDetails?.condition || "",
    provenanceNotes: opportunity.artworkDetails?.provenance || "",
    authenticationNotes: opportunity.artworkDetails?.authentication || "",
    locationNotes: "",
    flags: unique(
      [
        ...(opportunity.costInputs?.shippingCost || opportunity.costInputs?.collectionCost
          ? []
          : ["Collection or delivery outstanding"]),
        ...(opportunity.artworkDetails?.authentication ? [] : ["Authentication pending"]),
      ].filter(Boolean)
    ),
    purchase: {
      purchaseDate: nowIso().slice(0, 10),
      purchasePrice: opportunity.askingPrice || 0,
      currency: opportunity.currency || "GBP",
      buyerPremium: opportunity.costInputs?.buyersPremium || 0,
      purchaseVat: opportunity.costInputs?.vatOnPremium || 0,
      shippingCost: opportunity.costInputs?.shippingCost || 0,
      insuranceCost: opportunity.costInputs?.insuranceCost || 0,
      framingCost: opportunity.costInputs?.framingCost || 0,
      restorationCost: opportunity.costInputs?.restorationCost || 0,
      paymentFees: opportunity.costInputs?.paymentFees || 0,
      otherCosts: opportunity.costInputs?.otherCosts || 0,
      totalLandedCost: opportunity.currentRecommendation?.landedCostGbp || 0,
      vatTreatment: opportunity.costInputs?.vatTreatment || "not_vat_registered",
      qualifyingMarginPurchasePrice:
        opportunity.costInputs?.qualifyingMarginPurchasePrice || opportunity.askingPrice || 0,
    },
    sale: {
      status: "Not listed",
      listedAt: "",
      listingPriceGbp: opportunity.currentRecommendation?.estimatedRetailValueGbp || 0,
      finalSalePriceGbp: 0,
      sellingFees: 0,
      saleShippingCost: 0,
    },
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }
}

export function useArtAppState() {
  const [state, setState] = useState(() => loadAppState())

  useEffect(() => {
    saveAppState(state)
  }, [state])

  function applyState(updater) {
    setState((current) => updater(current))
  }

  function regenerateCurrentRecommendations(currentState) {
    let nextState = { ...currentState, recommendationSnapshots: [] }
    for (const opportunity of nextState.opportunities) {
      nextState = withRecommendation(nextState, opportunity.id, "recommendation_updated")
    }
    return nextState
  }

  return {
    state,
    resetDemoData: () => setState(resetAppState()),
    addArtist: (values) =>
      applyState((current) => ({
        ...current,
        artists: [
          ...current.artists,
          {
            id: makeId("artist"),
            name: values.name.trim(),
            slug: slugify(values.name),
            notes: values.notes || "",
            createdAt: nowIso(),
            updatedAt: nowIso(),
          },
        ],
      })),
    addArtworkMaster: (values) =>
      applyState((current) => {
        const artist = current.artists.find((item) => item.id === values.artistId)
        const master = {
          id: makeId("master"),
          artistId: values.artistId,
          artistName: artist?.name || values.artistName || "",
          title: values.title,
          year: values.year || "",
          medium: values.medium || "",
          editionSize: values.editionSize ? Number(values.editionSize) : null,
          editionType: values.editionType || "",
          dimensionsText: values.dimensionsText || "",
          signatureStatus: values.signatureStatus || "",
          colourway: values.colourway || "",
          publisher: values.publisher || "",
          printer: values.printer || "",
          notes: values.notes || "",
          referenceImageUrl: values.referenceImageUrl || "",
          isUnique: Boolean(values.isUnique),
          createdAt: nowIso(),
          updatedAt: nowIso(),
        }
        return {
          ...current,
          artworkMasters: [...current.artworkMasters, master],
        }
      }),
    addMarketRecord: (record, triggeredBy = "manual_entry") =>
      applyState((current) => {
        const ensuredArtist = ensureArtist(current, record.artistName)
        let nextState = ensuredArtist.state
        let preparedRecord = {
          ...record,
          id: record.id || makeId("market"),
          artistId: ensuredArtist.artist?.id || record.artistId || "",
          createdAt: record.createdAt || nowIso(),
          updatedAt: nowIso(),
          importMode: record.importMode || (triggeredBy === "csv_import" ? "csv" : "manual"),
        }
        preparedRecord = maybeLinkArtworkMaster(nextState, preparedRecord)
        const duplicateOutcome = addDuplicateReviewIfNeeded(nextState, preparedRecord)
        nextState = duplicateOutcome.state
        preparedRecord = duplicateOutcome.record
        nextState = {
          ...nextState,
          marketRecords: [...nextState.marketRecords, preparedRecord],
        }
        nextState = appendEvent(
          nextState,
          "market_record",
          preparedRecord.id,
          "market_record_added",
          preparedRecord.recordType === "auction_result"
            ? "Auction result added"
            : "Gallery comparable added",
          preparedRecord.artworkTitle
        )
        return nextState
      }),
    importMarketRecords: (records, triggeredBy) =>
      applyState((current) => {
        let nextState = current
        for (const record of records) {
          const ensuredArtist = ensureArtist(nextState, record.artistName)
          nextState = ensuredArtist.state
          let preparedRecord = {
            ...record,
            artistId: ensuredArtist.artist?.id || record.artistId || "",
            createdAt: record.createdAt || nowIso(),
            updatedAt: nowIso(),
            importMode: "csv",
            importSource: triggeredBy,
          }
          preparedRecord = maybeLinkArtworkMaster(nextState, preparedRecord)
          const duplicateOutcome = addDuplicateReviewIfNeeded(nextState, preparedRecord)
          nextState = duplicateOutcome.state
          nextState = {
            ...nextState,
            marketRecords: [...nextState.marketRecords, duplicateOutcome.record],
          }
        }
        return nextState
      }),
    addOpportunity: (values) =>
      applyState((current) => {
        const ensuredArtist = ensureArtist(current, values.artistName)
        const opportunity = {
          id: makeId("opportunity"),
          artistId: ensuredArtist.artist?.id || "",
          artistName: values.artistName,
          artworkMasterId: values.artworkMasterId || "",
          titleOrDescription: values.titleOrDescription,
          status: values.status || "Draft",
          sourceType: values.sourceType || "",
          sourceName: values.sourceName || "",
          auctionHouse: values.auctionHouse || "",
          lotNumber: values.lotNumber || "",
          sellerType: values.sellerType || "",
          firstSeenAt: values.firstSeenAt || nowIso(),
          askingPrice: Number(values.askingPrice || 0),
          currency: values.currency || "GBP",
          notes: values.notes || "",
          flags: unique(values.flags || ["Needs review"]),
          artworkDetails: {
            year: values.year || "",
            medium: values.medium || "",
            dimensionsText: values.dimensionsText || "",
            editionSize: values.editionSize ? Number(values.editionSize) : null,
            editionNumber: values.editionNumber || "",
            editionType: values.editionType || "",
            signatureStatus: values.signatureStatus || "",
            colourway: values.colourway || "",
            condition: values.condition || "",
            authentication: values.authentication || "",
            provenance: values.provenance || "",
            framedStatus: values.framedStatus || "",
            publisher: values.publisher || "",
            printer: values.printer || "",
          },
          costInputs: {
            purchaseMode: values.purchaseMode || "private",
            auctionHouse: values.auctionHouse || "",
            vatTreatment: values.vatTreatment || "margin_scheme",
            shippingCost: Number(values.shippingCost || current.config.costDefaults.shipping || 0),
            collectionCost: Number(values.collectionCost || 0),
            insuranceCost: Number(values.insuranceCost || current.config.costDefaults.insurance || 0),
            framingCost: Number(values.framingCost || 0),
            restorationCost: Number(values.restorationCost || 0),
            paymentFees: Number(values.paymentFees || 0),
            otherCosts: Number(values.otherCosts || 0),
            sellingCosts: Number(values.sellingCosts || 0),
            standardVatRate: Number(values.standardVatRate || current.config.vatRules.standardRate || 20),
            buyersPremium: values.buyersPremium === "" ? null : Number(values.buyersPremium || 0),
            vatOnPremium: Number(values.vatOnPremium || 0),
            vatOnHammer: Number(values.vatOnHammer || 0),
            otherAuctionCharges: Number(values.otherAuctionCharges || 0),
            qualifyingMarginPurchasePrice: Number(
              values.qualifyingMarginPurchasePrice || values.askingPrice || 0
            ),
            recoverableInputVat: Number(values.recoverableInputVat || 0),
          },
          manualComparableSelections: [],
          currentRecommendationId: "",
          createdAt: nowIso(),
          updatedAt: nowIso(),
        }

        let nextState = {
          ...ensuredArtist.state,
          opportunities: [...ensuredArtist.state.opportunities, opportunity],
        }
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunity.id,
          "opportunity_created",
          "Opportunity created",
          opportunity.notes
        )
        if (opportunity.artworkMasterId) {
          nextState = withRecommendation(nextState, opportunity.id, "manual_analysis")
        }
        return nextState
      }),
    updateOpportunity: (opportunityId, patch, shouldRecalculate = false, reason = "recommendation_updated") =>
      applyState((current) => {
        let nextState = updateOpportunityInState(current, opportunityId, (opportunity) => ({
          ...opportunity,
          ...patch,
          artworkDetails: {
            ...opportunity.artworkDetails,
            ...(patch.artworkDetails || {}),
          },
          costInputs: {
            ...opportunity.costInputs,
            ...(patch.costInputs || {}),
          },
        }))
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          "opportunity_updated",
          "Opportunity updated",
          reason
        )
        if (shouldRecalculate) {
          nextState = withRecommendation(nextState, opportunityId, reason)
        }
        return nextState
      }),
    matchOpportunityToArtworkMaster: (opportunityId, artworkMasterId) =>
      applyState((current) => {
        let nextState = updateOpportunityInState(current, opportunityId, (opportunity) => ({
          ...opportunity,
          artworkMasterId,
          flags: opportunity.flags.filter((flag) => flag !== "Unmatched artwork master"),
        }))
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          "artwork_master_matched",
          "Artwork master matched",
          artworkMasterId
        )
        nextState = withRecommendation(nextState, opportunityId, "artwork_master_matched")
        return nextState
      }),
    setComparableDecision: (opportunityId, marketRecordId, decision) =>
      applyState((current) => {
        let nextState = updateOpportunityInState(current, opportunityId, (opportunity) => {
          const existing = opportunity.manualComparableSelections || []
          const withoutCurrent = existing.filter(
            (item) => item.marketRecordId !== marketRecordId
          )
          return {
            ...opportunity,
            manualComparableSelections: [
              ...withoutCurrent,
              {
                marketRecordId,
                state: decision.state,
                note: decision.note || "",
                relevanceAdjustment: Number(decision.relevanceAdjustment || 0),
                updatedAt: nowIso(),
              },
            ],
          }
        })
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          "recommendation_updated",
          "Comparable selection updated",
          decision.note || decision.state
        )
        nextState = withRecommendation(nextState, opportunityId, "recommendation_updated")
        return nextState
      }),
    generateRecommendation: (opportunityId, triggeredBy = "manual_analysis") =>
      applyState((current) => withRecommendation(current, opportunityId, triggeredBy)),
    addNegotiation: (opportunityId, values) =>
      applyState((current) => {
        const negotiation = {
          id: makeId("offer"),
          opportunityId,
          eventType: values.eventType || "offer_made",
          amount: Number(values.amount || 0),
          currency: values.currency || "GBP",
          expiresAt: values.expiresAt || "",
          sellerResponse: values.sellerResponse || "",
          notes: values.notes || "",
          createdAt: values.createdAt || nowIso(),
        }
        let nextState = {
          ...current,
          negotiations: [...current.negotiations, negotiation],
        }
        nextState = updateOpportunityInState(nextState, opportunityId, (opportunity) => ({
          ...opportunity,
          status: "Offer Active",
          flags: unique(
            values.eventType === "offer_made"
              ? [...opportunity.flags, "Offer awaiting response"]
              : opportunity.flags
          ),
        }))
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          negotiation.eventType,
          values.title || "Offer recorded",
          values.notes || ""
        )
        nextState = withRecommendation(nextState, opportunityId, negotiation.eventType)
        return nextState
      }),
    markOpportunityBought: (opportunityId) =>
      applyState((current) => {
        const opportunity = current.opportunities.find((item) => item.id === opportunityId)
        if (!opportunity) return current
        const artworkMaster = current.artworkMasters.find(
          (item) => item.id === opportunity.artworkMasterId
        )
        const existingWork = current.physicalWorks.find(
          (work) => work.originatingOpportunityId === opportunityId
        )
        const physicalWork = existingWork || createPhysicalWorkFromOpportunity(opportunity, artworkMaster)

        let nextState = updateOpportunityInState(current, opportunityId, (item) => ({
          ...item,
          status: "Bought",
        }))
        if (!existingWork) {
          nextState = {
            ...nextState,
            physicalWorks: [...nextState.physicalWorks, physicalWork],
          }
        }
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          "purchase_agreed",
          "Purchase agreed",
          "Opportunity marked as bought"
        )
        nextState = appendEvent(
          nextState,
          "physical_work",
          physicalWork.id,
          "purchase_agreed",
          "Purchase agreed",
          "Created from opportunity"
        )
        nextState = withRecommendation(nextState, opportunityId, "purchase_agreed")
        return nextState
      }),
    markOpportunityPassed: (opportunityId, notes = "") =>
      applyState((current) => {
        let nextState = updateOpportunityInState(current, opportunityId, (opportunity) => ({
          ...opportunity,
          status: "Passed",
          flags: opportunity.flags.filter((flag) => flag !== "Offer awaiting response"),
        }))
        nextState = appendEvent(
          nextState,
          "opportunity",
          opportunityId,
          "decision_pass",
          "Decision to pass",
          notes
        )
        nextState = withRecommendation(nextState, opportunityId, "decision_pass")
        return nextState
      }),
    updatePhysicalWork: (workId, patch) =>
      applyState((current) => ({
        ...current,
        physicalWorks: current.physicalWorks.map((work) =>
          work.id === workId
            ? {
                ...work,
                ...patch,
                purchase: {
                  ...work.purchase,
                  ...(patch.purchase || {}),
                },
                sale: {
                  ...work.sale,
                  ...(patch.sale || {}),
                },
                updatedAt: nowIso(),
              }
            : work
        ),
      })),
    addTimelineEvent: (event) =>
      applyState((current) =>
        appendEvent(
          current,
          event.entityType,
          event.entityId,
          event.eventType,
          event.title,
          event.notes || "",
          event.extra || {}
        )
      ),
    addAttachmentMeta: (attachment) =>
      applyState((current) => ({
        ...current,
        attachments: [...current.attachments, attachment],
      })),
    updateConfig: (patch) =>
      applyState((current) => {
        const nextState = {
          ...current,
          config: {
            ...current.config,
            ...patch,
            marginTargets: {
              ...current.config.marginTargets,
              ...(patch.marginTargets || {}),
            },
            vatRules: {
              ...current.config.vatRules,
              ...(patch.vatRules || {}),
            },
            costDefaults: {
              ...current.config.costDefaults,
              ...(patch.costDefaults || {}),
            },
            weighting: {
              ...current.config.weighting,
              ...(patch.weighting || {}),
            },
          },
        }
        return regenerateCurrentRecommendations(nextState)
      }),
    resolveDuplicateReview: (reviewId, decision) =>
      applyState((current) => ({
        ...current,
        duplicateReviews: current.duplicateReviews.map((review) =>
          review.id === reviewId
            ? {
                ...review,
                decision,
                decidedAt: nowIso(),
              }
            : review
        ),
      })),
  }
}
