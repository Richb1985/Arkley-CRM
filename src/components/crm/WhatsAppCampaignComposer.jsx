import { useEffect, useMemo, useState } from "react"
import { buildClientView } from "../../domain/crm/state.js"
import { formatCurrency, relativeLabel } from "../../domain/crm/utils.js"
import {
  buildArtworkCampaignBody,
  buildCampaignPollText,
  buildCampaignSendPack,
  buildRecipientCampaignMessage,
} from "../../lib/whatsappCampaign.js"
import {
  fetchArtworkPreview,
  getArtworkArtist,
  getArtworkDetailLine,
  getArtworkDisplayTitle,
} from "../../lib/artworkLinkPreview.js"
import { EmptyState, SectionCard, StatusPill } from "./Ui.jsx"

function getClientGreetingName(client) {
  if (client?.type === "person") return client.firstName || client.displayName
  return client?.displayName?.split(" & ")[0] || client?.displayName || ""
}

function getClientReachOutChannels(client) {
  const email =
    client?.contactMethods?.find((item) => item.type === "email" && item.value)?.value || ""
  const whatsapp =
    client?.contactMethods?.find((item) => item.type === "whatsapp" && item.value)?.value ||
    client?.contactMethods?.find((item) => item.type === "phone" && item.value)?.value ||
    client?.contactMethods?.find((item) => item.type === "sms" && item.value)?.value ||
    ""

  return {
    email,
    whatsapp,
  }
}

function buildWhatsAppUrl(value, message) {
  const digits = String(value || "").replaceAll(/[^0-9]/g, "")
  if (!digits || !message.trim()) return ""
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

async function copyText(text) {
  if (!navigator.clipboard?.writeText || !text) {
    throw new Error("Clipboard not available")
  }

  await navigator.clipboard.writeText(text)
}

function getInitialSenderName(currentUser) {
  const firstName = String(currentUser?.name || "")
    .trim()
    .split(/\s+/)[0]

  return firstName || "Arkley Fine Art"
}

function normalizeArtworkForCampaign(preview) {
  if (!preview) return null

  return {
    title: getArtworkDisplayTitle(preview),
    artist: getArtworkArtist(preview),
    headline: [
      getArtworkArtist(preview),
      getArtworkDisplayTitle(preview),
    ]
      .filter(Boolean)
      .join(" - "),
    detailLine: getArtworkDetailLine(preview),
    sourceUrl: preview.url || "",
    imageUrl: preview.imageUrl || "",
  }
}

export function WhatsAppCampaignComposer({
  state,
  currentUser,
  artistPreview,
  artistMatchName,
  artistSuggestions,
  onOpenClient,
  embedded = false,
}) {
  const [secondaryArtworkUrlInput, setSecondaryArtworkUrlInput] = useState("")
  const [secondaryArtworkPreview, setSecondaryArtworkPreview] = useState(null)
  const [secondaryArtworkError, setSecondaryArtworkError] = useState("")
  const [secondaryArtworkNotice, setSecondaryArtworkNotice] = useState("")
  const [isSecondaryArtworkLoading, setIsSecondaryArtworkLoading] = useState(false)
  const [selectedRecipientIds, setSelectedRecipientIds] = useState([])
  const [senderName, setSenderName] = useState(() => getInitialSenderName(currentUser))
  const [messageBody, setMessageBody] = useState("")
  const [messageDirty, setMessageDirty] = useState(false)
  const [pollPrompt, setPollPrompt] = useState("What do you think?")
  const [pollOptions, setPollOptions] = useState(() => [
    `Send me more info ${getInitialSenderName(currentUser)} 👍`,
    "Not for me 👎",
  ])
  const [composerNotice, setComposerNotice] = useState("")
  const [composerError, setComposerError] = useState("")

  const primaryArtwork = useMemo(() => normalizeArtworkForCampaign(artistPreview), [artistPreview])
  const secondaryArtwork = useMemo(
    () => normalizeArtworkForCampaign(secondaryArtworkPreview),
    [secondaryArtworkPreview]
  )
  const defaultMessageBody = useMemo(
    () =>
      buildArtworkCampaignBody({
        primaryArtwork,
        secondaryArtwork,
      }),
    [primaryArtwork, secondaryArtwork]
  )

  useEffect(() => {
    if (!messageDirty) {
      setMessageBody(defaultMessageBody)
    }
  }, [defaultMessageBody, messageDirty])

  useEffect(() => {
    setSenderName(getInitialSenderName(currentUser))
  }, [currentUser?.name])

  const recipientCandidates = useMemo(
    () =>
      (artistSuggestions || []).map((item) => {
        const client = buildClientView(state, item.clientId)
        const channels = getClientReachOutChannels(client)
        return {
          ...item,
          client,
          channels,
          greetingName: getClientGreetingName(client),
        }
      }),
    [artistSuggestions, state]
  )

  useEffect(() => {
    const eligibleIds = recipientCandidates
      .filter((item) => item.channels.whatsapp && !item.doNotContact && !item.deceased)
      .map((item) => item.clientId)

    setSelectedRecipientIds((current) => {
      const retained = current.filter((clientId) => eligibleIds.includes(clientId))
      if (retained.length) return retained
      return eligibleIds.slice(0, 6)
    })
  }, [recipientCandidates])

  const selectedRecipients = useMemo(
    () => recipientCandidates.filter((item) => selectedRecipientIds.includes(item.clientId)),
    [recipientCandidates, selectedRecipientIds]
  )
  const previewRecipient = selectedRecipients[0] || recipientCandidates[0] || null
  const previewMessage = previewRecipient
    ? buildRecipientCampaignMessage({
        greetingName: previewRecipient.greetingName,
        messageBody,
        senderName,
        pollPrompt,
        pollOptions,
      })
    : ""
  const pollPreviewText = buildCampaignPollText({
    prompt: pollPrompt,
    options: pollOptions,
  })
  const composerLabel =
    primaryArtwork?.artist || artistMatchName?.trim() || primaryArtwork?.title || "WhatsApp artwork outreach"

  function renderHeader() {
    return (
      <div className="client-channel-meta whatsapp-campaign-header">
        <strong>WhatsApp campaign</strong>
        <span>
          Turn the artist shortlist into one clean message, image pack, and poll-ready outreach plan.
        </span>
      </div>
    )
  }

  async function handleLoadSecondaryArtwork(event) {
    event.preventDefault()

    if (!secondaryArtworkUrlInput.trim()) {
      setSecondaryArtworkError("Paste a second public artwork page link first.")
      setSecondaryArtworkNotice("")
      return
    }

    setIsSecondaryArtworkLoading(true)
    setSecondaryArtworkError("")
    setSecondaryArtworkNotice("")
    setComposerError("")

    try {
      const preview = await fetchArtworkPreview(secondaryArtworkUrlInput.trim())
      setSecondaryArtworkPreview(preview)
      setSecondaryArtworkUrlInput(preview.url || secondaryArtworkUrlInput.trim())
      setSecondaryArtworkNotice("Second artwork loaded into the campaign preview.")
    } catch (error) {
      setSecondaryArtworkError(
        error instanceof Error ? error.message : "The second artwork link could not be read."
      )
    } finally {
      setIsSecondaryArtworkLoading(false)
    }
  }

  function handleClearSecondaryArtwork() {
    setSecondaryArtworkUrlInput("")
    setSecondaryArtworkPreview(null)
    setSecondaryArtworkError("")
    setSecondaryArtworkNotice("")
  }

  function handleToggleRecipient(clientId) {
    setSelectedRecipientIds((current) =>
      current.includes(clientId)
        ? current.filter((value) => value !== clientId)
        : [...current, clientId]
    )
  }

  function handleSelectAllRecipients() {
    setSelectedRecipientIds(
      recipientCandidates
        .filter((item) => item.channels.whatsapp && !item.doNotContact && !item.deceased)
        .map((item) => item.clientId)
    )
  }

  function handleSelectTopRecipients() {
    setSelectedRecipientIds(
      recipientCandidates
        .filter((item) => item.channels.whatsapp && !item.doNotContact && !item.deceased)
        .slice(0, 6)
        .map((item) => item.clientId)
    )
  }

  function handleClearRecipients() {
    setSelectedRecipientIds([])
  }

  function handlePollOptionChange(index, value) {
    setPollOptions((current) => current.map((option, optionIndex) => (optionIndex === index ? value : option)))
  }

  async function handleCopyMessage() {
    if (!previewMessage) return

    try {
      await copyText(previewMessage)
      setComposerNotice("WhatsApp message copied from the current preview.")
      setComposerError("")
    } catch {
      setComposerError("Copy was blocked in this browser, so the message may need to be copied manually.")
    }
  }

  async function handleCopyPoll() {
    try {
      await copyText(pollPreviewText)
      setComposerNotice("Poll wording copied.")
      setComposerError("")
    } catch {
      setComposerError("Copy was blocked in this browser, so the poll wording may need to be copied manually.")
    }
  }

  async function handleCopySendPack() {
    const imageUrls = [primaryArtwork?.imageUrl, secondaryArtwork?.imageUrl].filter(Boolean)
    const recipientNames = selectedRecipients.map((item) => item.displayName)
    const sendPack = buildCampaignSendPack({
      label: composerLabel,
      recipients: recipientNames,
      previewMessage,
      pollPrompt,
      pollOptions,
      imageUrls,
    })

    try {
      await copyText(sendPack)
      setComposerNotice("Full send pack copied.")
      setComposerError("")
    } catch {
      setComposerError("Copy was blocked in this browser, so the send pack may need to be copied manually.")
    }
  }

  async function handleCopyRecipientMessage(item) {
    const message = buildRecipientCampaignMessage({
      greetingName: item.greetingName,
      messageBody,
      senderName,
      pollPrompt,
      pollOptions,
    })

    try {
      await copyText(message)
      setComposerNotice(`Message copied for ${item.displayName}.`)
      setComposerError("")
    } catch {
      setComposerError("Copy was blocked in this browser, so the message may need to be copied manually.")
    }
  }

  if (!artistPreview && !artistSuggestions.length) {
    if (embedded) {
      return (
        <div className="embedded-campaign-shell">
          {renderHeader()}
          <EmptyState
            title="Load an artist or artwork above first"
            description="Paste an artwork or artist link into the artist matcher, then this campaign tool will prepare the message, artwork pack, and likely-client send list."
          />
        </div>
      )
    }

    return (
      <SectionCard
        title="WhatsApp campaign"
        subtitle="Turn the artist shortlist above into a clean send pack with message wording, artwork references, and reply options."
      >
        <EmptyState
          title="Load an artist or artwork above first"
          description="Paste an artwork or artist link into the artist matcher, then this campaign tool will prepare the message, artwork pack, and likely-client send list."
        />
      </SectionCard>
    )
  }

  const content = (
    <>
      <div className="muted-box compact whatsapp-campaign-note">
        <strong>Current practical workflow</strong>
        <p>
          The CRM prepares the message, the artwork pack, and the poll wording. WhatsApp still needs
          the images attached and the poll created in the app unless you later move to the official
          WhatsApp Business API.
        </p>
      </div>

      <div className="two-column-grid whatsapp-campaign-grid">
        <div className="stack-list">
          <div className="message-card artwork-link-card">
            <div className="client-channel-meta">
              <strong>Artwork pack</strong>
              <span>
                The first artwork comes from the artist matcher above. Add a second artwork if you
                want to send a two-image WhatsApp like the one you showed.
              </span>
            </div>

            <div className="whatsapp-campaign-artworks">
              {primaryArtwork ? (
                <div className="artwork-preview-card compact">
                  {primaryArtwork.imageUrl ? (
                    <div className="artwork-preview-media">
                      <img alt={primaryArtwork.title} loading="lazy" src={primaryArtwork.imageUrl} />
                    </div>
                  ) : null}

                  <div className="artwork-preview-copy">
                    <div>
                      <h3>{primaryArtwork.title}</h3>
                      <p className="artwork-preview-kicker">
                        {primaryArtwork.artist || "Primary artwork"}
                      </p>
                    </div>

                    <div className="dashboard-card-meta">
                      {primaryArtwork.detailLine ? <span>{primaryArtwork.detailLine}</span> : null}
                      {artistPreview?.url ? <span>{artistPreview.url}</span> : null}
                    </div>

                    <div className="button-row">
                      {artistPreview?.url ? (
                        <a className="secondary-button" href={artistPreview.url} rel="noreferrer" target="_blank">
                          Open artwork page
                        </a>
                      ) : null}
                      {primaryArtwork.imageUrl ? (
                        <a className="secondary-button" href={primaryArtwork.imageUrl} rel="noreferrer" target="_blank">
                          Open image
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}

              <form className="artwork-link-form" onSubmit={handleLoadSecondaryArtwork}>
                <input
                  type="url"
                  placeholder="Optional second artwork link"
                  value={secondaryArtworkUrlInput}
                  onChange={(event) => setSecondaryArtworkUrlInput(event.target.value)}
                />

                <div className="button-row">
                  <button className="secondary-button" disabled={isSecondaryArtworkLoading} type="submit">
                    {isSecondaryArtworkLoading ? "Loading second artwork..." : "Add second artwork"}
                  </button>

                  {secondaryArtworkPreview || secondaryArtworkUrlInput ? (
                    <button className="ghost-button" onClick={handleClearSecondaryArtwork} type="button">
                      Clear
                    </button>
                  ) : null}
                </div>
              </form>

              {secondaryArtworkError ? (
                <div className="inline-alert danger">
                  <strong>Second artwork could not be used.</strong>
                  <span>{secondaryArtworkError}</span>
                </div>
              ) : null}

              {secondaryArtworkNotice ? (
                <div className="inline-alert success">
                  <strong>Second artwork ready.</strong>
                  <span>{secondaryArtworkNotice}</span>
                </div>
              ) : null}

              {secondaryArtwork ? (
                <div className="artwork-preview-card compact">
                  {secondaryArtwork.imageUrl ? (
                    <div className="artwork-preview-media">
                      <img
                        alt={secondaryArtwork.title}
                        loading="lazy"
                        src={secondaryArtwork.imageUrl}
                      />
                    </div>
                  ) : null}

                  <div className="artwork-preview-copy">
                    <div>
                      <h3>{secondaryArtwork.title}</h3>
                      <p className="artwork-preview-kicker">
                        {secondaryArtwork.artist || "Second artwork"}
                      </p>
                    </div>

                    <div className="dashboard-card-meta">
                      {secondaryArtwork.detailLine ? <span>{secondaryArtwork.detailLine}</span> : null}
                      {secondaryArtworkPreview?.url ? <span>{secondaryArtworkPreview.url}</span> : null}
                    </div>

                    <div className="button-row">
                      {secondaryArtworkPreview?.url ? (
                        <a
                          className="secondary-button"
                          href={secondaryArtworkPreview.url}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Open artwork page
                        </a>
                      ) : null}
                      {secondaryArtwork.imageUrl ? (
                        <a
                          className="secondary-button"
                          href={secondaryArtwork.imageUrl}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Open image
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="message-card">
            <div className="client-channel-meta">
              <strong>Campaign wording</strong>
              <span>
                Greeting and sign-off are added automatically for each client. You are editing the
                shared middle section here.
              </span>
            </div>

            <label className="client-draft-field">
              <span>Sign-off name</span>
              <input
                type="text"
                value={senderName}
                onChange={(event) => setSenderName(event.target.value)}
              />
            </label>

            <label className="client-draft-field">
              <span>Message body</span>
              <textarea
                rows={10}
                value={messageBody}
                onChange={(event) => {
                  setMessageBody(event.target.value)
                  setMessageDirty(true)
                }}
              />
            </label>

            <div className="button-row">
              <button className="secondary-button" onClick={handleCopyMessage} type="button">
                Copy preview message
              </button>
              <button
                className="ghost-button"
                onClick={() => {
                  setMessageBody(defaultMessageBody)
                  setMessageDirty(false)
                }}
                type="button"
              >
                Reset from artwork
              </button>
            </div>
          </div>

          <div className="message-card">
            <div className="client-channel-meta">
              <strong>Poll wording</strong>
              <span>
                Use this to prepare the one-click response wording, even if the actual poll is still
                created inside WhatsApp for now.
              </span>
            </div>

            <label className="client-draft-field">
              <span>Question</span>
              <input
                type="text"
                value={pollPrompt}
                onChange={(event) => setPollPrompt(event.target.value)}
              />
            </label>

            {pollOptions.map((option, index) => (
              <label className="client-draft-field" key={`poll-option-${index}`}>
                <span>Option {index + 1}</span>
                <input
                  type="text"
                  value={option}
                  onChange={(event) => handlePollOptionChange(index, event.target.value)}
                />
              </label>
            ))}

            <div className="button-row">
              <button className="secondary-button" onClick={handleCopyPoll} type="button">
                Copy poll wording
              </button>
              <button className="secondary-button" onClick={handleCopySendPack} type="button">
                Copy full send pack
              </button>
            </div>
          </div>
        </div>

        <div className="stack-list">
          <div className="message-card whatsapp-preview-shell">
            <div className="client-channel-meta">
              <strong>Phone-style preview</strong>
              <span>
                This shows the prepared message layout. The actual native poll still needs to be
                created inside WhatsApp.
              </span>
            </div>

            <div className="whatsapp-preview-media-row">
              {primaryArtwork?.imageUrl ? (
                <div className="whatsapp-preview-media">
                  <img alt={primaryArtwork.title} loading="lazy" src={primaryArtwork.imageUrl} />
                </div>
              ) : null}
              {secondaryArtwork?.imageUrl ? (
                <div className="whatsapp-preview-media">
                  <img alt={secondaryArtwork.title} loading="lazy" src={secondaryArtwork.imageUrl} />
                </div>
              ) : null}
            </div>

            <div className="whatsapp-preview-bubble">
              <p>{previewMessage || "Select a likely client to preview the message."}</p>
            </div>

            <div className="whatsapp-preview-poll">
              <strong>{pollPrompt}</strong>
              <span>CRM poll preview</span>
              <div className="whatsapp-preview-options">
                {pollOptions.filter(Boolean).map((option) => (
                  <div className="whatsapp-preview-option" key={option}>
                    {option}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {composerError ? (
            <div className="inline-alert danger">
              <strong>Campaign action hit a problem.</strong>
              <span>{composerError}</span>
            </div>
          ) : null}

          {composerNotice ? (
            <div className="inline-alert success">
              <strong>Campaign ready.</strong>
              <span>{composerNotice}</span>
            </div>
          ) : null}

          <div className="message-card">
            <div className="client-channel-meta">
              <strong>Likely recipients</strong>
              <span>
                Start with the people already surfaced by the artist matcher. Keep the message tight
                and work down the list.
              </span>
            </div>

            <div className="artist-match-summary">
              <StatusPill tone="brand">
                {selectedRecipients.length} selected
              </StatusPill>
              <StatusPill tone="info">
                {recipientCandidates.filter((item) => item.channels.whatsapp).length} with WhatsApp
              </StatusPill>
            </div>

            <div className="button-row">
              <button className="secondary-button" onClick={handleSelectTopRecipients} type="button">
                Select top 6
              </button>
              <button className="secondary-button" onClick={handleSelectAllRecipients} type="button">
                Select all with WhatsApp
              </button>
              <button className="ghost-button" onClick={handleClearRecipients} type="button">
                Clear
              </button>
            </div>

            <div className="stack-list compact whatsapp-recipient-list">
              {recipientCandidates.length ? (
                recipientCandidates.map((item) => {
                  const recipientMessage = buildRecipientCampaignMessage({
                    greetingName: item.greetingName,
                    messageBody,
                    senderName,
                    pollPrompt,
                    pollOptions,
                  })
                  const recipientWhatsAppUrl = buildWhatsAppUrl(
                    item.channels.whatsapp,
                    recipientMessage
                  )

                  return (
                    <label className="whatsapp-recipient-row" key={item.clientId}>
                      <div className="whatsapp-recipient-select">
                        <input
                          checked={selectedRecipientIds.includes(item.clientId)}
                          disabled={!item.channels.whatsapp || item.doNotContact || item.deceased}
                          onChange={() => handleToggleRecipient(item.clientId)}
                          type="checkbox"
                        />
                      </div>

                      <div className="whatsapp-recipient-copy">
                        <strong>{item.displayName}</strong>
                        <p>
                          {item.reasons[0]?.label || "Likely match"} · {formatCurrency(item.lifetimeSpend || 0)} ·{" "}
                          {item.lastPersonalContactAt
                            ? `Last contact ${relativeLabel(item.lastPersonalContactAt)}`
                            : "No recent contact"}
                        </p>
                        <small>
                          {item.channels.whatsapp
                            ? item.channels.whatsapp
                            : item.doNotContact || item.deceased
                              ? "Do not contact on file"
                              : "No WhatsApp or phone number recorded"}
                        </small>
                      </div>

                      <div className="whatsapp-recipient-actions">
                        <button
                          className="ghost-button small"
                          onClick={(event) => {
                            event.preventDefault()
                            onOpenClient(item.clientId)
                          }}
                          type="button"
                        >
                          Open client
                        </button>
                        <button
                          className="secondary-button small"
                          disabled={!item.channels.whatsapp}
                          onClick={async (event) => {
                            event.preventDefault()
                            await handleCopyRecipientMessage(item)
                          }}
                          type="button"
                        >
                          Copy message
                        </button>
                        {recipientWhatsAppUrl ? (
                          <a
                            className="primary-button small"
                            href={recipientWhatsAppUrl}
                            onClick={(event) => event.stopPropagation()}
                            rel="noreferrer"
                            target="_blank"
                          >
                            Open WhatsApp
                          </a>
                        ) : (
                          <button className="primary-button small" disabled type="button">
                            Open WhatsApp
                          </button>
                        )}
                      </div>
                    </label>
                  )
                })
              ) : (
                <EmptyState
                  title="No likely recipients yet"
                  description="Once the artist matcher has a shortlist, those clients will appear here ready for campaign prep."
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )

  if (embedded) {
    return (
      <div className="embedded-campaign-shell">
        {renderHeader()}
        {content}
      </div>
    )
  }

  return (
    <SectionCard
      title="WhatsApp campaign"
      subtitle="Prepare one clean artwork message, two image references, poll wording, and the shortlist of clients most worth sending it to."
    >
      {content}
    </SectionCard>
  )
}
