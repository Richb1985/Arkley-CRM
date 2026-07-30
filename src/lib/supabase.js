import { createClient } from "@supabase/supabase-js"

const env = import.meta.env || {}
const url = env.VITE_SUPABASE_URL
const anonKey = env.VITE_SUPABASE_ANON_KEY
const useSupabase = env.VITE_APP_USE_SUPABASE === "true"
const SUPABASE_STORAGE_KEY = "arkley-crm-supabase-auth"

export const isSupabaseConfigured = Boolean(useSupabase && url && anonKey)

const inMemoryStorage = new Map()

function getBrowserStorage() {
  if (typeof window === "undefined") return null

  const candidates = [
    () => window.localStorage,
    () => window.sessionStorage,
  ]

  for (const resolveStorage of candidates) {
    try {
      const storage = resolveStorage()
      if (!storage) continue
      const probeKey = "__arkley_storage_probe__"
      storage.setItem(probeKey, "1")
      storage.removeItem(probeKey)
      return storage
    } catch {
      // Try the next storage candidate.
    }
  }

  return null
}

const browserStorage = getBrowserStorage()

const supabaseStorage = {
  getItem(key) {
    try {
      if (browserStorage) {
        return browserStorage.getItem(key)
      }
    } catch {
      // Fall back to in-memory storage.
    }

    return inMemoryStorage.has(key) ? inMemoryStorage.get(key) : null
  },
  setItem(key, value) {
    try {
      if (browserStorage) {
        browserStorage.setItem(key, value)
      }
    } catch {
      // Fall back to in-memory storage.
    }

    inMemoryStorage.set(key, value)
  },
  removeItem(key) {
    try {
      if (browserStorage) {
        browserStorage.removeItem(key)
      }
    } catch {
      // Fall back to in-memory storage.
    }

    inMemoryStorage.delete(key)
  },
}

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: false,
        persistSession: true,
        storage: supabaseStorage,
        storageKey: SUPABASE_STORAGE_KEY,
      },
    })
  : null
