import assert from "node:assert/strict"
import test from "node:test"
import {
  buildTeamActivitySnapshot,
  derivePresenceSessionStatus,
  formatPresenceDuration,
} from "../domain/crm/presence.js"
import { createEmptyCrmState } from "../domain/crm/sampleData.js"

test("team activity summarises online, idle, and logged-out sessions for admins", () => {
  const now = new Date("2026-07-28T15:00:00.000Z")
  const state = createEmptyCrmState({
    users: [
      { id: "user-admin", name: "Richard", role: "admin", isActive: true },
      { id: "user-sales-1", name: "Danielle", role: "sales", isActive: true },
      { id: "user-sales-2", name: "Chloe", role: "sales", isActive: true },
    ],
    userPresenceSessions: [
      {
        id: "presence-1",
        userId: "user-admin",
        sessionKey: "presence-admin",
        startedAt: "2026-07-28T14:00:00.000Z",
        lastSeenAt: "2026-07-28T14:59:30.000Z",
        endedAt: "",
        endedReason: "",
      },
      {
        id: "presence-2",
        userId: "user-sales-1",
        sessionKey: "presence-danielle",
        startedAt: "2026-07-28T13:00:00.000Z",
        lastSeenAt: "2026-07-28T14:56:00.000Z",
        endedAt: "",
        endedReason: "",
      },
      {
        id: "presence-3",
        userId: "user-sales-2",
        sessionKey: "presence-chloe",
        startedAt: "2026-07-28T09:00:00.000Z",
        lastSeenAt: "2026-07-28T09:20:00.000Z",
        endedAt: "2026-07-28T09:20:00.000Z",
        endedReason: "manual_sign_out",
      },
    ],
  })

  const snapshot = buildTeamActivitySnapshot(state, {
    now,
  })

  assert.equal(snapshot.summary.onlineCount, 1)
  assert.equal(snapshot.summary.idleCount, 1)
  assert.equal(snapshot.summary.todayLoginCount, 3)
  assert.equal(snapshot.summary.todayLogoutCount, 1)
  assert.equal(snapshot.summary.trackedSecondsToday, 11760)

  const richard = snapshot.members.find((member) => member.userId === "user-admin")
  assert.equal(richard.status, "online")
  assert.equal(richard.currentSessionSeconds, 3600)

  const danielle = snapshot.members.find((member) => member.userId === "user-sales-1")
  assert.equal(danielle.status, "idle")
  assert.equal(danielle.currentSessionSeconds, 6960)

  const chloe = snapshot.members.find((member) => member.userId === "user-sales-2")
  assert.equal(chloe.status, "offline")
  assert.equal(chloe.logoutCountToday, 1)
  assert.equal(snapshot.recentSessions[0].userName, "Richard")
})

test("stale unfinished sessions fall back to offline once they pass the idle window", () => {
  const status = derivePresenceSessionStatus(
    {
      startedAt: "2026-07-28T10:00:00.000Z",
      lastSeenAt: "2026-07-28T10:01:00.000Z",
      endedAt: "",
    },
    new Date("2026-07-28T10:09:00.000Z")
  )

  assert.equal(status, "offline")
  assert.equal(formatPresenceDuration(3900), "1h 5m")
})
