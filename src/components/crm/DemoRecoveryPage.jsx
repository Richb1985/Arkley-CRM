import { useEffect, useState } from "react"
import { CRM_STORAGE_KEY } from "../../domain/crm/constants.js"
import { loadDemoCrmState } from "../../lib/crmBrowserStorage.js"
import { importRecoveredDemoStateToSupabase } from "../../lib/crmRecoveryImport.js"
import { isSupabaseConfigured, supabase } from "../../lib/supabase.js"
import { withTimeout } from "../../lib/withTimeout.js"

const RECOVERY_LOAD_WATCHDOG_MS = 4500
const MANAGED_SESSION_TIMEOUT_MS = 10000
const MANAGED_ROLE_TIMEOUT_MS = 8000

function summarizeState(state) {
  const count = (value) => (Array.isArray(value) ? value.length : 0)

  return {
    users: count(state.users),
    clients: count(state.clients),
    contactMethods: count(state.contactMethods),
    addresses: count(state.addresses),
    contactRestrictions: count(state.contactRestrictions),
    opportunities: count(state.opportunities),
    opportunitySignals: count(state.opportunitySignals),
    followUps: count(state.followUps),
    timelineEvents: count(state.timelineEvents),
    auditEvents: count(state.auditEvents),
    sales: count(state.sales),
    saleLines: count(state.saleLines),
    savedLists: count(state.savedLists),
    syncRuns: count(state.syncRuns),
    importBatches: count(state.importBatches),
    importRows: count(state.importRows),
    reviewItems: count(state.reviewItems),
    styleCatalog: count(state.styleCatalog),
    artistCatalog: count(state.artistCatalog),
  }
}

function loadLegacyRecoveryState() {
  if (typeof window === "undefined") return null

  try {
    const raw = window.localStorage.getItem(CRM_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function DemoRecoveryPage() {
  const [status, setStatus] = useState("Loading browser demo state...")
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState("")
  const [recoveredState, setRecoveredState] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [managedSession, setManagedSession] = useState(null)
  const [managedRole, setManagedRole] = useState("")
  const [sessionLoading, setSessionLoading] = useState(Boolean(isSupabaseConfigured && supabase))
  const [importStatus, setImportStatus] = useState("idle")
  const [importError, setImportError] = useState("")
  const [importResult, setImportResult] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function loadState() {
      setError("")
      setSummary(null)
      setRecoveredState(null)
      setStatus("Loading browser demo state...")

      const watchdogId = window.setTimeout(() => {
        if (cancelled) return

        const legacyState = loadLegacyRecoveryState()
        if (legacyState) {
          const nextSummary = summarizeState(legacyState)
          window.__arkleyDemoRecovery = { found: true, summary: nextSummary, state: legacyState }
          setRecoveredState(legacyState)
          setSummary(nextSummary)
          setStatus("Browser recovery used the saved local snapshot because the main browser database took too long.")
          setError("")
          return
        }

        setStatus("The browser demo state is taking too long to load.")
        setError("Close any other Arkley CRM tabs in this browser, then press Retry browser recovery.")
      }, RECOVERY_LOAD_WATCHDOG_MS)

      try {
        const state = await loadDemoCrmState()
        window.clearTimeout(watchdogId)

        if (cancelled) return

        if (!state) {
          const legacyState = loadLegacyRecoveryState()
          if (legacyState) {
            const nextSummary = summarizeState(legacyState)
            window.__arkleyDemoRecovery = { found: true, summary: nextSummary, state: legacyState }
            setRecoveredState(legacyState)
            setSummary(nextSummary)
            setStatus("Browser recovery used the saved local snapshot because no IndexedDB demo state was found.")
            return
          }

          window.__arkleyDemoRecovery = { found: false, summary: null, state: null }
          setStatus("No browser demo state was found on this origin.")
          return
        }

        const nextSummary = summarizeState(state)
        window.__arkleyDemoRecovery = { found: true, summary: nextSummary, state }
        setRecoveredState(state)
        setSummary(nextSummary)
        setStatus("Browser demo state loaded successfully.")
      } catch (loadError) {
        window.clearTimeout(watchdogId)
        if (cancelled) return

        const legacyState = loadLegacyRecoveryState()
        if (legacyState) {
          const nextSummary = summarizeState(legacyState)
          window.__arkleyDemoRecovery = { found: true, summary: nextSummary, state: legacyState }
          setRecoveredState(legacyState)
          setSummary(nextSummary)
          setStatus("Browser recovery used the saved local snapshot because the main browser database could not be read.")
          setError("")
          return
        }

        const message = loadError?.message || "The browser demo state could not be loaded."
        window.__arkleyDemoRecovery = { found: false, error: message, summary: null, state: null }
        setError(message)
        setStatus("Browser demo state could not be loaded.")
      }
    }

    loadState()

    return () => {
      cancelled = true
    }
  }, [loadAttempt])

  useEffect(() => {
    let cancelled = false

    async function syncManagedSession(session) {
      if (cancelled) return

      setManagedSession(session)

      if (session?.user?.id) {
        try {
          const { data: profile, error: profileError } = await withTimeout(
            supabase.from("user_profiles").select("role").eq("user_id", session.user.id).maybeSingle(),
            MANAGED_ROLE_TIMEOUT_MS,
            "Checking the live CRM profile took too long."
          )

          if (cancelled) return
          setManagedRole(profileError ? "" : profile?.role || "")
        } catch {
          if (cancelled) return
          setManagedRole("")
        }
      } else {
        setManagedRole("")
      }

      if (!cancelled) {
        setSessionLoading(false)
      }
    }

    async function loadManagedSession() {
      if (!isSupabaseConfigured || !supabase) {
        setSessionLoading(false)
        return
      }

      setSessionLoading(true)

      try {
        const {
          data: { session },
        } = await withTimeout(
          supabase.auth.getSession(),
          MANAGED_SESSION_TIMEOUT_MS,
          "Checking the live CRM sign-in took too long."
        )

        await syncManagedSession(session)
      } catch {
        if (!cancelled) {
          setManagedSession(null)
          setManagedRole("")
          setSessionLoading(false)
        }
      }
    }

    loadManagedSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      await syncManagedSession(nextSession)
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [])

  function handleDownload() {
    if (!recoveredState) return

    const blob = new Blob([JSON.stringify(recoveredState, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `arkley-demo-recovery-${Date.now()}.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  async function handleImport() {
    if (!recoveredState || !managedSession) return

    setImportStatus("running")
    setImportError("")
    setImportResult(null)

    try {
      const result = await importRecoveredDemoStateToSupabase(recoveredState)
      setImportResult(result)
      setImportStatus("success")
    } catch (importFailure) {
      setImportError(importFailure?.message || "The recovered CRM state could not be imported.")
      setImportStatus("error")
    }
  }

  function handleRetry() {
    setLoadAttempt((current) => current + 1)
  }

  function handleOpenLiveCrm() {
    window.location.href = "/"
  }

  return (
    <div className="loading-shell">
      <div className="loading-card">
        <div className="eyebrow">Arkley Fine Art CRM</div>
        <h1>Demo Recovery</h1>
        <p>{status}</p>
        <button className="ghost-button" onClick={handleOpenLiveCrm} style={{ marginBottom: "1rem" }}>
          Open live CRM
        </button>
        {error ? <p>{error}</p> : null}
        {!summary ? (
          <button className="ghost-button" onClick={handleRetry} style={{ marginBottom: "1rem" }}>
            Retry browser recovery
          </button>
        ) : null}
        {summary ? (
          <>
            <button className="ghost-button" onClick={handleDownload} style={{ marginBottom: "1rem" }}>
              Download recovery JSON
            </button>
            {isSupabaseConfigured ? (
              <>
                <p style={{ marginTop: 0 }}>
                  {sessionLoading
                    ? "Checking the live CRM sign-in on this browser..."
                    : managedSession?.user?.email
                      ? `Live CRM session found for ${managedSession.user.email}${managedRole ? ` (${managedRole})` : ""}.`
                      : "No live CRM session is active on this browser yet. Sign into the live CRM first, then refresh this page."}
                </p>
                <button
                  className="ghost-button"
                  disabled={!managedSession || importStatus === "running"}
                  onClick={handleImport}
                  style={{ marginBottom: "1rem" }}
                >
                  {importStatus === "running"
                    ? "Importing recovered data into live CRM..."
                    : "Import recovered data into live CRM"}
                </button>
                {importError ? <p>{importError}</p> : null}
                {importResult ? (
                  <pre style={{ textAlign: "left", whiteSpace: "pre-wrap" }}>
                    {JSON.stringify(importResult, null, 2)}
                  </pre>
                ) : null}
              </>
            ) : null}
            {recoveredState ? (
              <textarea
                data-testid="recovery-state-json"
                readOnly
                value={JSON.stringify(recoveredState)}
                style={{
                  position: "absolute",
                  left: "-9999px",
                  width: "1px",
                  height: "1px",
                  opacity: 0,
                  pointerEvents: "none",
                }}
              />
            ) : null}
            <pre style={{ textAlign: "left", whiteSpace: "pre-wrap" }}>{JSON.stringify(summary, null, 2)}</pre>
          </>
        ) : null}
      </div>
    </div>
  )
}
