# Version 1 Implementation Plan

## Delivery Strategy

Build a working vertical slice first, then expand around it without rewriting the data model.

## Stack

- React 19
- Vite
- Native browser APIs for CSV parsing, local persistence, and uploads in demo mode
- Supabase integration layer for production auth, Postgres, and storage

## Phase 1: Foundations

- Consolidated product specification
- Implementation plan
- Database schema and SQL draft
- Domain constants and default configuration
- Seed/demo dataset
- Local persistence and demo-session support
- Supabase integration scaffolding

## Phase 2: First Working Vertical Slice

- Artist creation
- Artwork-master creation
- Manual auction-result entry
- Buying-opportunity quick entry
- Artwork-master matching
- Comparable scoring and grouping
- Landed-cost calculator
- VAT engine
- Recommendation generation
- Offer and pass decision recording
- Timestamped recommendation snapshots

## Phase 3: Market Data Workflows

- Auction-results list and filters
- Auction CSV import
- Gallery-comparables manual entry
- Gallery-comparables CSV import
- Duplicate suggestions and review queue

## Phase 4: Ownership and Trading Workflows

- Physical-work records
- Inventory page
- Purchase, transit, and sale tracking
- Listing-price tracking
- ROI, holding period, and realised/unrealised profit

## Phase 5: Documents and Operational Dashboards

- Attachment uploads in demo mode
- Timeline-linked files
- Dashboard
- Artist page
- Attention flags and review queues

## Phase 6: Quality and Handover

- Automated tests for:
  - landed-cost calculations
  - VAT treatments
  - recommendation thresholds
  - duplicate detection
- Local build verification
- Delivery status report
- Setup and deployment notes

## Out-of-Scope but Protected by Design

- Auction-house importers
- PDF ingestion
- OCR and AI extraction
- Dealer monitoring
- Live alerts
- Learning models
- Commercial multi-user billing

## Key Technical Principles

- Keep financial logic in pure testable modules
- Separate domain logic from UI
- Preserve immutable recommendation history
- Preserve audit trail for merges and status changes
- Prefer explicit review over risky automation
