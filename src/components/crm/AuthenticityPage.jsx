import { startTransition, useEffect, useMemo, useState } from "react"
import {
  analyzeSignatureCandidate,
  buildReferenceLibrarySummary,
  describeSignatureTraitChips,
  extractSignatureTraitsFromImageData,
} from "../../domain/crm/authenticity.js"
import { formatDateTime } from "../../domain/crm/utils.js"
import { EmptyState, MetricTile, PageHeader, SectionCard, StatusPill } from "./Ui.jsx"

function getSortedArtistNames(state) {
  return [...(state.artistCatalog || [])]
    .map((artist) => artist.name)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right))
}

function getScoreTone(score) {
  if (score >= 85) return "positive"
  if (score >= 70) return "warning"
  return "danger"
}

function getConfidenceTone(score) {
  if (score >= 75) return "positive"
  if (score >= 50) return "warning"
  return "muted"
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ""))
    reader.onerror = () => reject(new Error("The file could not be read."))
    reader.readAsDataURL(file)
  })
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("The image could not be opened."))
    image.src = source
  })
}

function fitImage(width, height, maxWidth, maxHeight) {
  const ratio = Math.min(maxWidth / width, maxHeight / height, 1)

  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

async function buildSignatureAsset(file) {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("Please choose an image file for the signature.")
  }

  const source = await readFileAsDataUrl(file)
  const image = await loadImage(source)
  const fitted = fitImage(image.naturalWidth || image.width, image.naturalHeight || image.height, 420, 180)
  const canvas = document.createElement("canvas")
  canvas.width = fitted.width
  canvas.height = fitted.height

  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) {
    throw new Error("The browser could not prepare the signature image.")
  }

  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, fitted.width, fitted.height)
  context.drawImage(image, 0, 0, fitted.width, fitted.height)

  const imageData = context.getImageData(0, 0, fitted.width, fitted.height)
  const traits = extractSignatureTraitsFromImageData(imageData)

  if (!traits.aspectRatio || !traits.widthCoverage) {
    throw new Error("The signature could not be detected clearly. Try a cleaner crop or higher-contrast image.")
  }

  return {
    previewDataUrl: canvas.toDataURL("image/png"),
    traits,
    width: fitted.width,
    height: fitted.height,
  }
}

function ReferenceCard({ reference }) {
  return (
    <article className="signature-card">
      <div className="signature-card-preview">
        <img src={reference.previewDataUrl} alt={reference.label} />
      </div>

      <div className="signature-card-copy">
        <div className="signature-card-header">
          <strong>{reference.label}</strong>
          <small>{formatDateTime(reference.createdAt)}</small>
        </div>
        <p>{reference.provenance || "Verified example saved to the reference library."}</p>

        <div className="chip-row">
          {describeSignatureTraitChips(reference.traits).map((chip) => (
            <span className="contact-chip" key={`${reference.id}-${chip}`}>
              {chip}
            </span>
          ))}
        </div>
      </div>
    </article>
  )
}

function ReviewCard({ review }) {
  return (
    <article className="signature-review-card">
      <div className="signature-review-preview">
        <img src={review.candidatePreviewDataUrl} alt={review.label} />
      </div>

      <div className="signature-review-copy">
        <div className="signature-review-topline">
          <div>
            <strong>{review.label}</strong>
            <small>{review.artistName}</small>
          </div>

          <div className="chip-row">
            <StatusPill tone={getScoreTone(review.score)}>{review.score}% similarity</StatusPill>
            <StatusPill tone={getConfidenceTone(review.confidenceScore)}>
              {review.confidenceLabel}
            </StatusPill>
          </div>
        </div>

        <p>{review.findings[0] || "No findings saved."}</p>

        <div className="chip-row">
          {(review.topMatches || []).map((match) => (
            <span className="contact-chip" key={`${review.id}-${match.referenceId || match.label}`}>
              {match.label} · {match.score}%
            </span>
          ))}
        </div>

        <small>Saved {formatDateTime(review.createdAt)}</small>
      </div>
    </article>
  )
}

function AnalysisPanel({ result }) {
  if (!result) {
    return (
      <EmptyState
        title="No candidate check yet"
        description="Upload a signature image and run a check to see the closest verified matches."
      />
    )
  }

  return (
    <div className="stack-list">
      <div className="auth-analysis-hero">
        <div className="auth-analysis-preview">
          <img src={result.candidatePreviewDataUrl} alt={result.label} />
        </div>

        <div className="auth-analysis-copy">
          <div className="auth-analysis-heading">
            <div>
              <div className="eyebrow">Latest check</div>
              <h3>{result.label}</h3>
            </div>

            <div className="chip-row">
              <StatusPill tone={getScoreTone(result.score)}>{result.score}% similarity</StatusPill>
              <StatusPill tone={getConfidenceTone(result.confidenceScore)}>
                {result.confidenceLabel}
              </StatusPill>
            </div>
          </div>

          <p>
            Higher similarity means the uploaded signature sits closer to the verified visual pattern for this artist.
            It is a guide for review, not final proof.
          </p>

          <div className="stack-list compact">
            {result.findings.map((finding) => (
              <div className="muted-box" key={finding}>
                {finding}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="three-column-grid auth-match-grid">
        {(result.topMatches || []).map((match) => (
          <div className="muted-box" key={match.referenceId || match.label}>
            <strong>{match.label}</strong>
            <p>{match.score}% match to this verified example.</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AuthenticityPage({
  state,
  currentUser,
  onCreateAuthenticityReference,
  onCreateAuthenticityReview,
}) {
  const artistNames = useMemo(() => getSortedArtistNames(state), [state])
  const [selectedArtistName, setSelectedArtistName] = useState("")

  const [referenceLabel, setReferenceLabel] = useState("")
  const [referenceProvenance, setReferenceProvenance] = useState("")
  const [referenceFile, setReferenceFile] = useState(null)
  const [referenceBusy, setReferenceBusy] = useState(false)
  const [referenceError, setReferenceError] = useState("")
  const [referenceMessage, setReferenceMessage] = useState("")

  const [candidateLabel, setCandidateLabel] = useState("")
  const [candidateFile, setCandidateFile] = useState(null)
  const [candidateBusy, setCandidateBusy] = useState(false)
  const [candidateError, setCandidateError] = useState("")
  const [candidateMessage, setCandidateMessage] = useState("")
  const [latestResult, setLatestResult] = useState(null)

  const allReferences = state.authenticityReferences || []
  const allReviews = state.authenticityReviews || []

  useEffect(() => {
    if (selectedArtistName && artistNames.includes(selectedArtistName)) return
    setSelectedArtistName(artistNames[0] || "")
  }, [artistNames, selectedArtistName])

  useEffect(() => {
    setLatestResult((current) =>
      current?.artistName === selectedArtistName ? current : null
    )
  }, [selectedArtistName])

  const artistReferences = useMemo(
    () =>
      allReferences
        .filter((reference) => reference.artistName === selectedArtistName)
        .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)),
    [allReferences, selectedArtistName]
  )

  const artistReviews = useMemo(
    () =>
      allReviews
        .filter((review) => review.artistName === selectedArtistName)
        .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)),
    [allReviews, selectedArtistName]
  )

  const librarySummary = useMemo(
    () => buildReferenceLibrarySummary(artistReferences),
    [artistReferences]
  )

  const artistsWithLibraries = useMemo(
    () => new Set(allReferences.map((reference) => reference.artistName)).size,
    [allReferences]
  )

  async function handleAddReference(event) {
    event.preventDefault()
    if (!selectedArtistName) return

    setReferenceBusy(true)
    setReferenceError("")
    setReferenceMessage("")

    try {
      const asset = await buildSignatureAsset(referenceFile)
      await onCreateAuthenticityReference({
        artistName: selectedArtistName,
        label: referenceLabel.trim() || `${selectedArtistName} verified signature`,
        provenance: referenceProvenance.trim(),
        previewDataUrl: asset.previewDataUrl,
        traits: asset.traits,
        sourceFileName: referenceFile?.name || "",
        createdByUserId: currentUser.id,
      })

      setReferenceLabel("")
      setReferenceProvenance("")
      setReferenceFile(null)
      setReferenceMessage("Verified signature saved to the library.")
    } catch (error) {
      setReferenceError(error.message || "The verified signature could not be saved.")
    } finally {
      setReferenceBusy(false)
    }
  }

  async function handleRunCheck(event) {
    event.preventDefault()
    if (!selectedArtistName) return

    if (!artistReferences.length) {
      setCandidateError("Add at least one verified signature for this artist before running a check.")
      return
    }

    setCandidateBusy(true)
    setCandidateError("")
    setCandidateMessage("")

    try {
      const asset = await buildSignatureAsset(candidateFile)
      const analysis = analyzeSignatureCandidate(asset.traits, artistReferences)
      const nextResult = {
        artistName: selectedArtistName,
        label: candidateLabel.trim() || `${selectedArtistName} candidate`,
        candidatePreviewDataUrl: asset.previewDataUrl,
        candidateTraits: asset.traits,
        score: analysis.score,
        confidenceScore: analysis.confidenceScore,
        confidenceLabel: analysis.confidenceLabel,
        findings: analysis.findings,
        topMatches: analysis.matches.map((match) => ({
          referenceId: match.id,
          label: match.label,
          score: match.score,
        })),
      }

      await onCreateAuthenticityReview({
        ...nextResult,
        createdByUserId: currentUser.id,
      })

      startTransition(() => {
        setLatestResult(nextResult)
      })
      setCandidateMessage("Signature check saved to history.")
    } catch (error) {
      setCandidateError(error.message || "The signature check could not be completed.")
    } finally {
      setCandidateBusy(false)
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Authenticity"
        title="Signature checker"
        description="Build a verified signature library for each artist, then compare a candidate image against that visual reference set. This is a practical similarity guide, not a legal authenticity certificate."
      />

      <div className="metric-grid">
        <MetricTile
          label="Verified signatures"
          value={allReferences.length}
          hint="Examples currently saved to the internal library."
        />
        <MetricTile
          label="Artists covered"
          value={artistsWithLibraries}
          hint="How many artists already have a usable reference set."
        />
        <MetricTile
          label="Saved checks"
          value={allReviews.length}
          hint="Candidate reviews kept for later comparison."
        />
        <MetricTile
          label="Current library confidence"
          value={selectedArtistName ? `${librarySummary.score}%` : "—"}
          hint={selectedArtistName ? librarySummary.label : "Choose an artist first."}
        />
      </div>

      <SectionCard
        title="Library focus"
        subtitle="Choose the artist you want to review. The checker only compares a candidate against that artist’s verified signature set."
        action={
          <label className="auth-artist-select">
            <span>Artist</span>
            <select value={selectedArtistName} onChange={(event) => setSelectedArtistName(event.target.value)}>
              {artistNames.map((artistName) => (
                <option key={artistName} value={artistName}>
                  {artistName}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {!artistNames.length ? (
          <EmptyState
            title="No artists loaded yet"
            description="Add artists in the admin area first, then start building a verified signature library."
          />
        ) : (
          <div className="two-column-grid auth-layout-grid">
            <div className="stack-list">
              <div className="muted-box">
                <strong>{selectedArtistName || "No artist selected"}</strong>
                <p>
                  {artistReferences.length
                    ? `${artistReferences.length} verified signatures currently in the library.`
                    : "No verified signatures saved for this artist yet."}
                </p>
              </div>

              {artistReferences.length ? (
                <div className="stack-list">
                  {artistReferences.map((reference) => (
                    <ReferenceCard key={reference.id} reference={reference} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No verified signatures yet"
                  description="Upload clean known-genuine examples for this artist first."
                />
              )}
            </div>

            <form className="section-card auth-form-card" onSubmit={handleAddReference}>
              <div className="section-card-header">
                <div>
                  <h2>Add verified signature</h2>
                  <p>Use signed examples with strong provenance, past Arkley sales, or other trusted archive material.</p>
                </div>
              </div>

              <div className="stack-list">
                <label>
                  Reference label
                  <input
                    type="text"
                    value={referenceLabel}
                    onChange={(event) => setReferenceLabel(event.target.value)}
                    placeholder="Example: Verified print provenance 2024"
                  />
                </label>

                <label>
                  Provenance note
                  <textarea
                    rows="4"
                    value={referenceProvenance}
                    onChange={(event) => setReferenceProvenance(event.target.value)}
                    placeholder="Why this example is trusted."
                  />
                </label>

                <label>
                  Signature image
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(event) => setReferenceFile(event.target.files?.[0] || null)}
                  />
                </label>

                {referenceFile ? (
                  <div className="muted-box">
                    <strong>{referenceFile.name}</strong>
                    <p>The app will store a compact internal preview and the extracted signature traits.</p>
                  </div>
                ) : null}

                {referenceError ? <div className="top-banner danger">{referenceError}</div> : null}
                {referenceMessage ? <div className="top-banner neutral">{referenceMessage}</div> : null}

                <button className="primary-button" disabled={!referenceFile || referenceBusy} type="submit">
                  {referenceBusy ? "Saving signature..." : "Add verified signature"}
                </button>
              </div>
            </form>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Run a signature check" subtitle="Upload a candidate signature image and compare it against the current artist library.">
        <div className="two-column-grid auth-layout-grid">
          <form className="section-card auth-form-card" onSubmit={handleRunCheck}>
            <div className="section-card-header">
              <div>
                <h2>Candidate image</h2>
                <p>This creates a saved internal check with the percentage-style similarity result.</p>
              </div>
            </div>

            <div className="stack-list">
              <label>
                Candidate label
                <input
                  type="text"
                  value={candidateLabel}
                  onChange={(event) => setCandidateLabel(event.target.value)}
                  placeholder="Example: Seller WhatsApp photo"
                />
              </label>

              <label>
                Signature image
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => setCandidateFile(event.target.files?.[0] || null)}
                />
              </label>

              {candidateFile ? (
                <div className="muted-box">
                  <strong>{candidateFile.name}</strong>
                  <p>The app will standardise the image and compare its visual traits to the verified reference set.</p>
                </div>
              ) : null}

              {candidateError ? <div className="top-banner danger">{candidateError}</div> : null}
              {candidateMessage ? <div className="top-banner neutral">{candidateMessage}</div> : null}

              <button className="primary-button" disabled={!candidateFile || candidateBusy || !selectedArtistName} type="submit">
                {candidateBusy ? "Checking signature..." : "Run signature check"}
              </button>
            </div>
          </form>

          <AnalysisPanel result={latestResult || artistReviews[0] || null} />
        </div>
      </SectionCard>

      <SectionCard title="Saved review history" subtitle="Keep previous checks so Arkley can compare later findings or return to a candidate decision.">
        {artistReviews.length ? (
          <div className="stack-list">
            {artistReviews.map((review) => (
              <ReviewCard key={review.id} review={review} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No checks saved yet"
            description="Run a candidate check and it will appear here automatically."
          />
        )}
      </SectionCard>
    </div>
  )
}
