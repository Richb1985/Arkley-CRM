# Database Schema Overview

## Architectural Pattern

Supabase Postgres is the intended production data store. Version 1 also supports a local demo persistence layer using the same conceptual entities.

## Core Tables

### users

- application users provisioned through managed auth
- invited access only
- stores profile and enablement state

### business_settings

- base currency
- VAT defaults
- margin targets
- preferred regions
- UK vs overseas weighting

### artists

- core artist identity
- market-summary cache fields may be derived and denormalised later

### artwork_masters

- belongs to artist
- represents a general artwork type, edition, or variant

### market_records

Single table for first-class market comparables.

Subtypes:

- auction_result
- gallery_listing

Common responsibilities:

- preserve original source data
- preserve cleaned analysis fields
- link to artist
- link to artwork master when known
- optionally link to possible physical work

### market_record_price_events

- price changes and state changes for gallery listings
- supports days-on-market and reduction history

### buying_opportunities

- quick-entry draft through final decision
- stores current status
- stores asking price, source, notes, and flags
- may link to artwork master and physical work

### recommendation_snapshots

- immutable historical recommendation outputs
- stores confidence, opportunity score, explanation, assumptions, and key values

### recommendation_snapshot_comparables

- join table between recommendation snapshots and market records
- captures include or exclude state, group, weight, and rationale at that exact time

### negotiations

- offers, counter-offers, bids, expiry dates, responses

### physical_works

- one actual piece
- can be tracked before ownership
- retains lifecycle across reacquisition or return to market

### physical_work_financials

- purchase and sale details
- landed cost components
- VAT treatment
- realised and unrealised metrics

### timeline_events

- immutable operational history
- supports opportunities and physical works
- can also support master-record and market-record events

### attachments

- metadata for stored files
- linked to entities and optionally to timeline events

### duplicate_reviews

- suggested duplicate or match review queue
- reversible audit state

### audit_log

- merge confirmations
- manual match confirmations
- sensitive status changes
- user enable/disable actions

## Important Relationships

- artist has many artwork_masters
- artwork_master has many market_records
- artwork_master has many physical_works
- buying_opportunity may link to artwork_master
- buying_opportunity may create or link to a physical_work when bought
- recommendation_snapshot belongs to buying_opportunity
- snapshot uses many market_records through recommendation_snapshot_comparables
- physical_work has many timeline_events
- buying_opportunity has many timeline_events
- attachments belong to an entity and may also belong to a specific timeline event

## Data Integrity Rules

- artwork masters never auto-merge
- physical-work links always require manual confirmation
- duplicate consolidation preserves source data and audit history
- recommendation snapshots are immutable
- timeline events are append-only

## Region and Security Notes

- production data intended for UK region where practical
- EU region acceptable fallback
- database private to application
- row-level security required for production tables
