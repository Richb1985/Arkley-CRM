import { useMemo, useState } from "react"
import { CLIENT_TYPES } from "../../domain/crm/constants.js"
import { searchClients } from "../../domain/crm/state.js"
import { PageHeader, SectionCard, StatusPill } from "./Ui.jsx"

const emptyFilters = {
  search: "",
  ownerUserId: "",
  clientStatus: "",
  doNotContact: "any",
  type: "",
}

export function SearchListsPage({
  state,
  currentUser,
  onOpenClient,
  onCreateSavedList,
}) {
  const [filters, setFilters] = useState(emptyFilters)
  const [savedListName, setSavedListName] = useState("")

  const results = useMemo(
    () => searchClients(state, currentUser, filters),
    [state, currentUser, filters]
  )

  const visibleSavedLists = (state.savedLists || []).filter(
    (item) => currentUser.role === "admin" || item.createdByUserId === currentUser.id
  )

  function handleFilterChange(key, value) {
    setFilters((current) => ({
      ...current,
      [key]: value,
    }))
  }

  function applySavedList(savedList) {
    const nextFilters = { ...emptyFilters, ...savedList.filters }
    if (nextFilters.ownerUserId === "me") {
      nextFilters.ownerUserId = "me"
    }
    setFilters(nextFilters)
  }

  function handleSaveList(event) {
    event.preventDefault()
    if (!savedListName.trim()) return
    onCreateSavedList({
      name: savedListName.trim(),
      filters,
      createdByUserId: currentUser.id,
    })
    setSavedListName("")
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Search and lists"
        title="Find the right clients quickly"
        description="Search across names, contacts, artists of interest, and owner, then save useful filters for repeat outreach."
      />

      <SectionCard title="Filters" subtitle="Simple first version focused on day-to-day sales use.">
        <div className="filter-grid">
          <label>
            Search
            <input
              value={filters.search}
              onChange={(event) => handleFilterChange("search", event.target.value)}
              placeholder="Name, email, artist, tag"
              type="text"
            />
          </label>

          <label>
            Owner
            <select
              value={filters.ownerUserId}
              onChange={(event) => handleFilterChange("ownerUserId", event.target.value)}
            >
              <option value="">Any owner</option>
              <option value="me">My records</option>
              {state.users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Client status
            <select
              value={filters.clientStatus}
              onChange={(event) => handleFilterChange("clientStatus", event.target.value)}
            >
              <option value="">Any status</option>
              <option value="customer">Customer</option>
              <option value="prospect">Prospect</option>
            </select>
          </label>

          <label>
            Type
            <select value={filters.type} onChange={(event) => handleFilterChange("type", event.target.value)}>
              <option value="">Any type</option>
              <option value={CLIENT_TYPES.PERSON}>Person</option>
              <option value={CLIENT_TYPES.HOUSEHOLD}>Household</option>
              <option value={CLIENT_TYPES.ORGANISATION}>Organisation</option>
            </select>
          </label>

          <label>
            Do not contact
            <select
              value={filters.doNotContact}
              onChange={(event) => handleFilterChange("doNotContact", event.target.value)}
            >
              <option value="any">Either</option>
              <option value="no">Contactable only</option>
              <option value="yes">Restricted only</option>
            </select>
          </label>
        </div>
      </SectionCard>

      <div className="two-column-grid">
        <SectionCard title="Saved lists" subtitle="Reusable filters for repeat sales work.">
          <form className="inline-form" onSubmit={handleSaveList}>
            <label>
              Save current filter as
              <input
                type="text"
                value={savedListName}
                onChange={(event) => setSavedListName(event.target.value)}
                placeholder="Example: Invader prospects"
              />
            </label>
            <button className="primary-button" type="submit">
              Save list
            </button>
          </form>

          <div className="stack-list">
            {visibleSavedLists.map((savedList) => (
              <button className="linked-opportunity" key={savedList.id} onClick={() => applySavedList(savedList)}>
                <div>
                  <strong>{savedList.name}</strong>
                  <p>Created by {state.users.find((user) => user.id === savedList.createdByUserId)?.name || "Unknown"}</p>
                </div>
                <StatusPill tone="neutral">Apply</StatusPill>
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Search results" subtitle={`${results.length} matching records.`}>
          <div className="stack-list">
            {results.map((client) => (
              <button className="linked-opportunity" key={client.id} onClick={() => onOpenClient(client.id)}>
                <div>
                  <strong>{client.displayName}</strong>
                  <p>
                    {client.type} · {client.clientStatus} · Owner:{" "}
                    {state.users.find((user) => user.id === client.ownerUserId)?.name || "Unassigned"}
                  </p>
                </div>
                <div className="chip-row">
                  {client.doNotContact ? <StatusPill tone="danger">Do not contact</StatusPill> : null}
                  {client.artistsOfInterest[0] ? (
                    <StatusPill tone="info">{client.artistsOfInterest[0]}</StatusPill>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  )
}

