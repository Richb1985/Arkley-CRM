import assert from "node:assert/strict"
import test from "node:test"
import {
  buildArtworkCampaignBody,
  buildCampaignPollText,
  buildCampaignSendPack,
  buildRecipientCampaignMessage,
} from "../lib/whatsappCampaign.js"

test("campaign body includes both artworks when two links are prepared", () => {
  const body = buildArtworkCampaignBody({
    primaryArtwork: {
      headline: "Lhouette - Holding Hands Blue",
      detailLine: "GBP 5,500 | Signed screenprint",
      sourceUrl: "https://example.com/blue",
    },
    secondaryArtwork: {
      headline: "Lhouette - Holding Hands Red",
      detailLine: "GBP 5,500 | Signed screenprint",
      sourceUrl: "https://example.com/red",
    },
  })

  assert.match(body, /couple of works/i)
  assert.match(body, /1\. Lhouette - Holding Hands Blue/i)
  assert.match(body, /2\. Lhouette - Holding Hands Red/i)
})

test("recipient campaign message wraps the shared body with greeting, poll, and signoff", () => {
  const message = buildRecipientCampaignMessage({
    greetingName: "Harriet",
    messageBody: "We currently have a complete signed suite available.",
    senderName: "Rich",
    pollPrompt: "What do you think?",
    pollOptions: ["Send me more info Rich 👍", "Not for me 👎"],
  })

  assert.match(message, /^Hi Harriet,/)
  assert.match(message, /We currently have a complete signed suite available\./)
  assert.match(message, /1\. Send me more info Rich 👍/)
  assert.match(message, /Best,\nRich$/)
})

test("send pack includes recipients, poll wording, and image references", () => {
  const pack = buildCampaignSendPack({
    label: "Lhouette outreach",
    recipients: ["Harriet Cole", "James Warren"],
    previewMessage: "Hi Harriet,\n\nMessage",
    pollPrompt: "What do you think?",
    pollOptions: ["More info", "Not for me"],
    imageUrls: ["https://example.com/one.jpg", "https://example.com/two.jpg"],
  })

  assert.match(pack, /Campaign: Lhouette outreach/)
  assert.match(pack, /Recipients: Harriet Cole, James Warren/)
  assert.match(pack, /Poll wording:/)
  assert.match(pack, /1\. https:\/\/example\.com\/one\.jpg/)
})
