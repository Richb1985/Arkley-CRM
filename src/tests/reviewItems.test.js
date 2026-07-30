import test from "node:test"
import assert from "node:assert/strict"

import { createEmptyCrmState } from "../domain/crm/sampleData.js"
import { resolveReviewBatch, resolveReviewItem } from "../domain/crm/state.js"

test("resolveReviewItem marks the review row handled and records an audit event", () => {
  const state = createEmptyCrmState({
    reviewItems: [
      {
        id: "review-1",
        batchId: "batch-1",
        importRowId: "row-1",
        reviewType: "contact_duplicate_review",
        suggestedMatches: [],
        chosenAction: "",
        resolutionNotes: "Possible existing contact matched by name and postcode.",
        resolvedByUserId: "",
        resolvedAt: "",
        createdAt: "2026-07-07T10:00:00.000Z",
        updatedAt: "2026-07-07T10:00:00.000Z",
      },
    ],
  })

  const next = resolveReviewItem(state, {
    reviewItemId: "review-1",
    userId: "user-1",
    chosenAction: "reviewed_manually",
  })

  assert.equal(next.reviewItems[0].chosenAction, "reviewed_manually")
  assert.equal(next.reviewItems[0].resolvedByUserId, "user-1")
  assert.ok(next.reviewItems[0].resolvedAt)
  assert.equal(next.auditEvents[0].entityType, "review_item")
  assert.equal(next.auditEvents[0].action, "resolved")
})

test("resolveReviewItem leaves an already resolved row unchanged", () => {
  const state = createEmptyCrmState({
    reviewItems: [
      {
        id: "review-2",
        batchId: "batch-1",
        importRowId: "row-2",
        reviewType: "sales_client_match_review",
        suggestedMatches: [],
        chosenAction: "reviewed_manually",
        resolutionNotes: "Already handled.",
        resolvedByUserId: "user-1",
        resolvedAt: "2026-07-07T10:30:00.000Z",
        createdAt: "2026-07-07T10:00:00.000Z",
        updatedAt: "2026-07-07T10:30:00.000Z",
      },
    ],
  })

  const next = resolveReviewItem(state, {
    reviewItemId: "review-2",
    userId: "user-2",
  })

  assert.deepEqual(next, state)
})

test("resolveReviewBatch clears all open review rows for a file", () => {
  const state = createEmptyCrmState({
    importBatches: [
      {
        id: "batch-1",
        importType: "sales",
        fileName: "sales.csv",
      },
    ],
    reviewItems: [
      {
        id: "review-3",
        batchId: "batch-1",
        importRowId: "row-3",
        reviewType: "sales_client_match_review",
        suggestedMatches: [],
        chosenAction: "",
        resolutionNotes: "Possible name-only match.",
        resolvedByUserId: "",
        resolvedAt: "",
        createdAt: "2026-07-08T09:00:00.000Z",
        updatedAt: "2026-07-08T09:00:00.000Z",
      },
      {
        id: "review-4",
        batchId: "batch-1",
        importRowId: "row-4",
        reviewType: "sales_client_match_review",
        suggestedMatches: [],
        chosenAction: "",
        resolutionNotes: "Multiple possible matches.",
        resolvedByUserId: "",
        resolvedAt: "",
        createdAt: "2026-07-08T09:01:00.000Z",
        updatedAt: "2026-07-08T09:01:00.000Z",
      },
    ],
  })

  const next = resolveReviewBatch(state, {
    batchId: "batch-1",
    userId: "user-1",
    chosenAction: "kept_as_is",
  })

  assert.equal(next.reviewItems.every((item) => item.resolvedAt), true)
  assert.equal(next.reviewItems.every((item) => item.chosenAction === "kept_as_is"), true)
  assert.equal(next.auditEvents[0].entityType, "import_batch")
  assert.equal(next.auditEvents[0].action, "review_resolved")
})
