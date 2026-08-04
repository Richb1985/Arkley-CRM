import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { buildOpportunityView } from "../../domain/crm/state.js"
import {
  getOpportunityTrafficLightMeta,
  OPPORTUNITY_TRAFFIC_LIGHT_OPTIONS,
} from "../../domain/crm/opportunityTrafficLight.js"
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getInitials,
  humanizeToken,
  relativeLabel,
} from "../../domain/crm/utils.js"
import {
  DataList,
  EmptyState,
  MetricTile,
  PageHeader,
  SectionCard,
  StatusPill,
  TimelineList,
  WarningList,
} from "./Ui.jsx"
import { OPPORTUNITY_STATUSES } from "../../domain/crm/constants.js"

const FILTER_OPTIONS = [
  { id: "all", label: "All opportunities" },
  { id: "urgent", label: "Urgent" },
  { id: "due_today", label: "Due today" },
  { id: "offer_sent", label: "Offer sent" },
  { id: "needs_review", label: "Needs review" },
]

const SORT_OPTIONS = [
  { id: "importance", label: "Importance" },
  { id: "follow_up_soonest", label: "Follow-up date" },
  { id: "recent_activity", label: "Recent activity" },
  { id: "client_name", label: "Client name" },
]

const OPPORTUNITY_PANEL_BUTTONS = [
  { id: "context", label: "Why now" },
  { id: "reach", label: "Reach out" },
  { id: "note", label: "Add note" },
  { id: "follow_up", label: "Follow-up" },
  { id: "timeline", label: "Timeline" },
  { id: "warnings", label: "Warnings" },
]

function fromLocalDateTimeInput(value) {
  if (!value) return ""
  return new Date(value).toISOString()
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
  }
}

function isDueToday(value) {
  if (!value) return false
  const date = new Date(value)
  const now = new Date()
  return date.toDateString() === now.toDateString()
}

function getStatusTone(status) {
  if (status === "interested" || status === "offer_sent" || status === "sold") return "positive"
  if (status === "follow_up_later") return "warning"
  if (status === "no_response" || status === "closed" || status === "not_interested") return "neutral"
  return "info"
}

function getOpportunityDueDate(opportunity) {
  return opportunity.nextFollowUp?.dueAt || opportunity.client.nextFollowUpAt || opportunity.leadDate || ""
}

function getOpportunityBudgetLabel(opportunity) {
  const hasMin = opportunity.estimatedBudgetMin !== null && opportunity.estimatedBudgetMin !== undefined
  const hasMax = opportunity.estimatedBudgetMax !== null && opportunity.estimatedBudgetMax !== undefined

  if (hasMin && hasMax) {
    return `${formatCurrency(opportunity.estimatedBudgetMin)} - ${formatCurrency(opportunity.estimatedBudgetMax)}`
  }

  if (hasMin) return `From ${formatCurrency(opportunity.estimatedBudgetMin)}`
  if (hasMax) return `Up to ${formatCurrency(opportunity.estimatedBudgetMax)}`
  return "Not set"
}

function getOpportunityRowCategory(opportunity) {
  const dueAt = getOpportunityDueDate(opportunity)
  if (dueAt && new Date(dueAt) <= new Date()) return "urgent"
  return opportunity.priorityBucket || "medium"
}

function opportunityNeedsReview(opportunity) {
  return opportunity.client.warnings.some(
    (warning) => warning.tone === "warning" || warning.tone === "danger"
  )
}

function matchesSearch(opportunity, query) {
  if (!query) return true
  const haystack = [
    opportunity.client.displayName,
    opportunity.owner?.name,
    opportunity.title,
    opportunity.relatedArtist,
    opportunity.relatedArtwork,
    opportunity.reasonSummary,
    opportunity.nextFollowUp?.reason,
    opportunity.signals.map((signal) => signal.explanation).join(" "),
  ]
    .join(" ")
    .toLowerCase()

  return haystack.includes(query)
}

function getVisibleOpportunities(items, selectedFilter, query) {
  return items.filter((opportunity) => {
    if (!matchesSearch(opportunity, query)) return false
    if (selectedFilter === "urgent") return getOpportunityRowCategory(opportunity) === "urgent"
    if (selectedFilter === "due_today") return isDueToday(getOpportunityDueDate(opportunity))
    if (selectedFilter === "offer_sent") return opportunity.status === "offer_sent"
    if (selectedFilter === "needs_review") return opportunityNeedsReview(opportunity)
    return true
  })
}

function sortOpportunities(items, sortKey) {
  return [...items].sort((left, right) => {
    if (sortKey === "follow_up_soonest") {
      return new Date(getOpportunityDueDate(left)) - new Date(getOpportunityDueDate(right))
    }

    if (sortKey === "recent_activity") {
      return new Date(right.leadDate || 0) - new Date(left.leadDate || 0)
    }

    if (sortKey === "client_name") {
      return left.client.displayName.localeCompare(right.client.displayName)
    }

    const leftImportance = Number(left.client.importanceRating || 0)
    const rightImportance = Number(right.client.importanceRating || 0)
    if (leftImportance !== rightImportance) return rightImportance - leftImportance

    return new Date(getOpportunityDueDate(left)) - new Date(getOpportunityDueDate(right))
  })
}

function StageBadge({ status }) {
  return <span className={`stage-badge ${getStatusTone(status)}`}>{humanizeToken(status).toUpperCase()}</span>
}

function OpportunityToolbar({
  filteredCount,
  selectedFilter,
  onFilterChange,
  sortBy,
  onSortChange,
  query,
  onQueryChange,
}) {
  return (
    <div className="pipeline-toolbar compact">
      <div className="pipeline-toolbar-left">
        <div className="pipeline-found">
          <strong>{filteredCount}</strong>
          <span>{selectedFilter === "all" ? "opportunity records" : "matching opportunities"}</span>
        </div>

        <div className="pipeline-filter-tabs">
          {FILTER_OPTIONS.map((option) => (
            <button
              className={`pipeline-filter-tab ${selectedFilter === option.id ? "active" : ""}`}
              key={option.id}
              onClick={() => onFilterChange(option.id)}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pipeline-toolbar-right">
        <label className="pipeline-sort">
          <span>Sort</span>
          <select value={sortBy} onChange={(event) => onSortChange(event.target.value)}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="pipeline-search">
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search client, artist, artwork, notes"
          />
        </label>
      </div>
    </div>
  )
}

function OpportunityArtworkPreview({ opportunity }) {
  if (opportunity.artworkImageUrl) {
    return <img alt={opportunity.relatedArtwork || opportunity.title} src={opportunity.artworkImageUrl} />
  }

  return <div className="opportunity-image-fallback">No artwork image yet</div>
}

function getFollowUpTone(status) {
  if (status === "completed") return "positive"
  if (status === "cancelled") return "neutral"
  if (status === "due") return "warning"
  return "info"
}

function OpportunityExpandedDetails({
  opportunity,
  currentUser,
  usersById,
  onAddNote,
  onCreateFollowUp,
  onUpdateStatus,
  onUpdateTrafficLight,
  onReassign,
  onCompleteFollowUp,
  onOpenClient,
  onMarkDeadLead,
  onPermanentlyDeleteOpportunity,
  state,
}) {
  const [activePanel, setActivePanel] = useState("")
  const [noteValue, setNoteValue] = useState("")
  const [followUpDate, setFollowUpDate] = useState("")
  const [followUpReason, setFollowUpReason] = useState("")
  const [copyFeedback, setCopyFeedback] = useState("")
  const panelAreaRef = useRef(null)

  useEffect(() => {
    if (!activePanel) return

    function handlePointerDown(event) {
      if (panelAreaRef.current?.contains(event.target)) return
      setActivePanel("")
    }

    document.addEventListener("pointerdown", handlePointerDown)
    return () => document.removeEventListener("pointerdown", handlePointerDown)
  }, [activePanel])

  async function handleCopy(text) {
    await copyText(text)
    setCopyFeedback("Draft copied.")
    window.setTimeout(() => setCopyFeedback(""), 1500)
  }

  function handleNote(event) {
    event.preventDefault()
    if (!noteValue.trim()) return
    onAddNote({
      clientId: opportunity.client.id,
      opportunityId: opportunity.id,
      summary: noteValue,
      createdByUserId: currentUser.id,
    })
    setNoteValue("")
  }

  function handleFollowUp(event) {
    event.preventDefault()
    if (!followUpDate || !followUpReason.trim()) return
    onCreateFollowUp({
      clientId: opportunity.client.id,
      opportunityId: opportunity.id,
      ownerUserId: opportunity.ownerUserId,
      dueAt: fromLocalDateTimeInput(followUpDate),
      method: opportunity.client.preferredContactMethod,
      reason: followUpReason.trim(),
      createdByUserId: currentUser.id,
    })
    setFollowUpDate("")
    setFollowUpReason("")
  }

  function handleMarkDeadLead() {
    const defaultReason = `Showed interest in ${opportunity.relatedArtist || opportunity.title || "this work"}, but did not go ahead for now.`
    const reason = window.prompt("Why is this becoming a dead lead?", defaultReason)
    if (reason === null) return

    const confirmed = window.confirm(
      `Mark ${opportunity.client.displayName} as a dead lead for this opportunity? This removes it from the active pipeline but keeps the full history on file.`
    )
    if (!confirmed) return

    onMarkDeadLead(opportunity.id, reason.trim() || defaultReason)
  }

  function handlePermanentlyDeleteOpportunity() {
    const typedConfirmation = window.prompt(
      `Type DELETE to permanently erase this opportunity for ${opportunity.client.displayName}. This removes the opportunity, its signals, follow-ups, and timeline entries from the CRM.`
    )
    if (typedConfirmation === null) return

    if (typedConfirmation.trim().toUpperCase() !== "DELETE") {
      window.alert("Permanent delete cancelled. Type DELETE exactly if you want to remove this opportunity.")
      return
    }

    onPermanentlyDeleteOpportunity(opportunity.id)
  }

  function renderActivePanel() {
    const trafficLightMeta = getOpportunityTrafficLightMeta(opportunity.trafficLight)

    if (activePanel === "context") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Why this is live now</h2>
              <p>These are the reasons this record belongs in the live pipeline rather than the dashboard queue.</p>
            </div>
          </div>

          <div className="hero-panel">
            <OpportunityArtworkPreview opportunity={opportunity} />
            <div className="hero-panel-copy">
              <div className="chip-row">
                <StageBadge status={opportunity.status} />
                <StatusPill tone={trafficLightMeta.tone}>{trafficLightMeta.label}</StatusPill>
                <StatusPill tone={getOpportunityRowCategory(opportunity) === "urgent" ? "danger" : "info"}>
                  {getOpportunityRowCategory(opportunity)}
                </StatusPill>
                {opportunity.relatedArtist ? (
                  <StatusPill tone="neutral">{opportunity.relatedArtist}</StatusPill>
                ) : null}
              </div>

              <h3>{opportunity.relatedArtwork || opportunity.title}</h3>
              <p>{opportunity.reasonSummary}</p>

              <div className="two-column-grid">
                <div className="muted-box compact">
                  <DataList
                    items={[
                      { label: "Source", value: humanizeToken(opportunity.sourceType) },
                      { label: "Workflow", value: humanizeToken(opportunity.workflowStage) },
                      { label: "Lead date", value: formatDateTime(opportunity.leadDate) },
                      { label: "Budget", value: getOpportunityBudgetLabel(opportunity) },
                    ]}
                  />
                </div>

                <div className="muted-box compact">
                  <DataList
                    items={[
                      { label: "Client", value: opportunity.client.displayName },
                      { label: "Importance", value: opportunity.client.importanceRating || "—" },
                      {
                        label: "Last personal contact",
                        value: formatDate(opportunity.client.lastPersonalContactAt),
                      },
                      {
                        label: "Next follow-up",
                        value: opportunity.nextFollowUp?.dueAt
                          ? formatDateTime(opportunity.nextFollowUp.dueAt)
                          : "Not scheduled",
                      },
                    ]}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="stack-list compact">
            {opportunity.signals.length ? (
              opportunity.signals.map((signal) => (
                <div className="muted-box compact" key={signal.id}>
                  <strong>{humanizeToken(signal.type)}</strong>
                  <small>
                    {signal.occurredAt ? formatDateTime(signal.occurredAt) : "Date and time not recorded"}
                    {signal.sourceSystem ? ` · ${humanizeToken(signal.sourceSystem)}` : ""}
                  </small>
                  <p>{signal.explanation}</p>
                </div>
              ))
            ) : (
              <div className="muted-box compact">
                <strong>No signal detail recorded yet</strong>
                <p>The opportunity is live, but the signal explanation has not been filled in yet.</p>
              </div>
            )}
          </div>
        </section>
      )
    }

    if (activePanel === "reach") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Reach out</h2>
              <p>Use these prepared drafts for the live conversation with this client.</p>
            </div>
          </div>

          <div className="opportunity-message-grid">
            <div className="message-card">
              <h3>WhatsApp</h3>
              <p>{opportunity.draftMessages.whatsapp}</p>
              <div className="button-row">
                {opportunity.whatsappUrl ? (
                  <a className="primary-button" href={opportunity.whatsappUrl} rel="noreferrer" target="_blank">
                    Open WhatsApp
                  </a>
                ) : null}
                <button
                  className="secondary-button"
                  onClick={() => handleCopy(opportunity.draftMessages.whatsapp)}
                  type="button"
                >
                  Copy draft
                </button>
              </div>
            </div>

            <div className="message-card">
              <h3>Email</h3>
              <p>
                <strong>{opportunity.draftMessages.emailSubject}</strong>
              </p>
              <p>{opportunity.draftMessages.emailBody}</p>
              <div className="button-row">
                {opportunity.emailUrl ? (
                  <a className="primary-button" href={opportunity.emailUrl}>
                    Open email
                  </a>
                ) : null}
                <button
                  className="secondary-button"
                  onClick={() => handleCopy(opportunity.draftMessages.emailBody)}
                  type="button"
                >
                  Copy body
                </button>
              </div>
            </div>

            <div className="message-card">
              <h3>Text and phone</h3>
              <p>{opportunity.draftMessages.sms}</p>
              <div className="button-row">
                {opportunity.callUrl ? (
                  <a className="primary-button" href={opportunity.callUrl}>
                    Call client
                  </a>
                ) : null}
                <button
                  className="secondary-button"
                  onClick={() => handleCopy(opportunity.draftMessages.sms)}
                  type="button"
                >
                  Copy text
                </button>
              </div>
            </div>
          </div>

          {copyFeedback ? <div className="inline-alert success">{copyFeedback}</div> : null}
        </section>
      )
    }

    if (activePanel === "note") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Add note</h2>
              <p>Capture what the client said or what you sent, without burying the record in long text.</p>
            </div>
          </div>

          <form className="inline-form" onSubmit={handleNote}>
            <textarea
              rows={4}
              value={noteValue}
              onChange={(event) => setNoteValue(event.target.value)}
              placeholder="Example: Client asked for a second image and wants a call tomorrow afternoon."
            />
            <button className="primary-button" type="submit">
              Save note
            </button>
          </form>
        </section>
      )
    }

    if (activePanel === "follow_up") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Follow-up</h2>
              <p>Keep the live pipeline tidy by leaving every opportunity with a clear next step.</p>
            </div>
          </div>

          <div className="stack-list compact">
            {opportunity.followUps.length ? (
              opportunity.followUps.map((followUp) => (
                <div className="muted-box compact" key={followUp.id}>
                  <div className="opportunity-followup-row">
                    <div>
                      <strong>{followUp.reason}</strong>
                      <p>
                        {formatDateTime(followUp.dueAt)} · {humanizeToken(followUp.method)}
                      </p>
                    </div>
                    <StatusPill tone={getFollowUpTone(followUp.status)}>
                      {humanizeToken(followUp.status)}
                    </StatusPill>
                  </div>
                </div>
              ))
            ) : (
              <div className="muted-box compact">
                <strong>No follow-up is scheduled yet</strong>
                <p>Create one here so this opportunity always has a clear next move.</p>
              </div>
            )}
          </div>

          <form className="inline-form" onSubmit={handleFollowUp}>
            <label>
              Due date and time
              <input
                type="datetime-local"
                value={followUpDate}
                onChange={(event) => setFollowUpDate(event.target.value)}
              />
            </label>
            <label>
              Reason
              <textarea
                rows={3}
                value={followUpReason}
                onChange={(event) => setFollowUpReason(event.target.value)}
                placeholder="Example: Send the final image set and ask whether a viewing would help."
              />
            </label>
            <button className="primary-button" type="submit">
              Create follow-up
            </button>
          </form>
        </section>
      )
    }

    if (activePanel === "timeline") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Timeline</h2>
              <p>Manual notes and system activity for this client and opportunity together.</p>
            </div>
          </div>

          <TimelineList
            events={opportunity.client.timeline.filter(
              (event) => event.opportunityId === opportunity.id || !event.opportunityId
            )}
            usersById={usersById}
          />
        </section>
      )
    }

    if (activePanel === "warnings") {
      return (
        <section className="section-card client-active-panel opportunity-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Warnings and contact paths</h2>
              <p>Check restrictions first, then use the contact routes already on file.</p>
            </div>
          </div>

          <div className="two-column-grid">
            <WarningList warnings={opportunity.client.warnings} />

            <div className="stack-list compact">
              <div className="muted-box compact">
                <strong>Contact methods on record</strong>
                <div className="chip-row">
                  {opportunity.client.contactMethods.length ? (
                    opportunity.client.contactMethods.map((item) => (
                      <span className="contact-chip" key={item.id}>
                        <strong>{humanizeToken(item.type)}</strong> {item.value}
                      </span>
                    ))
                  ) : (
                    <span className="admin-inline-note">No contact methods recorded.</span>
                  )}
                </div>
              </div>

              <div className="muted-box compact">
                <strong>Client context</strong>
                <p>
                  {humanizeToken(opportunity.client.type)} · Preferred method{" "}
                  {humanizeToken(opportunity.client.preferredContactMethod) || "not set"} · Last personal
                  contact {formatDate(opportunity.client.lastPersonalContactAt)}
                </p>
              </div>
            </div>
          </div>
        </section>
      )
    }

    return null
  }

  return (
    <div className="opportunity-inline-panel">
      <section className="section-card client-summary-card opportunity-summary-card">
        <div className="client-summary-meta opportunity-summary-meta">
          <span>Client : {opportunity.client.displayName}</span>
          <span>Owner : {opportunity.owner?.name || "Unassigned"}</span>
          <span>Source : {humanizeToken(opportunity.sourceType)}</span>
          <span>Next follow-up : {relativeLabel(opportunity.nextFollowUp?.dueAt)}</span>
        </div>

        <div className="opportunity-summary-header">
          <div className="hero-panel-copy">
            <div className="chip-row">
              <StageBadge status={opportunity.status} />
              <StatusPill tone={getOpportunityTrafficLightMeta(opportunity.trafficLight).tone}>
                {getOpportunityTrafficLightMeta(opportunity.trafficLight).label}
              </StatusPill>
              <StatusPill tone={getOpportunityRowCategory(opportunity) === "urgent" ? "danger" : "info"}>
                {getOpportunityRowCategory(opportunity)}
              </StatusPill>
              {opportunity.relatedArtist ? (
                <StatusPill tone="neutral">{opportunity.relatedArtist}</StatusPill>
              ) : null}
            </div>

            <h3>{opportunity.relatedArtwork || opportunity.title}</h3>
            <p>{opportunity.reasonSummary}</p>
          </div>

          <div className="opportunity-inline-controls">
            <select
              className="inline-select"
              value={opportunity.trafficLight}
              onChange={(event) =>
                onUpdateTrafficLight(opportunity.id, event.target.value)
              }
            >
              {OPPORTUNITY_TRAFFIC_LIGHT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} · {option.description}
                </option>
              ))}
            </select>

            <select
              className="inline-select"
              value={opportunity.status}
              onChange={(event) => onUpdateStatus(opportunity.id, event.target.value)}
            >
              {OPPORTUNITY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {humanizeToken(status)}
                </option>
              ))}
            </select>

            <select
              className="inline-select"
              value={opportunity.ownerUserId}
              onChange={(event) => onReassign(opportunity.id, event.target.value)}
            >
              {state.users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>

            {opportunity.nextFollowUp ? (
              <button
                className="primary-button"
                onClick={() =>
                  onCompleteFollowUp(opportunity.nextFollowUp.id, "Personal follow-up completed.")
                }
                type="button"
              >
                Complete follow-up
              </button>
            ) : null}
          </div>
        </div>

        <div className="summary-bar opportunity-summary-bar">
          <div>
            <span>Lead date</span>
            <strong>{formatDateTime(opportunity.leadDate)}</strong>
          </div>
          <div>
            <span>Budget</span>
            <strong>{getOpportunityBudgetLabel(opportunity)}</strong>
          </div>
          <div>
            <span>Preferred contact</span>
            <strong>{humanizeToken(opportunity.client.preferredContactMethod) || "Not set"}</strong>
          </div>
          <div>
            <span>Last personal contact</span>
            <strong>{formatDate(opportunity.client.lastPersonalContactAt)}</strong>
          </div>
        </div>

        <div className="button-row opportunity-primary-actions">
          {opportunity.whatsappUrl ? (
            <a className="primary-button" href={opportunity.whatsappUrl} rel="noreferrer" target="_blank">
              WhatsApp
            </a>
          ) : null}
          {opportunity.emailUrl ? (
            <a className="secondary-button" href={opportunity.emailUrl}>
              Email
            </a>
          ) : null}
          {opportunity.callUrl ? (
            <a className="secondary-button" href={opportunity.callUrl}>
              Call
            </a>
          ) : null}
          <button className="ghost-button" onClick={() => onOpenClient(opportunity.client.id)} type="button">
            Client record
          </button>
          <button className="ghost-button" onClick={handleMarkDeadLead} type="button">
            Mark dead lead
          </button>
          <button
            className="ghost-button danger-button"
            onClick={handlePermanentlyDeleteOpportunity}
            type="button"
          >
            Permanent delete
          </button>
          {opportunity.artworkLink ? (
            <a className="ghost-button" href={opportunity.artworkLink} rel="noreferrer" target="_blank">
              Shopify link
            </a>
          ) : null}
        </div>
      </section>

      <div className="client-panel-strip opportunity-panel-strip" ref={panelAreaRef}>
        <div className="client-panel-buttons" role="tablist" aria-label="Opportunity detail sections">
          {OPPORTUNITY_PANEL_BUTTONS.map((panel) => (
            <button
              aria-pressed={activePanel === panel.id}
              className={`client-panel-button ${activePanel === panel.id ? "active" : ""}`}
              key={panel.id}
              onClick={() => setActivePanel((current) => (current === panel.id ? "" : panel.id))}
              type="button"
            >
              {panel.label}
            </button>
          ))}
        </div>

        {renderActivePanel()}
      </div>
    </div>
  )
}

export function OpportunitiesPage({
  state,
  currentUser,
  opportunities,
  selectedOpportunityId,
  onSelectOpportunity,
  onUpdateStatus,
  onUpdateTrafficLight,
  onCompleteFollowUp,
  onCreateFollowUp,
  onAddNote,
  onReassign,
  onOpenClient,
  onMarkDeadLead,
  onPermanentlyDeleteOpportunity,
}) {
  const [selectedFilter, setSelectedFilter] = useState("all")
  const [sortBy, setSortBy] = useState("importance")
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query.trim().toLowerCase())
  const usersById = Object.fromEntries(state.users.map((user) => [user.id, user]))

  const opportunityViews = useMemo(
    () => opportunities.map((opportunity) => buildOpportunityView(state, opportunity.id)).filter(Boolean),
    [opportunities, state]
  )
  const filteredOpportunities = useMemo(
    () => getVisibleOpportunities(opportunityViews, selectedFilter, deferredQuery),
    [deferredQuery, opportunityViews, selectedFilter]
  )
  const sortedOpportunities = useMemo(
    () => sortOpportunities(filteredOpportunities, sortBy),
    [filteredOpportunities, sortBy]
  )

  useEffect(() => {
    if (!selectedOpportunityId) return
    if (sortedOpportunities.some((opportunity) => opportunity.id === selectedOpportunityId)) return
    onSelectOpportunity("")
  }, [onSelectOpportunity, selectedOpportunityId, sortedOpportunities])

  const selectedOpportunity = selectedOpportunityId
    ? buildOpportunityView(state, selectedOpportunityId)
    : null

  const urgentCount = opportunityViews.filter(
    (opportunity) => getOpportunityRowCategory(opportunity) === "urgent"
  ).length
  const dueTodayCount = opportunityViews.filter((opportunity) =>
    isDueToday(getOpportunityDueDate(opportunity))
  ).length
  const offerSentCount = opportunityViews.filter((opportunity) => opportunity.status === "offer_sent").length
  const reviewCount = opportunityViews.filter((opportunity) => opportunityNeedsReview(opportunity)).length

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Opportunities"
        title="Interested leads and live sales follow-through"
        description="Use opportunities for people from the dashboard who have now been contacted and come back showing real interest. This is the clean working pipeline for genuine live conversations."
      />

      <div className="metric-grid">
        <MetricTile label="Live now" value={opportunityViews.length} hint="Active pipeline records" />
        <MetricTile label="Urgent" value={urgentCount} hint="Needs attention first" />
        <MetricTile label="Due today" value={dueTodayCount} hint="Scheduled follow-up today" />
        <MetricTile label="Offer sent" value={offerSentCount} hint="Waiting on a decision" />
        <MetricTile label="Needs review" value={reviewCount} hint="Warnings or restrictions" />
      </div>

      <SectionCard
        title="Opportunity pipeline"
        subtitle="People in here have already been contacted and shown interest. Click a row, then open the exact working panel you need."
      >
        <OpportunityToolbar
          filteredCount={sortedOpportunities.length}
          selectedFilter={selectedFilter}
          onFilterChange={setSelectedFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          query={query}
          onQueryChange={setQuery}
        />

        {!sortedOpportunities.length ? (
          <EmptyState
            title="No active opportunities in this view"
            description="Try widening the filters or move an interested lead into the pipeline from the dashboard."
          />
        ) : (
          <div className="opportunity-work-table">
            <div className="opportunity-work-table-head">
              <span>Contact</span>
              <span>Follow-up</span>
              <span>Owner</span>
              <span>Source</span>
              <span>Stage</span>
              <span>Next step</span>
            </div>

            <div className="opportunity-work-table-body">
              {sortedOpportunities.map((opportunity) => {
                const isSelected = opportunity.id === selectedOpportunityId
                const rowCategory = getOpportunityRowCategory(opportunity)
                const trafficLightMeta = getOpportunityTrafficLightMeta(opportunity.trafficLight)

                return (
                  <div className="opportunity-work-row-group" key={opportunity.id}>
                    <article
                      className={`opportunity-work-row minimal ${trafficLightMeta.rowClass} ${isSelected ? "selected" : ""}`}
                      onClick={() => onSelectOpportunity(isSelected ? "" : opportunity.id)}
                    >
                      <span className={`priority-stripe ${rowCategory}`} aria-hidden="true" />

                      <div className="opportunity-work-cell compact contact" data-label="Contact">
                        <div className="pipeline-avatar small">
                          {getInitials(opportunity.client.displayName)}
                        </div>
                        <div className="pipeline-contact-copy compact">
                          <strong>{opportunity.client.displayName}</strong>
                          <span>
                            {opportunity.relatedArtist || "General interest"} ·{" "}
                            {humanizeToken(opportunity.client.type)}
                          </span>
                        </div>
                      </div>

                      <div className="opportunity-work-cell compact" data-label="Follow-up">
                        <strong>{relativeLabel(getOpportunityDueDate(opportunity))}</strong>
                        <small>{formatDate(getOpportunityDueDate(opportunity))}</small>
                      </div>

                      <div className="opportunity-work-cell compact" data-label="Owner">
                        <strong>{opportunity.owner?.name || "Unassigned"}</strong>
                        <small>Rating {opportunity.client.importanceRating || "—"}</small>
                      </div>

                      <div className="opportunity-work-cell compact" data-label="Source">
                        <strong>{humanizeToken(opportunity.sourceType)}</strong>
                        <small>{opportunity.relatedArtwork || opportunity.title}</small>
                      </div>

                      <div className="opportunity-work-cell compact" data-label="Stage">
                        <StageBadge status={opportunity.status} />
                        <small>{trafficLightMeta.label}</small>
                      </div>

                      <div className="opportunity-work-cell compact" data-label="Next step">
                        <strong>{opportunity.nextFollowUp?.reason || opportunity.reasonSummary}</strong>
                        <small>{opportunity.signals[0]?.explanation || "Expand to work this opportunity"}</small>
                      </div>
                    </article>

                    {isSelected && selectedOpportunity ? (
                      <div className="opportunity-inline-row">
                        <OpportunityExpandedDetails
                          key={selectedOpportunity.id}
                          opportunity={selectedOpportunity}
                          currentUser={currentUser}
                          usersById={usersById}
                          onAddNote={onAddNote}
                          onCreateFollowUp={onCreateFollowUp}
                          onUpdateStatus={onUpdateStatus}
                          onUpdateTrafficLight={onUpdateTrafficLight}
                          onReassign={onReassign}
                          onCompleteFollowUp={onCompleteFollowUp}
                          onOpenClient={onOpenClient}
                          onMarkDeadLead={onMarkDeadLead}
                          onPermanentlyDeleteOpportunity={onPermanentlyDeleteOpportunity}
                          state={state}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
