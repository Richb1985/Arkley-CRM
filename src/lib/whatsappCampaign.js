function normalizeLine(value) {
  return String(value || "").trim()
}

function joinLines(lines) {
  return lines.filter((line) => line !== null && line !== undefined).join("\n")
}

function normalizeOptionList(options = []) {
  return options.map((option) => normalizeLine(option)).filter(Boolean)
}

export function buildArtworkCampaignBody({ primaryArtwork = null, secondaryArtwork = null } = {}) {
  const artworks = [primaryArtwork, secondaryArtwork].filter(Boolean)
  if (!artworks.length) {
    return "I wanted to send over a work that may suit your collection. Let me know if you would like more detail, extra images, or framing options."
  }

  if (artworks.length === 1) {
    const [artwork] = artworks
    return joinLines([
      "I wanted to send over a work that may suit your collection.",
      "",
      artwork.headline,
      artwork.detailLine || "",
      artwork.sourceUrl ? `View it here: ${artwork.sourceUrl}` : "",
      "",
      "Let me know if you would like more detail, extra images, or framing options.",
    ])
  }

  return joinLines([
    "I wanted to send over a couple of works that may suit your collection.",
    "",
    `1. ${artworks[0].headline}`,
    artworks[0].detailLine || "",
    artworks[0].sourceUrl ? `View it here: ${artworks[0].sourceUrl}` : "",
    "",
    `2. ${artworks[1].headline}`,
    artworks[1].detailLine || "",
    artworks[1].sourceUrl ? `View it here: ${artworks[1].sourceUrl}` : "",
    "",
    "Let me know if you would like more detail, extra images, or framing options.",
  ])
}

export function buildCampaignPollText({ prompt = "", options = [] } = {}) {
  const safePrompt = normalizeLine(prompt) || "What do you think?"
  const safeOptions = normalizeOptionList(options)

  return [safePrompt, ...safeOptions.map((option, index) => `${index + 1}. ${option}`)].join("\n")
}

export function buildRecipientCampaignMessage({
  greetingName = "",
  messageBody = "",
  senderName = "",
  pollPrompt = "",
  pollOptions = [],
} = {}) {
  const safeGreetingName = normalizeLine(greetingName) || "there"
  const safeBody = normalizeLine(messageBody)
  const safeSenderName = normalizeLine(senderName) || "Arkley Fine Art"
  const pollText = buildCampaignPollText({
    prompt: pollPrompt,
    options: pollOptions,
  })

  return joinLines([
    `Hi ${safeGreetingName},`,
    "",
    safeBody,
    "",
    pollText,
    "",
    "If helpful, I can send over more detail straight away.",
    "",
    "Best,",
    safeSenderName,
  ])
}

export function buildCampaignSendPack({
  label = "",
  recipients = [],
  previewMessage = "",
  pollPrompt = "",
  pollOptions = [],
  imageUrls = [],
} = {}) {
  const safeRecipients = recipients.filter(Boolean)
  const safeImageUrls = imageUrls.map((value) => normalizeLine(value)).filter(Boolean)

  return joinLines([
    label ? `Campaign: ${label}` : "",
    safeRecipients.length ? `Recipients: ${safeRecipients.join(", ")}` : "",
    "",
    "Message preview:",
    previewMessage,
    "",
    "Poll wording:",
    buildCampaignPollText({
      prompt: pollPrompt,
      options: pollOptions,
    }),
    "",
    "Artwork images to attach:",
    ...safeImageUrls.map((url, index) => `${index + 1}. ${url}`),
    "",
    "Send flow:",
    "1. Open the client in WhatsApp from the CRM.",
    "2. Attach the artwork images.",
    "3. Send the message.",
    "4. Create the poll in WhatsApp using the wording above.",
  ])
}
