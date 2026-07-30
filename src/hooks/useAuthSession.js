import { useEffect, useRef, useState } from "react"
import { CRM_DEMO_AUTH_KEY, DEMO_PASSWORD, DEMO_USERS } from "../domain/crm/constants.js"
import {
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  PRESENCE_IDLE_TIMEOUT_MS,
} from "../domain/crm/presence.js"
import { isSupabaseConfigured, supabase } from "../lib/supabase.js"
import {
  clearPresenceSessionKey,
  endPresenceSession,
  startPresenceSession,
  touchPresenceSession,
} from "../lib/userPresence.js"
import { withTimeout } from "../lib/withTimeout.js"

const MANAGED_AUTH_TIMEOUT_MS = 10000
const PROFILE_LOOKUP_TIMEOUT_MS = 8000

function loadDemoSession() {
  try {
    const saved = localStorage.getItem(CRM_DEMO_AUTH_KEY)
    if (!saved) return null
    return JSON.parse(saved)
  } catch {
    return null
  }
}

function saveDemoSession(session) {
  if (!session) {
    localStorage.removeItem(CRM_DEMO_AUTH_KEY)
    return
  }
  localStorage.setItem(CRM_DEMO_AUTH_KEY, JSON.stringify(session))
}

async function fetchProfile(userId, email) {
  const fallbackProfile = {
    id: userId,
    name: email,
    email,
    role: "sales",
    isActive: true,
  }

  if (!supabase) return fallbackProfile

  try {
    const { data, error } = await withTimeout(
      supabase
        .from("user_profiles")
        .select("user_id, display_name, role, is_active")
        .eq("user_id", userId)
        .maybeSingle(),
      PROFILE_LOOKUP_TIMEOUT_MS,
      "Looking up your CRM profile took too long."
    )

    if (error) {
      return fallbackProfile
    }

    return {
      ...fallbackProfile,
      name: data?.display_name || fallbackProfile.name,
      role: data?.role || fallbackProfile.role,
      isActive: data?.is_active ?? fallbackProfile.isActive,
    }
  } catch {
    return fallbackProfile
  }
}

export function useAuthSession() {
  const isManagedMode = Boolean(isSupabaseConfigured && supabase)
  const [forcedMode, setForcedMode] = useState("")
  const [loading, setLoading] = useState(true)
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [error, setError] = useState("")
  const signOutRequestedRef = useRef(false)
  const hadManagedSessionRef = useRef(false)
  const managedPresenceUserIdRef = useRef("")
  const managedPresenceClosingRef = useRef(false)
  const lastPresenceHeartbeatAtRef = useRef(0)
  const inactivityTimeoutRef = useRef(0)
  const effectiveMode = forcedMode || (isManagedMode ? "supabase" : "demo")

  function clearInactivityTimeout() {
    if (typeof window === "undefined") return
    if (inactivityTimeoutRef.current) {
      window.clearTimeout(inactivityTimeoutRef.current)
      inactivityTimeoutRef.current = 0
    }
  }

  function scheduleInactivityTimeout() {
    if (typeof window === "undefined") return
    clearInactivityTimeout()
    inactivityTimeoutRef.current = window.setTimeout(() => {
      setError("Signed out after 5 minutes of inactivity. Sign in again to continue.")
      void signOut({
        endedReason: "inactive_timeout",
      })
    }, PRESENCE_IDLE_TIMEOUT_MS)
  }

  async function sendPresenceHeartbeat({ force = false } = {}) {
    const userId = managedPresenceUserIdRef.current
    if (!userId || managedPresenceClosingRef.current) return

    const result = await touchPresenceSession({
      userId,
      force,
      lastHeartbeatAt: lastPresenceHeartbeatAtRef.current,
    })

    if (result?.touchedAt) {
      lastPresenceHeartbeatAtRef.current = result.touchedAt
    }
  }

  useEffect(() => {
    if (forcedMode === "demo" || !isManagedMode) {
      managedPresenceUserIdRef.current = ""
      managedPresenceClosingRef.current = false
      lastPresenceHeartbeatAtRef.current = 0
      clearInactivityTimeout()

      const saved = loadDemoSession()
      if (saved) {
        setSession({ user: { id: saved.id, email: saved.email } })
        setProfile(saved)
      }
      setLoading(false)
      return
    }

    let ignore = false

    async function loadManagedSession() {
      try {
        const { data } = await withTimeout(
          supabase.auth.getSession(),
          MANAGED_AUTH_TIMEOUT_MS,
          "Checking the live CRM sign-in took too long. Please refresh or sign in again."
        )
        const nextSession = data.session
        if (!nextSession || ignore) {
          setLoading(false)
          return
        }

        const nextProfile = await fetchProfile(nextSession.user.id, nextSession.user.email)
        if (ignore) return
        setSession(nextSession)
        setProfile(nextProfile)
        hadManagedSessionRef.current = true
        setError("")
        setLoading(false)
      } catch (loadError) {
        if (ignore) return
        setSession(null)
        setProfile(null)
        setError(
          loadError?.message ||
            "Checking the live CRM sign-in took too long. Please refresh or sign in again."
        )
        setLoading(false)
      }
    }

    void loadManagedSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!nextSession) {
        if (!ignore) {
          if (signOutRequestedRef.current || !hadManagedSessionRef.current) {
            setSession(null)
            setProfile(null)
            hadManagedSessionRef.current = false
            signOutRequestedRef.current = false
          } else {
            setError(
              "Live sign-in refresh had a temporary issue. Keeping the current workspace while the connection retries."
            )
          }
          setLoading(false)
        }
        return
      }

      const nextProfile = await fetchProfile(nextSession.user.id, nextSession.user.email)
      if (ignore) return
      setSession(nextSession)
      setProfile(nextProfile)
      hadManagedSessionRef.current = true
      signOutRequestedRef.current = false
      setError("")
      setLoading(false)
    })

    return () => {
      ignore = true
      subscription.unsubscribe()
    }
  }, [forcedMode, isManagedMode])

  useEffect(() => {
    if (effectiveMode !== "supabase" || !isManagedMode || !session?.user?.id) {
      managedPresenceUserIdRef.current = ""
      managedPresenceClosingRef.current = false
      lastPresenceHeartbeatAtRef.current = 0
      clearInactivityTimeout()
      return
    }

    if (typeof window === "undefined" || typeof document === "undefined") {
      return
    }

    let ignore = false
    managedPresenceUserIdRef.current = session.user.id
    managedPresenceClosingRef.current = false
    scheduleInactivityTimeout()

    async function bootPresenceSession() {
      await startPresenceSession({
        userId: session.user.id,
      })

      if (ignore) return
      lastPresenceHeartbeatAtRef.current = Date.now()
    }

    function handleActivity() {
      if (managedPresenceClosingRef.current) return
      scheduleInactivityTimeout()
      void sendPresenceHeartbeat()
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return
      handleActivity()
      void sendPresenceHeartbeat({ force: true })
    }

    void bootPresenceSession()

    const heartbeatIntervalId = window.setInterval(() => {
      if (managedPresenceClosingRef.current) return
      if (document.visibilityState === "hidden") return
      void sendPresenceHeartbeat({ force: true })
    }, PRESENCE_HEARTBEAT_INTERVAL_MS)

    const activityEvents = ["pointerdown", "keydown", "mousemove", "scroll", "touchstart"]
    activityEvents.forEach((eventName) =>
      window.addEventListener(eventName, handleActivity, { passive: true })
    )
    window.addEventListener("focus", handleActivity)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      ignore = true
      clearInactivityTimeout()
      window.clearInterval(heartbeatIntervalId)
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, handleActivity))
      window.removeEventListener("focus", handleActivity)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [effectiveMode, isManagedMode, session?.user?.id])

  async function signInDemo(email, password) {
    const user = DEMO_USERS.find((entry) => entry.email.toLowerCase() === email.toLowerCase())
    if (!user || password !== DEMO_PASSWORD) {
      setError("Demo login failed. Use one of the sample accounts shown on screen.")
      return false
    }

    const nextProfile = { ...user, isActive: true }
    setForcedMode("demo")
    setProfile(nextProfile)
    setSession({ user: { id: user.id, email: user.email } })
    saveDemoSession(nextProfile)
    setError("")
    return true
  }

  async function signInManaged(email, password) {
    if (!supabase) return false
    setForcedMode("")
    signOutRequestedRef.current = false
    clearPresenceSessionKey()

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (signInError) {
      setError(signInError.message)
      return false
    }

    setError("")
    return true
  }

  async function signOut({ endedReason = "manual_sign_out" } = {}) {
    if (effectiveMode === "supabase" && isManagedMode && supabase) {
      const userId = session?.user?.id || managedPresenceUserIdRef.current
      managedPresenceClosingRef.current = true
      clearInactivityTimeout()

      if (userId) {
        await endPresenceSession({
          userId,
          endedReason,
        })
      } else {
        clearPresenceSessionKey()
      }

      signOutRequestedRef.current = true
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) {
        signOutRequestedRef.current = false

        if (userId) {
          await startPresenceSession({
            userId,
          })
          managedPresenceUserIdRef.current = userId
          managedPresenceClosingRef.current = false
          lastPresenceHeartbeatAtRef.current = Date.now()
          scheduleInactivityTimeout()
        }

        setError(signOutError.message)
        return false
      }
    } else {
      saveDemoSession(null)
      setSession(null)
      setProfile(null)
    }

    setForcedMode("")
    managedPresenceUserIdRef.current = ""
    managedPresenceClosingRef.current = false
    lastPresenceHeartbeatAtRef.current = 0
    return true
  }

  return {
    mode: effectiveMode,
    loading,
    session,
    profile,
    error,
    clearError: () => setError(""),
    signInDemo,
    signInManaged,
    signOut,
  }
}
