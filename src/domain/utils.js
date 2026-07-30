export function makeId(prefix = "id") {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 11)}`
}

export function nowIso() {
  return new Date().toISOString()
}

export function todayDate() {
  return nowIso().slice(0, 10)
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export function roundCurrency(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100
}

export function roundNumber(value, decimals = 2) {
  const factor = 10 ** decimals
  return Math.round((Number(value || 0) + Number.EPSILON) * factor) / factor
}

export function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function isPresent(value) {
  return value !== null && value !== undefined && String(value).trim() !== ""
}

export function safeNumber(value, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))]
}

export function daysBetween(start, end = nowIso()) {
  const startDate = new Date(start)
  const endDate = new Date(end)
  const ms = endDate.getTime() - startDate.getTime()
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)))
}

export function average(values) {
  if (!values.length) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2
  }
  return sorted[middle]
}

export function weightedAverage(items, valueKey = "value", weightKey = "weight") {
  const valid = items.filter(
    (item) =>
      Number.isFinite(Number(item?.[valueKey])) && Number.isFinite(Number(item?.[weightKey]))
  )
  if (!valid.length) return 0
  const totalWeight = valid.reduce((sum, item) => sum + Number(item[weightKey]), 0)
  if (!totalWeight) return 0
  const total = valid.reduce(
    (sum, item) => sum + Number(item[valueKey]) * Number(item[weightKey]),
    0
  )
  return total / totalWeight
}

export function weightedMedian(items, valueKey = "value", weightKey = "weight") {
  const valid = items
    .filter(
      (item) =>
        Number.isFinite(Number(item?.[valueKey])) && Number.isFinite(Number(item?.[weightKey]))
    )
    .sort((a, b) => Number(a[valueKey]) - Number(b[valueKey]))

  if (!valid.length) return 0

  const totalWeight = valid.reduce((sum, item) => sum + Number(item[weightKey]), 0)
  const midpoint = totalWeight / 2
  let cumulative = 0

  for (const item of valid) {
    cumulative += Number(item[weightKey])
    if (cumulative >= midpoint) {
      return Number(item[valueKey])
    }
  }

  return Number(valid.at(-1)[valueKey])
}

export function compareStrings(a, b) {
  return String(a || "").localeCompare(String(b || ""))
}

export function ensureArray(value) {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

export function titleCase(value) {
  return String(value || "")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}
