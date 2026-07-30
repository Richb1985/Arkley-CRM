import test from "node:test"
import assert from "node:assert/strict"
import {
  analyzeSignatureCandidate,
  buildReferenceLibrarySummary,
  extractSignatureTraitsFromImageData,
} from "../domain/crm/authenticity.js"

function createSyntheticSignatureImage() {
  const width = 120
  const height = 48
  const data = new Uint8ClampedArray(width * height * 4)

  for (let index = 0; index < data.length; index += 4) {
    data[index] = 255
    data[index + 1] = 255
    data[index + 2] = 255
    data[index + 3] = 255
  }

  for (let x = 16; x < 98; x += 1) {
    const y = 14 + Math.round(Math.sin(x / 10) * 4) + Math.floor(x / 42)
    const offset = (y * width + x) * 4
    data[offset] = 0
    data[offset + 1] = 0
    data[offset + 2] = 0
    data[offset + 3] = 255

    const lowerOffset = ((y + 1) * width + x) * 4
    data[lowerOffset] = 0
    data[lowerOffset + 1] = 0
    data[lowerOffset + 2] = 0
    data[lowerOffset + 3] = 255
  }

  return { data, width, height }
}

test("extractSignatureTraitsFromImageData finds usable proportions from a synthetic signature image", () => {
  const traits = extractSignatureTraitsFromImageData(createSyntheticSignatureImage())

  assert.ok(traits.aspectRatio > 3)
  assert.ok(traits.widthCoverage > 0.6)
  assert.ok(traits.heightCoverage > 0.08)
  assert.ok(traits.inkDensity > 0)
})

test("analyzeSignatureCandidate scores a close signature higher than a distant one", () => {
  const references = [
    {
      id: "ref-1",
      label: "Verified 1",
      traits: {
        aspectRatio: 4.1,
        inkDensity: 0.074,
        widthCoverage: 0.78,
        heightCoverage: 0.34,
        centerY: 0.56,
        slant: 0.05,
        strokeBreaks: 0.2,
        strokeComplexity: 0.17,
      },
    },
    {
      id: "ref-2",
      label: "Verified 2",
      traits: {
        aspectRatio: 4,
        inkDensity: 0.071,
        widthCoverage: 0.77,
        heightCoverage: 0.33,
        centerY: 0.55,
        slant: 0.03,
        strokeBreaks: 0.22,
        strokeComplexity: 0.18,
      },
    },
  ]

  const close = analyzeSignatureCandidate(
    {
      aspectRatio: 4.08,
      inkDensity: 0.073,
      widthCoverage: 0.78,
      heightCoverage: 0.34,
      centerY: 0.56,
      slant: 0.04,
      strokeBreaks: 0.21,
      strokeComplexity: 0.17,
    },
    references
  )

  const far = analyzeSignatureCandidate(
    {
      aspectRatio: 2.2,
      inkDensity: 0.19,
      widthCoverage: 0.42,
      heightCoverage: 0.61,
      centerY: 0.37,
      slant: -0.62,
      strokeBreaks: 0.74,
      strokeComplexity: 0.83,
    },
    references
  )

  assert.ok(close.score > far.score)
  assert.ok(close.matches[0].score >= 85)
  assert.ok(far.score <= 30)
})

test("buildReferenceLibrarySummary increases once a reference library exists", () => {
  const summary = buildReferenceLibrarySummary([
    {
      traits: {
        aspectRatio: 4.1,
        inkDensity: 0.074,
        widthCoverage: 0.78,
        heightCoverage: 0.34,
        centerY: 0.56,
        slant: 0.05,
        strokeBreaks: 0.2,
        strokeComplexity: 0.17,
      },
    },
    {
      traits: {
        aspectRatio: 4.04,
        inkDensity: 0.072,
        widthCoverage: 0.77,
        heightCoverage: 0.33,
        centerY: 0.55,
        slant: 0.04,
        strokeBreaks: 0.22,
        strokeComplexity: 0.18,
      },
    },
  ])

  assert.ok(summary.score > 0)
  assert.match(summary.label, /confidence/i)
})
