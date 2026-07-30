import { humanizeToken } from "./utils.js"

export const PRESENCE_IDLE_TIMEOUT_MS = 5 * 60 * 1000
export const PRESENCE_ONLINE_WINDOW_MS = 90 * 1000
export const PRESENCE_HEARTBEAT_INTERVAL_MS = 45 * 1000
export const PRESENCE_ACTIVITY_THROTTLE_MS = 15 * 1000
export const TEAM_ACTIVITY_REFRESH_INTERVAL_MS = 30 * 1000

function toTimestamp(value) {
  const timestamp = new Date(value || "").getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}

function getTodayStartTimestamp(nowTimestamp) {
  const date = new Date(nowTimestamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function getTrackedUntilTimestamp(session, nowTimestamp) {
  const endedAtTimestamp = toTimestamp(session.endedAt)
  if (endedAtTimestamp) return endedAtTimestamp

  const lastSeenTimestamp = toTimestamp(session.lastSeenAt)
  if (!lastSeenTimestamp) return nowTimestamp

  const status = derivePresenceSessionStatus(session, nowTimestamp)
  return status === "online" ? nowTimestamp : lastSeenTimestamp
}

function getOverlapSeconds(startTimestamp, endTimestamp, windowStartTimestamp, windowEndTimestamp) {
  if (!startTimestamp || !endTimestamp) return 0

  const overlapStart = Math.max(startTimestamp, windowStartTimestamp)
  const overlapEnd = Math.min(endTimestamp, windowEndTimestamp)
  if (overlapEnd <= overlapStart) return 0

  return Math.round((overlapEnd - overlapStart) / 1000)
}

export function derivePresenceSessionStatus(session, now = Date.now()) {
  const nowTimestamp = now instanceof Date ? now.getTime() : Number(now)
  const endedAtTimestamp = toTimestamp(session.endedAt)
  if (endedAtTimestamp) return "offline"

  const lastSeenTimestamp = toTimestamp(session.lastSeenAt)
  if (!lastSeenTimestamp) return "offline"

  const ageMilliseconds = Math.max(0, nowTimestamp - lastSeenTimestamp)
  if (ageMilliseconds <= PRESENCE_ONLINE_WINDOW_MS) return "online"
  if (ageMilliseconds <= PRESENCE_IDLE_TIMEOUT_MS) return "idle"
  return "offline"
}

export function getPresenceStatusTone(status) {
  if (status === "online") return "positive"
  if (status === "idle") return "warning"
  return "muted"
}

export function getPresenceStatusLabel(status) {
  if (status === "online") return "Online"
  if (status === "idle") return "Idle"
  return "Offline"
}

export function getPresenceEndReasonLabel(reason) {
  if (!reason) return "Active session"
  if (reason === "inactive_timeout") return "Auto logged out"
  if (reason === "manual_sign_out") return "Signed out manually"
  return humanizeToken(reason)
}

export function getPresenceSessionTrackedSeconds(session, now = Date.now()) {
  const nowTimestamp = now instanceof Date ? now.getTime() : Number(now)
  const startedAtTimestamp = toTimestamp(session.startedAt)
  const trackedUntilTimestamp = getTrackedUntilTimestamp(session, nowTimestamp)
  if (!startedAtTimestamp || trackedUntilTimestamp <= startedAtTimestamp) return 0
  return Math.round((trackedUntilTimestamp - startedAtTimestamp) / 1000)
}

export function getPresenceSessionTrackedSecondsToday(session, now = Date.now()) {
  const nowTimestamp = now instanceof Date ? now.getTime() : Number(now)
  const startedAtTimestamp = toTimestamp(session.startedAt)
  const trackedUntilTimestamp = getTrackedUntilTimestamp(session, nowTimestamp)
  return getOverlapSeconds(
    startedAtTimestamp,
    trackedUntilTimestamp,
    getTodayStartTimestamp(nowTimestamp),
    nowTimestamp
  )
}

export function formatPresenceDuration(totalSeconds) {
  const safeSeconds = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const seconds = safeSeconds % 60

  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }

  if (minutes > 0) {
    return `${minutes}m`
  }

  return `${seconds}s`
}

export function buildTeamActivitySnapshot(state, { now = new Date() } = {}) {
  const nowTimestamp = now instanceof Date ? now.getTime() : new Date(now).getTime()
  const todayStartTimestamp = getTodayStartTimestamp(nowTimestamp)
  const users = [...(state.users || [])].sort((left, right) => left.name.localeCompare(right.name))
  const sessions = [...(state.userPresenceSessions || [])]
    .filter((session) => session?.userId)
    .sort((left, right) => toTimestamp(right.startedAt) - toTimestamp(left.startedAt))
  const usersById = new Map(users.map((user) => [user.id, user]))
  const sessionsByUserId = new Map()

  for (const session of sessions) {
    const nextSessions = sessionsByUserId.get(session.userId) || []
    nextSessions.push(session)
    sessionsByUserId.set(session.userId, nextSessions)
  }

  const members = users.map((user) => {
    const userSessions = sessionsByUserId.get(user.id) || []
    const enrichedSessions = userSessions.map((session) => ({
      ...session,
      status: derivePresenceSessionStatus(session, nowTimestamp),
      trackedSeconds: getPresenceSessionTrackedSeconds(session, nowTimestamp),
      trackedSecondsToday: getPresenceSessionTrackedSecondsToday(session, nowTimestamp),
    }))
    const liveSessions = enrichedSessions.filter((session) => session.status !== "offline")
    const liveSession =
      liveSessions.find((session) => session.status === "online") ||
      liveSessions.find((session) => session.status === "idle") ||
      null
    const lastLoginAt =
      enrichedSessions
        .map((session) => session.startedAt)
        .filter(Boolean)
        .sort((left, right) => toTimestamp(right) - toTimestamp(left))[0] || ""
    const lastLogoutAt =
      enrichedSessions
        .map((session) => session.endedAt)
        .filter(Boolean)
        .sort((left, right) => toTimestamp(right) - toTimestamp(left))[0] || ""
    const lastSeenAt =
      enrichedSessions
        .map((session) => session.lastSeenAt)
        .filter(Boolean)
        .sort((left, right) => toTimestamp(right) - toTimestamp(left))[0] || ""

    return {
      userId: user.id,
      name: user.name,
      role: user.role,
      isActive: user.isActive !== false,
      status: liveSession?.status || "offline",
      statusTone: getPresenceStatusTone(liveSession?.status || "offline"),
      statusLabel: getPresenceStatusLabel(liveSession?.status || "offline"),
      activeSessionCount: liveSessions.length,
      currentSessionStartedAt: liveSession?.startedAt || "",
      currentSessionSeconds: liveSession?.trackedSeconds || 0,
      trackedSecondsToday: enrichedSessions.reduce(
        (total, session) => total + session.trackedSecondsToday,
        0
      ),
      loginCountToday: enrichedSessions.filter(
        (session) => toTimestamp(session.startedAt) >= todayStartTimestamp
      ).length,
      logoutCountToday: enrichedSessions.filter(
        (session) => toTimestamp(session.endedAt) >= todayStartTimestamp
      ).length,
      lastLoginAt,
      lastLogoutAt,
      lastSeenAt,
    }
  })

  members.sort((left, right) => {
    const statusWeight = {
      online: 0,
      idle: 1,
      offline: 2,
    }

    if (statusWeight[left.status] !== statusWeight[right.status]) {
      return statusWeight[left.status] - statusWeight[right.status]
    }

    return left.name.localeCompare(right.name)
  })

  const recentSessions = sessions
    .filter((session) => {
      const startedAtTimestamp = toTimestamp(session.startedAt)
      const lastSeenTimestamp = toTimestamp(session.lastSeenAt)
      const endedAtTimestamp = toTimestamp(session.endedAt)

      return (
        startedAtTimestamp >= todayStartTimestamp ||
        lastSeenTimestamp >= todayStartTimestamp ||
        endedAtTimestamp >= todayStartTimestamp
      )
    })
    .slice(0, 20)
    .map((session) => {
      const status = derivePresenceSessionStatus(session, nowTimestamp)
      return {
        ...session,
        userName: usersById.get(session.userId)?.name || "Team member",
        status,
        statusTone: getPresenceStatusTone(status),
        statusLabel: getPresenceStatusLabel(status),
        trackedSeconds: getPresenceSessionTrackedSeconds(session, nowTimestamp),
        trackedSecondsToday: getPresenceSessionTrackedSecondsToday(session, nowTimestamp),
        endedReasonLabel: getPresenceEndReasonLabel(session.endedReason),
      }
    })

  return {
    summary: {
      onlineCount: members.filter((member) => member.status === "online").length,
      idleCount: members.filter((member) => member.status === "idle").length,
      todayLoginCount: sessions.filter((session) => toTimestamp(session.startedAt) >= todayStartTimestamp)
        .length,
      todayLogoutCount: sessions.filter((session) => toTimestamp(session.endedAt) >= todayStartTimestamp)
        .length,
      trackedSecondsToday: sessions.reduce(
        (total, session) => total + getPresenceSessionTrackedSecondsToday(session, nowTimestamp),
        0
      ),
    },
    members,
    recentSessions,
  }
}
