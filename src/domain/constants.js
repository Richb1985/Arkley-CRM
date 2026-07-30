export const APP_STORAGE_KEY = "gallery-decision-app-v1"
export const DEMO_SESSION_KEY = "gallery-decision-demo-session"
export const APP_VERSION = "1.0.0"

export const PAGE_OPTIONS = [
  "dashboard",
  "artists",
  "market",
  "opportunities",
  "inventory",
  "settings",
]

export const OPPORTUNITY_STATUSES = [
  "Draft",
  "Evaluating",
  "Watching",
  "Offer Active",
  "Bought",
  "Passed",
  "Closed",
]

export const PHYSICAL_WORK_STATUSES = [
  "Not Owned",
  "Purchase Agreed",
  "In Transit",
  "In Inventory",
  "Listed",
  "Reserved",
  "Sold",
  "Returned to Market",
]

export const RECOMMENDATION_LABELS = [
  "Buy Now",
  "Negotiate",
  "Fair Value",
  "Pass",
  "Needs More Research",
]

export const MARKET_REGIONS = ["UK", "Europe", "North America", "Asia", "Global"]

export const VAT_TREATMENTS = [
  "not_vat_registered",
  "margin_scheme",
  "standard_vat",
]

export const FLAG_OPTIONS = [
  "Needs review",
  "Needs more research",
  "Unmatched artwork master",
  "Authentication pending",
  "Provenance incomplete",
  "Condition report required",
  "Payment outstanding",
  "Collection or delivery outstanding",
  "Documents missing",
  "Price review due",
  "Held longer than expected",
  "High priority",
  "Possible duplicate",
  "Unsynced draft",
]

export const COMPARABLE_GROUPS = [
  "Exact matches",
  "Very strong comparables",
  "Reasonable comparables",
  "Weak comparables",
  "Excluded comparables",
]

export const DEFAULT_CONFIG = {
  baseCurrency: "GBP",
  preferredMarkets: ["UK"],
  marketRegionFilter: "UK",
  exchangeRates: {
    GBP: 1,
    USD: 0.78,
    EUR: 0.86,
    HKD: 0.1,
  },
  marginTargets: {
    exceptional: 40,
    strongBuy: 30,
    acceptable: 20,
  },
  auctionHousePremiums: {
    "Christie's": [
      { upTo: 300000, rate: 26 },
      { upTo: 3000000, rate: 21 },
      { upTo: Infinity, rate: 15 },
    ],
    "Sotheby's": [
      { upTo: 800000, rate: 27 },
      { upTo: 4000000, rate: 21 },
      { upTo: Infinity, rate: 15 },
    ],
    Phillips: [
      { upTo: 1000000, rate: 27 },
      { upTo: 6000000, rate: 21 },
      { upTo: Infinity, rate: 14.5 },
    ],
    Bonhams: [
      { upTo: 200000, rate: 27 },
      { upTo: 1000000, rate: 21 },
      { upTo: Infinity, rate: 14 },
    ],
    Roseberys: [{ upTo: Infinity, rate: 30 }],
    Dreweatts: [{ upTo: Infinity, rate: 30 }],
    "Forum Auctions": [{ upTo: Infinity, rate: 30 }],
    Sworders: [{ upTo: Infinity, rate: 30 }],
    Default: [{ upTo: Infinity, rate: 25 }],
  },
  vatRules: {
    standardRate: 20,
  },
  costDefaults: {
    shipping: 150,
    collection: 80,
    insurance: 40,
    framing: 0,
    restoration: 0,
    paymentFees: 0,
    otherCosts: 0,
    sellingCosts: 0,
  },
  weighting: {
    uk: 1.25,
    overseas: 1,
  },
  ui: {
    defaultOpportunityStatus: "Draft",
    defaultPhysicalWorkStatus: "Not Owned",
  },
  auth: {
    mode: "demo",
  },
}

export const DEMO_LOGIN = {
  email: "owner@example.com",
  password: "demo-gallery",
}

export const STORAGE_BUCKET = "art-app-files"
