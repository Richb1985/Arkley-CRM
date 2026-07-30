import test from "node:test"
import assert from "node:assert/strict"
import { buildCsv, buildExportPayload } from "../domain/crm/export.js"
import { createCrmSeedState } from "../domain/crm/sampleData.js"

test("buildExportPayload exposes the main CRM record groups", () => {
  const payload = buildExportPayload(createCrmSeedState())

  assert.ok(payload.clients.length > 0)
  assert.ok(payload.style_catalog.length > 0)
  assert.ok(payload.artist_catalog.length > 0)
  assert.ok(payload.sales.length > 0)
  assert.ok(payload.sale_lines.length > 0)
  assert.ok(payload.opportunities.length > 0)
  assert.ok(payload.follow_ups.length > 0)
  assert.ok(payload.timeline_events.length > 0)
  assert.ok(payload.authenticity_references.length > 0)
  assert.ok(payload.authenticity_reviews.length > 0)
})

test("buildCsv includes headers and stringified array values", () => {
  const csv = buildCsv([
    {
      display_name: "Harriet Cole",
      tags: ["VIP", "Previous buyer"],
    },
  ])

  assert.match(csv, /display_name/)
  assert.match(csv, /VIP \| Previous buyer/)
})
