import { useMemo, useRef, useState } from "react"
import {
  buildSalesImportPreview,
  getSalesImportRowLabel,
  SAFE_DEMO_SALES_IMPORT_LIMIT,
  SALES_IMPORT_TARGETS,
  suggestSalesMappings,
} from "../../domain/crm/importSales.js"
import { parseCsvText } from "../../domain/crm/importContacts.js"
import { buildClientView } from "../../domain/crm/state.js"
import { formatCurrency, formatDate, formatDateTime, humanizeToken } from "../../domain/crm/utils.js"
import { DataList, EmptyState, MetricTile, SectionCard, StatusPill } from "./Ui.jsx"

const TARGET_LABELS = {
  source_reference: "Source reference",
  sale_date: "Sale date",
  invoice_reference: "Invoice reference",
  order_reference: "Order reference",
  client_name: "Client name",
  billing_name: "Billing name",
  billing_organisation: "Billing organisation",
  billing_address_line_1: "Billing address line 1",
  billing_address_line_2: "Billing address line 2",
  billing_city: "Billing town or city",
  billing_region: "Billing county or region",
  billing_postcode: "Billing postcode",
  billing_country: "Billing country",
  shipping_name: "Shipping name",
  shipping_organisation: "Shipping organisation",
  shipping_address_line_1: "Shipping address line 1",
  shipping_address_line_2: "Shipping address line 2",
  shipping_city: "Shipping town or city",
  shipping_region: "Shipping county or region",
  shipping_postcode: "Shipping postcode",
  shipping_country: "Shipping country",
  email: "Email",
  artist: "Artist",
  artwork_title: "Artwork title",
  artwork_id: "Artwork ID",
  edition: "Edition",
  currency: "Currency",
  sale_amount: "Sale amount",
  payment_paid_flag: "Paid in full",
  payment_date: "Payment date",
  unpaid_amount: "Unpaid amount",
  sales_channel: "Sales channel",
  sales_person: "Sales person",
  notes: "Notes",
  raw_only: "Preserve as raw source data",
  ignore: "Ignore",
}

function getOutcomeTone(outcome) {
  if (outcome === "linked") return "positive"
  if (outcome === "review_required") return "warning"
  if (outcome === "rejected") return "danger"
  return "neutral"
}

function buildOutcomeLabel(outcome) {
  if (outcome === "review_required") return "Review required"
  if (outcome === "linked") return "Ready to import"
  return humanizeToken(outcome)
}

function buildMatchLabel(match) {
  if (!match) return "No match found"
  if (match.matchType === "exact_email") return "Exact email match"
  if (match.matchType === "exact_name_postcode") return "Exact name and postcode match"
  if (match.matchType === "possible_name_only") return "Possible name-only match"
  if (match.matchType === "ambiguous_name_postcode") return "Multiple name and postcode matches"
  if (match.matchType === "ambiguous_name_only") return "Multiple name-only matches"
  return humanizeToken(match.matchType)
}

function getReverseStatus(batch) {
  if (batch.reversedAt) return "Reversed"
  if (batch.canReverseSafely) return "Safe to reverse"
  return "History only"
}

function getPrimaryContactValue(client, types) {
  return client?.contactMethods?.find((method) => types.includes(method.type))?.value || ""
}

function buildSuggestedClients(state, suggestedMatches = []) {
  return suggestedMatches.flatMap((match) => {
    const clientIds = match.clientId ? [match.clientId] : match.clientIds || []
    return clientIds
      .map((clientId) => {
        const client = buildClientView(state, clientId)
        if (!client) return null
        return {
          client,
          matchType: match.matchType,
        }
      })
      .filter(Boolean)
  })
}

export function SalesImportPanel({
  state,
  currentUser,
  authMode,
  onApplySalesImport,
  onReverseSalesImport,
  onKeepImportBatchAsIs,
  onRemoveImportBatch,
}) {
  const inputRef = useRef(null)
  const previewReviewRef = useRef(null)
  const openReviewQueueRef = useRef(null)
  const [fileState, setFileState] = useState({ name: "", text: "" })
  const [mappings, setMappings] = useState({})
  const [fileError, setFileError] = useState("")
  const [notice, setNotice] = useState("")

  const previewState = useMemo(() => {
    if (!fileState.text) return { preview: null, error: "" }

    try {
      return {
        preview: buildSalesImportPreview({
          text: fileState.text,
          fileName: fileState.name,
          mappings,
          state,
          currentUserId: currentUser.id,
        }),
        error: "",
      }
    } catch (error) {
      return {
        preview: null,
        error: error.message || "The CSV could not be previewed.",
      }
    }
  }, [currentUser.id, fileState.name, fileState.text, mappings, state])

  const preview = previewState.preview
  const previewError = fileError || previewState.error
  const reviewRows = preview
    ? preview.rowResults.filter((row) => row.outcome === "review_required" || row.outcome === "rejected")
    : []
  const sampleRows = preview ? preview.rowResults.slice(0, 12) : []
  const salesBatches = [...(state.importBatches || [])]
    .filter((batch) => batch.importType === "sales")
    .sort((left, right) => new Date(right.uploadedAt) - new Date(left.uploadedAt))
  const openReviewItems = useMemo(() => {
    const importRowsById = new Map((state.importRows || []).map((row) => [row.id, row]))
    const batchesById = new Map((state.importBatches || []).map((batch) => [batch.id, batch]))

    return (state.reviewItems || [])
      .filter((item) => item.reviewType === "sales_client_match_review" && !item.resolvedAt)
      .map((item) => {
        const row = importRowsById.get(item.importRowId)
        if (!row) return null

        return {
          item,
          row,
          batch: batchesById.get(item.batchId) || null,
          suggestedClients: buildSuggestedClients(state, item.suggestedMatches),
        }
      })
      .filter(Boolean)
      .sort((left, right) => new Date(right.item.createdAt) - new Date(left.item.createdAt))
  }, [state])
  const unresolvedReviewCount = (state.reviewItems || []).filter(
    (item) => item.reviewType === "sales_client_match_review" && !item.resolvedAt
  ).length
  const importDisabledReason =
    preview?.summary.duplicateFile
      ? "This file appears to have been imported already."
      : preview && authMode === "demo" && preview.summary.totalRows > SAFE_DEMO_SALES_IMPORT_LIMIT
        ? `This file is larger than the safe browser-only demo limit of ${SAFE_DEMO_SALES_IMPORT_LIMIT} rows.`
        : ""

  async function handleFileChange(event) {
    const file = event.target.files?.[0]
    setNotice("")
    setFileError("")
    if (!file) return

    try {
      const text = await file.text()
      const parsed = parseCsvText(text)
      setMappings(suggestSalesMappings(parsed.headers))
      setFileState({ name: file.name, text })
    } catch (error) {
      setFileState({ name: "", text: "" })
      setMappings({})
      setFileError(error.message || "The selected file could not be read.")
    }
  }

  function handleMappingChange(header, target) {
    setMappings((current) => ({
      ...current,
      [header]: target,
    }))
  }

  function scrollToSection(ref) {
    ref.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    })
  }

  async function handleConfirmImport() {
    if (!preview || importDisabledReason) return

    const confirmed = window.confirm(
      `Import ${preview.summary.linkedOrders} matched order(s) from ${preview.summary.linked} sales row(s)? ${preview.summary.reviewRequired} row(s) will stay flagged for review.`
    )
    if (!confirmed) return

    await onApplySalesImport(preview)
    setNotice(
      authMode === "supabase"
        ? `Imported ${preview.summary.linkedOrders} order(s) across ${preview.summary.matchedClients} client(s) into the live CRM. ${preview.summary.reviewRequired} review row(s) were skipped for now.`
        : `Imported ${preview.summary.linkedOrders} order(s) across ${preview.summary.matchedClients} client(s). ${preview.summary.reviewRequired} row(s) are still flagged for review.`
    )
    setFileState({ name: "", text: "" })
    setMappings({})
    if (inputRef.current) inputRef.current.value = ""
  }

  async function handleKeepBatchAsIs(batch) {
    if (!batch) return
    const confirmed = window.confirm(
      `Keep ${batch?.fileName || "this import file"} as it is and clear its review items from the queue?`
    )
    if (!confirmed) return

    await onKeepImportBatchAsIs({
      batchId: batch.id,
      userId: currentUser.id,
    })
    setNotice(`${batch?.fileName || "Import file"} kept as it is and removed from the review queue.`)
  }

  async function handleRemoveBatch(batch) {
    if (!batch) return
    const confirmed = window.confirm(
      `Remove ${batch?.fileName || "this import file"} from the CRM entirely? Imported sales from that file will be reversed.`
    )
    if (!confirmed) return

    await onRemoveImportBatch({
      batchId: batch.id,
      userId: currentUser.id,
    })
    setNotice(`${batch?.fileName || "Import file"} removed from the CRM.`)
  }

  return (
    <>
      <SectionCard
        title="Sales import"
        subtitle="Bring in historical sales, match them back to existing clients, and update purchase history, lifetime spend, and order counts from one place."
      >
        <div className="stack-list">
          <div className="inline-form">
            <label>
              Sales CSV file
              <input accept=".csv,text/csv" onChange={handleFileChange} ref={inputRef} type="file" />
            </label>
          </div>

          <div className="muted-box">
            <strong>What this updates</strong>
            <p>
              Confirmed sales imports feed the client purchase history directly. That means spend,
              orders, and bought-artist history update everywhere the client record appears.
            </p>
          </div>

          {notice ? <div className="inline-alert success">{notice}</div> : null}
          {previewError ? <div className="inline-alert danger">{previewError}</div> : null}
          {importDisabledReason ? <div className="inline-alert danger">{importDisabledReason}</div> : null}

          {preview ? (
            <>
              <div className="metric-grid">
                <MetricTile label="Rows found" value={preview.summary.totalRows} hint={preview.fileName} />
                <MetricTile label="Orders ready" value={preview.summary.linkedOrders} hint="Grouped by invoice or sale reference" />
                <MetricTile label="Matched rows" value={preview.summary.linked} hint="Ready to import" />
                <MetricTile label="Clients matched" value={preview.summary.matchedClients} hint="Existing CRM records found" />
                <MetricTile
                  label="Needs review"
                  value={preview.summary.reviewRequired}
                  hint="No safe client match yet"
                  onClick={
                    preview.summary.reviewRequired
                      ? () => scrollToSection(previewReviewRef)
                      : undefined
                  }
                />
                <MetricTile label="Rejected" value={preview.summary.rejected} hint="Missing required sales data" />
              </div>

              <div className="button-row">
                <button
                  className="primary-button"
                  disabled={Boolean(importDisabledReason)}
                  onClick={handleConfirmImport}
                  type="button"
                >
                  {authMode === "supabase" ? "Confirm sales import into live CRM" : "Confirm sales import into demo CRM"}
                </button>
                <button
                  className="ghost-button"
                  onClick={() => {
                    setFileState({ name: "", text: "" })
                    setMappings({})
                    setFileError("")
                    setNotice("")
                    if (inputRef.current) inputRef.current.value = ""
                  }}
                  type="button"
                >
                  Clear preview
                </button>
              </div>
            </>
          ) : (
            <EmptyState
              title="No sales CSV loaded yet"
              description="Choose a sales CSV to preview the matches before anything is added to client history."
            />
          )}
        </div>
      </SectionCard>

      {preview ? (
        <SectionCard
          title="Column mapping"
          subtitle="Detected headings are mapped automatically, but you can adjust any column before confirming the import."
        >
          <div className="import-mapping-grid">
            {preview.headers.map((header) => (
              <label className="import-mapping-row" key={header}>
                <span>{header}</span>
                <select
                  className="inline-select wide"
                  onChange={(event) => handleMappingChange(header, event.target.value)}
                  value={mappings[header] || "raw_only"}
                >
                  {SALES_IMPORT_TARGETS.map((target) => (
                    <option key={target} value={target}>
                      {TARGET_LABELS[target] || humanizeToken(target)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {preview ? (
        <div ref={previewReviewRef}>
          <SectionCard
            title="Rows needing attention"
            subtitle="These sales will not be linked automatically until the client match is clearer."
          >
            {reviewRows.length ? (
              <div className="import-preview-list">
                {reviewRows.slice(0, 16).map((row) => (
                  <article className="import-preview-row" key={`${row.rowNumber}-${row.rowHash}`}>
                    <div className="import-preview-meta">
                      <strong>
                        Row {row.rowNumber} · {getSalesImportRowLabel(row)}
                      </strong>
                      <StatusPill tone={getOutcomeTone(row.outcome)}>
                        {buildOutcomeLabel(row.outcome)}
                      </StatusPill>
                    </div>
                    <p>
                      Match: {buildMatchLabel(row.match)}
                      {row.reviewReasons.length ? ` · ${row.reviewReasons.join(" ")}` : ""}
                      {row.errors.length ? ` · ${row.errors.join(" ")}` : ""}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No review blockers in this preview"
                description="Every usable sales row has a confident client match and is ready to import."
              />
            )}
          </SectionCard>
        </div>
      ) : null}

      {preview ? (
        <SectionCard
          title="Preview sample"
          subtitle="A quick sample so you can sense-check the matching before confirming the import."
        >
          <div className="import-preview-list">
            {sampleRows.map((row) => (
              <article className="import-preview-row" key={`${row.rowNumber}-${row.rowHash}`}>
                <div className="import-preview-meta">
                  <strong>
                    Row {row.rowNumber} · {getSalesImportRowLabel(row)}
                  </strong>
                  <StatusPill tone={getOutcomeTone(row.outcome)}>
                    {buildOutcomeLabel(row.outcome)}
                  </StatusPill>
                </div>
                <p>
                  {row.mappedValues.invoiceReference || "No invoice"} ·{" "}
                  {row.mappedValues.artist || row.mappedValues.artworkTitle || "Historic sale"} ·{" "}
                  {formatCurrency(row.mappedValues.saleAmount || 0, row.mappedValues.currency || "GBP")}
                </p>
                <small>
                  {buildMatchLabel(row.match)}
                  {row.mappedValues.saleDate ? ` · ${formatDate(row.mappedValues.saleDate)}` : ""}
                </small>
              </article>
            ))}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Import history"
        subtitle="Every completed sales import stays visible here, with cautious reversal when needed."
      >
        {salesBatches.length ? (
          <div className="import-history-list">
            {salesBatches.map((batch) => (
              <article className="import-history-row" key={batch.id}>
                <div className="import-preview-meta">
                  <div>
                    <strong>{batch.fileName}</strong>
                    <p>
                      {batch.resultCounts.totalRows} rows · {formatDateTime(batch.uploadedAt)}
                    </p>
                  </div>
                  <StatusPill tone={batch.reversedAt ? "neutral" : batch.canReverseSafely ? "positive" : "warning"}>
                    {getReverseStatus(batch)}
                  </StatusPill>
                </div>

                <div className="chip-row">
                  <StatusPill tone="positive">Orders {batch.resultCounts.linkedOrders}</StatusPill>
                  <StatusPill tone="info">Matched rows {batch.resultCounts.linked}</StatusPill>
                  <StatusPill tone="info">Clients {batch.resultCounts.matchedClients}</StatusPill>
                  <StatusPill tone="warning">Review {batch.resultCounts.reviewRequired}</StatusPill>
                  <StatusPill tone={batch.resultCounts.rejected ? "danger" : "neutral"}>
                    Rejected {batch.resultCounts.rejected}
                  </StatusPill>
                </div>

                <div className="button-row">
                  <button
                    className="ghost-button"
                    disabled={!batch.canReverseSafely || Boolean(batch.reversedAt)}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Reverse the imported sales from ${batch.fileName}? Client order counts and spend totals will recalculate automatically.`
                        )
                      ) {
                        onReverseSalesImport(batch.id)
                      }
                    }}
                    type="button"
                  >
                    Reverse imported sales
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No sales imports yet"
            description="Completed sales imports will appear here once a preview is confirmed."
          />
        )}
      </SectionCard>

      <div ref={openReviewQueueRef}>
        <SectionCard
          title="Open sales review items"
          subtitle="These rows still need a clearer client match before they can be linked safely. Open a row to inspect it, then either keep that import file as it is or remove the whole file."
          action={
            unresolvedReviewCount ? <StatusPill tone="warning">{unresolvedReviewCount} open</StatusPill> : null
          }
        >
          {openReviewItems.length ? (
            <div className="review-queue-list">
              {openReviewItems.map(({ item, row, batch, suggestedClients }) => (
                <details className="review-queue-card" key={item.id}>
                  <summary className="review-queue-summary">
                    <div>
                      <strong>
                        {batch?.fileName || "Imported sales"} · Row {row.rowNumber} · {getSalesImportRowLabel(row)}
                      </strong>
                      <p>{item.resolutionNotes || row.errorMessages.join(" ") || "Needs manual review."}</p>
                    </div>
                    <StatusPill tone="warning">Open review</StatusPill>
                  </summary>

                  <div className="review-queue-body">
                    <DataList
                      items={[
                        { label: "Client", value: getSalesImportRowLabel(row) },
                        { label: "Email", value: row.mappedValues.email },
                        { label: "Invoice", value: row.mappedValues.invoiceReference },
                        { label: "Artist", value: row.mappedValues.artist || row.mappedValues.artworkTitle },
                        {
                          label: "Sale value",
                          value: formatCurrency(row.mappedValues.saleAmount || 0, row.mappedValues.currency || "GBP"),
                        },
                      ]}
                    />

                    {suggestedClients.length ? (
                      <div className="review-queue-match-list">
                        {suggestedClients.map(({ client, matchType }) => (
                          <div className="muted-box compact" key={`${item.id}-${client.id}-${matchType}`}>
                            <div className="import-preview-meta">
                              <strong>{client.displayName}</strong>
                              <StatusPill tone="info">{buildMatchLabel({ matchType })}</StatusPill>
                            </div>
                            <p>
                              {getPrimaryContactValue(client, ["email"]) || "No email"} ·{" "}
                              {getPrimaryContactValue(client, ["phone", "whatsapp", "sms"]) || "No phone"} ·{" "}
                              {client.orderCount || 0} orders · {formatCurrency(client.lifetimeSpend || 0)}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="muted-box compact">
                        <strong>No suggested CRM match</strong>
                        <p>This sale stayed out of the import because the CRM could not find a safe client match.</p>
                      </div>
                    )}

                    <div className="button-row">
                      <button
                        className="secondary-button"
                        disabled={!batch}
                        onClick={() => handleKeepBatchAsIs(batch)}
                        type="button"
                      >
                        Keep file as is
                      </button>
                      <button
                        className="ghost-button"
                        disabled={!batch?.canReverseSafely || Boolean(batch?.reversedAt)}
                        onClick={() => handleRemoveBatch(batch)}
                        type="button"
                      >
                        Remove file altogether
                      </button>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No open sales review items"
              description="Any sales rows held back from import will appear here once a CSV has been confirmed."
            />
          )}
        </SectionCard>
      </div>
    </>
  )
}
