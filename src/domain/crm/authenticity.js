const TRAIT_CONFIG = {
  aspectRatio: {
    weight: 18,
    tolerance: 1.6,
    describeLow: "more vertically compact than the reference set",
    describeHigh: "wider and more stretched than the reference set",
  },
  inkDensity: {
    weight: 14,
    tolerance: 0.08,
    describeLow: "lighter in ink coverage than usual",
    describeHigh: "heavier in ink coverage than usual",
  },
  widthCoverage: {
    weight: 12,
    tolerance: 0.12,
    describeLow: "narrower across the signature box",
    describeHigh: "broader across the signature box",
  },
  heightCoverage: {
    weight: 10,
    tolerance: 0.1,
    describeLow: "shorter in vertical spread",
    describeHigh: "taller in vertical spread",
  },
  centerY: {
    weight: 8,
    tolerance: 0.08,
    describeLow: "sits higher than the usual baseline",
    describeHigh: "drops lower than the usual baseline",
  },
  slant: {
    weight: 14,
    tolerance: 0.16,
    describeLow: "leans more left than the verified set",
    describeHigh: "leans more right than the verified set",
  },
  strokeBreaks: {
    weight: 12,
    tolerance: 0.08,
    describeLow: "looks smoother and less broken up",
    describeHigh: "shows more breaks and jagged changes",
  },
  strokeComplexity: {
    weight: 12,
    tolerance: 0.12,
    describeLow: "looks simpler than the typical signature flow",
    describeHigh: "looks more complex than the typical signature flow",
  },
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function average(values) {
  if (!values.length) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function getTraitKeys() {
  return Object.keys(TRAIT_CONFIG)
}

function getTraitMean(references, traitKey) {
  return average(
    references
      .map((reference) => Number(reference?.traits?.[traitKey]))
      .filter((value) => Number.isFinite(value))
  )
}

export function scoreSignatureSimilarity(candidateTraits, referenceTraits) {
  if (!candidateTraits || !referenceTraits) return 0

  const weightedSimilarity = getTraitKeys().reduce((total, traitKey) => {
    const config = TRAIT_CONFIG[traitKey]
    const candidateValue = Number(candidateTraits[traitKey])
    const referenceValue = Number(referenceTraits[traitKey])

    if (!Number.isFinite(candidateValue) || !Number.isFinite(referenceValue)) {
      return total
    }

    const difference = Math.abs(candidateValue - referenceValue)
    const similarity = 1 - clamp(difference / config.tolerance, 0, 1)
    return total + similarity * config.weight
  }, 0)

  const totalWeight = getTraitKeys().reduce((sum, traitKey) => sum + TRAIT_CONFIG[traitKey].weight, 0)
  return Math.round((weightedSimilarity / totalWeight) * 100)
}

function buildConfidenceFromLibrary(references) {
  const count = references.length
  if (!count) {
    return { score: 0, label: "No library" }
  }

  const countScore = clamp(count / 8, 0, 1)
  const spreadScores = getTraitKeys().map((traitKey) => {
    const mean = getTraitMean(references, traitKey)
    const tolerance = TRAIT_CONFIG[traitKey].tolerance
    const spread = average(
      references.map((reference) => Math.abs(Number(reference.traits?.[traitKey] || 0) - mean))
    )
    return 1 - clamp(spread / tolerance, 0, 1)
  })
  const consistencyScore = average(spreadScores)
  const score = Math.round((countScore * 0.65 + consistencyScore * 0.35) * 100)

  if (score >= 75) return { score, label: "High confidence" }
  if (score >= 50) return { score, label: "Medium confidence" }
  return { score, label: "Low confidence" }
}

export function buildReferenceLibrarySummary(references) {
  return buildConfidenceFromLibrary(references)
}

export function describeSignatureTraitChips(traits) {
  if (!traits) return []

  const chips = []

  chips.push(traits.aspectRatio >= 3.1 ? "wide sweep" : "compact width")
  chips.push(traits.inkDensity >= 0.1 ? "heavy ink" : "light ink")
  chips.push(Math.abs(traits.slant) <= 0.05 ? "level slant" : traits.slant > 0 ? "right slant" : "left slant")
  chips.push(traits.strokeComplexity >= 0.34 ? "complex flow" : "clean flow")

  return chips
}

export function analyzeSignatureCandidate(candidateTraits, references) {
  if (!candidateTraits || !references.length) {
    return {
      score: 0,
      confidenceScore: 0,
      confidenceLabel: "No library",
      findings: [],
      matches: [],
    }
  }

  const matches = references
    .map((reference) => ({
      ...reference,
      score: scoreSignatureSimilarity(candidateTraits, reference.traits),
    }))
    .sort((left, right) => right.score - left.score)

  const topMatches = matches.slice(0, 3)
  const topScore = topMatches.length
    ? Math.round(average(topMatches.map((match) => match.score)) * 0.7 + topMatches[0].score * 0.3)
    : 0

  const libraryConfidence = buildConfidenceFromLibrary(references)
  const referenceMean = Object.fromEntries(
    getTraitKeys().map((traitKey) => [traitKey, getTraitMean(references, traitKey)])
  )

  const findings = getTraitKeys()
    .map((traitKey) => {
      const config = TRAIT_CONFIG[traitKey]
      const candidateValue = Number(candidateTraits[traitKey])
      const meanValue = Number(referenceMean[traitKey])
      const difference = candidateValue - meanValue
      const threshold = config.tolerance * 0.45

      if (Math.abs(difference) < threshold) return null

      return {
        traitKey,
        magnitude: Math.abs(difference),
        message: difference < 0 ? config.describeLow : config.describeHigh,
      }
    })
    .filter(Boolean)
    .sort((left, right) => right.magnitude - left.magnitude)
    .slice(0, 3)
    .map((item) => item.message)

  if (!findings.length) {
    findings.push("Overall proportions sit close to the verified signature set.")
  }

  return {
    score: topScore,
    confidenceScore: libraryConfidence.score,
    confidenceLabel: libraryConfidence.label,
    findings,
    matches: topMatches,
  }
}

function toRounded(value, precision = 4) {
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

function getPixelLuminance(data, offset) {
  const red = data[offset]
  const green = data[offset + 1]
  const blue = data[offset + 2]
  const alpha = data[offset + 3] / 255
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue

  return luminance * alpha + 255 * (1 - alpha)
}

function buildInkMask({ data, width, height }) {
  const pixelCount = width * height
  const luminances = new Float32Array(pixelCount)

  let min = 255
  let sum = 0

  for (let offset = 0, index = 0; index < pixelCount; index += 1, offset += 4) {
    const luminance = getPixelLuminance(data, offset)
    luminances[index] = luminance
    min = Math.min(min, luminance)
    sum += luminance
  }

  const mean = sum / pixelCount
  let threshold = clamp(min + (mean - min) * 0.42, 38, 232)
  let mask = new Uint8Array(pixelCount)
  let darkCount = 0

  for (let index = 0; index < pixelCount; index += 1) {
    if (luminances[index] <= threshold) {
      mask[index] = 1
      darkCount += 1
    }
  }

  const density = darkCount / pixelCount
  if (density < 0.0015 || density > 0.38) {
    threshold = clamp(min + (mean - min) * 0.55, 36, 240)
    mask = new Uint8Array(pixelCount)
    darkCount = 0

    for (let index = 0; index < pixelCount; index += 1) {
      if (luminances[index] <= threshold) {
        mask[index] = 1
        darkCount += 1
      }
    }
  }

  return { mask, darkCount }
}

function getMaskBounds(mask, width, height) {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }

  if (maxX < 0 || maxY < 0) return null

  return {
    minX,
    minY,
    maxX,
    maxY,
    boxWidth: maxX - minX + 1,
    boxHeight: maxY - minY + 1,
  }
}

function countRowSegments(mask, width, rowIndex, minX, maxX) {
  let segments = 0
  let inSegment = false

  for (let x = minX; x <= maxX; x += 1) {
    const filled = mask[rowIndex * width + x] === 1
    if (filled && !inSegment) {
      segments += 1
      inSegment = true
    } else if (!filled && inSegment) {
      inSegment = false
    }
  }

  return segments
}

function getStrokeSlant(mask, width, bounds) {
  const points = []

  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    let rowMin = null
    let rowMax = null

    for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
      if (!mask[y * width + x]) continue
      if (rowMin === null) rowMin = x
      rowMax = x
    }

    if (rowMin === null || rowMax === null) continue
    points.push({
      x: (rowMin + rowMax) / 2,
      y,
    })
  }

  if (points.length < 2) return 0

  const meanX = average(points.map((point) => point.x))
  const meanY = average(points.map((point) => point.y))

  let numerator = 0
  let denominator = 0

  for (const point of points) {
    numerator += (point.y - meanY) * (point.x - meanX)
    denominator += (point.y - meanY) ** 2
  }

  if (!denominator) return 0

  const slope = numerator / denominator
  return clamp((slope / Math.max(bounds.boxWidth, 1)) * 18, -1, 1)
}

function getStrokeComplexity(mask, width, bounds, darkCount) {
  let transitions = 0

  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    for (let x = bounds.minX; x < bounds.maxX; x += 1) {
      if (mask[y * width + x] !== mask[y * width + x + 1]) {
        transitions += 1
      }
    }
  }

  for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
    for (let y = bounds.minY; y < bounds.maxY; y += 1) {
      if (mask[y * width + x] !== mask[(y + 1) * width + x]) {
        transitions += 1
      }
    }
  }

  return clamp(transitions / Math.max(darkCount * 6.5, 1), 0, 1)
}

export function extractSignatureTraitsFromImageData(imageData) {
  const width = Number(imageData?.width || 0)
  const height = Number(imageData?.height || 0)
  const data = imageData?.data

  if (!width || !height || !data?.length) {
    return {
      aspectRatio: 0,
      inkDensity: 0,
      widthCoverage: 0,
      heightCoverage: 0,
      centerY: 0,
      slant: 0,
      strokeBreaks: 0,
      strokeComplexity: 0,
    }
  }

  const { mask, darkCount } = buildInkMask({ data, width, height })
  const bounds = getMaskBounds(mask, width, height)

  if (!bounds || darkCount < 12) {
    return {
      aspectRatio: 0,
      inkDensity: 0,
      widthCoverage: 0,
      heightCoverage: 0,
      centerY: 0,
      slant: 0,
      strokeBreaks: 0,
      strokeComplexity: 0,
    }
  }

  let occupiedRows = 0
  let rowSegments = 0

  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    const segments = countRowSegments(mask, width, y, bounds.minX, bounds.maxX)
    if (!segments) continue
    occupiedRows += 1
    rowSegments += segments
  }

  const boxArea = bounds.boxWidth * bounds.boxHeight
  const averageSegments = occupiedRows ? rowSegments / occupiedRows : 1

  return {
    aspectRatio: toRounded(bounds.boxWidth / Math.max(bounds.boxHeight, 1)),
    inkDensity: toRounded(darkCount / Math.max(boxArea, 1)),
    widthCoverage: toRounded(bounds.boxWidth / width),
    heightCoverage: toRounded(bounds.boxHeight / height),
    centerY: toRounded((bounds.minY + bounds.maxY) / 2 / height),
    slant: toRounded(getStrokeSlant(mask, width, bounds)),
    strokeBreaks: toRounded(clamp((averageSegments - 1) / 4, 0, 1)),
    strokeComplexity: toRounded(getStrokeComplexity(mask, width, bounds, darkCount)),
  }
}
