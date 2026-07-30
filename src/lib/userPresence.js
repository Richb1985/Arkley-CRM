import {
  PRESENCE_ACTIVITY_THROTTLE_MS,
} from "../domain/crm/presence.js"
import { makeEventId, nowIso } from "../domain/crm/utils.js"
import { supabase } from "./supabase.js"

const PRESENCE_SESSION_STORAGE_KEY = "arkley-crm-presence-session"

let presenceFeatureDisabled = false

function canUseBrowserSessionStorage() {
  return typeof window !== "undefined" && Boolean(window.sessionStorage)
}

function readStoredPresenceSession() {
  if (!canUseBrowserSessionStorage()) return null

  try {
    const value = window.sessionStorage.getItem(PRESENCE_SESSION_STORAGE_KEY)
    if (!value) return null
    return JSON.parse(value)
  } catch {
    return null
  }
}

function writeStoredPresenceSession(payload) {
  if (!canUseBrowserSessionStorage()) return

  try {
    if (!payload) {
      window.sessionStorage.removeItem(PRESENCE_SESSION_STORAGE_KEY)
      return
    }

    window.sessionStorage.setItem(PRESENCE_SESSION_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage write failures. Presence tracking can continue in-memory.
  }
}

function isMissingPresenceTableError(error) {
  const code = String(error?.code || "")
  const message = String(error?.message || "")
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (/user_presence_sessions/i.test(message) && /not exist|not found|could not find/i.test(message))
  )
}

function disablePresenceFeature() {
  presenceFeatureDisabled = true
}

function buildPresenceSessionKey(userId) {
  return `${userId}:${makeEventId("presence_session")}`
}

export function clearPresenceSessionKey() {
  writeStoredPresenceSession(null)
}

function ensurePresenceSessionKey(userId, { rotate = false } = {}) {
  const stored = readStoredPresenceSession()
  if (!rotate && stored?.userId === userId && stored.sessionKey) {
    return stored.sessionKey
  }

  const sessionKey = buildPresenceSessionKey(userId)
  writeStoredPresenceSession({
    userId,
    sessionKey,
  })
  return sessionKey
}

async function findPresenceSession(userId, sessionKey) {
  const { data, error } = await supabase
    .from("user_presence_sessions")
    .select("id, user_id, session_key, started_at, last_seen_at, ended_at, ended_reason")
    .eq("user_id", userId)
    .eq("session_key", sessionKey)
    .maybeSingle()

  if (error) {
    if (isMissingPresenceTableError(error)) {
      disablePresenceFeature()
      return null
    }
    return null
  }

  return data || null
}

export async function startPresenceSession({ userId }) {
  if (!supabase || !userId || presenceFeatureDisabled) return { enabled: false }

  let sessionKey = ensurePresenceSessionKey(userId)
  const timestamp = nowIso()

  try {
    let existing = await findPresenceSession(userId, sessionKey)

    if (existing?.ended_at) {
      sessionKey = ensurePresenceSessionKey(userId, { rotate: true })
      existing = null
    }

    if (existing) {
      const { error } = await supabase
        .from("user_presence_sessions")
        .update({
          last_seen_at: timestamp,
          ended_at: null,
          ended_reason: "",
        })
        .eq("user_id", userId)
        .eq("session_key", sessionKey)

      if (error && isMissingPresenceTableError(error)) {
        disablePresenceFeature()
        return { enabled: false }
      }

      return {
        enabled: !error,
        sessionKey,
      }
    }

    const { error } = await supabase.from("user_presence_sessions").insert({
      user_id: userId,
      session_key: sessionKey,
      started_at: timestamp,
      last_seen_at: timestamp,
      ended_at: null,
      ended_reason: "",
    })

    if (error && isMissingPresenceTableError(error)) {
      disablePresenceFeature()
      return { enabled: false }
    }

    return {
      enabled: !error,
      sessionKey,
    }
  } catch {
    return { enabled: false }
  }
}

export async function touchPresenceSession({ userId, force = false, lastHeartbeatAt = 0 }) {
  if (!supabase || !userId || presenceFeatureDisabled) return { enabled: false, touchedAt: lastHeartbeatAt }

  const sessionKey = ensurePresenceSessionKey(userId)
  const nowTimestamp = Date.now()
  if (!force && nowTimestamp - lastHeartbeatAt < PRESENCE_ACTIVITY_THROTTLE_MS) {
    return {
      enabled: true,
      touchedAt: lastHeartbeatAt,
    }
  }

  const { error } = await supabase
    .from("user_presence_sessions")
    .update({
      last_seen_at: nowIso(),
    })
    .eq("user_id", userId)
    .eq("session_key", sessionKey)
    .is("ended_at", null)

  if (error && isMissingPresenceTableError(error)) {
    disablePresenceFeature()
    return { enabled: false, touchedAt: lastHeartbeatAt }
  }

  return {
    enabled: !error,
    touchedAt: error ? lastHeartbeatAt : nowTimestamp,
  }
}

export async function endPresenceSession({ userId, endedReason = "manual_sign_out" }) {
  if (!supabase || !userId || presenceFeatureDisabled) {
    clearPresenceSessionKey()
    return { enabled: false }
  }

  const sessionKey = ensurePresenceSessionKey(userId)
  const timestamp = nowIso()

  try {
    const { error } = await supabase
      .from("user_presence_sessions")
      .update({
        last_seen_at: timestamp,
        ended_at: timestamp,
        ended_reason: endedReason,
      })
      .eq("user_id", userId)
      .eq("session_key", sessionKey)
      .is("ended_at", null)

    if (error && isMissingPresenceTableError(error)) {
      disablePresenceFeature()
      clearPresenceSessionKey()
      return { enabled: false }
    }
  } catch {
    clearPresenceSessionKey()
    return { enabled: false }
  }

  clearPresenceSessionKey()
  return { enabled: true }
}
