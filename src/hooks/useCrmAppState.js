import { useEffect, useRef, useState } from "react"
import { CRM_STORAGE_KEY } from "../domain/crm/constants.js"
import { applyContactImport, reverseContactImport } from "../domain/crm/importContacts.js"
import { applySalesImport, reverseSalesImport } from "../domain/crm/importSales.js"
import { createCrmSeedState, createEmptyCrmState } from "../domain/crm/sampleData.js"
import {
  addClientNote,
  archiveClientRecord,
  buildClientList,
  completeFollowUp,
  createManualSale as createManualSaleRecord,
  createAuthenticityReference,
  createAuthenticityReview,
  createStyleCatalogItem,
  createOpportunity,
  createSavedList,
  createFollowUp,
  dismissOpportunity,
  markOpportunityAsDeadLead,
  permanentlyDeleteClientRecord,
  permanentlyDeleteOpportunityRecord,
  promoteLeadToOpportunity,
  reassignOpportunity,
  resolveReviewBatch,
  resolveReviewItem,
  restoreArchivedClientRecord,
  saveArtistCatalogItem,
  snoozeOpportunity,
  updateClientRecord,
  updateOpportunityTrafficLight,
  updateOpportunityStatus,
} from "../domain/crm/state.js"
import {
  loadCrmStateFromSupabase,
  persistAddNote,
  persistAppliedContactImport,
  persistAppliedSalesImport,
  persistArchiveClientRecord,
  persistClientRecordUpdate,
  persistCompleteFollowUp,
  persistCreateFollowUp,
  persistCreateManualSale,
  persistCreateOpportunity,
  persistCreateSavedList,
  persistOpportunityUpdate,
  persistPermanentlyDeleteClientRecord,
  persistPermanentlyDeleteOpportunityRecord,
  persistRestoreArchivedClientRecord,
} from "../lib/crmSupabase.js"
import { loadDemoCrmState, saveDemoCrmState } from "../lib/crmBrowserStorage.js"
import { withTimeout } from "../lib/withTimeout.js"

const LEGACY_IMPORTANCE_MAP = {
  A: "5",
  B: "4",
  C: "3",
  D: "2",
  E: "1",
}
const REMOTE_LOAD_TIMEOUT_MS = 15000
const REMOTE_REFRESH_INTERVAL_MS = 120000
const MANAGED_CACHE_STORAGE_KEY = "arkley-crm-managed-cache-v1"

function hasClientRecords(state) {
  return (state?.clients?.length || 0) > 0
}

function getVisibleClientCount(state, currentUser) {
  if (!currentUser?.id) return 0
  return buildClientList(state, currentUser).length
}

function getSuspiciousSilentRefreshMessage(currentState, remoteState, currentUser, remoteUser = currentUser) {
  const currentClientCount = currentState?.clients?.length || 0
  const remoteClientCount = remoteState?.clients?.length || 0
  const currentVisibleClientCount = getVisibleClientCount(currentState, currentUser)
  const remoteVisibleClientCount = getVisibleClientCount(remoteState, remoteUser)

  if (currentVisibleClientCount >= 50) {
    const minimumExpectedVisibleCount = Math.max(10, Math.floor(currentVisibleClientCount * 0.35))
    if (remoteVisibleClientCount < minimumExpectedVisibleCount) {
      return "A live refresh returned far fewer visible client records than the last good workspace, so the app kept the current data instead of wiping your lists."
    }
  }

  if (currentClientCount >= 200) {
    const minimumExpectedClientCount = Math.max(50, Math.floor(currentClientCount * 0.35))
    if (remoteClientCount < minimumExpectedClientCount) {
      return "A live refresh returned far fewer client records than expected, so the app kept the current workspace instead of replacing it with an incomplete snapshot."
    }
  }

  return ""
}

function hasMeaningfulCrmData(state) {
  return Boolean(
    (state?.clients?.length || 0) > 0 ||
      (state?.contactMethods?.length || 0) > 0 ||
      (state?.sales?.length || 0) > 0 ||
      (state?.saleLines?.length || 0) > 0 ||
      (state?.opportunities?.length || 0) > 0 ||
      (state?.followUps?.length || 0) > 0 ||
      (state?.timelineEvents?.length || 0) > 0
  )
}

function normalizeLegacyImportanceRatings(state) {
  if (!state?.clients) return state

  const defaults = createEmptyCrmState()

  return {
    ...defaults,
    ...state,
    clients: state.clients.map((client) => {
      const normalized = LEGACY_IMPORTANCE_MAP[String(client.importanceRating || "").trim().toUpperCase()]
      if (!normalized) return client
      return {
        ...client,
        importanceRating: normalized,
      }
    }),
  }
}

function loadLegacyDemoState() {
  try {
    const raw = localStorage.getItem(CRM_STORAGE_KEY)
    if (!raw) return null
    return normalizeLegacyImportanceRatings(JSON.parse(raw))
  } catch {
    return null
  }
}

function getDefaultDemoState() {
  return createCrmSeedState()
}

function saveLegacyDemoState(state) {
  try {
    localStorage.setItem(CRM_STORAGE_KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

function removeLegacyDemoState() {
  try {
    localStorage.removeItem(CRM_STORAGE_KEY)
  } catch {
    // Ignore cleanup failures. IndexedDB is the main demo store now.
  }
}

function getManagedCacheStorageKey(userId) {
  return `${MANAGED_CACHE_STORAGE_KEY}:${userId}`
}

function loadManagedCachedState(userId) {
  if (!userId) return null

  try {
    const raw = localStorage.getItem(getManagedCacheStorageKey(userId))
    if (!raw) return null
    return normalizeLegacyImportanceRatings(JSON.parse(raw))
  } catch {
    return null
  }
}

function saveManagedCachedState(userId, state) {
  if (!userId) return false

  try {
    localStorage.setItem(getManagedCacheStorageKey(userId), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

function normalizeEmail(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
}

function normalizeWorkspaceUserId(value) {
  return String(value || "").trim()
}

export function resolveWorkspaceUser(currentUser, state) {
  if (!currentUser) return null

  const workspaceUsers = Array.isArray(state?.users) ? state.users : []
  const currentUserId = normalizeWorkspaceUserId(currentUser.id)
  const currentUserEmail = normalizeEmail(currentUser.email)

  const matchedUser =
    workspaceUsers.find((user) => normalizeWorkspaceUserId(user.id) === currentUserId) ||
    workspaceUsers.find((user) => normalizeEmail(user.email) === currentUserEmail)

  if (!matchedUser) {
    return currentUser
  }

  return {
    ...currentUser,
    id: matchedUser.id || currentUser.id,
    name: matchedUser.name || currentUser.name || currentUser.email || "",
    email: matchedUser.email || currentUser.email || "",
    role: matchedUser.role || currentUser.role || "sales",
    isActive: matchedUser.isActive ?? currentUser.isActive ?? true,
  }
}

export function useCrmAppState({ mode, session, currentUser = null, includeAdminTables = false }) {
  const sessionUserId = session?.user?.id || ""
  const currentUserId = currentUser?.id || ""
  const currentUserRole = currentUser?.role || ""
  const initialState =
    mode === "supabase"
      ? createEmptyCrmState()
      : mode === "demo"
        ? getDefaultDemoState()
        : createEmptyCrmState()

  const [state, setState] = useState(initialState)
  const [loading, setLoading] = useState(mode === "supabase" || mode === "demo")
  const [syncing, setSyncing] = useState(mode === "supabase")
  const [error, setError] = useState("")
  const [lastSavedAt, setLastSavedAt] = useState("")
  const [cacheStatus, setCacheStatus] = useState("none")
  const stateRef = useRef(state)
  const demoStorageHydratedRef = useRef(mode !== "demo")
  const remoteLoadInFlightRef = useRef(false)
  const pendingSupabaseMutationsRef = useRef(0)
  const remoteStateLoaderRef = useRef(null)
  const resolvedCurrentUser = resolveWorkspaceUser(currentUser, state)
  const visibilityUser =
    resolvedCurrentUser?.id || resolvedCurrentUser?.role
      ? {
          id: resolvedCurrentUser.id || "",
          role: resolvedCurrentUser.role || "",
        }
      : null

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    demoStorageHydratedRef.current = false

    if (mode === "demo") {
      remoteStateLoaderRef.current = null
      let ignore = false

      async function loadDemoState() {
        setLoading(true)
        setSyncing(false)

        try {
          const storedState = await loadDemoCrmState()
          const legacyState = storedState ? null : loadLegacyDemoState()
          const nextState = normalizeLegacyImportanceRatings(
            storedState || legacyState || getDefaultDemoState()
          )

          if (ignore) return

          stateRef.current = nextState
          demoStorageHydratedRef.current = true
          setState(nextState)
          setError("")

          if (!storedState && legacyState) {
            saveDemoCrmState(nextState)
              .then(() => {
                removeLegacyDemoState()
              })
              .catch(() => {
                saveLegacyDemoState(nextState)
              })
          }
        } catch (storageError) {
          if (ignore) return

          const legacyState = loadLegacyDemoState()
          const nextState = normalizeLegacyImportanceRatings(legacyState || getDefaultDemoState())
          stateRef.current = nextState
          demoStorageHydratedRef.current = true
          setState(nextState)
          setError(
            storageError?.message ||
              "The browser demo database could not be loaded. Falling back to the last local snapshot."
          )
        } finally {
          if (!ignore) setLoading(false)
        }
      }

      loadDemoState()

      return () => {
        ignore = true
      }
    }

    demoStorageHydratedRef.current = true

    if (mode !== "supabase" || !sessionUserId) {
      remoteStateLoaderRef.current = null
      const emptyState = createEmptyCrmState()
      stateRef.current = emptyState
      setState(emptyState)
      setLoading(false)
      setSyncing(false)
      setCacheStatus("none")
      return
    }

    let ignore = false

    async function loadRemoteState({ silent = false, force = false } = {}) {
      if (remoteLoadInFlightRef.current) {
        return null
      }

      if (!force && pendingSupabaseMutationsRef.current > 0) {
        return null
      }

      remoteLoadInFlightRef.current = true
      setSyncing(true)
      if (!silent) {
        setLoading(true)
      }

      try {
        const remoteState = await withTimeout(
          loadCrmStateFromSupabase({ includeAdminTables }),
          REMOTE_LOAD_TIMEOUT_MS,
          "Loading the live CRM data took too long. Please refresh and sign in again."
        )
        if (ignore) return
        const currentVisibilityUser = resolveWorkspaceUser(currentUser, stateRef.current)
        const remoteVisibilityUser = resolveWorkspaceUser(currentUser, remoteState)
        if (silent) {
          const suspiciousRefreshMessage = getSuspiciousSilentRefreshMessage(
            stateRef.current,
            remoteState,
            currentVisibilityUser,
            remoteVisibilityUser
          )
          if (suspiciousRefreshMessage) {
            setError(suspiciousRefreshMessage)
            return stateRef.current
          }
        }
        if (hasClientRecords(stateRef.current) && !hasClientRecords(remoteState)) {
          setError(
            "A live refresh returned no client rows, so the app kept the last loaded client list instead of clearing your workspace."
          )
          return stateRef.current
        }
        if (
          getVisibleClientCount(stateRef.current, currentVisibilityUser) > 0 &&
          getVisibleClientCount(remoteState, remoteVisibilityUser) === 0
        ) {
          setError(
            "A live refresh returned no visible client records for this signed-in account, so the app kept the last loaded workspace instead of clearing it."
          )
          return stateRef.current
        }
        if (silent && hasMeaningfulCrmData(stateRef.current) && !hasMeaningfulCrmData(remoteState)) {
          setError(
            "A live refresh returned no CRM rows, so the app kept the last loaded data instead of clearing your workspace."
          )
          return stateRef.current
        }
        stateRef.current = remoteState
        setState(remoteState)
        setError("")
        setCacheStatus("live")
        return remoteState
      } catch (loadError) {
        if (ignore) return
        setError(loadError.message || "Failed to load CRM data from Supabase.")
        return null
      } finally {
        remoteLoadInFlightRef.current = false
        if (!ignore) setSyncing(false)
        if (!ignore && !silent) setLoading(false)
      }
    }

    remoteStateLoaderRef.current = loadRemoteState

    const cachedState = loadManagedCachedState(sessionUserId)
    if (cachedState) {
      stateRef.current = cachedState
      setState(cachedState)
      setCacheStatus("restored")
      setLoading(false)
    } else {
      const emptyState = createEmptyCrmState()
      stateRef.current = emptyState
      setState(emptyState)
      setCacheStatus("empty")
      void loadRemoteState({ silent: false })
    }

    const refreshRemoteState = () => {
      void loadRemoteState({ silent: true })
    }

    const intervalId = window.setInterval(refreshRemoteState, REMOTE_REFRESH_INTERVAL_MS)

    return () => {
      ignore = true
      remoteStateLoaderRef.current = null
      window.clearInterval(intervalId)
    }
  }, [currentUserId, currentUserRole, includeAdminTables, mode, sessionUserId])

  useEffect(() => {
    if (mode !== "demo" || !demoStorageHydratedRef.current) {
      return
    }

    let cancelled = false

    saveDemoCrmState(state)
      .then(() => {
        if (!cancelled) {
          removeLegacyDemoState()
        }
      })
      .catch((storageError) => {
        if (cancelled) return

        const legacySaved = saveLegacyDemoState(state)
        if (!legacySaved) {
          setError(
            storageError?.message ||
              "The browser could not save the current demo data. Export the data before refreshing."
          )
        }
      })

    return () => {
      cancelled = true
    }
  }, [mode, state])

  useEffect(() => {
    if (mode !== "supabase" || !sessionUserId) {
      return
    }

    if (!hasClientRecords(state)) {
      return
    }

    if (getVisibleClientCount(state, visibilityUser) <= 0) {
      return
    }

    saveManagedCachedState(sessionUserId, state)
  }, [currentUserId, currentUserRole, mode, sessionUserId, state])

  function extractAddedItems(previousItems, nextItems) {
    const previousIds = new Set(previousItems.map((item) => item.id))
    return nextItems.filter((item) => !previousIds.has(item.id))
  }

  function findChangedItem(previousItems, nextItems, itemId) {
    const previous = previousItems.find((item) => item.id === itemId) || null
    const next = nextItems.find((item) => item.id === itemId) || null
    return { previous, next }
  }

  function extractChangedItems(previousItems, nextItems, predicate = null) {
    const previousById = new Map(previousItems.map((item) => [item.id, item]))

    return nextItems.filter((item) => {
      const previous = previousById.get(item.id)
      if (!previous || previous === item) return false
      return predicate ? predicate(previous, item) : true
    })
  }

  function applyMutation(reducer, persistFn) {
    const current = stateRef.current
    const next = reducer(current)
    stateRef.current = next
    setState(next)
    setError("")

    if (mode === "demo") {
      setLastSavedAt(new Date().toISOString())
      return Promise.resolve(next)
    }

    if (mode === "supabase" && persistFn) {
      pendingSupabaseMutationsRef.current += 1
      return persistFn(current, next)
        .then((persistedState) => {
          const resolvedState =
            persistedState && Array.isArray(persistedState.clients) ? persistedState : next

          stateRef.current = resolvedState
          setState(resolvedState)
          setLastSavedAt(new Date().toISOString())
          return resolvedState
        })
        .catch((persistError) => {
          stateRef.current = current
          setState(current)
          setError(persistError.message || "Failed to save changes to Supabase.")
          throw persistError
        })
        .finally(() => {
          pendingSupabaseMutationsRef.current = Math.max(0, pendingSupabaseMutationsRef.current - 1)
        })
    }

    return Promise.resolve(next)
  }

  return {
    state,
    loading,
    syncing,
    error,
    lastSavedAt,
    cacheStatus,
    resetDemoData() {
      if (mode !== "demo") return stateRef.current
      const nextState = createCrmSeedState()
      stateRef.current = nextState
      setState(nextState)
      return nextState
    },
    addNote(input) {
      return applyMutation(
        (current) => addClientNote(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          await persistAddNote({ timelineEvent, auditEvent })
        }
      )
    },
    completeFollowUp(input) {
      return applyMutation(
        (current) => completeFollowUp(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const { next: followUp } = findChangedItem(previous.followUps, next.followUps, input.followUpId)
          const clientRecord = next.clients.find((client) => client.id === followUp.clientId)
          const opportunity =
            next.opportunities.find((item) => item.id === followUp.opportunityId) || null

          await persistCompleteFollowUp({
            followUp,
            clientRecord,
            opportunity,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    snoozeOpportunity(input) {
      return applyMutation(
        (current) => snoozeOpportunity(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)
          const followUps = next.followUps.filter(
            (item) =>
              item.opportunityId === input.opportunityId &&
              previous.followUps.find((row) => row.id === item.id)?.status !== item.status
          )

          await persistOpportunityUpdate({
            opportunity,
            followUps,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    dismissOpportunity(input) {
      return applyMutation(
        (current) => dismissOpportunity(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)
          const followUps = next.followUps.filter(
            (item) =>
              item.opportunityId === input.opportunityId &&
              previous.followUps.find((row) => row.id === item.id)?.status !== item.status
          )

          await persistOpportunityUpdate({
            opportunity,
            followUps,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    markOpportunityAsDeadLead(input) {
      return applyMutation(
        (current) => markOpportunityAsDeadLead(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)
          const followUps = next.followUps.filter(
            (item) =>
              item.opportunityId === input.opportunityId &&
              previous.followUps.find((row) => row.id === item.id)?.status !== item.status
          )

          await persistOpportunityUpdate({
            opportunity,
            followUps,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    reassignOpportunity(input) {
      return applyMutation(
        (current) => reassignOpportunity(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)

          await persistOpportunityUpdate({
            opportunity,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    updateOpportunityStatus(input) {
      return applyMutation(
        (current) => updateOpportunityStatus(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)

          await persistOpportunityUpdate({
            opportunity,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    updateOpportunityTrafficLight(input) {
      return applyMutation(
        (current) => updateOpportunityTrafficLight(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)

          await persistOpportunityUpdate({
            opportunity,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    promoteLeadToOpportunity(input) {
      return applyMutation(
        (current) => promoteLeadToOpportunity(current, input),
        async (previous, next) => {
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const opportunity = next.opportunities.find((item) => item.id === input.opportunityId)

          await persistOpportunityUpdate({
            opportunity,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    createFollowUp(input) {
      return applyMutation(
        (current) => createFollowUp(current, input),
        async (previous, next) => {
          const [followUp] = extractAddedItems(previous.followUps, next.followUps)
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const clientRecord = next.clients.find((client) => client.id === input.clientId)

          await persistCreateFollowUp({
            followUp,
            clientRecord,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    createOpportunity(input) {
      return applyMutation(
        (current) => createOpportunity(current, input),
        async (previous, next) => {
          const [opportunity] = extractAddedItems(previous.opportunities, next.opportunities)
          const [signal] = extractAddedItems(previous.opportunitySignals, next.opportunitySignals)
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const [followUp] = extractAddedItems(previous.followUps, next.followUps)
          const clientRecord = next.clients.find((client) => client.id === input.clientId)

          await persistCreateOpportunity({
            opportunity,
            signal,
            timelineEvent,
            auditEvent,
            clientRecord,
            followUp,
          })
        }
      )
    },
    createManualSale(input) {
      return applyMutation(
        (current) => createManualSaleRecord(current, input),
        async (previous, next) => {
          const [sale] = extractAddedItems(previous.sales || [], next.sales || [])
          const [saleLine] = extractAddedItems(previous.saleLines || [], next.saleLines || [])
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          const clientRecord = next.clients.find((client) => client.id === input.clientId) || null

          if (!sale || !saleLine) {
            return next
          }

          await persistCreateManualSale({
            sale,
            saleLine,
            clientRecord,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    updateClientRecord(input) {
      return applyMutation(
        (current) => updateClientRecord(current, input),
        async (previous, next) => {
          const { next: clientRecord } = findChangedItem(previous.clients, next.clients, input.clientId)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)

          await persistClientRecordUpdate({
            clientRecord,
            auditEvent,
          })
        }
      )
    },
    archiveClientRecord(input) {
      return applyMutation(
        (current) =>
          archiveClientRecord(current, {
            ...input,
            userId: input.userId,
          }),
        async (previous, next) => {
          const { next: clientRecord } = findChangedItem(previous.clients, next.clients, input.clientId)
          const opportunities = extractChangedItems(
            previous.opportunities,
            next.opportunities,
            (_previousOpportunity, nextOpportunity) => nextOpportunity.clientId === input.clientId
          )
          const followUps = extractChangedItems(
            previous.followUps,
            next.followUps,
            (_previousFollowUp, nextFollowUp) => nextFollowUp.clientId === input.clientId
          )
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)

          await persistArchiveClientRecord({
            clientRecord,
            opportunities,
            followUps,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    restoreArchivedClientRecord(input) {
      return applyMutation(
        (current) =>
          restoreArchivedClientRecord(current, {
            ...input,
            userId: input.userId,
          }),
        async (previous, next) => {
          const { next: clientRecord } = findChangedItem(previous.clients, next.clients, input.clientId)
          const [timelineEvent] = extractAddedItems(previous.timelineEvents, next.timelineEvents)
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)

          await persistRestoreArchivedClientRecord({
            clientRecord,
            timelineEvent,
            auditEvent,
          })
        }
      )
    },
    permanentlyDeleteClientRecord(input) {
      return applyMutation(
        (current) =>
          permanentlyDeleteClientRecord(current, {
            ...input,
            userId: input.userId,
          }),
        async () => {
          await persistPermanentlyDeleteClientRecord({
            clientId: input.clientId,
          })
          return loadCrmStateFromSupabase({ includeAdminTables })
        }
      )
    },
    permanentlyDeleteOpportunityRecord(input) {
      return applyMutation(
        (current) =>
          permanentlyDeleteOpportunityRecord(current, {
            ...input,
            userId: input.userId,
          }),
        async (previous, next) => {
          const previousOpportunity = previous.opportunities.find(
            (opportunity) => opportunity.id === input.opportunityId
          )
          const { next: clientRecord } = previousOpportunity
            ? findChangedItem(previous.clients, next.clients, previousOpportunity.clientId)
            : { next: null }

          await persistPermanentlyDeleteOpportunityRecord({
            opportunityId: input.opportunityId,
            clientRecord,
          })
          return loadCrmStateFromSupabase({ includeAdminTables })
        }
      )
    },
    createStyleCatalogItem(input) {
      if (mode !== "demo") {
        setError(
          "Style catalogue editing is enabled in demo mode for now. Managed catalogue tables will be added before live setup."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => createStyleCatalogItem(current, input))
    },
    saveArtistCatalogItem(input) {
      if (mode !== "demo") {
        setError(
          "Artist catalogue editing is enabled in demo mode for now. Managed catalogue tables will be added before live setup."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => saveArtistCatalogItem(current, input))
    },
    createAuthenticityReference(input) {
      if (mode !== "demo") {
        setError(
          "Signature-library saving is enabled in demo mode for now. Managed file storage will be added before live rollout."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => createAuthenticityReference(current, input))
    },
    createAuthenticityReview(input) {
      if (mode !== "demo") {
        setError(
          "Signature-check history is enabled in demo mode for now. Managed persistence will be added before live rollout."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => createAuthenticityReview(current, input))
    },
    createSavedList(input) {
      return applyMutation(
        (current) => createSavedList(current, input),
        async (previous, next) => {
          const [savedList] = extractAddedItems(previous.savedLists || [], next.savedLists || [])
          const [auditEvent] = extractAddedItems(previous.auditEvents, next.auditEvents)
          await persistCreateSavedList({ savedList, auditEvent })
        }
      )
    },
    applyContactImport(preview) {
      return applyMutation(
        (current) => applyContactImport(current, preview),
        async (previous, next) => {
          await persistAppliedContactImport({
            previousState: previous,
            nextState: next,
          })
          return loadCrmStateFromSupabase({ includeAdminTables })
        }
      )
    },
    reverseContactImport(batchId) {
      if (mode !== "demo") {
        setError(
          "Import reversal is enabled in demo mode only for now. Live import history will be managed once the hosted import workflow is in place."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => reverseContactImport(current, batchId))
    },
    applySalesImport(preview) {
      return applyMutation(
        (current) => applySalesImport(current, preview),
        async (previous, next) => {
          await persistAppliedSalesImport({
            previousState: previous,
            nextState: next,
          })
          return loadCrmStateFromSupabase({ includeAdminTables })
        }
      )
    },
    reverseSalesImport(batchId) {
      if (mode !== "demo") {
        setError(
          "Sales import reversal is enabled in demo mode only for now. Live import history will be managed once the hosted import workflow is in place."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => reverseSalesImport(current, batchId))
    },
    resolveReviewItem(input) {
      if (mode !== "demo") {
        setError(
          "Import review handling is enabled in demo mode only for now. Managed review persistence will be added before live rollout."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => resolveReviewItem(current, input))
    },
    keepImportBatchAsIs(input) {
      if (mode !== "demo") {
        setError(
          "Import review handling is enabled in demo mode only for now. Managed review persistence will be added before live rollout."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) =>
        resolveReviewBatch(current, {
          ...input,
          chosenAction: "kept_as_is",
        })
      )
    },
    removeImportBatch(input) {
      if (mode !== "demo") {
        setError(
          "Import removal is enabled in demo mode only for now. Managed import rollback will be added before live rollout."
        )
        return Promise.resolve(stateRef.current)
      }

      return applyMutation((current) => {
        const batch = (current.importBatches || []).find((item) => item.id === input.batchId)
        if (!batch || !batch.canReverseSafely || batch.reversedAt) return current

        const reversedState =
          batch.importType === "sales"
            ? reverseSalesImport(current, input.batchId)
            : reverseContactImport(current, input.batchId)

        return resolveReviewBatch(reversedState, {
          batchId: input.batchId,
          userId: input.userId,
          chosenAction: "removed_file",
          note: batch.fileName ? `${batch.fileName} removed from CRM.` : "Import batch removed from CRM.",
        })
      })
    },
    refreshLiveData({ silent = true, force = true } = {}) {
      if (mode !== "supabase" || !remoteStateLoaderRef.current) {
        return Promise.resolve(stateRef.current)
      }

      return remoteStateLoaderRef.current({ silent, force }).then(
        (nextState) => nextState || stateRef.current
      )
    },
    resolvedCurrentUser,
  }
}
