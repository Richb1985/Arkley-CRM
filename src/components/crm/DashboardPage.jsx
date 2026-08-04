import { useDeferredValue, useEffect, useMemo, useState } from "react"
import {
  buildArtistClientSuggestions,
  buildClientList,
  buildClientView,
  getClientWarnings,
} from "../../domain/crm/state.js"
import { EmptyState, MetricTile, PageHeader, SectionCard, StatusPill } from "./Ui.jsx"
import {
  addDays,
  formatDate,
  formatDateTime,
  formatCurrency,
  getInitials,
  humanizeToken,
  relativeLabel,
} from "../../domain/crm/utils.js"
import {
  CLIENT_PANEL_BUTTONS,
  ClientExpandedDetails,
  getClientPanelStorageKey,
  getDefaultClientPanelOrder,
  normalizeClientPanelOrder,
} from "./ClientsPage.jsx"
import {
  fetchArtworkPreview,
  getArtworkArtist,
  getArtworkDetailLine,
  getArtworkDisplayTitle,
} from "../../lib/artworkLinkPreview.js"
import { WhatsAppCampaignComposer } from "./WhatsAppCampaignComposer.jsx"

const FILTER_OPTIONS = [
  { id: "all", label: "All contacts" },
  { id: "urgent", label: "Urgent" },
  { id: "due_today", label: "Due today" },
  { id: "follow_up", label: "Follow-ups" },
  { id: "needs_review", label: "Needs review" },
]

const SORT_OPTIONS = [
  { id: "contact_order", label: "Contact order" },
  { id: "follow_up_soonest", label: "Follow-up date" },
  { id: "recent_signal", label: "Recent activity" },
  { id: "client_name", label: "Client name" },
]

const CATEGORY_RANK = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

const TYPE_RANK = {
  follow_up: 0,
  lead: 1,
}

function isDueToday(value) {
  if (!value) return false
  const date = new Date(value)
  const now = new Date()
  return date.toDateString() === now.toDateString()
}

function queueNeedsReview(item) {
  return item.warnings.some((warning) => warning.tone === "warning" || warning.tone === "danger")
}

function getFollowUpCategory(followUp) {
  const dueAt = new Date(followUp.dueAt)
  const now = new Date()

  if (dueAt <= now) return "urgent"
  if (isDueToday(followUp.dueAt)) return "high"
  return "medium"
}

function matchesQueueSearch(item, query) {
  if (!query) return true

  const haystack = [
    item.clientName,
    item.ownerName,
    item.relatedArtist,
    item.relatedArtwork,
    item.reasonTitle,
    item.reasonSummary,
    item.routeTitle,
    item.routeSummary,
    item.nextStepTitle,
    item.nextStepSummary,
  ]
    .join(" ")
    .toLowerCase()

  return haystack.includes(query)
}

function getVisibleQueueItems(items, selectedFilter, query) {
  return items.filter((item) => {
    if (!matchesQueueSearch(item, query)) return false

    if (selectedFilter === "urgent") return item.category === "urgent"
    if (selectedFilter === "due_today") return isDueToday(item.dueAt)
    if (selectedFilter === "follow_up") return item.type === "follow_up"
    if (selectedFilter === "needs_review") return queueNeedsReview(item)

    return true
  })
}

function sortQueueItems(items, sortKey) {
  return [...items].sort((left, right) => {
    const dueComparison = new Date(left.dueAt || 0) - new Date(right.dueAt || 0)

    if (sortKey === "follow_up_soonest") {
      if (dueComparison !== 0) return dueComparison
      return left.clientName.localeCompare(right.clientName)
    }

    if (sortKey === "recent_signal") {
      const recentComparison = new Date(right.referenceAt || 0) - new Date(left.referenceAt || 0)
      if (recentComparison !== 0) return recentComparison
      return dueComparison
    }

    if (sortKey === "client_name") {
      const nameComparison = left.clientName.localeCompare(right.clientName)
      if (nameComparison !== 0) return nameComparison
      return dueComparison
    }

    if (left.priorityRank !== right.priorityRank) {
      return left.priorityRank - right.priorityRank
    }

    if (left.typeRank !== right.typeRank) {
      return left.typeRank - right.typeRank
    }

    if (dueComparison !== 0) {
      return dueComparison
    }

    if (left.signalStrengthRank !== right.signalStrengthRank) {
      return left.signalStrengthRank - right.signalStrengthRank
    }

    return left.clientName.localeCompare(right.clientName)
  })
}

function createLeadQueueItem(item) {
  return {
    id: `lead-${item.id}`,
    type: "lead",
    section: "leads",
    rowId: item.id,
    clientId: item.clientId,
    opportunityId: item.opportunityId,
    clientName: item.clientName,
    clientType: item.clientType,
    ownerName: item.ownerName,
    ownerUserId: item.ownerUserId,
    importanceRating: item.importanceRating || "",
    relatedArtist: item.relatedArtist,
    relatedArtwork: item.relatedArtwork,
    dueAt: item.dueAt,
    lastContactAt: item.lastContactAt,
    referenceAt: item.leadDate || item.dueAt,
    warnings: item.warnings,
    category: item.category,
    priorityRank: item.priorityRank,
    signalStrengthRank: item.signalStrengthRank,
    typeRank: TYPE_RANK.lead,
    title: item.title,
    status: item.status,
    sourceLabel: item.sourceLabel,
    reasonTitle: item.explanation || item.reasonSummary || item.title,
    reasonSummary: [item.sourceLabel, item.title, item.leadDate ? formatDateTime(item.leadDate) : ""]
      .filter(Boolean)
      .join(" · "),
    routeTitle: humanizeToken(item.preferredContactMethod) || "No preference recorded",
    routeSummary: [humanizeToken(item.status), item.relatedArtist || "General interest"].filter(Boolean).join(" · "),
    nextStepTitle: item.recommendedAction,
    nextStepSummary: item.reasonSummary || "Expand the row to reach out and update the lead.",
    whatsappUrl: item.whatsappUrl,
    emailUrl: item.emailUrl,
    callUrl: item.callUrl,
  }
}

function createFollowUpQueueItem(followUp, warnings) {
  const category = getFollowUpCategory(followUp)
  const preferredContact = humanizeToken(followUp.client?.preferredContactMethod)
  const opportunityTitle = followUp.opportunity?.title || "General follow-up"
  const opportunityReason = followUp.opportunity?.reasonSummary || "Scheduled personal follow-up."

  return {
    id: `follow-up-${followUp.id}`,
    type: "follow_up",
    section: "followups",
    rowId: followUp.id,
    clientId: followUp.clientId,
    opportunityId: followUp.opportunityId,
    clientName: followUp.client?.displayName || "Unknown client",
    clientType: followUp.client?.type || "",
    ownerName: followUp.owner?.name || "Unassigned",
    ownerUserId: followUp.ownerUserId,
    importanceRating: followUp.client?.importanceRating || "",
    relatedArtist: followUp.opportunity?.relatedArtist || "",
    relatedArtwork: followUp.opportunity?.relatedArtwork || "",
    dueAt: followUp.dueAt,
    lastContactAt: followUp.client?.lastPersonalContactAt || "",
    referenceAt: followUp.createdAt || followUp.dueAt,
    warnings,
    category,
    priorityRank: CATEGORY_RANK[category],
    signalStrengthRank: -1,
    typeRank: TYPE_RANK.follow_up,
    title: opportunityTitle,
    status: "due",
    sourceLabel: "Due follow-up",
    reasonTitle: followUp.reason,
    reasonSummary: ["Due follow-up", humanizeToken(followUp.method), opportunityTitle]
      .filter(Boolean)
      .join(" · "),
    routeTitle: humanizeToken(followUp.method),
    routeSummary: preferredContact ? `Preferred ${preferredContact}` : opportunityReason,
    nextStepTitle: "Complete due follow-up",
    nextStepSummary: opportunityReason,
  }
}

function buildContactQueue(state, dashboardItems, followUps) {
  const leadItems = dashboardItems.map((item) => createLeadQueueItem(item))
  const followUpItems = followUps.map((followUp) =>
    createFollowUpQueueItem(followUp, getClientWarnings(state, followUp.clientId))
  )
  return [...followUpItems, ...leadItems]
}

function PriorityStripe({ category }) {
  return <span className={`priority-stripe ${category}`} aria-hidden="true" />
}

function createEmptyOpportunityForm() {
  return {
    title: "",
    reasonSummary: "",
    trafficLight: "amber",
    relatedArtist: "",
    relatedArtwork: "",
    sourceType: "manual",
    estimatedBudgetMin: "",
    estimatedBudgetMax: "",
    initialFollowUpAt: "",
    initialFollowUpReason: "",
    initialFollowUpMethod: "manual",
  }
}

function loadClientPanelOrder(userId) {
  if (typeof window === "undefined" || !userId) {
    return getDefaultClientPanelOrder()
  }

  try {
    const raw = window.localStorage.getItem(getClientPanelStorageKey(userId))
    return normalizeClientPanelOrder(raw ? JSON.parse(raw) : [])
  } catch {
    return getDefaultClientPanelOrder()
  }
}

const ARTIST_SUGGESTION_LIMIT = 12

function normalizeArtistMatcherText(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
}

function artistMatcherValuesOverlap(leftValue, rightValue) {
  const normalizedLeft = normalizeArtistMatcherText(leftValue)
  const normalizedRight = normalizeArtistMatcherText(rightValue)
  if (!normalizedLeft || !normalizedRight) return false

  const leftTokens = normalizedLeft.split(" ").filter(Boolean)
  const rightTokens = new Set(normalizedRight.split(" ").filter(Boolean))

  return (
    normalizedLeft === normalizedRight ||
    normalizedLeft.includes(normalizedRight) ||
    normalizedRight.includes(normalizedLeft) ||
    leftTokens.some((token) => token.length >= 4 && rightTokens.has(token))
  )
}

function resolveArtistStyleNames(state, artistName) {
  const normalizedArtist = normalizeArtistMatcherText(artistName)
  if (!normalizedArtist) return []

  const styleById = new Map((state.styleCatalog || []).map((style) => [style.id, style.name]))
  const matchedArtists = (state.artistCatalog || []).filter((artist) =>
    artistMatcherValuesOverlap(artist.name, normalizedArtist)
  )
  if (!matchedArtists.length) return []

  return [
    ...new Set(
      matchedArtists
        .flatMap((artist) => artist.styleIds || [])
        .map((styleId) => styleById.get(styleId))
        .filter(Boolean)
    ),
  ].sort((left, right) => left.localeCompare(right))
}

function ArtistSuggestionsTable({
  currentUser,
  items,
  totalClientCount,
  visibleClientCount,
  visibleCount,
  expandedWorkspace,
  expandedClient,
  usersById,
  artistCatalog,
  styleCatalog,
  panelButtons,
  onReorderPanels,
  noteValue,
  onNoteValueChange,
  onAddNote,
  opportunityForm,
  onOpportunityChange,
  onCreateOpportunity,
  onOpenClient,
  onOpenOpportunity,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
  onToggleWorkspace,
}) {
  if (!items.length) {
    const title =
      totalClientCount <= 0
        ? "No client records are loaded in this session yet"
        : visibleClientCount <= 0
          ? "No visible clients are available for this account"
          : "No likely clients found yet"
    const description =
      totalClientCount <= 0
        ? "Sign in with the live managed account, or use a demo account, before testing the artist matcher."
        : visibleClientCount <= 0
          ? "This account is not currently seeing any client records. Check the signed-in account or client ownership first."
          : "Try another artist link, or adjust the artist name if the page title was interpreted oddly."

    return (
      <EmptyState
        title={title}
        description={description}
      />
    )
  }

  return (
    <div className="pipeline-table artist-match-table">
      <div className="pipeline-table-head artist-match-table-head">
        <span>Client</span>
        <span>Why they match</span>
        <span>Purchase history</span>
        <span>Last contact</span>
        <span>Interest</span>
        <span>Open file</span>
      </div>

      <div className="pipeline-table-body">
        {items.slice(0, visibleCount).map((item) => {
          const isSelected =
            expandedWorkspace?.section === "artist_match" &&
            expandedWorkspace?.rowId === item.clientId

          return (
            <div className="client-work-row-group" key={`artist-match-${item.clientId}`}>
              <article
                className={`pipeline-row compact ${item.category} ${isSelected ? "selected" : ""}`}
                onClick={() => onToggleWorkspace("artist_match", item.clientId, item.clientId)}
              >
                <PriorityStripe category={item.category} />

                <div className="pipeline-cell compact contact" data-label="Contact">
                  <div className="pipeline-avatar small">{getInitials(item.displayName)}</div>
                  <div className="pipeline-contact-copy compact">
                    <strong>{item.displayName}</strong>
                    <span>
                      {[humanizeToken(item.clientType) || "Client", item.ownerName].filter(Boolean).join(" · ")}
                    </span>
                    <small>
                      {item.importanceRating ? `Rating ${item.importanceRating}` : "No importance set"}
                    </small>
                  </div>
                </div>

                <div className="pipeline-cell compact actions" data-label="Why now">
                  <strong>{item.reasons[0]?.label || "Possible fit"}</strong>
                  <small>{item.reasons.slice(1, 3).map((reason) => reason.label).join(" · ") || "Relevant past activity found"}</small>
                </div>

                <div className="pipeline-cell compact" data-label="Due">
                  <strong>{formatCurrency(item.lifetimeSpend || 0)}</strong>
                  <span>{item.orderCount ? `${item.orderCount} total orders` : "No past orders"}</span>
                  <small>
                    {item.artistPurchaseOrderCount
                      ? `${item.artistPurchaseOrderCount} ${item.artistPurchaseOrderCount === 1 ? "order" : "orders"} for this artist`
                      : item.relatedArtistPurchaseOrderCount
                        ? `${item.relatedArtistPurchaseOrderCount} ${item.relatedArtistPurchaseOrderCount === 1 ? "order" : "orders"} across ${item.matchedRelatedArtistNames.join(", ")}`
                      : "No direct artist purchase yet"}
                  </small>
                </div>

                <div className="pipeline-cell compact" data-label="Owner">
                  <strong>{item.lastPersonalContactAt ? relativeLabel(item.lastPersonalContactAt) : "No contact logged"}</strong>
                  <span>{formatDate(item.lastPersonalContactAt)}</span>
                  <small>
                    {item.nextFollowUpAt ? `Next follow-up ${formatDate(item.nextFollowUpAt)}` : "No follow-up scheduled"}
                  </small>
                </div>

                <div className="pipeline-cell compact" data-label="Reach out">
                  <div className="artist-match-pill-row">
                    {item.reasons.slice(0, 3).map((reason) => (
                      <StatusPill key={reason.id} tone={reason.tone}>
                        {reason.label}
                      </StatusPill>
                    ))}
                  </div>
                  <small>
                    {item.matchedStyleNames.length
                      ? `Styles: ${item.matchedStyleNames.join(", ")}`
                      : item.preferredContactMethod
                        ? `Preferred ${humanizeToken(item.preferredContactMethod)}`
                        : "No style match recorded"}
                  </small>
                </div>

                <div className="pipeline-cell compact actions" data-label="Next step">
                  <button
                    className="ghost-button small"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenClient(item.clientId)
                    }}
                    type="button"
                  >
                    Open client
                  </button>
                  <small>{item.warnings.length ? `${item.warnings.length} warning${item.warnings.length === 1 ? "" : "s"}` : "Expand for full file"}</small>
                </div>
              </article>

              {isSelected && expandedClient ? (
                <div className="client-inline-row">
                  <div className="dashboard-inline-actions">
                    <div className="muted-box compact dashboard-inline-actions-card">
                      <div>
                        <strong>Suggested artist match</strong>
                        <p>
                          This shortlist is based on purchase history, notes, opportunities, and recorded interests. Use the full client file below to reach out or create live work.
                        </p>
                      </div>

                      <div onClick={(event) => event.stopPropagation()}>
                        <div className="pipeline-action-stack compact">
                          <button
                            className="primary-button small"
                            onClick={() => onOpenClient(item.clientId)}
                            type="button"
                          >
                            Open client page
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <ClientExpandedDetails
                    key={`artist-match-${expandedClient.id}`}
                    client={expandedClient}
                    currentUser={currentUser}
                    usersById={usersById}
                    artistCatalog={artistCatalog}
                    styleCatalog={styleCatalog}
                    panelButtons={panelButtons}
                    onReorderPanels={onReorderPanels}
                    noteValue={noteValue}
                    onNoteValueChange={onNoteValueChange}
                    onAddNote={onAddNote}
                    opportunityForm={opportunityForm}
                    onOpportunityChange={onOpportunityChange}
                    onCreateOpportunity={onCreateOpportunity}
                    onOpenOpportunity={onOpenOpportunity}
                    onUpdateClient={onUpdateClient}
                    onArchiveClient={onArchiveClient}
                    onRestoreClient={onRestoreClient}
                    onPermanentlyDeleteClient={onPermanentlyDeleteClient}
                  />
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PipelineHeader({
  filteredCount,
  selectedFilter,
  onFilterChange,
  sortBy,
  onSortChange,
  query,
  onQueryChange,
}) {
  return (
    <div className="pipeline-toolbar">
      <div className="pipeline-toolbar-left">
        <div className="pipeline-found">
          <strong>{filteredCount}</strong>
          <span>{selectedFilter === "all" ? "contacts to work" : "matching contacts"}</span>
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
            placeholder="Search contact, artist, action, owner"
          />
        </label>
      </div>
    </div>
  )
}

function LeadActionButtons({
  item,
  onOpenClient,
  onOpenOpportunity,
  onMarkContacted,
  onPromoteLead,
  onSnooze,
  onMarkDeadLead,
}) {
  return (
    <div className="pipeline-action-stack compact">
      {item.whatsappUrl ? (
        <a className="secondary-button small" href={item.whatsappUrl} rel="noreferrer" target="_blank">
          WhatsApp
        </a>
      ) : null}
      {item.emailUrl ? (
        <a className="secondary-button small" href={item.emailUrl}>
          Email
        </a>
      ) : null}
      {item.callUrl ? (
        <a className="secondary-button small" href={item.callUrl}>
          Call
        </a>
      ) : null}
      <button className="ghost-button small" onClick={() => onMarkContacted(item.opportunityId)} type="button">
        Contacted
      </button>
      <button className="primary-button small" onClick={() => onPromoteLead(item.opportunityId)} type="button">
        Move
      </button>
      <button className="ghost-button small" onClick={() => onSnooze(item.opportunityId)} type="button">
        Later
      </button>
      <button className="ghost-button small" onClick={() => onMarkDeadLead(item)} type="button">
        Dead lead
      </button>
      <button className="ghost-button small" onClick={() => onOpenClient(item.clientId)} type="button">
        Open client
      </button>
      <button className="ghost-button small" onClick={() => onOpenOpportunity(item.opportunityId)} type="button">
        Open opportunity
      </button>
    </div>
  )
}

function ContactQueueTable({
  currentUser,
  items,
  expandedWorkspace,
  expandedClient,
  usersById,
  artistCatalog,
  styleCatalog,
  panelButtons,
  onReorderPanels,
  noteValue,
  onNoteValueChange,
  onAddNote,
  opportunityForm,
  onOpportunityChange,
  onCreateOpportunity,
  onOpenClient,
  onOpenOpportunity,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
  onToggleWorkspace,
  onCompleteFollowUp,
  onMarkContacted,
  onPromoteLead,
  onSnooze,
  onMarkDeadLead,
}) {
  if (!items.length) {
    return (
      <EmptyState
        title="Nothing to work right now"
        description="When a follow-up becomes due or a new lead signal arrives, it will appear in this contact queue."
      />
    )
  }

  return (
    <div className="pipeline-table">
      <div className="pipeline-table-head">
        <span>Contact</span>
        <span>Why now</span>
        <span>Due</span>
        <span>Owner</span>
        <span>Reach out</span>
        <span>Next step</span>
      </div>

      <div className="pipeline-table-body">
        {items.map((item) => {
          const isSelected =
            expandedWorkspace?.section === item.section && expandedWorkspace?.rowId === item.rowId

          return (
            <div className="client-work-row-group" key={item.id}>
              <article
                className={`pipeline-row compact ${item.category} ${isSelected ? "selected" : ""}`}
                onClick={() => onToggleWorkspace(item.section, item.rowId, item.clientId)}
              >
                <PriorityStripe category={item.category} />

                <div className="pipeline-cell compact contact">
                  <div className="pipeline-avatar small">{getInitials(item.clientName)}</div>
                  <div className="pipeline-contact-copy compact">
                    <strong>{item.clientName}</strong>
                    <span>
                      {[humanizeToken(item.clientType) || "Client", item.relatedArtist || "General interest"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {item.relatedArtwork ? <small>{item.relatedArtwork}</small> : null}
                  </div>
                </div>

                <div className="pipeline-cell compact actions">
                  <strong>{item.reasonTitle}</strong>
                  <small>{item.reasonSummary}</small>
                </div>

                <div className="pipeline-cell compact">
                  <strong>{relativeLabel(item.dueAt)}</strong>
                  <span>{formatDate(item.dueAt)}</span>
                  <small>
                    {item.lastContactAt
                      ? `Last contact ${formatDate(item.lastContactAt)}`
                      : "No recent personal contact logged"}
                  </small>
                </div>

                <div className="pipeline-cell compact">
                  <strong>{item.ownerName}</strong>
                  <span>
                    {item.type === "lead"
                      ? `Rating ${item.importanceRating || "—"}`
                      : "Due follow-up"}
                  </span>
                  <small>{item.title}</small>
                </div>

                <div className="pipeline-cell compact">
                  <strong>{item.routeTitle}</strong>
                  <small>{item.routeSummary}</small>
                </div>

                <div className="pipeline-cell compact actions">
                  <strong>{item.nextStepTitle}</strong>
                  <small>{item.nextStepSummary}</small>
                </div>
              </article>

              {isSelected && expandedClient ? (
                <div className="client-inline-row">
                  <div className="dashboard-inline-actions">
                    <div className="muted-box compact dashboard-inline-actions-card">
                      <div>
                        <strong>{item.type === "follow_up" ? "Follow-up actions" : "Lead actions"}</strong>
                        <p>
                          {item.type === "follow_up"
                            ? "Complete the due action here, then use the full client workspace below for the full record and reach-out tools."
                            : "Use the quick actions here, then work the full client record below when you need more detail or want to reach out."}
                        </p>
                      </div>

                      <div onClick={(event) => event.stopPropagation()}>
                        {item.type === "follow_up" ? (
                          <div className="pipeline-action-stack compact">
                            <button
                              className="primary-button small"
                              onClick={() => onCompleteFollowUp(item.rowId)}
                              type="button"
                            >
                              Complete
                            </button>
                            <button
                              className="ghost-button small"
                              onClick={() => onOpenClient(item.clientId)}
                              type="button"
                            >
                              Open client
                            </button>
                            {item.opportunityId ? (
                              <button
                                className="ghost-button small"
                                onClick={() => onOpenOpportunity(item.opportunityId)}
                                type="button"
                              >
                                Open opportunity
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <LeadActionButtons
                            item={item}
                            onOpenClient={onOpenClient}
                            onOpenOpportunity={onOpenOpportunity}
                            onMarkContacted={onMarkContacted}
                            onPromoteLead={onPromoteLead}
                            onSnooze={onSnooze}
                            onMarkDeadLead={onMarkDeadLead}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <ClientExpandedDetails
                    key={`${item.type}-${expandedClient.id}`}
                    client={expandedClient}
                    currentUser={currentUser}
                    usersById={usersById}
                    artistCatalog={artistCatalog}
                    styleCatalog={styleCatalog}
                    panelButtons={panelButtons}
                    onReorderPanels={onReorderPanels}
                    noteValue={noteValue}
                    onNoteValueChange={onNoteValueChange}
                    onAddNote={onAddNote}
                    opportunityForm={opportunityForm}
                    onOpportunityChange={onOpportunityChange}
                    onCreateOpportunity={onCreateOpportunity}
                    onOpenOpportunity={onOpenOpportunity}
                    onUpdateClient={onUpdateClient}
                    onArchiveClient={onArchiveClient}
                    onRestoreClient={onRestoreClient}
                    onPermanentlyDeleteClient={onPermanentlyDeleteClient}
                  />
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function DashboardPage({
  state,
  currentUser,
  dashboardItems,
  followUps,
  onOpenClient,
  onOpenOpportunity,
  onCompleteFollowUp,
  onAddNote,
  onCreateOpportunity,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
  onSnooze,
  onMarkDeadLead,
  onMarkContacted,
  onPromoteLead,
}) {
  const [expandedWorkspace, setExpandedWorkspace] = useState(null)
  const [noteValue, setNoteValue] = useState("")
  const [opportunityForm, setOpportunityForm] = useState(() => createEmptyOpportunityForm())
  const [clientPanelOrder, setClientPanelOrder] = useState(() => loadClientPanelOrder(currentUser?.id))
  const [selectedFilter, setSelectedFilter] = useState("all")
  const [sortBy, setSortBy] = useState("contact_order")
  const [query, setQuery] = useState("")
  const [artistUrlInput, setArtistUrlInput] = useState("")
  const [artistPreview, setArtistPreview] = useState(null)
  const [artistMatchName, setArtistMatchName] = useState("")
  const [artistPreviewError, setArtistPreviewError] = useState("")
  const [artistPreviewNotice, setArtistPreviewNotice] = useState("")
  const [isArtistPreviewLoading, setIsArtistPreviewLoading] = useState(false)
  const deferredQuery = useDeferredValue(query.trim().toLowerCase())
  const usersById = Object.fromEntries(state.users.map((user) => [user.id, user]))
  const visibleClients = useMemo(() => buildClientList(state, currentUser), [currentUser, state])
  const artistCatalog = useMemo(
    () => [...(state.artistCatalog || [])].sort((left, right) => left.name.localeCompare(right.name)),
    [state.artistCatalog]
  )
  const styleCatalog = useMemo(
    () => [...(state.styleCatalog || [])].sort((left, right) => left.name.localeCompare(right.name)),
    [state.styleCatalog]
  )
  const orderedPanelButtons = useMemo(() => {
    const buttonMap = new Map(CLIENT_PANEL_BUTTONS.map((panel) => [panel.id, panel]))
    return normalizeClientPanelOrder(clientPanelOrder)
      .map((panelId) => buttonMap.get(panelId))
      .filter(Boolean)
  }, [clientPanelOrder])
  const queueItems = useMemo(
    () => buildContactQueue(state, dashboardItems, followUps),
    [dashboardItems, followUps, state]
  )
  const filteredQueueItems = useMemo(
    () => getVisibleQueueItems(queueItems, selectedFilter, deferredQuery),
    [deferredQuery, queueItems, selectedFilter]
  )
  const sortedQueueItems = useMemo(
    () => sortQueueItems(filteredQueueItems, sortBy),
    [filteredQueueItems, sortBy]
  )
  const resolvedArtistStyleNames = useMemo(
    () => resolveArtistStyleNames(state, artistMatchName),
    [artistMatchName, state]
  )
  const artistSuggestions = useMemo(
    () =>
      artistMatchName.trim()
        ? buildArtistClientSuggestions(state, currentUser, {
            artistName: artistMatchName.trim(),
            artworkTitle: artistPreview ? getArtworkDisplayTitle(artistPreview) : "",
            styleNames: resolvedArtistStyleNames,
          })
        : [],
    [artistMatchName, artistPreview, currentUser, resolvedArtistStyleNames, state]
  )
  const expandedClient = expandedWorkspace?.clientId
    ? buildClientView(state, expandedWorkspace.clientId)
    : null
  const artistPreviewArtist = getArtworkArtist(artistPreview)
  const artistPreviewDetailLine = getArtworkDetailLine(artistPreview)

  useEffect(() => {
    try {
      if (!currentUser?.id || typeof window === "undefined") return
      window.localStorage.setItem(
        getClientPanelStorageKey(currentUser.id),
        JSON.stringify(normalizeClientPanelOrder(clientPanelOrder))
      )
    } catch {
      // Ignore browser storage failures so the dashboard stays usable.
    }
  }, [clientPanelOrder, currentUser?.id])

  function resetInlineDrafts() {
    setNoteValue("")
    setOpportunityForm(createEmptyOpportunityForm())
  }

  function toggleWorkspace(section, rowId, clientId) {
    setExpandedWorkspace((current) => {
      if (current?.section === section && current?.rowId === rowId) {
        resetInlineDrafts()
        return null
      }

      if (current?.clientId !== clientId) {
        resetInlineDrafts()
      }

      return { section, rowId, clientId }
    })
  }

  function handleReorderPanels(draggedId, targetId) {
    setClientPanelOrder((current) => {
      const next = [...normalizeClientPanelOrder(current)]
      const fromIndex = next.indexOf(draggedId)
      const toIndex = next.indexOf(targetId)

      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
        return current
      }

      next.splice(fromIndex, 1)
      const insertIndex = fromIndex < toIndex ? toIndex - 1 : toIndex
      next.splice(insertIndex, 0, draggedId)
      return next
    })
  }

  function handleOpportunityChange(key, value) {
    setOpportunityForm((current) => ({
      ...current,
      [key]: value,
    }))
  }

  async function handleArtistPreviewSubmit(event) {
    event.preventDefault()

    if (!artistUrlInput.trim()) {
      setArtistPreviewError("Paste a public artist or artwork page link first.")
      setArtistPreviewNotice("")
      return
    }

    setIsArtistPreviewLoading(true)
    setArtistPreviewError("")
    setArtistPreviewNotice("")

    try {
      const preview = await fetchArtworkPreview(artistUrlInput.trim())
      const detectedArtist = getArtworkArtist(preview)

      setArtistPreview(preview)
      setArtistUrlInput(preview.url || artistUrlInput.trim())
      setArtistMatchName(detectedArtist)
      setArtistPreviewNotice(
        detectedArtist
          ? "Artist link loaded and likely clients have been ranked below."
          : "Link loaded. If the artist name is missing, type it into the artist field below."
      )
    } catch (error) {
      setArtistPreviewError(
        error instanceof Error ? error.message : "The artist link could not be read."
      )
    } finally {
      setIsArtistPreviewLoading(false)
    }
  }

  function handleClearArtistPreview() {
    setArtistUrlInput("")
    setArtistPreview(null)
    setArtistMatchName("")
    setArtistPreviewError("")
    setArtistPreviewNotice("")
  }

  function handleMarkDeadLead(item) {
    const defaultReason = `Showed interest in ${item.relatedArtist || item.title || "this work"}, but did not go ahead for now.`
    const reason = window.prompt("Why is this leaving the dashboard?", defaultReason)
    if (reason === null) return

    const confirmed = window.confirm(
      `Remove ${item.clientName} from the dashboard as a dead lead? This keeps the history on file and closes the active lead.`
    )
    if (!confirmed) return

    onMarkDeadLead(item.opportunityId, reason.trim() || defaultReason)
  }

  function handleAddNote(event) {
    event.preventDefault()
    if (!expandedClient || !noteValue.trim()) return
    onAddNote({
      clientId: expandedClient.id,
      summary: noteValue,
      createdByUserId: currentUser.id,
    })
    setNoteValue("")
  }

  function handleCreateOpportunity(event) {
    event.preventDefault()
    if (!expandedClient || !opportunityForm.title.trim() || !opportunityForm.reasonSummary.trim()) {
      return
    }

    onCreateOpportunity({
      clientId: expandedClient.id,
      ownerUserId: expandedClient.ownerUserId || currentUser.id,
      title: opportunityForm.title.trim(),
      reasonSummary: opportunityForm.reasonSummary.trim(),
      trafficLight: opportunityForm.trafficLight,
      relatedArtist: opportunityForm.relatedArtist.trim(),
      relatedArtwork: opportunityForm.relatedArtwork.trim(),
      sourceType: opportunityForm.sourceType,
      estimatedBudgetMin: opportunityForm.estimatedBudgetMin
        ? Number(opportunityForm.estimatedBudgetMin)
        : null,
      estimatedBudgetMax: opportunityForm.estimatedBudgetMax
        ? Number(opportunityForm.estimatedBudgetMax)
        : null,
      initialFollowUpAt: opportunityForm.initialFollowUpAt
        ? new Date(opportunityForm.initialFollowUpAt).toISOString()
        : addDays(new Date().toISOString(), 1),
      initialFollowUpReason:
        opportunityForm.initialFollowUpReason.trim() || "Review and make the first personal contact.",
      initialFollowUpMethod: opportunityForm.initialFollowUpMethod,
      createdByUserId: currentUser.id,
    })

    setOpportunityForm(createEmptyOpportunityForm())
  }

  const urgent = queueItems.filter((item) => item.category === "urgent").length
  const dueToday = queueItems.filter((item) => isDueToday(item.dueAt)).length
  const reviewCount = queueItems.filter((item) => queueNeedsReview(item)).length
  const overdueFollowUps = followUps.filter((item) => new Date(item.dueAt) <= new Date()).length

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Dashboard"
        title="Who to contact now"
        description="Everything on this page is one contact queue: due follow-ups mixed with fresh lead signals, ordered from who needs attention first down to who can wait."
      />

      <SectionCard
        title="Artist matcher"
        subtitle="Paste an artist or artwork link and the dashboard will shortlist likely clients based on past purchases, recorded interests, and mentions in notes or live work."
      >
        <div className="message-card artwork-link-card">
          <div className="client-channel-meta">
            <strong>Artist link</strong>
            <span>
              Use a public artist page or artwork page and the CRM will pull the artist through, then rank the best client matches.
            </span>
          </div>

          <form className="artwork-link-form" onSubmit={handleArtistPreviewSubmit}>
            <input
              type="url"
              placeholder="https://www.arkleyfineart.com/products/..."
              value={artistUrlInput}
              onChange={(event) => setArtistUrlInput(event.target.value)}
            />

            <div className="button-row">
              <button className="primary-button" disabled={isArtistPreviewLoading} type="submit">
                {isArtistPreviewLoading ? "Reading link..." : "Find likely clients"}
              </button>

              {artistPreview || artistUrlInput ? (
                <button className="secondary-button" onClick={handleClearArtistPreview} type="button">
                  Clear
                </button>
              ) : null}
            </div>
          </form>

          {artistPreviewError ? (
            <div className="inline-alert danger">
              <strong>Link could not be used.</strong>
              <span>{artistPreviewError}</span>
            </div>
          ) : null}

          {artistPreviewNotice ? (
            <div className="inline-alert success">
              <strong>Artist ready.</strong>
              <span>{artistPreviewNotice}</span>
            </div>
          ) : null}

          {artistPreview ? (
            <div className="artwork-preview-card">
              {artistPreview.imageUrl ? (
                <div className="artwork-preview-media">
                  <img
                    alt={getArtworkDisplayTitle(artistPreview)}
                    loading="lazy"
                    src={artistPreview.imageUrl}
                  />
                </div>
              ) : null}

              <div className="artwork-preview-copy">
                <div>
                  <h3>{getArtworkDisplayTitle(artistPreview)}</h3>
                  <p className="artwork-preview-kicker">
                    {artistPreviewArtist || artistPreview.siteName || "Artist link loaded"}
                  </p>
                </div>

                <div className="dashboard-card-meta">
                  {artistPreviewDetailLine ? <span>{artistPreviewDetailLine}</span> : null}
                  {artistPreview.url ? <span>{artistPreview.url}</span> : null}
                </div>

                <label className="client-draft-field">
                  <span>Artist to match</span>
                  <input
                    type="text"
                    placeholder="Type the artist name if needed"
                    value={artistMatchName}
                    onChange={(event) => setArtistMatchName(event.target.value)}
                  />
                </label>

                <div className="artist-match-summary">
                  <StatusPill tone="brand">
                    {artistSuggestions.length} likely {artistSuggestions.length === 1 ? "client" : "clients"}
                  </StatusPill>
                  {resolvedArtistStyleNames.map((styleName) => (
                    <StatusPill key={styleName} tone="info">
                      {styleName}
                    </StatusPill>
                  ))}
                </div>

                <p>
                  {artistMatchName.trim()
                    ? "The shortlist below is ordered by who looks strongest for this artist right now."
                    : "If the link did not pull through the artist name clearly, type it above and the shortlist will update."}
                </p>
              </div>
            </div>
          ) : null}

          <div className="muted-box compact artwork-link-note">
            <strong>How it ranks people</strong>
            <p>
              Same-artist buyers come first, then buyers and interest around artists linked to the same style, then recorded style matches, notes, timeline mentions, and live opportunities.
            </p>
          </div>
        </div>

        {artistPreview || artistMatchName.trim() ? (
          <ArtistSuggestionsTable
            currentUser={currentUser}
            items={artistSuggestions}
            totalClientCount={state.clients.length}
            visibleClientCount={visibleClients.length}
            visibleCount={ARTIST_SUGGESTION_LIMIT}
            expandedWorkspace={expandedWorkspace}
            expandedClient={expandedClient}
            usersById={usersById}
            artistCatalog={artistCatalog}
            styleCatalog={styleCatalog}
            panelButtons={orderedPanelButtons}
            onReorderPanels={handleReorderPanels}
            noteValue={noteValue}
            onNoteValueChange={setNoteValue}
            onAddNote={handleAddNote}
            opportunityForm={opportunityForm}
            onOpportunityChange={handleOpportunityChange}
            onCreateOpportunity={handleCreateOpportunity}
            onOpenClient={onOpenClient}
            onOpenOpportunity={onOpenOpportunity}
            onUpdateClient={onUpdateClient}
            onArchiveClient={onArchiveClient}
            onRestoreClient={onRestoreClient}
            onPermanentlyDeleteClient={onPermanentlyDeleteClient}
            onToggleWorkspace={toggleWorkspace}
          />
        ) : null}

        <div className="dashboard-subsection-divider" />

        <WhatsAppCampaignComposer
          artistMatchName={artistMatchName}
          artistPreview={artistPreview}
          artistSuggestions={artistSuggestions}
          currentUser={currentUser}
          embedded
          onOpenClient={onOpenClient}
          state={state}
        />
      </SectionCard>

      <div className="metric-grid">
        <MetricTile label="Contact queue" value={queueItems.length} hint="All actions in one place" />
        <MetricTile label="Urgent" value={urgent} hint="Needs attention first" />
        <MetricTile label="Due today" value={dueToday} hint="Scheduled today" />
        <MetricTile label="Follow-ups due" value={overdueFollowUps} hint="Due or overdue actions" />
        <MetricTile label="Needs review" value={reviewCount} hint="Warnings or restrictions" />
      </div>

      <SectionCard
        title="Contact queue"
        subtitle="Work top to bottom. Every row shows why you are contacting them now, when it is due, and what should happen next."
      >
        <PipelineHeader
          filteredCount={sortedQueueItems.length}
          selectedFilter={selectedFilter}
          onFilterChange={setSelectedFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          query={query}
          onQueryChange={setQuery}
        />

        <ContactQueueTable
          currentUser={currentUser}
          items={sortedQueueItems}
          expandedWorkspace={expandedWorkspace}
          expandedClient={expandedClient}
          usersById={usersById}
          artistCatalog={artistCatalog}
          styleCatalog={styleCatalog}
          panelButtons={orderedPanelButtons}
          onReorderPanels={handleReorderPanels}
          noteValue={noteValue}
          onNoteValueChange={setNoteValue}
          onAddNote={handleAddNote}
          opportunityForm={opportunityForm}
          onOpportunityChange={handleOpportunityChange}
          onCreateOpportunity={handleCreateOpportunity}
          onOpenClient={onOpenClient}
          onOpenOpportunity={onOpenOpportunity}
          onUpdateClient={onUpdateClient}
          onArchiveClient={onArchiveClient}
          onRestoreClient={onRestoreClient}
          onPermanentlyDeleteClient={onPermanentlyDeleteClient}
          onToggleWorkspace={toggleWorkspace}
          onCompleteFollowUp={onCompleteFollowUp}
          onMarkContacted={onMarkContacted}
          onPromoteLead={onPromoteLead}
          onSnooze={onSnooze}
          onMarkDeadLead={handleMarkDeadLead}
        />
      </SectionCard>
    </div>
  )
}
