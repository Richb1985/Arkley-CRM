/* eslint-disable react-refresh/only-export-components */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import {
  buildClientView,
  buildClientWorkspaceRows,
  filterClientWorkspaceRows,
  getClientFilterFieldOptions,
  sortClientWorkspaceRows,
} from "../../domain/crm/state.js"
import {
  addDays,
  formatDate,
  formatDateTime,
  formatCurrency,
  getInitials,
  humanizeToken,
  relativeLabel,
} from "../../domain/crm/utils.js"
import { OPPORTUNITY_TRAFFIC_LIGHT_OPTIONS } from "../../domain/crm/opportunityTrafficLight.js"
import {
  buildArtworkReachOutDrafts,
  fetchArtworkPreview,
  getArtworkArtist,
  getArtworkDetailLine,
  getArtworkDisplayTitle,
} from "../../lib/artworkLinkPreview.js"
import {
  EmptyState,
  MetricTile,
  PageHeader,
  SectionCard,
  StatusPill,
  SummaryBar,
  TimelineList,
  WarningList,
} from "./Ui.jsx"

const QUICK_FILTERS = [
  { id: "all", label: "Active clients" },
  { id: "top_prospects", label: "Top prospects" },
  { id: "customers", label: "Customers" },
  { id: "prospects", label: "Prospects" },
  { id: "restricted", label: "Restricted" },
  { id: "archived", label: "Archived" },
]

const SORT_OPTIONS = [
  { id: "importance", label: "Importance" },
  { id: "next_follow_up", label: "Follow-up date" },
  { id: "open_opportunities", label: "Active work" },
  { id: "last_contact", label: "Last contact" },
  { id: "recently_updated", label: "Recently updated" },
  { id: "client_name", label: "Client name" },
]

const IMPORTANCE_OPTIONS = ["5", "4", "3", "2", "1"]

export const CLIENT_PANEL_BUTTONS = [
  { id: "reach", label: "Reach out" },
  { id: "contact", label: "Contact" },
  { id: "opportunities", label: "Opportunities" },
  { id: "purchases", label: "Purchases" },
  { id: "linked", label: "Linked" },
  { id: "note", label: "Note" },
  { id: "create", label: "Create" },
  { id: "timeline", label: "Timeline" },
  { id: "warnings", label: "Warnings" },
]

const CLIENT_PANEL_ORDER_STORAGE_KEY = "arkley-crm-client-panel-order-v1"

const PREFERRED_CONTACT_OPTIONS = [
  { value: "", label: "No method set" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "sms", label: "Text" },
]

const SALES_CHANNEL_OPTIONS = [
  { value: "gallery", label: "Gallery" },
  { value: "shopify", label: "Shopify" },
  { value: "art_fair", label: "Art fair" },
  { value: "phone", label: "Phone" },
  { value: "email", label: "Email" },
  { value: "manual", label: "Manual" },
]

const PAYMENT_STATUS_OPTIONS = [
  { value: "paid", label: "Paid" },
  { value: "pending", label: "Pending" },
  { value: "deposit_paid", label: "Deposit paid" },
  { value: "cancelled", label: "Cancelled" },
]

const TAX_TREATMENT_OPTIONS = [
  { value: "", label: "No tax note" },
  { value: "margin_scheme", label: "Margin scheme" },
  { value: "standard_vat", label: "Standard VAT" },
  { value: "zero_rated", label: "Zero rated" },
]

function getDateInputValue(date = new Date()) {
  const nextDate = new Date(date)
  nextDate.setMinutes(nextDate.getMinutes() - nextDate.getTimezoneOffset())
  return nextDate.toISOString().slice(0, 10)
}

function getDefaultPurchaseForm() {
  const today = getDateInputValue()
  return {
    saleDate: today,
    artist: "",
    artworkTitle: "",
    edition: "",
    quantity: "1",
    salePrice: "",
    discount: "",
    taxTreatment: "",
    salesChannel: "gallery",
    invoiceReference: "",
    orderReference: "",
    paymentStatus: "paid",
    paymentDate: today,
    notes: "",
  }
}

function getClientRowCategory(row) {
  if (row.isArchived) return "low"
  if (row.doNotContact) return "low"
  if ((row.activeOpportunityCount || row.leadQueueCount) && row.nextFollowUpAt) return "urgent"
  if (row.activeOpportunityCount) return "high"
  if (row.leadQueueCount) return "medium"
  if (row.nextFollowUpAt) return "medium"
  return "low"
}

function getClientRowStatusPills(row) {
  const pills = []

  if (row.isArchived) {
    pills.push({
      id: `client-archived-${row.clientId}`,
      tone: "neutral",
      label: "archived",
    })
  } else if (row.clientStatus) {
    pills.push({
      id: `client-status-${row.clientId}`,
      tone: row.clientStatus === "customer" ? "positive" : row.clientStatus === "prospect" ? "brand" : "info",
      label: humanizeToken(row.clientStatus),
    })
  }

  if (row.deceased) {
    pills.push({
      id: `deceased-${row.clientId}`,
      tone: "danger",
      label: "deceased",
    })
  } else if (row.doNotContact) {
    pills.push({
      id: `dnc-${row.clientId}`,
      tone: "danger",
      label: "do not contact",
    })
  } else if (row.mailchimpStatus && row.mailchimpStatus !== "subscribed") {
    pills.push({
      id: `mailchimp-${row.clientId}`,
      tone:
        row.mailchimpStatus === "unsubscribed"
          ? "orange"
          : row.mailchimpStatus === "cleaned" || row.mailchimpStatus === "suppressed"
            ? "muted"
            : "info",
      label: getMailchimpStatusLabel(row.mailchimpStatus),
    })
  }

  return pills
}

function getMailchimpStatusLabel(status) {
  if (status === "cleaned") {
    return "check email"
  }

  return humanizeToken(status)
}

function getVisibleSubtitle(row) {
  if (!row.subtitle) return humanizeToken(row.type)
  if (row.subtitle.trim().toLowerCase() === row.displayName.trim().toLowerCase()) return ""
  return row.subtitle
}

function getClientGreetingName(client) {
  if (client.type === "person") return client.firstName || client.displayName
  return client.displayName.split(" & ")[0] || client.displayName
}

function getClientLeadArtist(client) {
  return client.artistsOfInterest?.[0] || client.artistsPurchased?.[0] || ""
}

function buildClientReachOutDrafts(client) {
  const greetingName = getClientGreetingName(client)
  const artist = getClientLeadArtist(client)
  const artistLabel = artist ? `${artist} work` : "work"

  return {
    whatsapp: `Hi ${greetingName}, I wanted to reach out because we may have a ${artistLabel} that could suit your collection. Let me know if you would like me to send the details.`,
    emailSubject: artist ? `Arkley Fine Art | ${artist}` : "Arkley Fine Art | Available work",
    emailBody: `Hi ${greetingName},\n\nI wanted to reach out because we may have a ${artistLabel} that could suit your collection.\n\nIf helpful, I can send over the details, price, and images.\n\nBest,\nArkley Fine Art`,
  }
}

function getClientReachOutChannels(client) {
  const email =
    client.contactMethods.find((item) => item.type === "email" && item.value)?.value || ""
  const whatsapp =
    client.contactMethods.find((item) => item.type === "whatsapp" && item.value)?.value ||
    client.contactMethods.find((item) => item.type === "phone" && item.value)?.value ||
    client.contactMethods.find((item) => item.type === "sms" && item.value)?.value ||
    ""

  return {
    email,
    whatsapp,
  }
}

function buildWhatsAppUrl(value, message) {
  const digits = String(value || "").replaceAll(/[^0-9]/g, "")
  if (!digits || !message.trim()) return ""
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

function buildEmailUrl(email, subject, body) {
  if (!email || (!subject.trim() && !body.trim())) return ""
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

async function copyText(text) {
  if (!navigator.clipboard?.writeText || !text) {
    throw new Error("Clipboard not available")
  }

  await navigator.clipboard.writeText(text)
}

function getPurchaseReference(purchase) {
  if (purchase.invoiceReference) return purchase.invoiceReference
  if (purchase.orderReference) return purchase.orderReference
  if (purchase.sourceReference) return purchase.sourceReference
  return purchase.sourceLabel || "Imported sale"
}

function getPurchaseOwnerNote(client, purchase) {
  if (!purchase.client || purchase.client.id === client.id) return ""
  return `Recorded against ${purchase.client.displayName}`
}

export function getDefaultClientPanelOrder() {
  return CLIENT_PANEL_BUTTONS.map((panel) => panel.id)
}

export function normalizeClientPanelOrder(value) {
  const defaultOrder = getDefaultClientPanelOrder()
  if (!Array.isArray(value)) return defaultOrder

  const validIds = new Set(defaultOrder)
  const uniqueKnownIds = value.filter((item, index) => validIds.has(item) && value.indexOf(item) === index)

  return [...uniqueKnownIds, ...defaultOrder.filter((item) => !uniqueKnownIds.includes(item))]
}

export function getClientPanelStorageKey(userId) {
  return `${CLIENT_PANEL_ORDER_STORAGE_KEY}:${userId}`
}

function loadStoredClientPanelOrder(userId) {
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

function ClientToolbar({
  filteredCount,
  search,
  onSearchChange,
  quickFilter,
  onQuickFilterChange,
  sortBy,
  onSortChange,
  ownerUserId,
  onOwnerChange,
  importance,
  onImportanceChange,
  type,
  onTypeChange,
  doNotContact,
  onDoNotContactChange,
  users,
}) {
  return (
    <>
      <div className="pipeline-toolbar compact">
        <div className="pipeline-toolbar-left">
          <div className="pipeline-found">
            <strong>{filteredCount}</strong>
            <span>{quickFilter === "all" ? "client records" : "matching clients"}</span>
          </div>

          <div className="pipeline-filter-tabs">
            {QUICK_FILTERS.map((option) => (
              <button
                className={`pipeline-filter-tab ${quickFilter === option.id ? "active" : ""}`}
                key={option.id}
                onClick={() => onQuickFilterChange(option.id)}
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
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search client, email, phone, artist, notes"
            />
          </label>
        </div>
      </div>

      <div className="client-filter-grid">
        <label>
          Consultant owner
          <select value={ownerUserId} onChange={(event) => onOwnerChange(event.target.value)}>
            <option value="">Any consultant</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          Importance
          <select value={importance} onChange={(event) => onImportanceChange(event.target.value)}>
            <option value="">Any rating</option>
            {IMPORTANCE_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label>
          Type
          <select value={type} onChange={(event) => onTypeChange(event.target.value)}>
            <option value="">Any type</option>
            <option value="person">Person</option>
            <option value="household">Household</option>
            <option value="organisation">Organisation</option>
          </select>
        </label>

        <label>
          Do not contact
          <select value={doNotContact} onChange={(event) => onDoNotContactChange(event.target.value)}>
            <option value="any">Either</option>
            <option value="no">Contactable only</option>
            <option value="yes">Restricted only</option>
          </select>
        </label>
      </div>
    </>
  )
}

function CsvFieldFilterBar({
  fieldOptions,
  draftField,
  draftValue,
  onDraftFieldChange,
  onDraftValueChange,
  onAddFilter,
  activeFilters,
  onRemoveFilter,
}) {
  return (
    <div className="client-field-filter-panel">
      <div className="client-field-filter-form">
        <label>
          Client field
          <select value={draftField} onChange={(event) => onDraftFieldChange(event.target.value)}>
            {fieldOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label>
          Filter value
          <input
            type="text"
            value={draftValue}
            onChange={(event) => onDraftValueChange(event.target.value)}
            placeholder="Example: United Kingdom, TRUE, Lhouette"
          />
        </label>

        <button className="secondary-button" onClick={onAddFilter} type="button">
          Add field filter
        </button>
      </div>

      {activeFilters.length ? (
        <div className="chip-row">
          {activeFilters.map((filter) => (
            <button
              className="filter-chip"
              key={filter.id}
              onClick={() => onRemoveFilter(filter.id)}
              type="button"
            >
              {filter.field}: {filter.value} ×
            </button>
          ))}
        </div>
      ) : (
        <p className="client-field-filter-help">Filter the full client list by any imported field.</p>
      )}
    </div>
  )
}

function InterestEditor({
  label,
  values,
  options,
  selectedValue,
  onSelectedValueChange,
  onAdd,
  onRemove,
  emptyLabel,
}) {
  return (
    <div className="client-interest-editor">
      <div className="client-editor-label-row">
        <span>{label}</span>
      </div>

      <div className="client-interest-input-row">
        <select
          className="inline-select wide"
          value={selectedValue}
          onChange={(event) => onSelectedValueChange(event.target.value)}
        >
          <option value="">Select…</option>
          {options.map((option) => (
            <option key={option.id || option.name || option} value={option.name || option}>
              {option.name || option}
            </option>
          ))}
        </select>

        <button className="secondary-button small" onClick={onAdd} type="button">
          Add
        </button>
      </div>

      <div className="chip-row">
        {values.length ? (
          values.map((value) => (
            <button className="filter-chip" key={value} onClick={() => onRemove(value)} type="button">
              {value} ×
            </button>
          ))
        ) : (
          <span className="admin-inline-note">{emptyLabel}</span>
        )}
      </div>
    </div>
  )
}

export function ClientExpandedDetails({
  client,
  currentUser,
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
  onCreateManualSale,
  onOpenOpportunity,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
}) {
  const [artistToAdd, setArtistToAdd] = useState("")
  const [styleToAdd, setStyleToAdd] = useState("")
  const [activePanel, setActivePanel] = useState("")
  const [draggedPanelId, setDraggedPanelId] = useState("")
  const [dragTargetPanelId, setDragTargetPanelId] = useState("")
  const [reachOutDraft, setReachOutDraft] = useState(() => buildClientReachOutDrafts(client))
  const [artworkUrlInput, setArtworkUrlInput] = useState("")
  const [artworkPreview, setArtworkPreview] = useState(null)
  const [artworkPreviewError, setArtworkPreviewError] = useState("")
  const [artworkNotice, setArtworkNotice] = useState("")
  const [isArtworkPreviewLoading, setIsArtworkPreviewLoading] = useState(false)
  const [purchaseForm, setPurchaseForm] = useState(() => getDefaultPurchaseForm())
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

  const availableArtists = artistCatalog.filter(
    (artist) => !client.artistsOfInterest.includes(artist.name)
  )
  const availableStyles = styleCatalog.filter((style) => !client.stylesOfInterest.includes(style.name))
  const reachOutChannels = getClientReachOutChannels(client)
  const whatsappUrl = buildWhatsAppUrl(reachOutChannels.whatsapp, reachOutDraft.whatsapp)
  const emailUrl = buildEmailUrl(
    reachOutChannels.email,
    reachOutDraft.emailSubject,
    reachOutDraft.emailBody
  )
  const artworkPreviewArtist = getArtworkArtist(artworkPreview)
  const artworkPreviewDetailLine = getArtworkDetailLine(artworkPreview)

  function handleUpdateClient(updates) {
    onUpdateClient({
      clientId: client.id,
      updates,
      userId: currentUser.id,
    })
  }

  function handlePanelButtonClick(panelId) {
    setActivePanel((current) => (current === panelId ? "" : panelId))
  }

  function movePanelButton(draggedId, targetId) {
    if (!draggedId || !targetId || draggedId === targetId) return
    onReorderPanels(draggedId, targetId)
  }

  function handleArchiveClient() {
    const defaultReason = "Keep on file, but remove from the active client list for now."
    const reason = window.prompt("Why are you archiving this client?", defaultReason)
    if (reason === null) return

    const confirmed = window.confirm(
      `Archive ${client.displayName}? This keeps the record, history, notes, and purchases on file, but removes the client from the active working lists.`
    )
    if (!confirmed) return

    onArchiveClient({
      clientId: client.id,
      reason: reason.trim() || defaultReason,
      userId: currentUser.id,
    })
  }

  function handleRestoreClient() {
    const confirmed = window.confirm(
      `Restore ${client.displayName} to the active client list?`
    )
    if (!confirmed) return

    onRestoreClient({
      clientId: client.id,
      userId: currentUser.id,
    })
  }

  function handlePermanentlyDeleteClient() {
    const typedConfirmation = window.prompt(
      `Type DELETE to permanently erase ${client.displayName}. This removes the client, contact details, purchase history, linked opportunities, follow-ups, and timeline entries from the CRM.`
    )
    if (typedConfirmation === null) return

    if (typedConfirmation.trim().toUpperCase() !== "DELETE") {
      window.alert("Permanent delete cancelled. Type DELETE exactly if you want to remove this record.")
      return
    }

    onPermanentlyDeleteClient({
      clientId: client.id,
      userId: currentUser.id,
    })
  }

  async function handleArtworkPreviewSubmit(event) {
    event.preventDefault()

    if (!artworkUrlInput.trim()) {
      setArtworkPreviewError("Paste a public artwork page link first.")
      setArtworkNotice("")
      return
    }

    setIsArtworkPreviewLoading(true)
    setArtworkPreviewError("")
    setArtworkNotice("")

    try {
      const preview = await fetchArtworkPreview(artworkUrlInput.trim())
      setArtworkPreview(preview)
      setArtworkUrlInput(preview.url || artworkUrlInput.trim())
      setReachOutDraft(
        buildArtworkReachOutDrafts({
          greetingName: getClientGreetingName(client),
          preview,
        })
      )
      setArtworkNotice("Artwork loaded and the WhatsApp and email drafts have been refreshed.")
    } catch (error) {
      setArtworkPreviewError(
        error instanceof Error ? error.message : "The artwork link could not be read."
      )
    } finally {
      setIsArtworkPreviewLoading(false)
    }
  }

  function handleClearArtworkPreview() {
    setArtworkUrlInput("")
    setArtworkPreview(null)
    setArtworkPreviewError("")
    setArtworkNotice("")
    setReachOutDraft(buildClientReachOutDrafts(client))
  }

  async function handleCopyArtworkValue(value, successMessage) {
    try {
      await copyText(value)
      setArtworkNotice(successMessage)
      setArtworkPreviewError("")
    } catch {
      setArtworkNotice("Copy was blocked in this browser, so the link may need to be copied manually.")
    }
  }

  function handlePurchaseFieldChange(key, value) {
    setPurchaseForm((current) => ({
      ...current,
      [key]: value,
    }))
  }

  async function handleCreatePurchase(event) {
    event.preventDefault()

    if (
      (!purchaseForm.artist.trim() && !purchaseForm.artworkTitle.trim()) ||
      !purchaseForm.salePrice ||
      Number(purchaseForm.salePrice) <= 0
    ) {
      return
    }

    try {
      await onCreateManualSale({
        clientId: client.id,
        saleDate: purchaseForm.saleDate,
        artist: purchaseForm.artist.trim(),
        artworkTitle: purchaseForm.artworkTitle.trim(),
        edition: purchaseForm.edition.trim(),
        quantity: Number(purchaseForm.quantity || 1),
        salePrice: Number(purchaseForm.salePrice),
        discount: purchaseForm.discount === "" ? null : Number(purchaseForm.discount),
        taxTreatment: purchaseForm.taxTreatment,
        salesChannel: purchaseForm.salesChannel,
        invoiceReference: purchaseForm.invoiceReference.trim(),
        orderReference: purchaseForm.orderReference.trim(),
        paymentStatus: purchaseForm.paymentStatus,
        paymentDate: purchaseForm.paymentDate,
        notes: purchaseForm.notes.trim(),
        currency: "GBP",
        createdByUserId: currentUser.id,
      })

      setPurchaseForm(getDefaultPurchaseForm())
    } catch {
      // The page-level error banner will explain the save failure.
    }
  }

  function renderActivePanel() {
    if (activePanel === "reach") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Reach out</h2>
              <p>Write the draft here, then open WhatsApp or your email app with it prefilled.</p>
            </div>
          </div>

          <div className="message-card artwork-link-card">
            <div className="client-channel-meta">
              <strong>Artwork link</strong>
              <span>
                Paste a public artwork or product page and the CRM will pull the image and key
                details into the draft for you.
              </span>
            </div>

            <form className="artwork-link-form" onSubmit={handleArtworkPreviewSubmit}>
              <input
                type="url"
                placeholder="https://www.arkleyfineart.com/products/..."
                value={artworkUrlInput}
                onChange={(event) => setArtworkUrlInput(event.target.value)}
              />

              <div className="button-row">
                <button className="primary-button" disabled={isArtworkPreviewLoading} type="submit">
                  {isArtworkPreviewLoading ? "Loading artwork..." : "Use artwork link"}
                </button>

                {artworkPreview || artworkUrlInput ? (
                  <button
                    className="secondary-button"
                    onClick={handleClearArtworkPreview}
                    type="button"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </form>

            {artworkPreviewError ? (
              <div className="inline-alert danger">
                <strong>Link could not be used.</strong>
                <span>{artworkPreviewError}</span>
              </div>
            ) : null}

            {artworkNotice ? (
              <div className="inline-alert success">
                <strong>Artwork ready.</strong>
                <span>{artworkNotice}</span>
              </div>
            ) : null}

            {artworkPreview ? (
              <div className="artwork-preview-card">
                {artworkPreview.imageUrl ? (
                  <div className="artwork-preview-media">
                    <img
                      alt={getArtworkDisplayTitle(artworkPreview)}
                      loading="lazy"
                      src={artworkPreview.imageUrl}
                    />
                  </div>
                ) : null}

                <div className="artwork-preview-copy">
                  <div>
                    <h3>{getArtworkDisplayTitle(artworkPreview)}</h3>
                    <p className="artwork-preview-kicker">
                      {artworkPreviewArtist || artworkPreview.siteName || "Artwork link loaded"}
                    </p>
                  </div>

                  <div className="dashboard-card-meta">
                    {artworkPreviewDetailLine ? <span>{artworkPreviewDetailLine}</span> : null}
                    {artworkPreview.url ? <span>{artworkPreview.url}</span> : null}
                  </div>

                  <p>
                    {artworkPreview.description ||
                      "The page has been read and the draft now includes the artwork link and image reference."}
                  </p>

                  <div className="button-row">
                    {artworkPreview.url ? (
                      <a
                        className="secondary-button"
                        href={artworkPreview.url}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Open artwork page
                      </a>
                    ) : null}

                    {artworkPreview.imageUrl ? (
                      <a
                        className="secondary-button"
                        href={artworkPreview.imageUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Open image
                      </a>
                    ) : null}

                    {artworkPreview.imageUrl ? (
                      <button
                        className="secondary-button"
                        onClick={() =>
                          handleCopyArtworkValue(
                            artworkPreview.imageUrl,
                            "Artwork image link copied."
                          )
                        }
                        type="button"
                      >
                        Copy image link
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="muted-box compact artwork-link-note">
                <strong>How this workaround behaves</strong>
                <p>
                  It reads public artwork pages only, then drops the artwork link, image link, and
                  available detail into the WhatsApp and email drafts below.
                </p>
              </div>
            )}
          </div>

          <div className="two-column-grid client-reachout-grid">
            <div className="message-card">
              <div className="client-channel-meta">
                <strong>WhatsApp</strong>
                <span>{reachOutChannels.whatsapp || "No WhatsApp or phone number on record"}</span>
              </div>

              <textarea
                rows={6}
                value={reachOutDraft.whatsapp}
                onChange={(event) =>
                  setReachOutDraft((current) => ({
                    ...current,
                    whatsapp: event.target.value,
                  }))
                }
              />

              <div className="button-row">
                {whatsappUrl ? (
                  <a className="primary-button" href={whatsappUrl} rel="noreferrer" target="_blank">
                    Open WhatsApp
                  </a>
                ) : (
                  <button className="primary-button" disabled type="button">
                    Open WhatsApp
                  </button>
                )}
              </div>
            </div>

            <div className="message-card">
              <div className="client-channel-meta">
                <strong>Email</strong>
                <span>{reachOutChannels.email || "No email address on record"}</span>
              </div>

              <label className="client-draft-field">
                <span>Subject</span>
                <input
                  type="text"
                  value={reachOutDraft.emailSubject}
                  onChange={(event) =>
                    setReachOutDraft((current) => ({
                      ...current,
                      emailSubject: event.target.value,
                    }))
                  }
                />
              </label>

              <label className="client-draft-field">
                <span>Message</span>
                <textarea
                  rows={6}
                  value={reachOutDraft.emailBody}
                  onChange={(event) =>
                    setReachOutDraft((current) => ({
                      ...current,
                      emailBody: event.target.value,
                    }))
                  }
                />
              </label>

              <div className="button-row">
                {emailUrl ? (
                  <a className="primary-button" href={emailUrl}>
                    Open email
                  </a>
                ) : (
                  <button className="primary-button" disabled type="button">
                    Open email
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )
    }

    if (activePanel === "contact") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Contact details</h2>
            </div>
          </div>

          <div className="client-editor-grid">
            <label>
              Consultant
              <select
                className="inline-select wide"
                value={client.ownerUserId || ""}
                onChange={(event) => handleUpdateClient({ ownerUserId: event.target.value })}
              >
                <option value="">Unassigned</option>
                {Object.values(usersById).map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Contact method
              <select
                className="inline-select wide"
                value={client.preferredContactMethod || ""}
                onChange={(event) =>
                  handleUpdateClient({ preferredContactMethod: event.target.value })
                }
              >
                {PREFERRED_CONTACT_OPTIONS.map((option) => (
                  <option key={option.value || "blank"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Importance rating
              <select
                className="inline-select wide"
                value={client.importanceRating || ""}
                onChange={(event) => handleUpdateClient({ importanceRating: event.target.value })}
              >
                <option value="">No rating set</option>
                {IMPORTANCE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <InterestEditor
            label="Artists of interest"
            values={client.artistsOfInterest || []}
            options={availableArtists}
            selectedValue={artistToAdd}
            onSelectedValueChange={setArtistToAdd}
            onAdd={() => {
              if (!artistToAdd) return
              handleUpdateClient({
                artistsOfInterest: [...(client.artistsOfInterest || []), artistToAdd],
              })
              setArtistToAdd("")
            }}
            onRemove={(value) =>
              handleUpdateClient({
                artistsOfInterest: (client.artistsOfInterest || []).filter((item) => item !== value),
              })
            }
            emptyLabel="No artist interests recorded yet."
          />

          <InterestEditor
            label="Styles of interest"
            values={client.stylesOfInterest || []}
            options={availableStyles}
            selectedValue={styleToAdd}
            onSelectedValueChange={setStyleToAdd}
            onAdd={() => {
              if (!styleToAdd) return
              handleUpdateClient({
                stylesOfInterest: [...(client.stylesOfInterest || []), styleToAdd],
              })
              setStyleToAdd("")
            }}
            onRemove={(value) =>
              handleUpdateClient({
                stylesOfInterest: (client.stylesOfInterest || []).filter((item) => item !== value),
              })
            }
            emptyLabel="No style interests recorded yet."
          />

          <div className="stack-list compact">
            <div>
              <strong className="client-subheading">Contact methods</strong>
              <div className="chip-row">
                {client.contactMethods.length ? (
                  client.contactMethods.map((item) => (
                    <span className="contact-chip" key={item.id}>
                      <strong>{item.type}</strong> {item.value}
                    </span>
                  ))
                ) : (
                  <span className="admin-inline-note">No contact methods recorded.</span>
                )}
              </div>
            </div>

            <div>
              <strong className="client-subheading">Addresses</strong>
              <div className="stack-list compact">
                {client.addresses.length ? (
                  client.addresses.map((address) => (
                    <div className="muted-box compact" key={address.id}>
                      <strong>{address.label}</strong>
                      <p>
                        {address.line1}
                        {address.line2 ? `, ${address.line2}` : ""}
                        <br />
                        {address.city}, {address.postcode}
                        <br />
                        {address.country}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="muted-box compact">
                    <p>No address recorded.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )
    }

    if (activePanel === "opportunities") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Opportunities</h2>
            </div>
          </div>

          {client.opportunities.length ? (
            <div className="stack-list compact">
              {client.opportunities.map((opportunity) => (
                <button
                  className="linked-opportunity compact"
                  key={opportunity.id}
                  onClick={() => onOpenOpportunity(opportunity.id)}
                  type="button"
                >
                  <div className="linked-opportunity-copy">
                    <strong>{opportunity.title}</strong>
                    <p>{opportunity.reasonSummary}</p>
                    <small>
                      {opportunity.relatedArtist || "Manual"}{" "}
                      {opportunity.relatedArtwork ? `· ${opportunity.relatedArtwork}` : ""}
                    </small>
                    {opportunity.recentSignal ? (
                      <small>
                        {humanizeToken(opportunity.recentSignal.type)} ·{" "}
                        {formatDateTime(opportunity.recentSignal.occurredAt)}
                      </small>
                    ) : null}
                  </div>
                  <StatusPill tone="info">{opportunity.status.replaceAll("_", " ")}</StatusPill>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState title="No open opportunities" description="Create one when there is a real sales reason." />
          )}
        </section>
      )
    }

    if (activePanel === "purchases") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Past purchases</h2>
              <p>Record a manual purchase here, then keep the full order history underneath.</p>
            </div>
          </div>

          <form className="inline-form" onSubmit={handleCreatePurchase}>
            <div className="client-editor-grid">
              <label>
                Purchase date
                <input
                  type="date"
                  value={purchaseForm.saleDate}
                  onChange={(event) => handlePurchaseFieldChange("saleDate", event.target.value)}
                />
              </label>

              <label>
                Artist
                <input
                  type="text"
                  placeholder="Lhouette"
                  value={purchaseForm.artist}
                  onChange={(event) => handlePurchaseFieldChange("artist", event.target.value)}
                />
              </label>

              <label>
                Artwork title
                <input
                  type="text"
                  placeholder="Duck Hunter"
                  value={purchaseForm.artworkTitle}
                  onChange={(event) => handlePurchaseFieldChange("artworkTitle", event.target.value)}
                />
              </label>

              <label>
                Edition
                <input
                  type="text"
                  placeholder="AP / 25"
                  value={purchaseForm.edition}
                  onChange={(event) => handlePurchaseFieldChange("edition", event.target.value)}
                />
              </label>

              <label>
                Quantity
                <input
                  min="1"
                  step="1"
                  type="number"
                  value={purchaseForm.quantity}
                  onChange={(event) => handlePurchaseFieldChange("quantity", event.target.value)}
                />
              </label>

              <label>
                Price (GBP)
                <input
                  min="0"
                  step="0.01"
                  type="number"
                  value={purchaseForm.salePrice}
                  onChange={(event) => handlePurchaseFieldChange("salePrice", event.target.value)}
                />
              </label>

              <label>
                Discount (GBP)
                <input
                  min="0"
                  step="0.01"
                  type="number"
                  value={purchaseForm.discount}
                  onChange={(event) => handlePurchaseFieldChange("discount", event.target.value)}
                />
              </label>

              <label>
                Sales channel
                <select
                  className="inline-select wide"
                  value={purchaseForm.salesChannel}
                  onChange={(event) => handlePurchaseFieldChange("salesChannel", event.target.value)}
                >
                  {SALES_CHANNEL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Tax note
                <select
                  className="inline-select wide"
                  value={purchaseForm.taxTreatment}
                  onChange={(event) => handlePurchaseFieldChange("taxTreatment", event.target.value)}
                >
                  {TAX_TREATMENT_OPTIONS.map((option) => (
                    <option key={option.value || "blank"} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Invoice reference
                <input
                  type="text"
                  placeholder="AFA-260712-01"
                  value={purchaseForm.invoiceReference}
                  onChange={(event) => handlePurchaseFieldChange("invoiceReference", event.target.value)}
                />
              </label>

              <label>
                Order reference
                <input
                  type="text"
                  placeholder="Optional"
                  value={purchaseForm.orderReference}
                  onChange={(event) => handlePurchaseFieldChange("orderReference", event.target.value)}
                />
              </label>

              <label>
                Payment status
                <select
                  className="inline-select wide"
                  value={purchaseForm.paymentStatus}
                  onChange={(event) => handlePurchaseFieldChange("paymentStatus", event.target.value)}
                >
                  {PAYMENT_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Payment date
                <input
                  type="date"
                  value={purchaseForm.paymentDate}
                  onChange={(event) => handlePurchaseFieldChange("paymentDate", event.target.value)}
                />
              </label>
            </div>

            <label>
              Notes
              <textarea
                rows={3}
                placeholder="Anything useful about the sale, framing, delivery, or how it was agreed."
                value={purchaseForm.notes}
                onChange={(event) => handlePurchaseFieldChange("notes", event.target.value)}
              />
            </label>

            <div className="button-row">
              <button className="primary-button" type="submit">
                Record purchase
              </button>
            </div>
          </form>

          {client.purchases.length ? (
            <div className="stack-list compact">
              {client.purchases.map((purchase) => {
                const ownerNote = getPurchaseOwnerNote(client, purchase)

                return (
                  <article className="purchase-history-card" key={purchase.id}>
                    <div className="purchase-history-header">
                      <div className="purchase-history-copy">
                        <strong>{formatDate(purchase.saleDate)}</strong>
                        <span>{getPurchaseReference(purchase)}</span>
                      </div>
                      <strong className="purchase-history-total">
                        {formatCurrency(purchase.totalAmount, purchase.currency || "GBP")}
                      </strong>
                    </div>

                    <div className="chip-row compact">
                      {purchase.sourceLabel ? (
                        <StatusPill tone="neutral">{purchase.sourceLabel}</StatusPill>
                      ) : null}
                      {purchase.salesChannel ? (
                        <StatusPill tone="neutral">
                          {humanizeToken(purchase.salesChannel)}
                        </StatusPill>
                      ) : null}
                      {purchase.paymentStatus ? (
                        <StatusPill tone="info">
                          {humanizeToken(purchase.paymentStatus)}
                        </StatusPill>
                      ) : null}
                    </div>

                    {ownerNote ? <p className="purchase-linked-note">{ownerNote}</p> : null}

                    <div className="stack-list compact">
                      {purchase.lines.map((line) => (
                        <div className="purchase-line-row" key={line.id}>
                          <div className="purchase-line-copy">
                            <strong>
                              {[line.artist, line.artworkTitle].filter(Boolean).join(" · ") ||
                                "Artwork line"}
                            </strong>
                            <small>
                              {[
                                line.edition,
                                line.quantity > 1 ? `Qty ${line.quantity}` : "",
                                line.taxTreatment ? humanizeToken(line.taxTreatment) : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </div>
                          <strong>{formatCurrency(line.lineTotal, purchase.currency || "GBP")}</strong>
                        </div>
                      ))}
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <EmptyState
              title="No purchase history loaded yet"
              description="Past purchases will appear here once historical or Shopify sales are linked to this client."
            />
          )}
        </section>
      )
    }

    if (activePanel === "linked") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Linked records</h2>
            </div>
          </div>

          {client.links.length ? (
            <div className="stack-list compact">
              {client.links.map((link) => (
                <div className="muted-box compact" key={link.id}>
                  <strong>{link.relatedClient?.displayName}</strong>
                  <p>
                    {link.relationshipType.replaceAll("_", " ")}
                    {link.isPrimary ? " · primary" : ""}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No linked records" description="This record stands alone in the current data." />
          )}
        </section>
      )
    }

    if (activePanel === "note") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Add note</h2>
            </div>
          </div>

          <form className="inline-form" onSubmit={onAddNote}>
            <textarea
              value={noteValue}
              onChange={(event) => onNoteValueChange(event.target.value)}
              placeholder="Example: Client asked to see new Lhouette works first."
              rows={3}
            />
            <button className="primary-button" type="submit">
              Save note
            </button>
          </form>
        </section>
      )
    }

    if (activePanel === "create") {
      if (client.isArchived) {
        return (
          <section className="section-card client-active-panel">
            <div className="section-card-header">
              <div>
                <h2>Create opportunity</h2>
              </div>
            </div>

            <EmptyState
              title="Restore this client first"
              description="Archived clients stay on file for history, but should be restored before they return to active outreach or opportunity work."
            />
          </section>
        )
      }

      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Create opportunity</h2>
            </div>
          </div>

          <form className="inline-form" onSubmit={onCreateOpportunity}>
            <label>
              Title
              <input
                type="text"
                value={opportunityForm.title}
                onChange={(event) => onOpportunityChange("title", event.target.value)}
                placeholder="Example: New Invader release follow-up"
              />
            </label>

            <label>
              Reason
              <textarea
                rows={3}
                value={opportunityForm.reasonSummary}
                onChange={(event) => onOpportunityChange("reasonSummary", event.target.value)}
                placeholder="Why is this worth contacting now?"
              />
            </label>

            <div className="two-column-grid">
              <label>
                Lead strength
                <select
                  className="inline-select wide"
                  value={opportunityForm.trafficLight}
                  onChange={(event) => onOpportunityChange("trafficLight", event.target.value)}
                >
                  {OPPORTUNITY_TRAFFIC_LIGHT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label} · {option.description}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Artist
                <input
                  type="text"
                  value={opportunityForm.relatedArtist}
                  onChange={(event) => onOpportunityChange("relatedArtist", event.target.value)}
                  placeholder="Example: Invader"
                />
              </label>

              <label>
                Artwork
                <input
                  type="text"
                  value={opportunityForm.relatedArtwork}
                  onChange={(event) => onOpportunityChange("relatedArtwork", event.target.value)}
                  placeholder="Example: New release"
                />
              </label>
            </div>

            <div className="two-column-grid">
              <label>
                Follow-up date
                <input
                  type="datetime-local"
                  value={opportunityForm.initialFollowUpAt}
                  onChange={(event) => onOpportunityChange("initialFollowUpAt", event.target.value)}
                />
              </label>

              <label>
                Follow-up method
                <select
                  className="inline-select wide"
                  value={opportunityForm.initialFollowUpMethod}
                  onChange={(event) => onOpportunityChange("initialFollowUpMethod", event.target.value)}
                >
                  <option value="manual">Manual</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="sms">Text</option>
                </select>
              </label>
            </div>

            <label>
              First next step
              <input
                type="text"
                value={opportunityForm.initialFollowUpReason}
                onChange={(event) => onOpportunityChange("initialFollowUpReason", event.target.value)}
                placeholder="Example: Send the image, price, and Shopify link."
              />
            </label>

            <button className="primary-button" type="submit">
              Create opportunity
            </button>
          </form>
        </section>
      )
    }

    if (activePanel === "timeline") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Timeline</h2>
            </div>
          </div>

          <TimelineList events={client.timeline} usersById={usersById} />
        </section>
      )
    }

    if (activePanel === "warnings") {
      return (
        <section className="section-card client-active-panel">
          <div className="section-card-header">
            <div>
              <h2>Warnings and restrictions</h2>
            </div>
          </div>

          <WarningList warnings={client.warnings} />
        </section>
      )
    }

    return null
  }

  return (
    <div className="client-inline-panel">
      <div className="section-card client-summary-card">
        <div className="client-summary-meta">
          <span>Consultant : {client.owner?.name || "Unassigned"}</span>
        </div>
        <SummaryBar client={client} />
        <div className="client-summary-actions">
          <div className="chip-row">
            {client.isArchived ? <StatusPill tone="neutral">Archived on file</StatusPill> : null}
          </div>

          <div className="button-row">
            {client.isArchived ? (
              <button className="secondary-button" onClick={handleRestoreClient} type="button">
                Restore client
              </button>
            ) : (
              <button className="ghost-button" onClick={handleArchiveClient} type="button">
                Archive client
              </button>
            )}
            <button
              className="ghost-button danger-button"
              onClick={handlePermanentlyDeleteClient}
              type="button"
            >
              Permanent delete
            </button>
          </div>
        </div>
        {client.archivedReason ? <span className="admin-inline-note">{client.archivedReason}</span> : null}
      </div>

      <div className="client-panel-strip" ref={panelAreaRef}>
        <div className="client-panel-buttons" role="tablist" aria-label="Client detail sections">
          {panelButtons.map((panel) => (
            <button
              aria-pressed={activePanel === panel.id}
              className={`client-panel-button ${activePanel === panel.id ? "active" : ""} ${
                draggedPanelId === panel.id ? "dragging" : ""
              } ${dragTargetPanelId === panel.id ? "drop-target" : ""}`}
              draggable
              key={panel.id}
              onClick={() => handlePanelButtonClick(panel.id)}
              onDragEnd={() => {
                setDraggedPanelId("")
                setDragTargetPanelId("")
              }}
              onDragOver={(event) => {
                event.preventDefault()
                if (!draggedPanelId || draggedPanelId === panel.id) return
                setDragTargetPanelId(panel.id)
              }}
              onDragStart={() => {
                setDraggedPanelId(panel.id)
                setDragTargetPanelId("")
              }}
              onDrop={(event) => {
                event.preventDefault()
                movePanelButton(draggedPanelId, panel.id)
                setDraggedPanelId("")
                setDragTargetPanelId("")
              }}
              type="button"
            >
              <span aria-hidden="true" className="client-panel-grip">
                ⋮⋮
              </span>
              {panel.label}
            </button>
          ))}
        </div>

        {renderActivePanel()}
      </div>
    </div>
  )
}

function ClientTable({
  rows,
  selectedClientId,
  onSelectClient,
  selectedClient,
  currentUser,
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
  onCreateManualSale,
  onOpenOpportunity,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
}) {
  const rowRefs = useRef(new Map())
  const hasMountedRef = useRef(false)

  useEffect(() => {
    if (!selectedClientId) return

    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      return
    }

    const frameId = window.requestAnimationFrame(() => {
      const rowNode = rowRefs.current.get(selectedClientId)
      if (!rowNode) return

      const rect = rowNode.getBoundingClientRect()
      const topOffset = 110

      if (rect.top < topOffset || rect.bottom > window.innerHeight - 120) {
        window.scrollTo({
          top: window.scrollY + rect.top - topOffset,
          behavior: "smooth",
        })
      }
    })

    return () => window.cancelAnimationFrame(frameId)
  }, [selectedClientId])

  return (
    <div className="client-work-table">
      <div className="client-work-table-head">
        <span>Contact</span>
        <span>Follow-up</span>
        <span>Consultant</span>
        <span>Contact details</span>
        <span>Interests</span>
        <span>Status</span>
      </div>

      <div className="client-work-table-body">
        {rows.map((row) => {
          const category = getClientRowCategory(row)
          const isSelected = selectedClientId === row.clientId
          const statusPills = getClientRowStatusPills(row)
          const subtitle = getVisibleSubtitle(row)

          return (
            <div className="client-work-row-group" key={row.clientId}>
              <article
                className={`client-work-row minimal ${isSelected ? "selected" : ""}`}
                onClick={() => onSelectClient(isSelected ? "" : row.clientId)}
                ref={(node) => {
                  if (node) {
                    rowRefs.current.set(row.clientId, node)
                  } else {
                    rowRefs.current.delete(row.clientId)
                  }
                }}
              >
                <span className={`priority-stripe ${category}`} aria-hidden="true" />

                <div className="client-work-cell compact contact" data-label="Contact">
                  <div className="pipeline-avatar small">{getInitials(row.displayName)}</div>
                  <div className="pipeline-contact-copy compact">
                    <strong>{row.displayName}</strong>
                    {subtitle ? <span>{subtitle}</span> : null}
                  </div>
                </div>

                <div className="client-work-cell compact" data-label="Follow-up">
                  <strong>{relativeLabel(row.nextFollowUpAt)}</strong>
                  <small>{formatDate(row.nextFollowUpAt)}</small>
                </div>

                <div className="client-work-cell compact" data-label="Consultant">
                  <strong>{row.ownerName}</strong>
                  <small>Rating {row.importanceRating || "—"}</small>
                </div>

                <div className="client-work-cell compact" data-label="Contact details">
                  <strong>{row.primaryEmail || row.primaryPhone || "No contact details"}</strong>
                  <small>{row.primaryEmail && row.primaryPhone ? row.primaryPhone : "Primary contact"}</small>
                </div>

                <div className="client-work-cell compact" data-label="Interests">
                  <strong>{row.artistsOfInterestLabel || "No artist preference recorded"}</strong>
                  <small>
                    {row.activeOpportunityCount
                      ? `${row.activeOpportunityCount} live opportunit${row.activeOpportunityCount === 1 ? "y" : "ies"}`
                      : row.leadQueueCount
                        ? `${row.leadQueueCount} lead${row.leadQueueCount === 1 ? "" : "s"} in dashboard`
                        : "No live opportunities"}
                  </small>
                </div>

                <div className="client-work-cell compact" data-label="Status">
                  <strong>{statusPills[0]?.label || "No flags"}</strong>
                  <small>{statusPills[1]?.label || "Expand to work this record"}</small>
                </div>
              </article>

              {isSelected && selectedClient ? (
                <div className="client-inline-row">
                  <ClientExpandedDetails
                    key={selectedClient.id}
                    client={selectedClient}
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
                    onCreateManualSale={onCreateManualSale}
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

export function ClientsPage({
  state,
  currentUser,
  selectedClientId,
  onSelectClient,
  onAddNote,
  onOpenOpportunity,
  onCreateOpportunity,
  onCreateManualSale,
  onUpdateClient,
  onArchiveClient,
  onRestoreClient,
  onPermanentlyDeleteClient,
}) {
  const [noteValue, setNoteValue] = useState("")
  const [search, setSearch] = useState("")
  const [quickFilter, setQuickFilter] = useState("all")
  const [sortBy, setSortBy] = useState("importance")
  const [ownerUserId, setOwnerUserId] = useState("")
  const [importance, setImportance] = useState("")
  const [type, setType] = useState("")
  const [doNotContact, setDoNotContact] = useState("any")
  const [fieldFilters, setFieldFilters] = useState([])
  const [draftField, setDraftField] = useState("Importance rating")
  const [draftValue, setDraftValue] = useState("")
  const [clientPanelOrder, setClientPanelOrder] = useState(() => loadStoredClientPanelOrder(currentUser?.id))
  const [opportunityForm, setOpportunityForm] = useState({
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
  })

  const deferredSearch = useDeferredValue(search.trim().toLowerCase())
  const workspaceRows = useMemo(() => buildClientWorkspaceRows(state, currentUser), [state, currentUser])
  const fieldOptions = useMemo(() => getClientFilterFieldOptions(state, currentUser), [state, currentUser])
  const filteredRows = useMemo(
    () =>
      filterClientWorkspaceRows(workspaceRows, {
        search: deferredSearch,
        quickFilter,
        ownerUserId,
        type,
        importance,
        doNotContact,
        fieldFilters,
      }),
    [deferredSearch, doNotContact, fieldFilters, importance, ownerUserId, quickFilter, type, workspaceRows]
  )
  const sortedRows = useMemo(() => sortClientWorkspaceRows(filteredRows, sortBy), [filteredRows, sortBy])
  const selectedClient = selectedClientId ? buildClientView(state, selectedClientId) : null
  const usersById = Object.fromEntries(state.users.map((user) => [user.id, user]))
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

  useEffect(() => {
    if (!selectedClientId) return
    if (sortedRows.some((row) => row.clientId === selectedClientId)) return
    onSelectClient("")
  }, [onSelectClient, selectedClientId, sortedRows])

  useEffect(() => {
    if (!currentUser?.id) return

    try {
      localStorage.setItem(
        getClientPanelStorageKey(currentUser.id),
        JSON.stringify(normalizeClientPanelOrder(clientPanelOrder))
      )
    } catch {
      // Ignore browser storage failures here so the client workspace remains usable.
    }
  }, [clientPanelOrder, currentUser?.id])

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

  function handleAddNote(event) {
    event.preventDefault()
    if (!selectedClient || !noteValue.trim()) return
    onAddNote({
      clientId: selectedClient.id,
      summary: noteValue,
      createdByUserId: currentUser.id,
    })
    setNoteValue("")
  }

  function handleOpportunityChange(key, value) {
    setOpportunityForm((current) => ({
      ...current,
      [key]: value,
    }))
  }

  function handleCreateOpportunity(event) {
    event.preventDefault()
    if (!selectedClient || !opportunityForm.title.trim() || !opportunityForm.reasonSummary.trim()) {
      return
    }

    onCreateOpportunity({
      clientId: selectedClient.id,
      ownerUserId: selectedClient.ownerUserId || currentUser.id,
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

    setOpportunityForm({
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
    })
  }

  function handleAddFieldFilter() {
    if (!draftField || !draftValue.trim()) return
    setFieldFilters((current) => [
      ...current,
      {
        id: `${draftField}-${draftValue}-${current.length}`,
        field: draftField,
        value: draftValue.trim(),
      },
    ])
    setDraftValue("")
  }

  const topProspectCount = workspaceRows.filter(
    (row) => !row.isArchived && (row.activeOpportunityCount || row.leadQueueCount || row.nextFollowUpAt)
  ).length
  const restrictedCount = workspaceRows.filter((row) => !row.isArchived && (row.doNotContact || row.warningCount)).length
  const customerCount = workspaceRows.filter((row) => !row.isArchived && row.clientStatus === "customer").length
  const prospectCount = workspaceRows.filter((row) => !row.isArchived && row.clientStatus === "prospect").length
  const activeClientCount = workspaceRows.filter((row) => !row.isArchived).length
  const archivedCount = workspaceRows.filter((row) => row.isArchived).length

  return (
    <div className="page-stack clients-page">
      <PageHeader
        eyebrow="Clients"
        title="Full client list and working records"
        description="Use clients as the full CRM directory. Open any record to review history, reach out, add notes, and create or review opportunities."
      />

      <div className="metric-grid">
        <MetricTile label="Active clients" value={activeClientCount} hint="Visible in active work" />
        <MetricTile label="Top prospects" value={topProspectCount} hint="Pipeline or dashboard lead" />
        <MetricTile label="Customers" value={customerCount} hint="Past buyers in the current view" />
        <MetricTile label="Prospects" value={prospectCount} hint="Prospect records in the current view" />
        <MetricTile label="Restricted" value={restrictedCount} hint="Warnings or contact restrictions" />
        <MetricTile label="Archived" value={archivedCount} hint="Kept on file, not active" />
        <MetricTile label="Showing now" value={sortedRows.length} hint="After filters and search" />
      </div>

      <SectionCard
        title="All clients"
        subtitle="Compact rows, quick filters, and clean inline client records."
      >
        <ClientToolbar
          filteredCount={sortedRows.length}
          search={search}
          onSearchChange={setSearch}
          quickFilter={quickFilter}
          onQuickFilterChange={setQuickFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          ownerUserId={ownerUserId}
          onOwnerChange={setOwnerUserId}
          importance={importance}
          onImportanceChange={setImportance}
          type={type}
          onTypeChange={setType}
          doNotContact={doNotContact}
          onDoNotContactChange={setDoNotContact}
          users={state.users}
        />

        <CsvFieldFilterBar
          fieldOptions={fieldOptions}
          draftField={draftField}
          draftValue={draftValue}
          onDraftFieldChange={setDraftField}
          onDraftValueChange={setDraftValue}
          onAddFilter={handleAddFieldFilter}
          activeFilters={fieldFilters}
          onRemoveFilter={(id) => setFieldFilters((current) => current.filter((filter) => filter.id !== id))}
        />

        <ClientTable
          rows={sortedRows}
          selectedClientId={selectedClientId}
          onSelectClient={onSelectClient}
          selectedClient={selectedClient}
          currentUser={currentUser}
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
          onCreateManualSale={onCreateManualSale}
          onOpenOpportunity={onOpenOpportunity}
          onUpdateClient={onUpdateClient}
          onArchiveClient={onArchiveClient}
          onRestoreClient={onRestoreClient}
          onPermanentlyDeleteClient={onPermanentlyDeleteClient}
        />
      </SectionCard>
    </div>
  )
}
