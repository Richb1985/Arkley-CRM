import { roundCurrency, safeNumber } from "./utils.js"

export function formatCurrency(value, currency = "GBP", maximumFractionDigits = 0) {
  const numeric = safeNumber(value)
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      maximumFractionDigits,
    }).format(numeric)
  } catch {
    return `${currency} ${roundCurrency(numeric).toLocaleString("en-GB")}`
  }
}

export function formatPercent(value, fractionDigits = 0) {
  const numeric = safeNumber(value)
  return `${numeric.toFixed(fractionDigits)}%`
}

export function formatDate(value, options = {}) {
  if (!value) return "Not set"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Invalid date"
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...options,
  }).format(date)
}

export function formatRelativeDays(days) {
  if (days === 0) return "today"
  if (days === 1) return "1 day"
  return `${days} days`
}

export function formatRange(low, high, currency = "GBP") {
  if (!low && !high) return "No range"
  if (!low) return `Up to ${formatCurrency(high, currency)}`
  if (!high) return `From ${formatCurrency(low, currency)}`
  return `${formatCurrency(low, currency)} to ${formatCurrency(high, currency)}`
}
