import { APP_STORAGE_KEY } from "../domain/constants.js"
import { createSeedState } from "../domain/sampleData.js"

export function loadAppState() {
  try {
    const raw = localStorage.getItem(APP_STORAGE_KEY)
    if (!raw) return createSeedState()
    return JSON.parse(raw)
  } catch {
    return createSeedState()
  }
}

export function saveAppState(state) {
  localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(state))
}

export function resetAppState() {
  const state = createSeedState()
  saveAppState(state)
  return state
}
