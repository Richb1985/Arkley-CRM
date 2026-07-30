# Delivery Status

## Completed

- Consolidated Version 1 product specification
- Implementation plan
- Database schema overview
- Supabase SQL schema draft
- Rebuilt the front end from the CRM prototype into a dedicated art-market SPA
- Secure login shell with:
  - demo mode fallback for local use
  - managed Supabase auth path
  - password reset path
  - MFA challenge flow
  - TOTP enrollment UI for managed mode
- Artist records and artist market summary page
- Artwork master creation and linking
- Manual auction-result entry
- CSV import for auction results
- Manual gallery-comparable entry
- CSV import for gallery comparables
- Quick-entry buying opportunities with local draft autosave
- Artwork-master suggestion and manual matching
- Comparable scoring, grouping, inclusion, and exclusion controls
- Landed-cost calculator
- VAT engine for:
  - not VAT registered
  - margin scheme
  - standard VAT
- Suggested maximum buy price calculation
- Suggested retail and trade estimates
- Opportunity score and confidence score
- Recommendation outputs:
  - Buy Now
  - Negotiate below GBP X
  - Fair Value
  - Pass
  - Needs More Research
- Immutable recommendation snapshots
- Offer and negotiation tracking
- Opportunity-to-physical-work buy flow
- Inventory and owned-work page
- File upload support:
  - local IndexedDB-backed demo storage
  - Supabase storage upload path for managed mode
- Duplicate review queue and duplicate-protection logic
- Seed data for Banksy, Invader, and Stik workflows
- Automated tests for:
  - landed-cost calculations
  - VAT treatments
  - recommendation thresholds
  - duplicate detection
- Local verification:
  - `node --test src/tests/*.test.js`
  - `vite build --configLoader runner --outDir src/.build-test`

## In Progress

- Production infrastructure hookup once live credentials are supplied

## Outstanding

- Supabase project credentials and final hosting target
- Production auth and MFA enablement
- Production storage bucket creation
- Deployment and DNS steps
- RLS and storage policy application against the live project
- Invite-only user creation and user-disable workflow in the live environment
- Real production storage/backups verification
- Optional future work intentionally deferred:
  - automatic auction-house importers
  - PDF parsing
  - dealer monitoring
  - prediction learning
  - advanced dashboards

## Assumptions

- Local demo mode is acceptable until credentials are supplied
- Sample records are illustrative only
- Static front-end hosting may use a global CDN provided business data remains in the approved data region
- Recommendation logic is conservative and explainable rather than statistically aggressive
- The Version 1 UI is a responsive SPA rather than a multi-route server-rendered application
