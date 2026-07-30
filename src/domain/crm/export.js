import { flattenCsvValue } from "./utils.js"

export function buildCsv(rows) {
  if (!rows.length) return ""
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const escape = (value) => `"${String(flattenCsvValue(value)).replaceAll(`"`, `""`)}"`
  const header = columns.map(escape).join(",")
  const body = rows.map((row) => columns.map((column) => escape(row[column])).join(",")).join("\n")
  return `${header}\n${body}`
}

export function downloadCsv(filename, rows) {
  const csv = buildCsv(rows)
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function buildExportPayload(state) {
  return {
    clients: state.clients.map((client) => ({ ...client })),
    style_catalog: (state.styleCatalog || []).map((row) => ({ ...row })),
    artist_catalog: (state.artistCatalog || []).map((row) => ({ ...row })),
    client_relationships: state.clientRelationships.map((row) => ({ ...row })),
    contact_methods: state.contactMethods.map((row) => ({ ...row })),
    addresses: state.addresses.map((row) => ({ ...row })),
    contact_restrictions: state.contactRestrictions.map((row) => ({ ...row })),
    sales: (state.sales || []).map((row) => ({ ...row })),
    sale_lines: (state.saleLines || []).map((row) => ({ ...row })),
    opportunities: state.opportunities.map((row) => ({ ...row })),
    opportunity_signals: state.opportunitySignals.map((row) => ({ ...row })),
    follow_ups: state.followUps.map((row) => ({ ...row })),
    timeline_events: state.timelineEvents.map((row) => ({ ...row })),
    audit_events: state.auditEvents.map((row) => ({ ...row })),
    sync_runs: (state.syncRuns || []).map((row) => ({ ...row })),
    saved_lists: (state.savedLists || []).map((row) => ({ ...row })),
    import_batches: (state.importBatches || []).map((row) => ({ ...row })),
    import_rows: (state.importRows || []).map((row) => ({ ...row })),
    review_items: (state.reviewItems || []).map((row) => ({ ...row })),
    user_presence_sessions: (state.userPresenceSessions || []).map((row) => ({ ...row })),
    authenticity_references: (state.authenticityReferences || []).map((row) => ({ ...row })),
    authenticity_reviews: (state.authenticityReviews || []).map((row) => ({ ...row })),
  }
}
