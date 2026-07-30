import test from "node:test"
import assert from "node:assert/strict"
import { createCrmSeedState } from "../domain/crm/sampleData.js"
import {
  archiveClientRecord,
  buildArtistClientSuggestions,
  buildClientList,
  buildDashboardItems,
  buildClientView,
  buildClientWorkspaceRows,
  buildOpportunityView,
  createManualSale,
  createStyleCatalogItem,
  createOpportunity,
  filterClientWorkspaceRows,
  getFollowUpQueue,
  markOpportunityAsDeadLead,
  getPipelineOpportunities,
  permanentlyDeleteClientRecord,
  permanentlyDeleteOpportunityRecord,
  promoteLeadToOpportunity,
  restoreArchivedClientRecord,
  saveArtistCatalogItem,
  searchClients,
  sortClientWorkspaceRows,
  updateClientRecord,
} from "../domain/crm/state.js"

test("dashboard keeps urgent opportunities at the top of the list", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const items = buildDashboardItems(state, currentUser)

  assert.ok(items.every((item) => item.workflowStage === "lead_queue"))
  assert.equal(items[0].category, "urgent")
  assert.deepEqual(
    items.map((item) => item.opportunityId).sort(),
    ["opp-harriet-lhouette", "opp-warren-invader"]
  )
})

test("dashboard limits sales-user view to their own opportunities", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-sales-1")
  const items = buildDashboardItems(state, currentUser)

  assert.equal(items.length, 1)
  assert.equal(items[0].opportunityId, "opp-warren-invader")
})

test("artist matcher ranks past buyers of the same artist first", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const suggestions = buildArtistClientSuggestions(state, currentUser, {
    artistName: "Invader",
  })

  assert.ok(suggestions.length >= 2)
  assert.equal(suggestions[0].clientId, "client-warren-household")
  assert.match(suggestions[0].reasons[0].label, /Bought Invader before/i)
  assert.ok(suggestions.some((item) => item.clientId === "client-harriet-cole"))
})

test("artist matcher can lift clients from notes and style interest even without purchase history", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const suggestions = buildArtistClientSuggestions(state, currentUser, {
    artistName: "Lhouette",
    styleNames: ["Prints"],
  })
  const harriet = suggestions.find((item) => item.clientId === "client-harriet-cole")

  assert.ok(harriet)
  assert.ok(harriet.noteMatchCount >= 1)
  assert.ok(harriet.reasons.some((reason) => /timeline|notes/i.test(reason.label)))
})

test("artist matcher can lift buyers of linked artists in the same style", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const suggestions = buildArtistClientSuggestions(state, currentUser, {
    artistName: "Stik",
  })
  const harriet = suggestions.find((item) => item.clientId === "client-harriet-cole")

  assert.ok(harriet)
  assert.ok(harriet.relatedArtistPurchaseOrderCount >= 1)
  assert.ok(harriet.matchedRelatedArtistNames.includes("Lhouette"))
  assert.ok(
    harriet.reasons.some((reason) => /related artists in the same style/i.test(reason.label))
  )
})

test("sales users without a managed profile row can still see unassigned clients", () => {
  const state = createCrmSeedState()
  state.clients.push({
    id: "client-unassigned-managed-import",
    type: "person",
    displayName: "Managed Import Client",
    firstName: "Managed",
    lastName: "Import",
    householdName: "",
    organisationName: "",
    jobTitle: "",
    ownerUserId: "",
    preferredContactMethod: "email",
    importanceRating: "3",
    clientStatus: "prospect",
    artistsOfInterest: [],
    stylesOfInterest: [],
    tags: [],
    legacyCategories: [],
    mailchimpStatus: "",
    emailMarketingStatus: "",
    unsubscribeDate: "",
    consentSource: "",
    consentRecordedAt: "",
    doNotContact: false,
    deceased: false,
    lastPersonalContactAt: "",
    nextFollowUpAt: "",
    summary: "",
    rawSourceData: {},
    createdAt: "2026-07-10T09:00:00.000Z",
    updatedAt: "2026-07-10T09:00:00.000Z",
  })

  const managedSalesUser = {
    id: "supabase-user-missing-profile",
    name: "Managed Sales",
    email: "sales@example.com",
    role: "sales",
    isActive: true,
  }

  const visibleClients = buildClientList(state, managedSalesUser)

  assert.ok(visibleClients.some((client) => client.id === "client-unassigned-managed-import"))
})

test("sales users with a visible profile can still see unassigned clients", () => {
  const state = createCrmSeedState()
  state.clients.push({
    id: "client-unassigned-visible-profile",
    type: "person",
    displayName: "Visible Profile Client",
    firstName: "Visible",
    lastName: "Profile",
    householdName: "",
    organisationName: "",
    jobTitle: "",
    ownerUserId: "",
    preferredContactMethod: "email",
    importanceRating: "3",
    clientStatus: "prospect",
    artistsOfInterest: [],
    stylesOfInterest: [],
    tags: [],
    legacyCategories: [],
    mailchimpStatus: "",
    emailMarketingStatus: "",
    unsubscribeDate: "",
    consentSource: "",
    consentRecordedAt: "",
    doNotContact: false,
    deceased: false,
    lastPersonalContactAt: "",
    nextFollowUpAt: "",
    summary: "",
    rawSourceData: {},
    createdAt: "2026-07-10T09:00:00.000Z",
    updatedAt: "2026-07-10T09:00:00.000Z",
  })

  const visibleClients = buildClientList(state, state.users.find((user) => user.id === "user-sales-1"))

  assert.ok(visibleClients.some((client) => client.id === "client-unassigned-visible-profile"))
})

test("pipeline opportunities show only engaged leads that have been moved out of the dashboard queue", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-sales-2")
  const items = getPipelineOpportunities(state, currentUser)

  assert.equal(items.length, 1)
  assert.equal(items[0].id, "opp-cedar-invader")
  assert.equal(items[0].workflowStage, "pipeline")
})

test("sales users without a managed profile row can still see unassigned opportunities", () => {
  const state = createCrmSeedState()
  const nextState = {
    ...state,
    opportunities: state.opportunities.map((opportunity) =>
      opportunity.id === "opp-cedar-invader"
        ? {
            ...opportunity,
            ownerUserId: "",
          }
        : opportunity
    ),
  }
  const managedSalesUser = {
    id: "supabase-user-missing-profile",
    name: "Managed Sales",
    email: "sales@example.com",
    role: "sales",
    isActive: true,
  }

  const items = getPipelineOpportunities(nextState, managedSalesUser)

  assert.equal(items.length, 1)
  assert.equal(items[0].id, "opp-cedar-invader")
})

test("sales users with a visible profile can still see unassigned opportunities", () => {
  const state = createCrmSeedState()
  const nextState = {
    ...state,
    opportunities: state.opportunities.map((opportunity) =>
      opportunity.id === "opp-cedar-invader"
        ? {
            ...opportunity,
            ownerUserId: "",
          }
        : opportunity
    ),
  }
  const currentUser = nextState.users.find((user) => user.id === "user-sales-2")
  const items = getPipelineOpportunities(nextState, currentUser)

  assert.equal(items.length, 1)
  assert.equal(items[0].id, "opp-cedar-invader")
})

test("opportunity view prepares channel drafts from the related artwork context", () => {
  const state = createCrmSeedState()
  const opportunity = buildOpportunityView(state, "opp-warren-invader")

  assert.match(opportunity.draftMessages.whatsapp, /Invader/i)
  assert.match(opportunity.draftMessages.emailBody, /Pixel Flower/i)
  assert.match(opportunity.draftMessages.sms, /Arkley Fine Art/i)
})

test("searchClients can filter by artist interest and do-not-contact state", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const results = searchClients(state, currentUser, {
    search: "Invader",
    ownerUserId: "",
    clientStatus: "customer",
    doNotContact: "no",
    type: "",
  })

  assert.ok(results.some((client) => client.id === "client-warren-household"))
  assert.ok(!results.some((client) => client.id === "client-thomas-gray"))
})

test("createOpportunity adds an opportunity and its first follow-up", () => {
  const state = createCrmSeedState()
  const nextState = createOpportunity(state, {
    clientId: "client-harriet-cole",
    ownerUserId: "user-admin",
    title: "Manual release follow-up",
    reasonSummary: "Harriet asked to hear first about the next release.",
    relatedArtist: "Invader",
    relatedArtwork: "New release",
    sourceType: "phone_call",
    initialFollowUpAt: "2026-07-02T10:00:00.000Z",
    initialFollowUpReason: "Send the preview images.",
    initialFollowUpMethod: "email",
    createdByUserId: "user-admin",
  })

  assert.equal(nextState.opportunities.length, state.opportunities.length + 1)
  assert.equal(nextState.followUps.length, state.followUps.length + 1)
  assert.equal(nextState.opportunities.at(-1).title, "Manual release follow-up")
  assert.equal(nextState.opportunities.at(-1).workflowStage, "pipeline")
})

test("createManualSale records purchase history and promotes an active prospect to customer", () => {
  const state = createCrmSeedState()
  const nextState = createManualSale(state, {
    clientId: "client-cedar-private-office",
    saleDate: "2026-07-12",
    artist: "Lhouette",
    artworkTitle: "Duck Hunter",
    edition: "AP 1/3",
    quantity: 1,
    salePrice: 9600,
    discount: 0,
    taxTreatment: "margin_scheme",
    salesChannel: "gallery",
    invoiceReference: "AFA-260712-01",
    orderReference: "",
    paymentStatus: "paid",
    paymentDate: "2026-07-12",
    notes: "Recorded manually after an in-gallery sale.",
    createdByUserId: "user-sales-2",
  })

  const client = buildClientView(nextState, "client-cedar-private-office")

  assert.equal(nextState.sales.length, state.sales.length + 1)
  assert.equal(nextState.saleLines.length, state.saleLines.length + 1)
  assert.equal(client.clientStatus, "customer")
  assert.equal(client.orderCount, 1)
  assert.equal(client.lifetimeSpend, 9600)
  assert.equal(client.purchases[0].invoiceReference, "AFA-260712-01")
  assert.equal(client.purchases[0].lines[0].artist, "Lhouette")
  assert.equal(nextState.timelineEvents[0].type, "purchase_recorded")
  assert.equal(nextState.auditEvents[0].entityType, "sale")
})

test("promoteLeadToOpportunity moves a dashboard lead into the active pipeline", () => {
  const state = createCrmSeedState()
  const nextState = promoteLeadToOpportunity(state, {
    opportunityId: "opp-harriet-lhouette",
    userId: "user-admin",
  })
  const promoted = nextState.opportunities.find((item) => item.id === "opp-harriet-lhouette")

  assert.equal(promoted.workflowStage, "pipeline")
  assert.equal(promoted.status, "interested")
})

test("markOpportunityAsDeadLead removes a lead from active work but keeps it on the client record", () => {
  const state = createCrmSeedState()
  const nextState = markOpportunityAsDeadLead(state, {
    opportunityId: "opp-harriet-lhouette",
    userId: "user-admin",
    reason: "Liked Lhouette, but not buying right now.",
  })
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const dashboardItems = buildDashboardItems(nextState, currentUser)
  const client = buildClientView(nextState, "client-harriet-cole")
  const opportunity = client.opportunities.find((item) => item.id === "opp-harriet-lhouette")
  const followUp = nextState.followUps.find((item) => item.opportunityId === "opp-harriet-lhouette")

  assert.ok(!dashboardItems.some((item) => item.opportunityId === "opp-harriet-lhouette"))
  assert.equal(opportunity.status, "not_interested")
  assert.equal(opportunity.closeReason, "Liked Lhouette, but not buying right now.")
  assert.equal(followUp.status, "cancelled")
  assert.equal(client.nextFollowUpAt, "")
})

test("getFollowUpQueue returns only due items for the current owner", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-sales-1")
  const queue = getFollowUpQueue(state, currentUser)

  assert.equal(queue.length, 1)
  assert.equal(queue[0].clientId, "client-warren-household")
})

test("client workspace rows expose synthesized CSV-style fields for filtering", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const rows = buildClientWorkspaceRows(state, currentUser)
  const harriet = rows.find((row) => row.clientId === "client-harriet-cole")

  assert.equal(harriet.filterValues["First name"], "Harriet")
  assert.equal(harriet.filterValues.Email, "harriet@example.com")
  assert.equal(harriet.filterValues.Country, "United Kingdom")
})

test("client workspace filters can narrow by CSV field values", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const rows = buildClientWorkspaceRows(state, currentUser)
  const filtered = filterClientWorkspaceRows(rows, {
    quickFilter: "all",
    search: "",
    ownerUserId: "",
    type: "",
    importance: "",
    doNotContact: "any",
    fieldFilters: [{ id: "country", field: "Country", value: "United Kingdom" }],
  })

  assert.ok(filtered.length >= 1)
  assert.ok(filtered.every((row) => row.filterValues.Country === "United Kingdom"))
})

test("client workspace sorting by open opportunities lifts active prospects higher", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const rows = buildClientWorkspaceRows(state, currentUser)
  const sorted = sortClientWorkspaceRows(rows, "open_opportunities")

  assert.ok(sorted[0].workItemCount >= sorted.at(-1).workItemCount)
})

test("archiveClientRecord hides a client from active lists without erasing the record", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const nextState = archiveClientRecord(state, {
    clientId: "client-harriet-cole",
    userId: "user-admin",
    reason: "Keep on file for future releases, but remove from active work.",
  })
  const rows = buildClientWorkspaceRows(nextState, currentUser)
  const activeRows = filterClientWorkspaceRows(rows, {
    quickFilter: "all",
    search: "",
    ownerUserId: "",
    type: "",
    importance: "",
    doNotContact: "any",
    fieldFilters: [],
  })
  const archivedRows = filterClientWorkspaceRows(rows, {
    quickFilter: "archived",
    search: "",
    ownerUserId: "",
    type: "",
    importance: "",
    doNotContact: "any",
    fieldFilters: [],
  })
  const client = buildClientView(nextState, "client-harriet-cole")

  assert.ok(!activeRows.some((row) => row.clientId === "client-harriet-cole"))
  assert.ok(archivedRows.some((row) => row.clientId === "client-harriet-cole"))
  assert.equal(client.isArchived, true)
  assert.equal(client.clientStatus, "archived")
  assert.equal(client.nextFollowUpAt, "")
  assert.equal(buildDashboardItems(nextState, currentUser).some((item) => item.clientId === "client-harriet-cole"), false)
})

test("restoreArchivedClientRecord returns a client to the active lists", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const archivedState = archiveClientRecord(state, {
    clientId: "client-harriet-cole",
    userId: "user-admin",
    reason: "Archive for now.",
  })
  const restoredState = restoreArchivedClientRecord(archivedState, {
    clientId: "client-harriet-cole",
    userId: "user-admin",
  })
  const rows = buildClientWorkspaceRows(restoredState, currentUser)
  const activeRows = filterClientWorkspaceRows(rows, {
    quickFilter: "all",
    search: "",
    ownerUserId: "",
    type: "",
    importance: "",
    doNotContact: "any",
    fieldFilters: [],
  })

  assert.ok(activeRows.some((row) => row.clientId === "client-harriet-cole"))
  assert.equal(buildClientView(restoredState, "client-harriet-cole").isArchived, false)
})

test("permanentlyDeleteClientRecord removes a client and all directly linked CRM records", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const nextState = permanentlyDeleteClientRecord(state, {
    clientId: "client-harriet-cole",
    userId: "user-admin",
  })
  const dashboardItems = buildDashboardItems(nextState, currentUser)

  assert.equal(buildClientView(nextState, "client-harriet-cole"), null)
  assert.ok(!nextState.contactMethods.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!nextState.addresses.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!nextState.sales.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!nextState.saleLines.some((item) => item.saleId.startsWith("sale-harriet-")))
  assert.ok(!nextState.opportunities.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!nextState.followUps.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!nextState.timelineEvents.some((item) => item.clientId === "client-harriet-cole"))
  assert.ok(!dashboardItems.some((item) => item.clientId === "client-harriet-cole"))
  assert.equal(nextState.auditEvents[0].action, "permanently_deleted")
})

test("permanentlyDeleteOpportunityRecord removes a single opportunity and its live work", () => {
  const state = createCrmSeedState()
  const currentUser = state.users.find((user) => user.id === "user-admin")
  const nextState = permanentlyDeleteOpportunityRecord(state, {
    opportunityId: "opp-harriet-lhouette",
    userId: "user-admin",
  })
  const client = buildClientView(nextState, "client-harriet-cole")
  const dashboardItems = buildDashboardItems(nextState, currentUser)

  assert.equal(buildOpportunityView(nextState, "opp-harriet-lhouette"), null)
  assert.ok(!nextState.opportunitySignals.some((item) => item.opportunityId === "opp-harriet-lhouette"))
  assert.ok(!nextState.followUps.some((item) => item.opportunityId === "opp-harriet-lhouette"))
  assert.ok(!nextState.timelineEvents.some((item) => item.opportunityId === "opp-harriet-lhouette"))
  assert.ok(!client.opportunities.some((item) => item.id === "opp-harriet-lhouette"))
  assert.equal(client.nextFollowUpAt, "")
  assert.ok(!dashboardItems.some((item) => item.opportunityId === "opp-harriet-lhouette"))
  assert.equal(nextState.auditEvents[0].action, "permanently_deleted")
})

test("client view shows purchase history and includes linked household sales", () => {
  const state = createCrmSeedState()
  const household = buildClientView(state, "client-warren-household")
  const james = buildClientView(state, "client-james-warren")

  assert.equal(household.purchases.length, 4)
  assert.equal(james.purchases.length, 4)
  assert.equal(james.purchases[0].client.id, "client-warren-household")
  assert.ok(james.purchases[0].lines.length >= 1)
})

test("client workspace importance sorting treats 5 as highest", () => {
  const rows = [
    { displayName: "Low", importanceRating: "2", workItemCount: 0 },
    { displayName: "High", importanceRating: "5", workItemCount: 0 },
    { displayName: "Mid", importanceRating: "3", workItemCount: 0 },
  ]

  const sorted = sortClientWorkspaceRows(rows, "importance")

  assert.equal(sorted[0].displayName, "High")
  assert.equal(sorted.at(-1).displayName, "Low")
})

test("updateClientRecord saves editable client fields", () => {
  const state = createCrmSeedState()
  const nextState = updateClientRecord(state, {
    clientId: "client-harriet-cole",
    updates: {
      preferredContactMethod: "email",
      importanceRating: "4",
      artistsOfInterest: ["Invader", "Lhouette", "Mr Doodle"],
      stylesOfInterest: ["Urban contemporary", "Prints"],
    },
    userId: "user-admin",
  })

  const client = nextState.clients.find((item) => item.id === "client-harriet-cole")

  assert.equal(client.preferredContactMethod, "email")
  assert.equal(client.importanceRating, "4")
  assert.deepEqual(client.artistsOfInterest, ["Invader", "Lhouette", "Mr Doodle"])
  assert.deepEqual(client.stylesOfInterest, ["Prints", "Urban contemporary"])
  assert.equal(nextState.auditEvents[0].entityType, "client")
})

test("createStyleCatalogItem adds a new reusable style", () => {
  const state = createCrmSeedState()
  const nextState = createStyleCatalogItem(state, {
    name: "Blue chip editions",
    userId: "user-admin",
  })

  assert.ok(nextState.styleCatalog.some((item) => item.name === "Blue chip editions"))
  assert.equal(nextState.auditEvents[0].entityType, "style_catalog")
})

test("saveArtistCatalogItem links an artist to selected styles", () => {
  const state = createCrmSeedState()
  const nextState = saveArtistCatalogItem(state, {
    artistId: "artist-invader",
    name: "Invader",
    styleIds: ["style-urban-contemporary", "style-new-editions"],
    userId: "user-admin",
  })

  const artist = nextState.artistCatalog.find((item) => item.id === "artist-invader")

  assert.deepEqual(artist.styleIds, ["style-urban-contemporary", "style-new-editions"])
  assert.equal(nextState.auditEvents[0].entityType, "artist_catalog")
})
