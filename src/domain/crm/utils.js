export function formatDateTime(value) {
  if (!value) return "—"
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value))
}

export function formatDate(value) {
  if (!value) return "—"
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value))
}

export function formatCurrency(value, currency = "GBP") {
  if (value === null || value === undefined || value === "") return "—"
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(value))
}

export function relativeLabel(value) {
  if (!value) return "No date"
  const now = new Date()
  const target = new Date(value)
  const differenceDays = Math.round((target - now) / (1000 * 60 * 60 * 24))

  if (differenceDays === 0) return "Today"
  if (differenceDays === 1) return "Tomorrow"
  if (differenceDays === -1) return "Yesterday"
  if (differenceDays > 1) return `In ${differenceDays} days`
  return `${Math.abs(differenceDays)} days ago`
}

export function nowIso() {
  return new Date().toISOString()
}

export function addDays(value, days) {
  const date = value ? new Date(value) : new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString()
}

function createFallbackUuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (token) => {
    const random = Math.floor(Math.random() * 16)
    const nextValue = token === "x" ? random : (random & 0x3) | 0x8
    return nextValue.toString(16)
  })
}

export function makeEventId(_prefix) {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID()
  }
  return createFallbackUuid()
}

export function sortByName(items, getName) {
  return [...items].sort((left, right) => getName(left).localeCompare(getName(right)))
}

export function uniqueStrings(values) {
  return [...new Set(values.filter(Boolean))]
}

export function flattenCsvValue(value) {
  if (Array.isArray(value)) return value.join(" | ")
  if (value && typeof value === "object") return JSON.stringify(value)
  return value ?? ""
}

export function humanizeToken(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .trim()
}

export function getInitials(value) {
  const parts = String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (!parts.length) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase()
}
