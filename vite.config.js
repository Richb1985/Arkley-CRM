import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const ARTWORK_PREVIEW_PATH = "/api/artwork-preview"
const MAX_HTML_PREVIEW_LENGTH = 1_500_000

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function normalizeText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, code) => {
      const parsed = Number.parseInt(code, 10)
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : _
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const parsed = Number.parseInt(code, 16)
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : _
    })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
}

function stripHtml(value) {
  return normalizeText(
    decodeHtmlEntities(
      String(value || "")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
    )
  )
}

function pickFirst(...values) {
  return values.find((value) => normalizeText(value))
}

function toAbsoluteUrl(baseUrl, value) {
  const normalized = normalizeText(value)
  if (!normalized) return ""

  try {
    return new URL(normalized, baseUrl).href
  } catch {
    return ""
  }
}

function parseNumericPrice(value) {
  const normalized = String(value || "").replace(/[^0-9.]/g, "")
  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function parseMetaTags(html) {
  const meta = {}
  const metaTagPattern = /<meta\b[^>]*>/gi
  const attrPattern = /([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

  for (const match of html.matchAll(metaTagPattern)) {
    const tag = match[0]
    const attrs = {}

    for (const attrMatch of tag.matchAll(attrPattern)) {
      const key = attrMatch[1].toLowerCase()
      const value = attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? ""
      attrs[key] = decodeHtmlEntities(value)
    }

    const name = normalizeText(attrs.property || attrs.name || attrs.itemprop).toLowerCase()
    const content = normalizeText(attrs.content)
    if (name && content && !meta[name]) {
      meta[name] = content
    }
  }

  return meta
}

function parseDocumentTitle(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return normalizeText(decodeHtmlEntities(match?.[1] || ""))
}

function collectSchemaNodes(value, nodes = []) {
  if (!value) return nodes
  if (Array.isArray(value)) {
    value.forEach((item) => collectSchemaNodes(item, nodes))
    return nodes
  }

  if (typeof value === "object") {
    nodes.push(value)
    if (value["@graph"]) {
      collectSchemaNodes(value["@graph"], nodes)
    }
  }

  return nodes
}

function parseJsonLdNodes(html) {
  const nodes = []
  const pattern = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi

  for (const match of html.matchAll(pattern)) {
    const raw = String(match[1] || "").trim()
    if (!raw) continue

    try {
      const parsed = JSON.parse(raw)
      collectSchemaNodes(parsed, nodes)
    } catch {
      // Ignore malformed schema blocks.
    }
  }

  return nodes
}

function getSchemaTypes(node) {
  const types = Array.isArray(node?.["@type"]) ? node["@type"] : [node?.["@type"]]
  return types.map((value) => String(value || "").toLowerCase())
}

function pickNamedValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => pickNamedValue(item)).find(Boolean) || ""
  }

  if (value && typeof value === "object") {
    return normalizeText(value.name || value.title || "")
  }

  return normalizeText(value)
}

function findArtworkSchema(nodes) {
  const preferredTypes = ["visualartwork", "painting", "sculpture", "product", "creativework"]

  for (const preferredType of preferredTypes) {
    const match = nodes.find((node) => getSchemaTypes(node).includes(preferredType))
    if (match) return match
  }

  return nodes.find((node) => pickNamedValue(node?.name || node?.headline)) || null
}

function cleanTitle(value, siteName) {
  let title = normalizeText(value)
  if (!title) return ""

  if (siteName) {
    const sitePattern = new RegExp(`\\s*(?:\\||-|–|—|·)\\s*${escapeRegExp(siteName)}$`, "i")
    title = title.replace(sitePattern, "").trim()
  }

  return title
}

function deriveArtistAndArtwork(title, siteName, schemaArtist) {
  const cleanedTitle = cleanTitle(title, siteName)
  if (!cleanedTitle) {
    return {
      artist: normalizeText(schemaArtist),
      artworkTitle: "",
    }
  }

  if (schemaArtist) {
    const escapedArtist = escapeRegExp(schemaArtist)
    const byPattern = new RegExp(`^(.+?)\\s+by\\s+${escapedArtist}$`, "i")
    const prefixedPattern = new RegExp(`^${escapedArtist}\\s*(?:\\||-|–|—|:)\\s*(.+)$`, "i")
    const suffixedPattern = new RegExp(`^(.+?)\\s*(?:\\||-|–|—|:)\\s*${escapedArtist}$`, "i")

    const byMatch = cleanedTitle.match(byPattern)
    if (byMatch) {
      return {
        artist: normalizeText(schemaArtist),
        artworkTitle: normalizeText(byMatch[1]),
      }
    }

    const prefixedMatch = cleanedTitle.match(prefixedPattern)
    if (prefixedMatch) {
      return {
        artist: normalizeText(schemaArtist),
        artworkTitle: normalizeText(prefixedMatch[1]),
      }
    }

    const suffixedMatch = cleanedTitle.match(suffixedPattern)
    if (suffixedMatch) {
      return {
        artist: normalizeText(schemaArtist),
        artworkTitle: normalizeText(suffixedMatch[1]),
      }
    }
  }

  const byMatch = cleanedTitle.match(/^(.+?)\s+by\s+(.+)$/i)
  if (byMatch) {
    return {
      artist: normalizeText(schemaArtist || byMatch[2]),
      artworkTitle: normalizeText(byMatch[1]),
    }
  }

  return {
    artist: normalizeText(schemaArtist),
    artworkTitle: cleanedTitle,
  }
}

function inferSize(text) {
  const match = stripHtml(text).match(
    /\b\d{1,3}(?:[.,]\d+)?\s?(?:cm|mm|in|")?\s?(?:x|×)\s?\d{1,3}(?:[.,]\d+)?(?:\s?(?:x|×)\s?\d{1,3}(?:[.,]\d+)?)?\s?(?:cm|mm|in|")\b/i
  )
  return normalizeText(match?.[0] || "")
}

function inferMedium(text) {
  const match = stripHtml(text).match(
    /\b(oil on canvas|oil on board|acrylic on canvas|watercolour|watercolor|mixed media|bronze sculpture|sculpture|screenprint|silkscreen|etching|lithograph|giclee|photograph|photography|resin|charcoal|ink on paper|pastel|drawing|print)\b/i
  )
  return normalizeText(match?.[0] || "")
}

function getHostnameLabel(value) {
  return normalizeText(String(value || "").replace(/^www\./i, ""))
}

function buildArtworkPreviewPayload({ requestedUrl, responseUrl, contentType, html }) {
  if (contentType.startsWith("image/")) {
    const fileName = decodeURIComponent(responseUrl.split("/").pop() || "Artwork image")
    return {
      url: responseUrl,
      title: fileName,
      artworkTitle: fileName,
      artist: "",
      description: "",
      imageUrl: responseUrl,
      siteName: getHostnameLabel(new URL(responseUrl).hostname),
      price: null,
      currency: "GBP",
      size: "",
      medium: "",
      sourceType: "image",
    }
  }

  const limitedHtml = String(html || "").slice(0, MAX_HTML_PREVIEW_LENGTH)
  const meta = parseMetaTags(limitedHtml)
  const schemaNodes = parseJsonLdNodes(limitedHtml)
  const artworkSchema = findArtworkSchema(schemaNodes)
  const siteName = pickFirst(
    meta["og:site_name"],
    meta["application-name"],
    getHostnameLabel(new URL(responseUrl).hostname)
  )
  const schemaArtist = pickNamedValue(
    artworkSchema?.artist || artworkSchema?.creator || artworkSchema?.author || artworkSchema?.brand
  )
  const rawTitle = pickFirst(
    artworkSchema?.name,
    artworkSchema?.headline,
    meta["og:title"],
    meta["twitter:title"],
    parseDocumentTitle(limitedHtml)
  )
  const { artist, artworkTitle } = deriveArtistAndArtwork(rawTitle, siteName, schemaArtist)
  const description = pickFirst(
    stripHtml(artworkSchema?.description),
    stripHtml(meta["og:description"]),
    stripHtml(meta.description)
  )
  const imageUrl = pickFirst(
    toAbsoluteUrl(responseUrl, Array.isArray(artworkSchema?.image) ? artworkSchema.image[0] : artworkSchema?.image),
    toAbsoluteUrl(responseUrl, meta["og:image"]),
    toAbsoluteUrl(responseUrl, meta["twitter:image"])
  )
  const offers = Array.isArray(artworkSchema?.offers) ? artworkSchema.offers[0] : artworkSchema?.offers
  const price = parseNumericPrice(
    pickFirst(offers?.price, meta["product:price:amount"], meta["og:price:amount"], meta.price)
  )
  const currency = pickFirst(
    offers?.priceCurrency,
    meta["product:price:currency"],
    meta["og:price:currency"],
    "GBP"
  )
  const descriptiveText = [description, rawTitle].filter(Boolean).join(" ")
  const size = pickFirst(
    artworkSchema?.size,
    [artworkSchema?.width, artworkSchema?.height].filter(Boolean).join(" x "),
    inferSize(descriptiveText)
  )
  const medium = pickFirst(
    artworkSchema?.artMedium,
    artworkSchema?.material,
    inferMedium(descriptiveText)
  )

  return {
    url: responseUrl || requestedUrl,
    title: cleanTitle(rawTitle, siteName),
    artworkTitle: artworkTitle || cleanTitle(rawTitle, siteName),
    artist,
    description,
    imageUrl,
    siteName,
    price,
    currency,
    size: normalizeText(size),
    medium: normalizeText(medium),
    sourceType: "html",
  }
}

function isPrivateHost(hostname) {
  const normalized = String(hostname || "").toLowerCase()

  if (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized.endsWith(".local") ||
    normalized.startsWith("127.") ||
    normalized.startsWith("10.") ||
    normalized.startsWith("192.168.")
  ) {
    return true
  }

  const privateRange = normalized.match(/^172\.(\d{1,2})\./)
  if (privateRange) {
    const secondOctet = Number.parseInt(privateRange[1], 10)
    return secondOctet >= 16 && secondOctet <= 31
  }

  return false
}

function validatePublicUrl(value) {
  let parsed

  try {
    parsed = new URL(String(value || "").trim())
  } catch {
    throw new Error("Paste a valid public artwork link.")
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http or https artwork links can be used here.")
  }

  if (parsed.username || parsed.password || isPrivateHost(parsed.hostname)) {
    throw new Error("Use a public artwork page link rather than a private or local address.")
  }

  return parsed
}

async function readJsonBody(req) {
  let raw = ""

  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 100_000) {
      throw new Error("Request body is too large.")
    }
  }

  if (!raw) return {}
  return JSON.parse(raw)
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.end(JSON.stringify(payload))
}

async function handleArtworkPreviewRequest(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Use POST for artwork preview requests." })
    return
  }

  try {
    const body = await readJsonBody(req)
    const requestedUrl = validatePublicUrl(body?.url)
    const response = await fetch(requestedUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    })

    if (!response.ok) {
      sendJson(res, 502, {
        error: `The artwork page responded with ${response.status}. Try a public product or artwork page instead.`,
      })
      return
    }

    const contentType = String(response.headers.get("content-type") || "").toLowerCase()
    if (!contentType.includes("text/html") && !contentType.startsWith("image/")) {
      sendJson(res, 415, {
        error: "That link does not look like a public artwork page or direct artwork image.",
      })
      return
    }

    const payload = buildArtworkPreviewPayload({
      requestedUrl: requestedUrl.href,
      responseUrl: response.url || requestedUrl.href,
      contentType,
      html: contentType.startsWith("image/") ? "" : await response.text(),
    })

    if (!payload.artworkTitle && !payload.imageUrl) {
      sendJson(res, 422, {
        error: "I could open the page, but I could not find enough artwork detail to draft from it.",
      })
      return
    }

    sendJson(res, 200, payload)
  } catch (error) {
    sendJson(res, 500, {
      error: error instanceof Error ? error.message : "The artwork link could not be read.",
    })
  }
}

function artworkPreviewPlugin() {
  const attachMiddleware = (server) => {
    server.middlewares.use(ARTWORK_PREVIEW_PATH, (req, res) => {
      handleArtworkPreviewRequest(req, res)
    })
  }

  return {
    name: "artwork-preview-plugin",
    configureServer: attachMiddleware,
    configurePreviewServer: attachMiddleware,
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), artworkPreviewPlugin()],
})
