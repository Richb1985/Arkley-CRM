-- Arkley Fine Art CRM - Version 1 foundation schema
-- Intended for Supabase Postgres with Supabase Auth

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum ('admin', 'sales');
  end if;
  if not exists (select 1 from pg_type where typname = 'client_type') then
    create type public.client_type as enum ('person', 'household', 'organisation');
  end if;
  if not exists (select 1 from pg_type where typname = 'contact_method_type') then
    create type public.contact_method_type as enum ('email', 'phone', 'whatsapp', 'sms');
  end if;
  if not exists (select 1 from pg_type where typname = 'opportunity_status') then
    create type public.opportunity_status as enum (
      'new',
      'contact_due',
      'contacted',
      'interested',
      'offer_sent',
      'follow_up_later',
      'no_response',
      'not_interested',
      'sold',
      'closed'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'follow_up_status') then
    create type public.follow_up_status as enum ('due', 'completed', 'cancelled', 'snoozed');
  end if;
  if not exists (select 1 from pg_type where typname = 'follow_up_method') then
    create type public.follow_up_method as enum ('whatsapp', 'email', 'sms', 'phone', 'manual');
  end if;
  if not exists (select 1 from pg_type where typname = 'restriction_channel') then
    create type public.restriction_channel as enum ('all', 'email', 'phone', 'whatsapp', 'sms', 'post');
  end if;
  if not exists (select 1 from pg_type where typname = 'restriction_type') then
    create type public.restriction_type as enum (
      'do_not_contact',
      'deceased',
      'mailchimp_unsubscribed',
      'mailchimp_cleaned',
      'mailchimp_suppressed',
      'uncertain_consent',
      'phone_do_not_call',
      'whatsapp_do_not_contact',
      'sms_do_not_contact'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'timeline_actor_type') then
    create type public.timeline_actor_type as enum ('manual', 'system', 'import', 'sync');
  end if;
end $$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role public.app_role not null default 'sales',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.user_profiles
    where user_id = auth.uid()
      and role = 'admin'
      and is_active = true
  );
$$;

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  client_type public.client_type not null,
  display_name text not null,
  first_name text not null default '',
  last_name text not null default '',
  household_name text not null default '',
  organisation_name text not null default '',
  job_title text not null default '',
  assigned_user_id uuid references public.user_profiles(user_id) on delete set null,
  preferred_contact_method text not null default '',
  importance_rating text not null default '',
  client_status text not null default 'prospect',
  artists_of_interest text[] not null default array[]::text[],
  styles_of_interest text[] not null default array[]::text[],
  tags text[] not null default array[]::text[],
  legacy_categories text[] not null default array[]::text[],
  mailchimp_status text not null default '',
  email_marketing_status text not null default '',
  unsubscribe_date date,
  consent_source text not null default '',
  consent_recorded_at timestamptz,
  do_not_contact boolean not null default false,
  deceased boolean not null default false,
  last_personal_contact_at timestamptz,
  next_follow_up_at timestamptz,
  legacy_summary text not null default '',
  raw_source_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.client_relationships (
  id uuid primary key default gen_random_uuid(),
  parent_client_id uuid not null references public.clients(id) on delete cascade,
  child_client_id uuid not null references public.clients(id) on delete cascade,
  relationship_type text not null,
  is_primary boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_relationship_unique unique (parent_client_id, child_client_id, relationship_type)
);

create table if not exists public.contact_methods (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  method_type public.contact_method_type not null,
  method_label text not null default '',
  value text not null,
  is_primary boolean not null default false,
  source text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  label text not null default '',
  recipient_name text not null default '',
  line_1 text not null default '',
  line_2 text not null default '',
  city text not null default '',
  region text not null default '',
  postcode text not null default '',
  country text not null default '',
  is_primary boolean not null default false,
  source text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contact_restrictions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  channel public.restriction_channel not null default 'all',
  restriction_type public.restriction_type not null,
  reason text not null default '',
  source text not null default '',
  source_reference text not null default '',
  is_active boolean not null default true,
  created_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  owner_user_id uuid references public.user_profiles(user_id) on delete set null,
  status public.opportunity_status not null default 'new',
  priority_bucket text not null default 'medium',
  traffic_light text not null default 'amber',
  title text not null,
  reason_summary text not null default '',
  related_artist text not null default '',
  related_artwork text not null default '',
  artwork_image_url text not null default '',
  artwork_link text not null default '',
  lead_date timestamptz,
  estimated_budget_min numeric(12,2),
  estimated_budget_max numeric(12,2),
  source_type text not null default '',
  source_reference text not null default '',
  snoozed_until timestamptz,
  close_reason text not null default '',
  legacy_label text not null default '',
  attribution_state text not null default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.opportunity_signals (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  signal_type text not null,
  signal_strength text not null default 'weak',
  explanation text not null default '',
  source_system text not null default '',
  source_reference text not null default '',
  occurred_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete cascade,
  owner_user_id uuid references public.user_profiles(user_id) on delete set null,
  due_at timestamptz not null,
  method public.follow_up_method not null default 'manual',
  reason text not null default '',
  status public.follow_up_status not null default 'due',
  outcome text not null default '',
  created_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.timeline_events (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  event_type text not null,
  actor_type public.timeline_actor_type not null default 'manual',
  title text not null,
  summary text not null default '',
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid not null,
  action text not null,
  before_data jsonb not null default '{}'::jsonb,
  after_data jsonb not null default '{}'::jsonb,
  summary text not null default '',
  created_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.user_presence_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(user_id) on delete cascade,
  session_key text not null unique,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_presence_sessions_user_started_idx
on public.user_presence_sessions (user_id, started_at desc);

create index if not exists user_presence_sessions_last_seen_idx
on public.user_presence_sessions (ended_at, last_seen_at desc);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete set null,
  source_type text not null default '',
  source_reference text not null default '',
  sale_date date,
  invoice_reference text not null default '',
  order_reference text not null default '',
  currency text not null default 'GBP',
  payment_status text not null default '',
  payment_date date,
  sales_channel text not null default '',
  billing_snapshot jsonb not null default '{}'::jsonb,
  shipping_snapshot jsonb not null default '{}'::jsonb,
  notes text not null default '',
  matched_method text not null default '',
  matched_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  artist text not null default '',
  artwork_title text not null default '',
  artwork_id text not null default '',
  edition text not null default '',
  quantity integer not null default 1,
  sale_price numeric(12,2),
  discount numeric(12,2),
  tax_treatment text not null default '',
  shopify_product_id text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  system_name text not null,
  direction text not null default 'inbound',
  status text not null default 'pending',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result_counts jsonb not null default '{}'::jsonb,
  error_summary text not null default ''
);

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  import_type text not null,
  file_name text not null,
  file_hash text not null,
  mapping jsonb not null default '{}'::jsonb,
  status text not null default 'uploaded',
  uploaded_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  uploaded_at timestamptz not null default now(),
  result_counts jsonb not null default '{}'::jsonb,
  can_reverse_safely boolean not null default false,
  reversed_at timestamptz
);

create table if not exists public.import_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.import_batches(id) on delete cascade,
  row_number integer not null,
  row_hash text not null,
  raw_values jsonb not null default '{}'::jsonb,
  mapped_values jsonb not null default '{}'::jsonb,
  outcome text not null default 'review_required',
  error_messages text[] not null default array[]::text[],
  created_record_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint import_row_unique unique (batch_id, row_number)
);

create table if not exists public.review_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.import_batches(id) on delete cascade,
  import_row_id uuid references public.import_rows(id) on delete cascade,
  review_type text not null,
  suggested_matches jsonb not null default '[]'::jsonb,
  chosen_action text not null default '',
  resolution_notes text not null default '',
  resolved_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  filters jsonb not null default '{}'::jsonb,
  created_by_user_id uuid references public.user_profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_user_profiles_updated_at on public.user_profiles;
create trigger set_user_profiles_updated_at
before update on public.user_profiles
for each row execute procedure public.set_updated_at();

drop trigger if exists set_user_presence_sessions_updated_at on public.user_presence_sessions;
create trigger set_user_presence_sessions_updated_at
before update on public.user_presence_sessions
for each row execute procedure public.set_updated_at();

drop trigger if exists set_clients_updated_at on public.clients;
create trigger set_clients_updated_at
before update on public.clients
for each row execute procedure public.set_updated_at();

drop trigger if exists set_client_relationships_updated_at on public.client_relationships;
create trigger set_client_relationships_updated_at
before update on public.client_relationships
for each row execute procedure public.set_updated_at();

drop trigger if exists set_contact_methods_updated_at on public.contact_methods;
create trigger set_contact_methods_updated_at
before update on public.contact_methods
for each row execute procedure public.set_updated_at();

drop trigger if exists set_addresses_updated_at on public.addresses;
create trigger set_addresses_updated_at
before update on public.addresses
for each row execute procedure public.set_updated_at();

drop trigger if exists set_contact_restrictions_updated_at on public.contact_restrictions;
create trigger set_contact_restrictions_updated_at
before update on public.contact_restrictions
for each row execute procedure public.set_updated_at();

drop trigger if exists set_opportunities_updated_at on public.opportunities;
create trigger set_opportunities_updated_at
before update on public.opportunities
for each row execute procedure public.set_updated_at();

drop trigger if exists set_follow_ups_updated_at on public.follow_ups;
create trigger set_follow_ups_updated_at
before update on public.follow_ups
for each row execute procedure public.set_updated_at();

drop trigger if exists set_sales_updated_at on public.sales;
create trigger set_sales_updated_at
before update on public.sales
for each row execute procedure public.set_updated_at();

drop trigger if exists set_sale_lines_updated_at on public.sale_lines;
create trigger set_sale_lines_updated_at
before update on public.sale_lines
for each row execute procedure public.set_updated_at();

drop trigger if exists set_import_rows_updated_at on public.import_rows;
create trigger set_import_rows_updated_at
before update on public.import_rows
for each row execute procedure public.set_updated_at();

drop trigger if exists set_review_items_updated_at on public.review_items;
create trigger set_review_items_updated_at
before update on public.review_items
for each row execute procedure public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (user_id, display_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data ->> 'role')::public.app_role, 'sales')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.user_profiles enable row level security;
alter table public.clients enable row level security;
alter table public.client_relationships enable row level security;
alter table public.contact_methods enable row level security;
alter table public.addresses enable row level security;
alter table public.contact_restrictions enable row level security;
alter table public.opportunities enable row level security;
alter table public.opportunity_signals enable row level security;
alter table public.follow_ups enable row level security;
alter table public.timeline_events enable row level security;
alter table public.audit_events enable row level security;
alter table public.user_presence_sessions enable row level security;
alter table public.sales enable row level security;
alter table public.sale_lines enable row level security;
alter table public.sync_runs enable row level security;
alter table public.import_batches enable row level security;
alter table public.import_rows enable row level security;
alter table public.review_items enable row level security;
alter table public.saved_lists enable row level security;

drop policy if exists "user_profiles_select_own_or_admin" on public.user_profiles;
drop policy if exists "user_profiles_select_authenticated" on public.user_profiles;
create policy "user_profiles_select_authenticated"
on public.user_profiles for select
using (auth.role() = 'authenticated');

drop policy if exists "user_profiles_admin_manage" on public.user_profiles;
create policy "user_profiles_admin_manage"
on public.user_profiles for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "clients_authenticated_access" on public.clients;
create policy "clients_authenticated_access"
on public.clients for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "client_relationships_authenticated_access" on public.client_relationships;
create policy "client_relationships_authenticated_access"
on public.client_relationships for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "contact_methods_authenticated_access" on public.contact_methods;
create policy "contact_methods_authenticated_access"
on public.contact_methods for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "addresses_authenticated_access" on public.addresses;
create policy "addresses_authenticated_access"
on public.addresses for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "contact_restrictions_authenticated_access" on public.contact_restrictions;
create policy "contact_restrictions_authenticated_access"
on public.contact_restrictions for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "opportunities_authenticated_access" on public.opportunities;
create policy "opportunities_authenticated_access"
on public.opportunities for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "opportunity_signals_authenticated_access" on public.opportunity_signals;
create policy "opportunity_signals_authenticated_access"
on public.opportunity_signals for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "follow_ups_authenticated_access" on public.follow_ups;
create policy "follow_ups_authenticated_access"
on public.follow_ups for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "timeline_events_authenticated_access" on public.timeline_events;
create policy "timeline_events_authenticated_access"
on public.timeline_events for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "audit_events_authenticated_access" on public.audit_events;
create policy "audit_events_authenticated_access"
on public.audit_events for select
using (auth.role() = 'authenticated');

drop policy if exists "user_presence_sessions_select_own_or_admin" on public.user_presence_sessions;
create policy "user_presence_sessions_select_own_or_admin"
on public.user_presence_sessions for select
using (auth.uid() = user_id or public.is_admin());

drop policy if exists "user_presence_sessions_insert_own" on public.user_presence_sessions;
create policy "user_presence_sessions_insert_own"
on public.user_presence_sessions for insert
with check (auth.uid() = user_id);

drop policy if exists "user_presence_sessions_update_own" on public.user_presence_sessions;
create policy "user_presence_sessions_update_own"
on public.user_presence_sessions for update
using (auth.uid() = user_id or public.is_admin())
with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "sales_authenticated_access" on public.sales;
create policy "sales_authenticated_access"
on public.sales for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "sale_lines_authenticated_access" on public.sale_lines;
create policy "sale_lines_authenticated_access"
on public.sale_lines for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

drop policy if exists "sync_runs_admin_access" on public.sync_runs;
create policy "sync_runs_admin_access"
on public.sync_runs for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "import_batches_admin_access" on public.import_batches;
create policy "import_batches_admin_access"
on public.import_batches for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "import_rows_admin_access" on public.import_rows;
create policy "import_rows_admin_access"
on public.import_rows for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "review_items_admin_access" on public.review_items;
create policy "review_items_admin_access"
on public.review_items for all
using (public.is_admin())
with check (public.is_admin());

drop trigger if exists set_saved_lists_updated_at on public.saved_lists;
create trigger set_saved_lists_updated_at
before update on public.saved_lists
for each row execute procedure public.set_updated_at();

drop policy if exists "saved_lists_authenticated_access" on public.saved_lists;
create policy "saved_lists_authenticated_access"
on public.saved_lists for all
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');
