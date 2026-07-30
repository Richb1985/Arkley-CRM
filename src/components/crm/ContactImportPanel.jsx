import { useMemo, useRef, useState } from "react"
import {
  buildContactImportPreview,
  CONTACT_IMPORT_TARGETS,
  getContactImportRowLabel,
  parseCsvText,
  SAFE_DEMO_CONTACT_IMPORT_LIMIT,
  suggestContactMappings,
} from "../../domain/crm/importContacts.js"
import { buildClientView } from "../../domain/crm/state.js"
import { formatCurrency, formatDateTime, humanizeToken } from "../../domain/crm/utils.js"
import { DataList, EmptyState, MetricTile, SectionCard, StatusPill } from "./Ui.jsx"

const TARGET_LABELS = {
  first_name: "First name",
  last_name: "Last name",
  telephone: "Telephone",
  email: "Email",
  address_line_1: "Address line 1",
  city: "Town or city",
  county: "County",
  postcode: "Postcode",
  country: "Country",
  artists_of_interest: "Artists of interest",
  importance_rating: "Importance rating",
  email_list_status: "On email list",
  email_opt_out: "Email opt-out",
  unsubscribe_date: "Unsubscribe date",
  do_not_contact: "Do not contact",
  general_information: "General information",
  created_at: "Creation date",
  created_by: "Created by",
  updated_at: "Last saved",
  updated_by: "Last saved by",
  tag: "Import as tag",
  legacy_note: "Import as legacy note",
  raw_only: "Preserve as raw source data",
  ignore: "Ignore",
}

function getOutcomeTone(outcome) {
  if (outcome === "create") return "positive"
  if (outcome === "update") return "info"
  if (outcome === "review_required") return "warning"
  if (outcome === "rejected") return "danger"
  return "neutral"
}

function buildOutcomeLabel(outcome) {
  if (outcome === "review_required") return "Review required"
  return humanizeToken(outcome)
}

function buildMatchLabel(match) {
  if (!match) return "New record"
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

export function ContactImportPanel({
  state,
  currentUser,
  authMode,
  onApplyContactImport,
  onReverseContactImport,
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
        preview: buildContactImportPreview({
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
  const contactBatches = [...(state.importBatches || [])]
    .filter((batch) => batch.importType === "contacts")
    .sort((left, right) => new Date(right.uploadedAt) - new Date(left.uploadedAt))
  const openReviewItems = useMemo(() => {
    const importRowsById = new Map((state.importRows || []).map((row) => [row.id, row]))
    const batchesById = new Map((state.importBatches || []).map((batch) => [batch.id, batch]))

    return (state.reviewItems || [])
      .filter((item) => item.reviewType === "contact_duplicate_review" && !item.resolvedAt)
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
    (item) => item.reviewType === "contact_duplicate_review" && !item.resolvedAt
  ).length
  const importDisabledReason =
    preview?.summary.duplicateFile
      ? "This file appears to have been imported already."
      : preview && authMode === "demo" && preview.summary.totalRows > SAFE_DEMO_CONTACT_IMPORT_LIMIT
        ? `This file is larger than the safe browser-only demo limit of ${SAFE_DEMO_CONTACT_IMPORT_LIMIT} rows. Keep using preview for now, then switch on live import after the managed database stage.`
        : ""

  async function handleFileChange(event) {
    const file = event.target.files?.[0]
    setNotice("")
    setFileError("")
    if (!file) return

    try {
      const text = await file.text()
      const parsed = parseCsvText(text)
      setMappings(suggestContactMappings(parsed.headers))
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
      `Import ${preview.summary.totalRows} contact row(s)? This would create ${preview.summary.create} new client record(s), update ${preview.summary.update} existing record(s), leave ${preview.summary.reviewRequired} row(s) flagged for review, and reject ${preview.summary.rejected} row(s).`
    )
    if (!confirmed) return

    await onApplyContactImport(preview)
    setNotice(
      authMode === "supabase"
        ? `Imported ${preview.summary.create} new record(s) and updated ${preview.summary.update} in the live CRM. ${preview.summary.reviewRequired} review row(s) were skipped for now.`
        : `Imported ${preview.summary.create} new record(s) and updated ${preview.summary.update}. ${preview.summary.reviewRequired} row(s) now appear in review items.`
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
      `Remove ${batch?.fileName || "this import file"} from the CRM entirely? Any safe imported records from that file will be reversed.`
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
        title="Import Centre"
        subtitle="First contact-import stage built around Arkley’s actual CSV column shape, with preview and review before anything is confirmed."
      >
        <div className="stack-list">
          <div className="inline-form">
            <label>
              Contact CSV file
              <input accept=".csv,text/csv" onChange={handleFileChange} ref={inputRef} type="file" />
            </label>
          </div>

          <div className="muted-box">
            <strong>Current safe approach</strong>
            <p>
              Use this screen to preview and review mappings first. In live mode, safe create and update rows now save into the managed CRM. Any rows that still need review should be checked before you re-import a cleaned file.
            </p>
          </div>

          {notice ? <div className="inline-alert success">{notice}</div> : null}
          {previewError ? <div className="inline-alert danger">{previewError}</div> : null}
          {importDisabledReason ? <div className="inline-alert danger">{importDisabledReason}</div> : null}
          {preview && preview.summary.update > 0 ? (
            <div className="inline-alert warning">
              This file overlaps with contacts already in the CRM. The preview found {preview.summary.totalRows} row(s), but only {preview.summary.create} would become brand new client record(s). The other {preview.summary.update} row(s) would update existing contacts instead of increasing the client count.
            </div>
          ) : null}

          {preview ? (
            <>
              <div className="metric-grid">
                <MetricTile label="Rows found" value={preview.summary.totalRows} hint={preview.fileName} />
                <MetricTile label="Create" value={preview.summary.create} hint="New people or prospects" />
                <MetricTile label="Update" value={preview.summary.update} hint="Exact email or phone match" />
                <MetricTile
                  label="Needs review"
                  value={preview.summary.reviewRequired}
                  hint="No weak auto-merge"
                  onClick={
                    preview.summary.reviewRequired
                      ? () => scrollToSection(previewReviewRef)
                      : undefined
                  }
                />
                <MetricTile label="Rejected" value={preview.summary.rejected} hint="Invalid or incomplete" />
                <MetricTile
                  label="Open review items"
                  value={unresolvedReviewCount}
                  hint="Across all contact imports"
                  onClick={
                    unresolvedReviewCount
                      ? () => scrollToSection(openReviewQueueRef)
                      : undefined
                  }
                />
              </div>

              <div className="button-row">
                <button
                  className="primary-button"
                  disabled={Boolean(importDisabledReason)}
                  onClick={handleConfirmImport}
                  type="button"
                >
                  {authMode === "supabase" ? "Confirm import into live CRM" : "Confirm import into demo CRM"}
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
              title="No CSV loaded yet"
              description="Choose a contacts CSV to inspect the detected columns, preview outcomes, and review any risky matches."
            />
          )}
        </div>
      </SectionCard>

      {preview ? (
        <SectionCard
          title="Column mapping"
          subtitle="Detected headings are mapped automatically, but you can change any column before confirming the import."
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
                  {CONTACT_IMPORT_TARGETS.map((target) => (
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
            subtitle="These are the contacts the CRM will not confidently merge or import without review."
          >
            {reviewRows.length ? (
              <div className="import-preview-list">
                {reviewRows.slice(0, 16).map((row) => (
                  <article className="import-preview-row" key={`${row.rowNumber}-${row.rowHash}`}>
                    <div className="import-preview-meta">
                      <strong>
                        Row {row.rowNumber} · {getContactImportRowLabel(row)}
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
                description="Every row is either ready to create, ready to update on a strong exact match, or rejected for a clear validation reason."
              />
            )}
          </SectionCard>
        </div>
      ) : null}

      {preview ? (
        <SectionCard
          title="Preview sample"
          subtitle="A quick sample so you can sense-check the import behaviour before confirming anything."
        >
          <div className="import-preview-list">
            {sampleRows.map((row) => (
              <article className="import-preview-row" key={`${row.rowNumber}-${row.rowHash}`}>
                <div className="import-preview-meta">
                  <strong>
                    Row {row.rowNumber} · {getContactImportRowLabel(row)}
                  </strong>
                  <StatusPill tone={getOutcomeTone(row.outcome)}>
                    {buildOutcomeLabel(row.outcome)}
                  </StatusPill>
                </div>
                <p>
                  {row.mappedValues.email || "No email"} · {row.mappedValues.telephone || "No phone"} · Match:{" "}
                  {buildMatchLabel(row.match)}
                </p>
                {row.warnings.length ? <small>{row.warnings.join(" ")}</small> : null}
              </article>
            ))}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Import history"
        subtitle="Every imported file remains visible with counts, duplicate prevention, and cautious reversal when safe."
      >
        {contactBatches.length ? (
          <div className="import-history-list">
            {contactBatches.map((batch) => (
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
                  <StatusPill tone="positive">Create {batch.resultCounts.create}</StatusPill>
                  <StatusPill tone="info">Update {batch.resultCounts.update}</StatusPill>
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
                          `Reverse the created records from ${batch.fileName}? This only works for batches with no automatic updates.`
                        )
                      ) {
                        onReverseContactImport(batch.id)
                      }
                    }}
                    type="button"
                  >
                    Reverse safe batch
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No contact imports yet"
            description="Completed contact imports will appear here once a preview is confirmed."
          />
        )}
      </SectionCard>

      <div ref={openReviewQueueRef}>
        <SectionCard
          title="Open contact review queue"
          subtitle="These are the held-back rows from completed imports. Open a row to inspect it, then either keep that import file as it is or remove the whole file."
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
                        {batch?.fileName || "Imported contacts"} · Row {row.rowNumber} ·{" "}
                        {getContactImportRowLabel(row)}
                      </strong>
                      <p>{item.resolutionNotes || row.errorMessages.join(" ") || "Needs manual review."}</p>
                    </div>
                    <StatusPill tone="warning">Open review</StatusPill>
                  </summary>

                  <div className="review-queue-body">
                    <DataList
                      items={[
                        { label: "Name", value: getContactImportRowLabel(row) },
                        { label: "Email", value: row.mappedValues.email },
                        { label: "Phone", value: row.mappedValues.telephone },
                        { label: "Postcode", value: row.mappedValues.postcode },
                        { label: "Imported file", value: batch?.fileName || "" },
                      ]}
                    />

                    {suggestedClients.length ? (
                      <div className="review-queue-match-list">
                        {suggestedClients.map(({ client, matchType }) => (
                          <div className="muted-box compact" key={`${item.id}-${client.id}-${matchType}`}>
                            <div className="import-preview-meta">
                              <strong>{client.displayName}</strong>
                              <StatusPill tone="info">{humanizeToken(matchType)}</StatusPill>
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
                        <p>This row stayed out of the import because the CRM could not find a safe match.</p>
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
                    {!batch?.canReverseSafely ? (
                      <small>
                        This file updated existing contacts, so full removal is not safe yet. You can still keep it as it is.
                      </small>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No open contact review items"
              description="Any contact rows held back from import will appear here once a CSV has been confirmed."
            />
          )}
        </SectionCard>
      </div>
    </>
  )
}
