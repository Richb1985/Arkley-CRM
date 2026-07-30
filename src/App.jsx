import { Component, useEffect, useState } from "react"
import "./App.css"
import arkleyLogo from "./assets/arkley-logo-black.png"
import { AdminPage } from "./components/crm/AdminPage.jsx"
import { AuthenticityPage } from "./components/crm/AuthenticityPage.jsx"
import { ClientsPage } from "./components/crm/ClientsPage.jsx"
import { DashboardPage } from "./components/crm/DashboardPage.jsx"
import { DemoRecoveryPage } from "./components/crm/DemoRecoveryPage.jsx"
import { LoginScreen } from "./components/crm/LoginScreen.jsx"
import { OpportunitiesPage } from "./components/crm/OpportunitiesPage.jsx"
import {
  buildClientList,
  buildDashboardItems,
  getFollowUpQueue,
  getPipelineOpportunities,
} from "./domain/crm/state.js"
import { useAuthSession } from "./hooks/useAuthSession.js"
import { useCrmAppState } from "./hooks/useCrmAppState.js"
import { runMailchimpCampaignSync } from "./lib/mailchimpIntegration.js"

const STUCK_LOADING_HELP_DELAY_MS = 8000

function LoadingScreen({ title, description, error = "", onReset, onReload }) {
  const [showRecovery, setShowRecovery] = useState(false)

  useEffect(() => {
    setShowRecovery(false)
    const timeoutId = window.setTimeout(() => {
      setShowRecovery(true)
    }, STUCK_LOADING_HELP_DELAY_MS)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [description, error, title])

  return (
    <div className="loading-shell">
      <div className="loading-card">
        <div className="eyebrow">Arkley Fine Art CRM</div>
        <h1>{title}</h1>
        <p>{description}</p>
        {error ? (
          <div className="inline-alert danger">
            <strong>Loading hit a problem.</strong>
            <span>{error}</span>
          </div>
        ) : null}
        {showRecovery ? (
          <div className="loading-recovery">
            <p>This is taking longer than it should. You can reset the live sign-in without losing your CRM data.</p>
            <div className="button-row">
              <button className="primary-button" onClick={onReset} type="button">
                Return to sign in
              </button>
              <button className="secondary-button" onClick={onReload} type="button">
                Reload app
              </button>
              <button
                className="ghost-button"
                onClick={() => window.location.assign("/?demo-recovery=1")}
                type="button"
              >
                Open recovery
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function InlineBanner({ tone = "info", children }) {
  return <div className={`top-banner ${tone}`}>{children}</div>
}

function AppShell({ currentUser, authMode, onSignOut, page, onChangePage, children }) {
  const canAccessSetup = authMode === "supabase" || currentUser.role === "admin"
  const navItems = [
    { id: "dashboard", label: "Dashboard" },
    { id: "clients", label: "Clients" },
    { id: "opportunities", label: "Opportunities" },
    ...(currentUser.role === "admin" ? [{ id: "authenticity", label: "Authenticity" }] : []),
    ...(canAccessSetup ? [{ id: "admin", label: "Setup" }] : []),
  ]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <img className="brand-logo" src={arkleyLogo} alt="Arkley Fine Art" />
        <div className="brand-block-copy">
          <div className="eyebrow">Arkley Fine Art</div>
          <h1>Sales CRM</h1>
          <p>Dashboard finds who to contact, Opportunities tracks live interest, and Clients holds the full record.</p>
        </div>
      </div>

        <nav className="nav-stack">
          {navItems.map((item) => (
            <button
              className={`nav-button ${page === item.id ? "active" : ""}`}
              key={item.id}
              onClick={() => onChangePage(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="signed-in-panel">
            <strong>{currentUser.name}</strong>
            <span>
              {currentUser.role} · {authMode === "supabase" ? "Managed auth" : "Demo mode"}
            </span>
          </div>
          <button className="ghost-button block" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-panel">{children}</main>
    </div>
  )
}

class WorkspaceErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = {
      error: null,
      stack: "",
    }
  }

  static getDerivedStateFromError(error) {
    return {
      error,
      stack: String(error?.stack || ""),
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error("CRM workspace render failed", error, errorInfo)
    this.setState({
      error,
      stack: String(error?.stack || errorInfo?.componentStack || ""),
    })
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }

    return (
      <div className="loading-shell">
        <div className="loading-card">
          <div className="eyebrow">Arkley Fine Art CRM</div>
          <h1>CRM workspace hit a runtime error</h1>
          <p>The page stayed open so we can see the actual error instead of dropping into a blank screen.</p>
          <div className="inline-alert danger">
            <strong>{this.state.error?.name || "Error"}</strong>
            <span>{this.state.error?.message || "Unknown runtime error."}</span>
          </div>
          {this.state.stack ? (
            <pre className="error-stack-preview">{this.state.stack}</pre>
          ) : null}
          <div className="button-row">
            <button className="primary-button" onClick={() => window.location.reload()} type="button">
              Reload app
            </button>
          </div>
        </div>
      </div>
    )
  }
}

export default function App() {
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo-recovery") === "1") {
    return <DemoRecoveryPage />
  }

  const auth = useAuthSession()
  const [page, setPage] = useState("dashboard")
  const currentUser = auth.profile
  const crm = useCrmAppState({
    mode: auth.mode,
    session: auth.session,
    currentUser,
    includeAdminTables: page === "admin",
  })
  const workspaceUser = crm.resolvedCurrentUser || currentUser
  const [selectedClientId, setSelectedClientId] = useState("")
  const [selectedOpportunityId, setSelectedOpportunityId] = useState("")

  const normalizedPage = page === "search" ? "clients" : page
  const canAccessSetup = auth.mode === "supabase" || workspaceUser?.role === "admin"
  const visiblePage =
    workspaceUser?.role !== "admin" && normalizedPage === "authenticity"
      ? "dashboard"
      : !canAccessSetup && normalizedPage === "admin"
        ? "dashboard"
      : normalizedPage
  const clients = workspaceUser ? buildClientList(crm.state, workspaceUser) : []
  const opportunities = workspaceUser ? getPipelineOpportunities(crm.state, workspaceUser) : []
  const dashboardItems = workspaceUser ? buildDashboardItems(crm.state, workspaceUser) : []
  const followUps = workspaceUser ? getFollowUpQueue(crm.state, workspaceUser) : []

  function handleAuthSubmit({ email, password }) {
    auth.clearError()
    if (auth.mode === "supabase") {
      auth.signInManaged(email, password)
      return
    }
    auth.signInDemo(email, password)
  }

  function openClient(clientId) {
    setSelectedClientId(clientId)
    setPage("clients")
  }

  function openOpportunity(opportunityId) {
    setSelectedOpportunityId(opportunityId)
    setPage("opportunities")
  }

  function handlePromoteLeadToOpportunity(opportunityId) {
    crm
      .promoteLeadToOpportunity({
        opportunityId,
        userId: workspaceUser.id,
      })
      .then(() => {
        setSelectedOpportunityId(opportunityId)
        setPage("opportunities")
      })
  }

  function handleCompleteFollowUp(followUpId, defaultOutcome = "Personal follow-up completed.") {
    const outcome = window.prompt("What was the result of this action?", defaultOutcome)
    if (outcome === null) return
    crm.completeFollowUp({
      followUpId,
      outcome: outcome.trim() || defaultOutcome,
      completedByUserId: workspaceUser.id,
    })
  }

  async function handleResetToLogin() {
    try {
      await auth.signOut()
    } finally {
      window.location.assign("/")
    }
  }

  function handleReloadApp() {
    window.location.reload()
  }

  async function handleRunMailchimpSync(options) {
    const result = await runMailchimpCampaignSync(options)

    if (result?.mode === "sync") {
      await crm.refreshLiveData({ silent: true, force: true })
    }

    return result
  }

  if (auth.loading) {
    return (
      <LoadingScreen
        title="Loading the CRM foundation"
        description="Checking the account session before the CRM opens."
        error={auth.error}
        onReset={handleResetToLogin}
        onReload={handleReloadApp}
      />
    )
  }

  if (!auth.session || !currentUser) {
    return (
      <LoginScreen
        mode={auth.mode}
        error={auth.error}
        onSubmit={handleAuthSubmit}
        onDemoLogin={auth.signInDemo}
      />
    )
  }

  if (crm.loading) {
    return (
      <LoadingScreen
        title="Loading the CRM foundation"
        description="Preparing the live CRM workspace and client records."
        error={crm.error}
        onReset={handleResetToLogin}
        onReload={handleReloadApp}
      />
    )
  }

  return (
    <WorkspaceErrorBoundary>
      <AppShell
        currentUser={workspaceUser}
        authMode={auth.mode}
        onSignOut={auth.signOut}
        page={visiblePage}
        onChangePage={setPage}
      >
        {crm.error ? (
          <InlineBanner tone="danger">
            {crm.error}
            {auth.mode === "supabase"
              ? " The app is still ready for review in demo mode, but live persistence needs checking once credentials are supplied."
              : ""}
          </InlineBanner>
        ) : null}

        {auth.mode === "supabase" && crm.syncing ? (
          <InlineBanner tone="neutral">
            {crm.cacheStatus === "restored"
              ? "Syncing live CRM data. Showing the last local snapshot while the latest records load."
              : "Syncing live CRM data in the background."}
          </InlineBanner>
        ) : null}

        {crm.lastSavedAt ? (
          <InlineBanner tone="neutral">
            Last saved: {new Date(crm.lastSavedAt).toLocaleString("en-GB")}
          </InlineBanner>
        ) : null}

        {visiblePage === "dashboard" ? (
          <DashboardPage
            key={`dashboard-${workspaceUser.id}`}
            state={crm.state}
            currentUser={workspaceUser}
            dashboardItems={dashboardItems}
            followUps={followUps}
            users={crm.state.users}
            onOpenClient={openClient}
            onOpenOpportunity={openOpportunity}
            onCompleteFollowUp={handleCompleteFollowUp}
            onAddNote={crm.addNote}
            onCreateOpportunity={crm.createOpportunity}
            onUpdateClient={crm.updateClientRecord}
            onArchiveClient={crm.archiveClientRecord}
            onRestoreClient={crm.restoreArchivedClientRecord}
            onPermanentlyDeleteClient={crm.permanentlyDeleteClientRecord}
            onSnooze={(opportunityId) =>
              crm.snoozeOpportunity({
                opportunityId,
                days: 7,
                userId: workspaceUser.id,
              })
            }
            onMarkDeadLead={(opportunityId, reason) =>
              crm.markOpportunityAsDeadLead({
                opportunityId,
                reason,
                userId: workspaceUser.id,
              })
            }
            onReassign={(opportunityId, ownerUserId) =>
              crm.reassignOpportunity({
                opportunityId,
                ownerUserId,
                userId: workspaceUser.id,
              })
            }
            onMarkContacted={(opportunityId) =>
              crm.updateOpportunityStatus({
                opportunityId,
                status: "contacted",
                userId: workspaceUser.id,
              })
            }
            onPromoteLead={handlePromoteLeadToOpportunity}
          />
        ) : null}

        {visiblePage === "clients" ? (
          <ClientsPage
            key={`clients-${workspaceUser.id}`}
            state={crm.state}
            currentUser={workspaceUser}
            clients={clients}
            selectedClientId={selectedClientId}
            onSelectClient={setSelectedClientId}
            onAddNote={crm.addNote}
            onOpenOpportunity={openOpportunity}
            onCreateOpportunity={crm.createOpportunity}
            onCreateManualSale={crm.createManualSale}
            onUpdateClient={crm.updateClientRecord}
            onArchiveClient={crm.archiveClientRecord}
            onRestoreClient={crm.restoreArchivedClientRecord}
            onPermanentlyDeleteClient={crm.permanentlyDeleteClientRecord}
          />
        ) : null}

        {visiblePage === "opportunities" ? (
          <OpportunitiesPage
            state={crm.state}
            currentUser={workspaceUser}
            opportunities={opportunities}
            selectedOpportunityId={selectedOpportunityId}
            onSelectOpportunity={setSelectedOpportunityId}
            onOpenClient={openClient}
            onUpdateStatus={(opportunityId, status) =>
              crm.updateOpportunityStatus({
                opportunityId,
                status,
                userId: workspaceUser.id,
              })
            }
            onUpdateTrafficLight={(opportunityId, trafficLight) =>
              crm.updateOpportunityTrafficLight({
                opportunityId,
                trafficLight,
                userId: workspaceUser.id,
              })
            }
            onCompleteFollowUp={handleCompleteFollowUp}
            onCreateFollowUp={crm.createFollowUp}
            onAddNote={crm.addNote}
            onReassign={(opportunityId, ownerUserId) =>
              crm.reassignOpportunity({
                opportunityId,
                ownerUserId,
                userId: workspaceUser.id,
              })
            }
            onMarkDeadLead={(opportunityId, reason) =>
              crm.markOpportunityAsDeadLead({
                opportunityId,
                reason,
                userId: workspaceUser.id,
              })
            }
            onPermanentlyDeleteOpportunity={(opportunityId) =>
              crm.permanentlyDeleteOpportunityRecord({
                opportunityId,
                userId: workspaceUser.id,
              })
            }
          />
        ) : null}

        {visiblePage === "authenticity" && workspaceUser.role === "admin" ? (
          <AuthenticityPage
            state={crm.state}
            currentUser={workspaceUser}
            onCreateAuthenticityReference={crm.createAuthenticityReference}
            onCreateAuthenticityReview={crm.createAuthenticityReview}
          />
        ) : null}

        {visiblePage === "admin" && canAccessSetup ? (
          <AdminPage
            state={crm.state}
            currentUser={workspaceUser}
            authMode={auth.mode}
            lastSavedAt={crm.lastSavedAt}
            onResetDemoData={crm.resetDemoData}
            onApplyContactImport={crm.applyContactImport}
            onReverseContactImport={crm.reverseContactImport}
            onApplySalesImport={crm.applySalesImport}
            onReverseSalesImport={crm.reverseSalesImport}
            onKeepImportBatchAsIs={crm.keepImportBatchAsIs}
            onRemoveImportBatch={crm.removeImportBatch}
            onCreateStyleCatalogItem={crm.createStyleCatalogItem}
            onSaveArtistCatalogItem={crm.saveArtistCatalogItem}
            onRunMailchimpSync={handleRunMailchimpSync}
            onRefreshLiveData={crm.refreshLiveData}
          />
        ) : null}
      </AppShell>
    </WorkspaceErrorBoundary>
  )
}
