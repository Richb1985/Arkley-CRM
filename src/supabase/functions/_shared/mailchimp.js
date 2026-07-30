import { getSupabaseServiceClient } from "./shopify.js"

const MAILCHIMP_DEFAULT_LOOKBACK_DAYS = 7
const MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT = 4
const MAILCHIMP_DEFAULT_LINK_LIMIT = 12
const MAILCHIMP_DEFAULT_MEMBER_LIMIT = 100
const READ_CHUNK_SIZE = 1000
const ACTIVE_OPPORTUNITY_STATUSES = new Set([
  "new",
  "contact_due",
  "contacted",
  "interested",
  "offer_sent",
  "follow_up_later",
])

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = "HttpError"
    this.status = status
  }
}

function requireEnv(name) {
  const value = Deno.env.get(name)
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

function clampNumber(value, fallback, minimum, maximum) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.trunc(parsed), minimum), maximum)
}

function normalizeText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizeLower(value) {
  return normalizeText(value).toLowerCase()
}

function normalizeEmail(value) {
  return normalizeLower(value)
}

function normalizeMatchKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
}

function normalizeServerPrefix(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
}

function inferMailchimpServerPrefix(apiKey) {
  const candidate = String(apiKey || "").trim().split("-").pop() || ""
  return normalizeServerPrefix(candidate)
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

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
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
    const attrs = {}
    const tag = match[0]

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
      collectSchemaNodes(JSON.parse(raw), nodes)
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
    return null
  }

  if (!["http:", "https:"].includes(parsed.protocol)) return null
  if (parsed.username || parsed.password || isPrivateHost(parsed.hostname)) return null

  return parsed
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
    }
  }

  const meta = parseMetaTags(html)
  const schemaNodes = parseJsonLdNodes(html)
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
    parseDocumentTitle(html)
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
  }
}

const artworkPreviewCache = new Map()

async function fetchArtworkPreview(url) {
  const normalizedUrl = String(url || "").trim()
  if (!normalizedUrl) return null
  if (artworkPreviewCache.has(normalizedUrl)) {
    return artworkPreviewCache.get(normalizedUrl)
  }

  const publicUrl = validatePublicUrl(normalizedUrl)
  if (!publicUrl) {
    artworkPreviewCache.set(normalizedUrl, null)
    return null
  }

  try {
    const response = await fetch(publicUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    })

    if (!response.ok) {
      artworkPreviewCache.set(normalizedUrl, null)
      return null
    }

    const contentType = String(response.headers.get("content-type") || "").toLowerCase()
    if (!contentType.includes("text/html") && !contentType.startsWith("image/")) {
      artworkPreviewCache.set(normalizedUrl, null)
      return null
    }

    const preview = buildArtworkPreviewPayload({
      requestedUrl: publicUrl.href,
      responseUrl: response.url || publicUrl.href,
      contentType,
      html: contentType.startsWith("image/") ? "" : await response.text(),
    })

    artworkPreviewCache.set(normalizedUrl, preview)
    return preview
  } catch {
    artworkPreviewCache.set(normalizedUrl, null)
    return null
  }
}

function hashString(value, seed = 2166136261) {
  let hash = seed >>> 0

  for (const char of String(value || "")) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 16777619) >>> 0
  }

  return hash.toString(16).padStart(8, "0")
}

function uuidFromText(value) {
  const hex = [
    hashString(value, 2166136261),
    hashString(`${value}:1`, 2246822519),
    hashString(`${value}:2`, 3266489917),
    hashString(`${value}:3`, 668265263),
  ].join("")
  const expanded = `${hex}${hashString(`${value}:4`, 374761393)}`.slice(0, 32)

  return [
    expanded.slice(0, 8),
    expanded.slice(8, 12),
    expanded.slice(12, 16),
    expanded.slice(16, 20),
    expanded.slice(20, 32),
  ].join("-")
}

function getImportanceScore(value) {
  const normalized = String(value || "").trim().toUpperCase()
  if (!normalized) return 0

  const asNumber = Number(normalized)
  if (!Number.isNaN(asNumber)) return asNumber

  return { A: 5, B: 4, C: 3, D: 2, E: 1 }[normalized] || 0
}

function getPriorityBucket(totalClicks, campaignCount) {
  if (totalClicks >= 5 || campaignCount >= 3) return "urgent"
  if (totalClicks >= 3 || campaignCount >= 2) return "high"
  if (totalClicks >= 2) return "medium"
  return "low"
}

function getSignalStrength(totalClicks, campaignCount) {
  if (totalClicks >= 5 || campaignCount >= 3) return "very_strong"
  if (totalClicks >= 3 || campaignCount >= 2) return "strong"
  if (totalClicks >= 2) return "medium"
  return "weak"
}

function getTrafficLight(totalClicks, campaignCount) {
  return totalClicks >= 3 || campaignCount >= 2 ? "green" : "amber"
}

function getOpportunityMatchKey(clientId, artistName, artworkTitle) {
  const subjectKey = normalizeMatchKey(artistName) || normalizeMatchKey(artworkTitle)
  if (!clientId || !subjectKey) return ""
  return `${clientId}::${subjectKey}`
}

function pluralize(value, singular, plural = `${singular}s`) {
  return `${value} ${value === 1 ? singular : plural}`
}

function buildMailchimpExplanation(lead) {
  const artistLabel = lead.artistName || lead.artworkTitle || "tracked artwork"
  const artistUnit = lead.uniqueLinkCount === 1 ? "link" : "links"
  const campaignCount = lead.campaignIds.size || lead.campaignTitles.length || 1

  return `Clicked ${artistLabel} ${artistUnit} ${pluralize(lead.totalClicks, "time")} across ${pluralize(campaignCount, "recent campaign")}.`
}

function pickHigherPriorityBucket(left, right) {
  const rank = {
    low: 0,
    medium: 1,
    high: 2,
    urgent: 3,
  }

  return (rank[right] ?? -1) > (rank[left] ?? -1) ? right : left || right
}

function pickStrongerTrafficLight(left, right) {
  const rank = {
    red: 0,
    amber: 1,
    green: 2,
  }

  return (rank[right] ?? -1) > (rank[left] ?? -1) ? right : left || right
}

function coerceIsoDate(value, fallback = "") {
  if (!value) return fallback
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString()
}

function addDays(value, days) {
  const date = value ? new Date(value) : new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString()
}

function getMailchimpApiBaseUrl(serverPrefix) {
  return `https://${serverPrefix}.api.mailchimp.com/3.0`
}

export function getMailchimpConfig() {
  const apiKey = requireEnv("MAILCHIMP_API_KEY")
  const serverPrefix =
    normalizeServerPrefix(Deno.env.get("MAILCHIMP_SERVER_PREFIX") || "") ||
    inferMailchimpServerPrefix(apiKey)

  if (!serverPrefix) {
    throw new Error(
      "Missing Mailchimp server prefix. Use an API key that includes the data-center suffix or set MAILCHIMP_SERVER_PREFIX."
    )
  }

  return {
    apiKey,
    serverPrefix,
    apiBaseUrl: getMailchimpApiBaseUrl(serverPrefix),
  }
}

function getMailchimpAuthHeader(apiKey) {
  return `Basic ${btoa(`arkley:${apiKey}`)}`
}

async function mailchimpRequest(path, params = {}, config = getMailchimpConfig()) {
  const url = new URL(path.replace(/^\//, ""), `${config.apiBaseUrl}/`)

  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === "") continue
    url.searchParams.set(key, String(value))
  }

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: getMailchimpAuthHeader(config.apiKey),
    },
    signal: AbortSignal.timeout(15000),
  })

  const payload = await response.json().catch(() => null)

  if (!response.ok) {
    const detail =
      payload?.detail || payload?.title || payload?.error || response.statusText || "Unknown Mailchimp error."
    throw new Error(`Mailchimp request failed with ${response.status}: ${detail}`)
  }

  return payload || {}
}

export async function requireAdminUser(request) {
  const authorization = request.headers.get("Authorization") || ""
  const accessToken = authorization.replace(/^Bearer\s+/i, "").trim()

  if (!accessToken) {
    throw new HttpError(401, "Sign in again before running the Mailchimp sync.")
  }

  const supabase = getSupabaseServiceClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(accessToken)

  if (authError || !user?.id) {
    throw new HttpError(401, authError?.message || "The CRM session could not be verified.")
  }

  const { data: profile, error: profileError } = await supabase
    .from("user_profiles")
    .select("user_id, role, is_active")
    .eq("user_id", user.id)
    .maybeSingle()

  if (profileError) {
    throw new HttpError(500, `Could not load the CRM user profile: ${profileError.message}`)
  }

  if (!profile?.is_active || profile.role !== "admin") {
    throw new HttpError(403, "Only admin users can run the Mailchimp campaign sync.")
  }

  return {
    user,
    profile,
  }
}

async function fetchAllRows(client, tableName, columns) {
  const rows = []

  for (let fromIndex = 0; ; fromIndex += READ_CHUNK_SIZE) {
    const toIndex = fromIndex + READ_CHUNK_SIZE - 1
    const { data, error } = await client
      .from(tableName)
      .select(columns)
      .range(fromIndex, toIndex)

    if (error) {
      throw new Error(`Failed loading ${tableName}: ${error.message}`)
    }

    const chunk = data || []
    rows.push(...chunk)

    if (chunk.length < READ_CHUNK_SIZE) {
      break
    }
  }

  return rows
}

function normalizeMailchimpReport(report) {
  return {
    id: String(report?.id || report?.campaign_id || "").trim(),
    title: normalizeText(report?.campaign_title || report?.title || report?.subject_line || ""),
    sendTime: coerceIsoDate(report?.send_time || report?.send_at || report?.create_time || ""),
  }
}

async function listRecentCampaignReports({
  config,
  lookbackDays = MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
  recentCampaignCount = MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT,
}) {
  const payload = await mailchimpRequest(
    "/reports",
    {
      count: recentCampaignCount,
    },
    config
  )

  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - lookbackDays)

  return (payload.reports || payload.campaigns || [])
    .map(normalizeMailchimpReport)
    .filter((report) => report.id)
    .filter((report) => !report.sendTime || new Date(report.sendTime) >= cutoffDate)
    .sort((left, right) => new Date(right.sendTime || 0) - new Date(left.sendTime || 0))
    .slice(0, recentCampaignCount)
}

function normalizeClickedLink(link) {
  return {
    id: String(link?.id || link?.url_id || link?.link_id || "").trim(),
    url: normalizeText(link?.url || link?.original_url || ""),
    totalClicks: Number(link?.total_clicks || link?.clicks || 0),
    uniqueClicks: Number(link?.unique_clicks || link?.subscriber_clicks || 0),
    lastClickAt: coerceIsoDate(link?.last_click || link?.last_clicked || ""),
  }
}

async function listCampaignClickedLinks({
  config,
  campaignId,
  maxClickedLinksPerCampaign = MAILCHIMP_DEFAULT_LINK_LIMIT,
}) {
  const payload = await mailchimpRequest(
    `/reports/${campaignId}/click-details`,
    {
      count: maxClickedLinksPerCampaign,
    },
    config
  )

  return (payload.urls_clicked || payload.click_details || payload.links || [])
    .map(normalizeClickedLink)
    .filter((item) => item.id && item.url)
    .sort((left, right) => {
      if (right.totalClicks !== left.totalClicks) {
        return right.totalClicks - left.totalClicks
      }
      return right.uniqueClicks - left.uniqueClicks
    })
    .slice(0, maxClickedLinksPerCampaign)
}

function normalizeClickedMember(member) {
  return {
    email: normalizeEmail(
      member?.email_address ||
        member?.email ||
        member?.merge_fields?.EMAIL ||
        member?.contact?.email ||
        ""
    ),
    clickCount: Number(member?.clicks || member?.total_clicks || member?.click_count || 1),
    lastClickAt: coerceIsoDate(member?.last_click || member?.last_clicked || ""),
  }
}

async function listLinkMembers({
  config,
  campaignId,
  linkId,
  maxMembersPerLink = MAILCHIMP_DEFAULT_MEMBER_LIMIT,
}) {
  const payload = await mailchimpRequest(
    `/reports/${campaignId}/click-details/${linkId}/members`,
    {
      count: maxMembersPerLink,
    },
    config
  )

  return (payload.members || payload.clickers || payload.urls_clicked || [])
    .map(normalizeClickedMember)
    .filter((member) => member.email)
}

function pickClientForEmail(clientIds, clientById) {
  return [...clientIds]
    .map((clientId) => clientById.get(clientId))
    .filter(Boolean)
    .sort((left, right) => {
      const leftArchived = left.client_status === "archived"
      const rightArchived = right.client_status === "archived"
      if (leftArchived !== rightArchived) {
        return Number(leftArchived) - Number(rightArchived)
      }

      const rightImportance = getImportanceScore(right.importance_rating)
      const leftImportance = getImportanceScore(left.importance_rating)
      if (rightImportance !== leftImportance) {
        return rightImportance - leftImportance
      }

      return new Date(right.updated_at || 0) - new Date(left.updated_at || 0)
    })[0] || null
}

export async function prepareMailchimpCampaignSync({
  lookbackDays = MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
  recentCampaignCount = MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT,
  maxClickedLinksPerCampaign = MAILCHIMP_DEFAULT_LINK_LIMIT,
  maxMembersPerLink = MAILCHIMP_DEFAULT_MEMBER_LIMIT,
}) {
  const config = getMailchimpConfig()
  const supabase = getSupabaseServiceClient()
  const campaigns = await listRecentCampaignReports({
    config,
    lookbackDays,
    recentCampaignCount,
  })

  const rawClicks = []
  const campaignSummaries = []
  let scannedLinks = 0
  let matchedArtworkLinks = 0

  for (const campaign of campaigns) {
    const links = await listCampaignClickedLinks({
      config,
      campaignId: campaign.id,
      maxClickedLinksPerCampaign,
    })

    scannedLinks += links.length
    let campaignMatchedArtworkLinks = 0

    for (const link of links) {
      const preview = await fetchArtworkPreview(link.url)
      if (!preview || (!preview.artist && !preview.artworkTitle)) {
        continue
      }

      matchedArtworkLinks += 1
      campaignMatchedArtworkLinks += 1

      const members = await listLinkMembers({
        config,
        campaignId: campaign.id,
        linkId: link.id,
        maxMembersPerLink,
      })

      members.forEach((member) => {
        rawClicks.push({
          campaignId: campaign.id,
          campaignTitle: campaign.title,
          campaignSendTime: campaign.sendTime,
          email: member.email,
          clickCount: Math.max(1, member.clickCount || link.totalClicks || 1),
          lastClickAt: member.lastClickAt || link.lastClickAt || campaign.sendTime,
          artistName: preview.artist || "",
          artworkTitle: preview.artworkTitle || preview.title || "",
          artworkImageUrl: preview.imageUrl || "",
          artworkLink: preview.url || link.url,
          url: link.url,
        })
      })
    }

    campaignSummaries.push({
      id: campaign.id,
      title: campaign.title || "Mailchimp campaign",
      sendTime: campaign.sendTime,
      clickedLinksReviewed: links.length,
      artistLinksMatched: campaignMatchedArtworkLinks,
    })
  }

  const [clients, contactMethods, opportunities, users] = await Promise.all([
    fetchAllRows(
      supabase,
      "clients",
      "id, display_name, assigned_user_id, client_status, do_not_contact, deceased, importance_rating, updated_at"
    ),
    fetchAllRows(supabase, "contact_methods", "client_id, method_type, value"),
    fetchAllRows(
      supabase,
      "opportunities",
      "id, client_id, owner_user_id, status, priority_bucket, traffic_light, title, reason_summary, related_artist, related_artwork, artwork_image_url, artwork_link, lead_date, estimated_budget_min, estimated_budget_max, source_type, source_reference, snoozed_until, close_reason, legacy_label, attribution_state, created_at, updated_at"
    ),
    fetchAllRows(supabase, "user_profiles", "user_id, display_name"),
  ])

  const clientById = new Map(clients.map((client) => [client.id, client]))
  const ownerByUserId = new Map(users.map((user) => [user.user_id, user.display_name]))
  const clientIdsByEmail = new Map()

  contactMethods
    .filter((method) => method.method_type === "email")
    .forEach((method) => {
      const email = normalizeEmail(method.value)
      if (!email || !clientById.has(method.client_id)) return

      if (!clientIdsByEmail.has(email)) {
        clientIdsByEmail.set(email, new Set())
      }

      clientIdsByEmail.get(email).add(method.client_id)
    })

  const sortedOpportunities = [...opportunities].sort(
    (left, right) => new Date(right.updated_at || 0) - new Date(left.updated_at || 0)
  )
  const existingOpportunityByMatchKey = new Map()

  for (const opportunity of sortedOpportunities) {
    if (!ACTIVE_OPPORTUNITY_STATUSES.has(opportunity.status)) continue
    const matchKey = getOpportunityMatchKey(
      opportunity.client_id,
      opportunity.related_artist,
      opportunity.related_artwork
    )
    if (matchKey && !existingOpportunityByMatchKey.has(matchKey)) {
      existingOpportunityByMatchKey.set(matchKey, opportunity)
    }
  }

  const groupedLeads = new Map()
  let unmatchedClickers = 0

  for (const click of rawClicks) {
    const clientIds = clientIdsByEmail.get(click.email)
    if (!clientIds?.size) {
      unmatchedClickers += 1
      continue
    }

    const client = pickClientForEmail(clientIds, clientById)
    if (!client) {
      unmatchedClickers += 1
      continue
    }

    const opportunityMatchKey = getOpportunityMatchKey(
      client.id,
      click.artistName,
      click.artworkTitle
    )
    if (!opportunityMatchKey) continue

    if (!groupedLeads.has(opportunityMatchKey)) {
      groupedLeads.set(opportunityMatchKey, {
        clientId: client.id,
        clientName: client.display_name,
        clientStatus: client.client_status || "",
        doNotContact: Boolean(client.do_not_contact),
        deceased: Boolean(client.deceased),
        ownerUserId: client.assigned_user_id || "",
        ownerName: ownerByUserId.get(client.assigned_user_id) || "Unassigned",
        importanceRating: client.importance_rating || "",
        artistName: click.artistName,
        artworkTitle: click.artworkTitle,
        artworkImageUrl: click.artworkImageUrl,
        artworkLink: click.artworkLink,
        totalClicks: 0,
        uniqueLinkCount: 0,
        campaignIds: new Set(),
        campaignTitles: new Set(),
        lastClickedAt: click.lastClickAt || "",
        linkCounts: new Map(),
      })
    }

    const lead = groupedLeads.get(opportunityMatchKey)
    lead.totalClicks += Math.max(1, click.clickCount || 1)
    lead.campaignIds.add(click.campaignId)
    if (click.campaignTitle) lead.campaignTitles.add(click.campaignTitle)

    const linkKey = click.artworkLink || click.url
    const existingLinkCount = lead.linkCounts.get(linkKey) || 0
    lead.linkCounts.set(linkKey, existingLinkCount + Math.max(1, click.clickCount || 1))
    lead.uniqueLinkCount = lead.linkCounts.size

    if (
      !lead.lastClickedAt ||
      new Date(click.lastClickAt || 0) > new Date(lead.lastClickedAt || 0)
    ) {
      lead.lastClickedAt = click.lastClickAt || lead.lastClickedAt
      lead.artworkTitle = click.artworkTitle || lead.artworkTitle
      lead.artworkImageUrl = click.artworkImageUrl || lead.artworkImageUrl
      lead.artworkLink = click.artworkLink || lead.artworkLink
    }
  }

  const now = new Date().toISOString()
  const opportunitiesToUpsert = []
  const signalsToUpsert = []
  const previewLeads = []
  let opportunitiesCreated = 0
  let opportunitiesUpdated = 0

  for (const lead of groupedLeads.values()) {
    const existingOpportunity = existingOpportunityByMatchKey.get(
      getOpportunityMatchKey(lead.clientId, lead.artistName, lead.artworkTitle)
    )
    const sourceReference = `mailchimp:${[...lead.campaignIds].sort().join(",")}:${normalizeMatchKey(
      lead.artistName || lead.artworkTitle
    )}`
    const campaignCount = lead.campaignIds.size
    const priorityBucket = getPriorityBucket(lead.totalClicks, campaignCount)
    const trafficLight = getTrafficLight(lead.totalClicks, campaignCount)
    const signalStrength = getSignalStrength(lead.totalClicks, campaignCount)
    const explanation = buildMailchimpExplanation(lead)
    const opportunityId =
      existingOpportunity?.id ||
      uuidFromText(`mailchimp-opportunity:${lead.clientId}:${normalizeMatchKey(lead.artistName || lead.artworkTitle)}`)

    if (existingOpportunity) {
      opportunitiesUpdated += 1
    } else {
      opportunitiesCreated += 1
    }

    opportunitiesToUpsert.push({
      id: opportunityId,
      client_id: lead.clientId,
      owner_user_id: existingOpportunity?.owner_user_id || lead.ownerUserId || null,
      status: existingOpportunity?.status || "contact_due",
      priority_bucket: existingOpportunity
        ? pickHigherPriorityBucket(existingOpportunity.priority_bucket, priorityBucket)
        : priorityBucket,
      traffic_light: existingOpportunity
        ? pickStrongerTrafficLight(existingOpportunity.traffic_light, trafficLight)
        : trafficLight,
      title:
        existingOpportunity?.title ||
        `Mailchimp follow-up for ${lead.artistName || lead.artworkTitle || "recent click interest"}`,
      reason_summary: explanation,
      related_artist: lead.artistName || existingOpportunity?.related_artist || "",
      related_artwork: lead.artworkTitle || existingOpportunity?.related_artwork || "",
      artwork_image_url: lead.artworkImageUrl || existingOpportunity?.artwork_image_url || "",
      artwork_link: lead.artworkLink || existingOpportunity?.artwork_link || "",
      lead_date: lead.lastClickedAt || existingOpportunity?.lead_date || now,
      estimated_budget_min: existingOpportunity?.estimated_budget_min ?? null,
      estimated_budget_max: existingOpportunity?.estimated_budget_max ?? null,
      source_type: "mailchimp_click",
      source_reference: sourceReference,
      snoozed_until: existingOpportunity?.snoozed_until || null,
      close_reason: existingOpportunity?.close_reason || "",
      legacy_label: existingOpportunity?.legacy_label || "",
      attribution_state: existingOpportunity?.attribution_state || "none",
      created_at: existingOpportunity?.created_at || now,
      updated_at: now,
    })

    signalsToUpsert.push({
      id: uuidFromText(`mailchimp-signal:${opportunityId}`),
      opportunity_id: opportunityId,
      signal_type: lead.totalClicks >= 2 ? "repeated_artist_clicks" : "artist_click",
      signal_strength: signalStrength,
      explanation,
      source_system: "mailchimp",
      source_reference: sourceReference,
      occurred_at: lead.lastClickedAt || now,
      expires_at: addDays(lead.lastClickedAt || now, 7),
      created_at: existingOpportunity?.created_at || now,
    })

    previewLeads.push({
      opportunityId,
      action: existingOpportunity ? "update" : "create",
      clientId: lead.clientId,
      clientName: lead.clientName,
      ownerName: lead.ownerName,
      importanceRating: lead.importanceRating,
      doNotContact: lead.doNotContact,
      deceased: lead.deceased,
      artistName: lead.artistName,
      artworkTitle: lead.artworkTitle,
      artworkLink: lead.artworkLink,
      totalClicks: lead.totalClicks,
      uniqueLinkCount: lead.uniqueLinkCount,
      campaignTitles: [...lead.campaignTitles],
      lastClickedAt: lead.lastClickedAt || "",
      priorityBucket,
      trafficLight,
      explanation,
    })
  }

  previewLeads.sort((left, right) => {
    if (right.totalClicks !== left.totalClicks) {
      return right.totalClicks - left.totalClicks
    }

    const rightImportance = getImportanceScore(right.importanceRating)
    const leftImportance = getImportanceScore(left.importanceRating)
    if (rightImportance !== leftImportance) {
      return rightImportance - leftImportance
    }

    return left.clientName.localeCompare(right.clientName)
  })

  return {
    campaignSummaries,
    previewLeads,
    scannedCampaigns: campaigns.length,
    scannedLinks,
    matchedArtworkLinks,
    matchedClients: previewLeads.length,
    unmatchedClickers,
    opportunitiesCreated,
    opportunitiesUpdated,
    opportunitiesToUpsert,
    signalsToUpsert,
  }
}

async function upsertRowsInChunks(client, tableName, rows, onConflict = "id") {
  if (!rows.length) return

  for (let index = 0; index < rows.length; index += 200) {
    const chunk = rows.slice(index, index + 200)
    const { error } = await client.from(tableName).upsert(chunk, {
      onConflict,
      ignoreDuplicates: false,
    })

    if (error) {
      throw new Error(`Failed saving ${tableName}: ${error.message}`)
    }
  }
}

export async function applyMailchimpCampaignSync(preparedSync) {
  const supabase = getSupabaseServiceClient()

  await upsertRowsInChunks(supabase, "opportunities", preparedSync.opportunitiesToUpsert)
  await upsertRowsInChunks(supabase, "opportunity_signals", preparedSync.signalsToUpsert)
}

export {
  MAILCHIMP_DEFAULT_CAMPAIGN_LIMIT,
  MAILCHIMP_DEFAULT_LINK_LIMIT,
  MAILCHIMP_DEFAULT_LOOKBACK_DAYS,
  MAILCHIMP_DEFAULT_MEMBER_LIMIT,
}
