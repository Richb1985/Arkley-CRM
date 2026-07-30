import assert from "node:assert/strict"
import test from "node:test"
import { resolveWorkspaceUser } from "../hooks/useCrmAppState.js"
import { createEmptyCrmState } from "../domain/crm/sampleData.js"

test("resolveWorkspaceUser upgrades the signed-in user from the loaded CRM workspace record", () => {
  const state = createEmptyCrmState({
    users: [
      {
        id: "user-richard",
        name: "Richard",
        email: "richard@arkleyfineart.co.uk",
        role: "admin",
        isActive: true,
      },
    ],
  })

  const resolved = resolveWorkspaceUser(
    {
      id: "user-richard",
      name: "richard@arkleyfineart.co.uk",
      email: "richard@arkleyfineart.co.uk",
      role: "sales",
      isActive: true,
    },
    state
  )

  assert.equal(resolved.name, "Richard")
  assert.equal(resolved.role, "admin")
})

test("resolveWorkspaceUser can fall back to matching by email when the session id shape changes", () => {
  const state = createEmptyCrmState({
    users: [
      {
        id: "user-richard",
        name: "Richard",
        email: "richard@arkleyfineart.co.uk",
        role: "admin",
        isActive: true,
      },
    ],
  })

  const resolved = resolveWorkspaceUser(
    {
      id: "auth-user-123",
      name: "richard@arkleyfineart.co.uk",
      email: "richard@arkleyfineart.co.uk",
      role: "sales",
      isActive: true,
    },
    state
  )

  assert.equal(resolved.id, "user-richard")
  assert.equal(resolved.role, "admin")
})
