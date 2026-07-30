const VALID_TRAFFIC_LIGHTS = new Set(["green", "amber", "red"])

export const OPPORTUNITY_TRAFFIC_LIGHT_OPTIONS = [
  { value: "green", label: "Green", description: "Strong lead" },
  { value: "amber", label: "Amber", description: "Average" },
  { value: "red", label: "Red", description: "Dead" },
]

export function normalizeOpportunityTrafficLight(value, fallback = "amber") {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()

  if (VALID_TRAFFIC_LIGHTS.has(normalized)) {
    return normalized
  }

  return fallback
}

export function deriveOpportunityTrafficLight(opportunity = {}) {
  if (VALID_TRAFFIC_LIGHTS.has(opportunity.trafficLight)) {
    return opportunity.trafficLight
  }

  if (["closed", "not_interested", "no_response"].includes(opportunity.status)) {
    return "red"
  }

  if (["interested", "offer_sent", "sold"].includes(opportunity.status)) {
    return "green"
  }

  if (opportunity.priorityBucket === "urgent" || opportunity.priorityBucket === "high") {
    return "green"
  }

  if (opportunity.priorityBucket === "low") {
    return "red"
  }

  return "amber"
}

export function getOpportunityTrafficLightMeta(value) {
  const normalized = normalizeOpportunityTrafficLight(value)

  if (normalized === "green") {
    return {
      value: normalized,
      label: "Strong lead",
      shortLabel: "Green",
      tone: "positive",
      rowClass: "traffic-green",
    }
  }

  if (normalized === "red") {
    return {
      value: normalized,
      label: "Dead",
      shortLabel: "Red",
      tone: "danger",
      rowClass: "traffic-red",
    }
  }

  return {
    value: "amber",
    label: "Average",
    shortLabel: "Amber",
    tone: "warning",
    rowClass: "traffic-amber",
  }
}
