# Internal Art Market Decision App - Version 1 Product Specification

## Purpose

Build a private, cloud-hosted web application for a UK art gallery owner to evaluate buying opportunities, record market data, track inventory, and measure real trading performance over time.

Version 1 focuses on making better buying decisions using manually entered or imported data. Automation, live monitoring, and learning systems are deliberately deferred.

## Primary User

- Single invited internal user at launch
- Future-ready for additional invited users, permissions, and subscriptions
- Responsive for desktop, laptop, phone, and tablet

## Core Outcome

When evaluating a work, the app should answer:

- What is it?
- What is the seller asking?
- What should I pay at most?
- What retail price is realistic?
- What profit could I make after costs and VAT?
- How likely is resale within 3, 6, and 12 months?
- What should I do next?

## Version 1 Scope

### Required

- Secure private login
- Artist records
- Artwork master records
- Manual auction-result entry
- CSV import of auction results
- Manual gallery-asking-price entry
- CSV import of gallery-asking-price comparables
- Quick-entry buying opportunities
- Matching opportunities to artwork masters
- Manual inclusion and exclusion of comparables
- Landed-cost and VAT calculations
- Suggested maximum purchase price
- Suggested retail price
- Opportunity score and confidence score
- Recommendation labels:
  - Buy Now
  - Negotiate below GBP X
  - Fair Value
  - Pass
  - Needs More Research
- Timestamped recommendation snapshots
- Offer and negotiation tracking
- Purchase, inventory, and sale tracking
- Profit, margin, ROI, and holding-period calculations
- Photos and document uploads
- Dashboard for opportunities, inventory, and attention items

### Explicitly Deferred

- Automatic auction-house importers
- MutualArt integration
- PDF parsing and OCR extraction
- Dealer listing monitoring
- Live marketplace monitoring
- Prediction learning from outcomes
- Advanced dashboards
- Alerts and notifications
- Public sign-up
- Mobile app
- AI-generated market commentary

## Domain Model

### Hierarchy

1. Artist
2. Artwork master
3. Market records
4. Specific physical works

### Artist

Represents the overall market for an artist and the gallery owner's current exposure to that artist.

### Artwork Master

Represents a general artwork type, edition, or variant, especially for editioned works.

Typical fields:

- Artist
- Title
- Year
- Medium
- Edition size
- Edition type
- Dimensions
- Signed or unsigned
- Colourway or variant
- Publisher or printer
- Notes
- Reference images

### Market Records

Market comparables are first-class records and include:

- Auction results
- Gallery asking-price comparables

These are linked to an artist and, where known, to an artwork master.

### Specific Physical Works

Tracks one actual physical piece over time.

- Can exist before ownership
- Can be linked from an opportunity
- Can accumulate multiple events across years
- Must not be auto-merged without strong evidence or manual confirmation

## Editioned Works Priority

Version 1 prioritises editioned works:

- Editioned prints
- Editioned sculptures
- Limited editions
- AP
- PP
- HC

Unique works are supported, but with lower confidence and simpler valuation logic.

## Workflow

### Vertical Slice Workflow

1. Create artist
2. Create artwork master
3. Add auction comparables
4. Create buying opportunity
5. Match to artwork master
6. Calculate landed cost
7. Select comparables
8. Generate recommendation
9. Record offer or decision

### Quick Opportunity Entry

Minimum draft fields:

- Artist
- Title or description
- Asking price
- Source
- Notes
- Photos or screenshots

Optional quick-entry fields:

- Currency
- Auction house
- Lot number
- Date and time

Drafts may remain unmatched initially and should be clearly flagged for review.

## Status Model

### Buying Opportunity Status

- Draft
- Evaluating
- Watching
- Offer Active
- Bought
- Passed
- Closed

### Physical Work Status

- Not Owned
- Purchase Agreed
- In Transit
- In Inventory
- Listed
- Reserved
- Sold
- Returned to Market

### Flags

Separate from status:

- Needs review
- Needs more research
- Unmatched artwork master
- Authentication pending
- Provenance incomplete
- Condition report required
- Payment outstanding
- Collection or delivery outstanding
- Documents missing
- Price review due
- Held longer than expected
- High priority
- Possible duplicate
- Unsynced draft

### Timeline Events

All important actions are stored as timestamped events rather than overloaded into status fields.

Key examples:

- Opportunity created
- Artwork master matched
- Recommendation generated
- Recommendation updated
- Offer made
- Offer accepted
- Purchase agreed
- Invoice received
- Payment made
- Received
- Listed for sale
- Asking price changed
- Reserved
- Sale completed
- Returned
- Reacquired

## Recommendations

### Recommendation Labels

- Buy Now
- Negotiate below GBP X
- Fair Value
- Pass
- Needs More Research

Each recommendation must include:

- Maximum recommended purchase price
- Estimated retail value
- Expected gross margin
- Confidence score
- Plain-English explanation

### Version 1 Recommendation Defaults

These defaults resolve open modelling gaps for Version 1 and remain documented so they can be refined later.

- Recommendation output is conservative
- Non-research recommendations require:
  - artwork master match confirmed or manually approved
  - key artwork attributes confirmed
  - at least two strong auction comparables, or one exact plus one strong comparable
  - known asking or purchase price
- Confidence threshold for a non-research recommendation defaults to 60 out of 100
- Opportunity score is a separate 0-100 score blending profit potential, price advantage, market trend, liquidity, and data quality
- Suggested maximum purchase price is back-solved from the minimum acceptable margin target after landed costs and VAT
- Default margin targets:
  - Exceptional: 40%
  - Strong Buy: 30%
  - Acceptable: 20%

### Recommendation Interpretation Defaults

- Buy Now:
  - confidence threshold met
  - current price at or below suggested maximum buy price
  - expected gross margin at or above strong-buy threshold
- Negotiate below GBP X:
  - work is worth pursuing
  - current price is above the suggested maximum buy price
  - opportunity becomes acceptable at or below the suggested price
- Fair Value:
  - current price is broadly aligned with value
  - not enough price edge for a strong buy
  - may still be strategically worthwhile
- Pass:
  - current price materially exceeds justified value or expected return
  - no strong compensating market evidence
- Needs More Research:
  - insufficient data confidence or missing key fields

### Needs More Research Output

This is an action plan, not a dead end.

Each missing item should state:

- why it matters
- whether it is essential or optional
- estimated confidence gain

Typical checklist areas:

- more auction comparables
- more recent auction results
- gallery asking-price comparables
- condition report
- edition details
- signature status
- provenance
- authentication
- VAT implications
- shipping or collection costs

## Comparable Selection

The app should auto-suggest comparables, then allow manual dealer-level control.

### Comparable Groups

1. Exact matches
2. Very strong comparables
3. Reasonable comparables
4. Weak comparables
5. Excluded comparables

### Highest-Priority Similarity Factors

- Same artist
- Same title or image
- Same edition or edition type
- Same medium
- Same size or near-identical dimensions
- Same signature status
- Same condition
- Similar date or period
- Same colourway where relevant
- Same market or region, weighted to UK first

### Lower-Priority Factors

- Similar subject matter
- Similar style
- Similar scale
- Similar edition size
- Similar price bracket
- Similar auction-house level
- Similar sale date

Each used comparable should show:

- source
- date
- original price
- GBP value
- status
- similarity score
- comparable strength
- influence weight
- rationale

## Market Data

### Auction Results

Stored as standardised market records with original source data preserved.

Minimum required fields:

- auction house
- sale date
- artist
- artwork title or description
- sale status
- currency
- at least one price field

### Gallery Asking-Price Comparables

Also first-class market records.

Track:

- gallery or dealer details
- pricing and price history
- market region
- date first seen and last checked
- listing status
- days on market
- supply-related signals

Retail estimate order of preference:

1. Manually entered gallery comparables
2. CSV-imported gallery comparables
3. Gallery owner's own previous sales history
4. Auction data uplifted to retail

If only auction data exists, the app must state this clearly and lower confidence accordingly.

## Currency

- All calculations are performed in GBP
- Original amount and original currency are always stored
- Historical exchange rate should be tied to sale or listing date
- Default market weighting prioritises UK over overseas

## VAT and Profit Logic

Supported VAT treatments per deal:

1. Not VAT Registered
2. VAT Margin Scheme
3. Standard VAT

### Business-Level Default

- Business VAT status is configurable with effective dates
- Each purchase and sale can override with its own treatment

### Retail Price Default

- Retail asking prices are VAT-inclusive by default

### Margin Scheme Rule

Version 1 must separately calculate:

- VAT scheme margin
- VAT due on margin
- real commercial profit after all costs and VAT

Shipping, insurance, framing, restoration, and overheads must not be folded into the qualifying margin-scheme purchase price just to reduce VAT.

### Standard VAT Rule

- Selling price treated as VAT-inclusive by default
- output VAT calculated from inclusive price
- recoverable input VAT tracked separately
- profit based on net amounts after recoverable VAT

## Security and Hosting

### Stack Choice

Version 1 uses managed services rather than custom auth or storage:

- Front end: React 19 + Vite SPA
- Managed auth, database, and file storage: Supabase
- Hosting preference: front end deployable to a managed static host, with business data stored in Supabase

### Regional Default

- Prefer UK region for primary Supabase project
- EU region is acceptable fallback
- Sensitive data should remain in approved region
- Static asset hosting may be globally cached as long as business data stays in the approved data region

### Security Requirements

- invited users only
- no public sign-up
- email and password login
- password reset by email
- MFA support
- secure session handling
- database not publicly accessible
- encrypted data at rest and in transit
- audit logging for sensitive actions
- secrets never committed to source

## Files and Documents

Each opportunity and physical work should support uploads for:

- artwork photos
- auction catalogue PDFs
- condition reports
- invoices
- receipts
- provenance documents
- authentication documents
- shipping records
- insurance documents
- supporting notes

Files should appear:

1. In a general document section
2. In the relevant timeline event

Version 1 stores and organises files only. OCR and extraction are future work.

## Dashboard

Priority order:

1. Buying opportunities
2. Works owned
3. Saved watches
4. Active offers
5. Recent market activity
6. Key numbers
7. Quick actions

The feel should be closer to a private trading terminal than a stock-control back office.

## Artist Page

Priority order:

1. Market summary
2. My position
3. Items requiring attention
4. Artwork masters
5. Recent market activity
6. Auction results
7. Gallery asking-price comparables

## Buying Opportunity Page

Priority order:

1. Opportunity header
2. Current recommendation
3. Price and profit summary
4. Decision actions
5. Landed cost and VAT breakdown
6. Comparable selection
7. Market context
8. Artwork and opportunity details
9. Notes, photos, and documents
10. Recommendation history
11. Full opportunity timeline

## Data Quality and Duplicate Handling

- Suggest duplicates and likely matches
- Never silently delete or overwrite data
- Exact duplicates may be consolidated only when match evidence is very strong
- Artwork master merges always require manual confirmation
- Possible physical-work matches require manual confirmation
- All merge and match actions are reversible and auditable

## Offline and Poor-Signal Support

Version 1 supports limited draft capture only:

- local autosave for quick opportunity drafts
- clear unsynced state
- automatic sync when connectivity returns
- manual retry
- duplicate-upload protection

Full offline database access is out of scope.

## Version 1 Assumptions Chosen to Unblock Delivery

- Demo mode is available locally until managed-service credentials and project setup are supplied
- Production auth, storage, and persistence target Supabase
- Recommendation and comparable-scoring logic is intentionally explainable and conservative rather than statistically complex
- Sample data for Banksy, Invader, and Stik is illustrative demo data, not a live market feed
- Dashboard, artist, opportunity, and inventory views are built as a responsive SPA rather than separate server-rendered routes
