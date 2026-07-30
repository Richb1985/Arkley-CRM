function normalizeText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
}

function shortenText(value, maxLength = 180) {
  const normalized = normalizeText(value)
  if (!normalized || normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1).trimEnd()}...`
}

export function getArtworkDisplayTitle(preview) {
  return normalizeText(preview?.artworkTitle || preview?.title || "") || "Available work"
}

export function getArtworkArtist(preview) {
  return normalizeText(preview?.artist || "")
}

export function getArtworkPriceLabel(preview) {
  const numericPrice = Number(preview?.price)
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) return ""

  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: preview?.currency || "GBP",
      maximumFractionDigits: 0,
    }).format(numericPrice)
  } catch {
    return `${preview?.currency || "GBP"} ${numericPrice}`
  }
}

export function getArtworkDetailLine(preview) {
  return [getArtworkPriceLabel(preview), normalizeText(preview?.size), normalizeText(preview?.medium)]
    .filter(Boolean)
    .join(" | ")
}

export function buildArtworkReachOutDrafts({ greetingName, preview }) {
  const safeGreetingName = normalizeText(greetingName) || "there"
  const artist = getArtworkArtist(preview)
  const artworkTitle = getArtworkDisplayTitle(preview)
  const headline = artist ? `${artist} - ${artworkTitle}` : artworkTitle
  const detailLine = getArtworkDetailLine(preview)
  const descriptionSnippet = shortenText(preview?.description || "", 140)
  const sourceUrl = normalizeText(preview?.url || "")
  const imageUrl = normalizeText(preview?.imageUrl || "")

  const whatsappSections = [
    `Hi ${safeGreetingName}, I wanted to send over a work that may suit your collection: ${headline}.`,
    detailLine ? `${detailLine}.` : "",
    sourceUrl ? `Link: ${sourceUrl}` : "",
    imageUrl ? `Image: ${imageUrl}` : "",
    "Let me know if you would like me to send over more detail or talk it through.",
  ].filter(Boolean)

  const emailBodyLines = [
    `Hi ${safeGreetingName},`,
    "",
    "I wanted to send over a work that may suit your collection.",
    "",
    `Work: ${headline}`,
    detailLine ? `Details: ${detailLine}` : "",
    descriptionSnippet ? `Notes: ${descriptionSnippet}` : "",
    sourceUrl ? `Link: ${sourceUrl}` : "",
    imageUrl ? `Image: ${imageUrl}` : "",
    "",
    "Let me know if you would like me to send over more detail or talk it through.",
    "",
    "Best,",
    "Arkley Fine Art",
  ].filter(Boolean)

  return {
    whatsapp: whatsappSections.join(" "),
    emailSubject: artist ? `Arkley Fine Art | ${artist} | ${artworkTitle}` : `Arkley Fine Art | ${artworkTitle}`,
    emailBody: emailBodyLines.join("\n"),
  }
}

export async function fetchArtworkPreview(url) {
  const response = await fetch("/api/artwork-preview", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url }),
  })

  let payload = null

  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    throw new Error(payload?.error || "The artwork link could not be read.")
  }

  return payload
}
