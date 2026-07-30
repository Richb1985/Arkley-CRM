import { useEffect, useMemo, useRef, useState } from "react"
import {
  buildTeamActivitySnapshot,
  formatPresenceDuration,
  TEAM_ACTIVITY_REFRESH_INTERVAL_MS,
} from "../../domain/crm/presence.js"
import { buildExportPayload, downloadCsv } from "../../domain/crm/export.js"
import { formatDateTime } from "../../domain/crm/utils.js"
import { getMailchimpIntegrationStatus } from "../../lib/mailchimpIntegration.js"
import { getShopifyIntegrationStatus } from "../../lib/shopifyIntegration.js"
import { ContactImportPanel } from "./ContactImportPanel.jsx"
import { SalesImportPanel } from "./SalesImportPanel.jsx"
import { PageHeader, SectionCard, StatusPill } from "./Ui.jsx"

function toggleInList(values, item) {
  return values.includes(item) ? values.filter((value) => value !== item) : [...values, item]
}

export function AdminPage({
  state,
  currentUser,
  authMode,
  lastSavedAt,
  onResetDemoData,
  onApplyContactImport,
  onReverseContactImport,
  onApplySalesImport,
  onReverseSalesImport,
  onKeepImportBatchAsIs,
  onRemoveImportBatch,
  onCreateStyleCatalogItem,
  onSaveArtistCatalogItem,
  onRunMailchimpSync,
  onRefreshLiveData,
}) {
  const exportPayload = buildExportPayload(state)
  const [newStyleName, setNewStyleName] = useState("")
  const [newArtistName, setNewArtistName] = useState("")
  const [newArtistStyleIds, setNewArtistStyleIds] = useState([])
  const [mailchimpAction, setMailchimpAction] = useState("")
  const [mailchimpError, setMailchimpError] = useState("")
  const [mailchimpResult, setMailchimpResult] = useState(null)
  const [activityRefreshing, setActivityRefreshing] = useState(false)
  const [activityRefreshedAt, setActivityRefreshedAt] = useState("")
  const [activityRefreshError, setActivityRefreshError] = useState("")
  const refreshLiveDataRef = useRef(onRefreshLiveData)
  const activityRefreshInFlightRef = useRef(false)

  const styleCatalog = useMemo(
    () => [...(state.styleCatalog || [])].sort((left, right) => left.name.localeCompare(right.name)),
    [state.styleCatalog]
  )
  const artistCatalog = useMemo(
    () => [...(state.artistCatalog || [])].sort((left, right) => left.name.localeCompare(right.name)),
    [state.artistCatalog]
  )
  const mailchimpIntegration = useMemo(() => getMailchimpIntegrationStatus(import.meta.env), [])
  const shopifyIntegration = useMemo(() => getShopifyIntegrationStatus(import.meta.env), [])
  const recentMailchimpSyncRuns = useMemo(
    () =>
      [...(state.syncRuns || [])]
        .filter((run) => run.systemName === "mailchimp")
        .sort((left, right) => new Date(right.startedAt || 0) - new Date(left.startedAt || 0))
        .slice(0, 5),
    [state.syncRuns]
  )
  const recentShopifySyncRuns = useMemo(
    () =>
      [...(state.syncRuns || [])]
        .filter((run) => run.systemName === "shopify")
        .sort((left, right) => new Date(right.startedAt || 0) - new Date(left.startedAt || 0))
        .slice(0, 5),
    [state.syncRuns]
  )
  const teamActivity = useMemo(() => buildTeamActivitySnapshot(state), [state])

  useEffect(() => {
    refreshLiveDataRef.current = onRefreshLiveData
  }, [onRefreshLiveData])

  function handleExport(name) {
    downloadCsv(`arkley-${name}.csv`, exportPayload[name])
  }

  function handleCreateStyle(event) {
    event.preventDefault()
    if (!newStyleName.trim()) return
    onCreateStyleCatalogItem({
      name: newStyleName.trim(),
      userId: currentUser.id,
    })
    setNewStyleName("")
  }

  function handleCreateArtist(event) {
    event.preventDefault()
    if (!newArtistName.trim()) return
    onSaveArtistCatalogItem({
      name: newArtistName.trim(),
      styleIds: newArtistStyleIds,
      userId: currentUser.id,
    })
    setNewArtistName("")
    setNewArtistStyleIds([])
  }

  function handleToggleExistingArtistStyle(artist, styleId) {
    onSaveArtistCatalogItem({
      artistId: artist.id,
      name: artist.name,
      styleIds: toggleInList(artist.styleIds || [], styleId),
      userId: currentUser.id,
    })
  }

  async function handleRunMailchimp(mode) {
    if (!onRunMailchimpSync) return

    setMailchimpAction(mode)
    setMailchimpError("")

    try {
      const result = await onRunMailchimpSync({
        mode,
      })
      setMailchimpResult(result)
    } catch (error) {
      setMailchimpError(error?.message || "Mailchimp sync could not be completed.")
    } finally {
      setMailchimpAction("")
    }
  }

  async function handleRefreshTeamActivity({ silent = false } = {}) {
    if (!refreshLiveDataRef.current || activityRefreshInFlightRef.current) return

    activityRefreshInFlightRef.current = true
    setActivityRefreshing(true)
    setActivityRefreshError("")

    try {
      await refreshLiveDataRef.current({
        silent,
        force: true,
      })
      setActivityRefreshedAt(new Date().toISOString())
    } catch (refreshError) {
      setActivityRefreshError(refreshError?.message || "Team activity could not be refreshed.")
    } finally {
      activityRefreshInFlightRef.current = false
      setActivityRefreshing(false)
    }
  }

  useEffect(() => {
    if (authMode !== "supabase" || currentUser.role !== "admin" || typeof window === "undefined") {
      return
    }

    setActivityRefreshedAt((currentValue) => currentValue || new Date().toISOString())
    void handleRefreshTeamActivity({
      silent: true,
    })

    const intervalId = window.setInterval(() => {
      void handleRefreshTeamActivity({
        silent: true,
      })
    }, TEAM_ACTIVITY_REFRESH_INTERVAL_MS)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [authMode, currentUser.role])

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin"
        title="Foundation controls"
        description="This stage includes role visibility, export tooling, cautious contact-import preview, and backup readiness notes before any real Arkley data is moved into a live system."
      />

      <SectionCard title="Access mode" subtitle="Use demo mode for sample-data testing, then switch to managed mode later.">
        <div className="admin-summary">
          <div className="muted-box">
            <strong>Current user</strong>
            <p>{currentUser.name}</p>
          </div>
          <div className="muted-box">
            <strong>Role</strong>
            <p>{currentUser.role}</p>
          </div>
          <div className="muted-box">
            <strong>Auth mode</strong>
            <p>{authMode === "supabase" ? "Supabase managed auth" : "Demo mode with sample users"}</p>
          </div>
          <div className="muted-box">
            <strong>Persistence</strong>
            <p>{authMode === "supabase" ? "Supabase database path enabled" : "Browser database storage"}</p>
          </div>
          <div className="muted-box">
            <strong>Last save</strong>
            <p>{lastSavedAt ? new Date(lastSavedAt).toLocaleString("en-GB") : "No changes saved yet in this session"}</p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Team activity"
        subtitle="See who is actively online, who went idle, when each person logged in or out today, and how much tracked activity time they logged."
        action={
          authMode === "supabase" ? (
            <button
              className="secondary-button"
              disabled={activityRefreshing || !onRefreshLiveData}
              onClick={() =>
                handleRefreshTeamActivity({
                  silent: false,
                })
              }
              type="button"
            >
              {activityRefreshing ? "Refreshing..." : "Refresh team activity"}
            </button>
          ) : null
        }
      >
        {authMode !== "supabase" ? (
          <div className="muted-box">
            <strong>Managed mode only</strong>
            <p>
              Live team presence tracking runs in Supabase mode. Demo mode keeps the setup safe for
              testing, but it does not track real staff sessions.
            </p>
          </div>
        ) : (
          <>
            <div className="admin-summary">
              <div className="muted-box">
                <strong>Online now</strong>
                <p>{teamActivity.summary.onlineCount}</p>
              </div>
              <div className="muted-box">
                <strong>Idle now</strong>
                <p>{teamActivity.summary.idleCount}</p>
              </div>
              <div className="muted-box">
                <strong>Today logins</strong>
                <p>{teamActivity.summary.todayLoginCount}</p>
              </div>
              <div className="muted-box">
                <strong>Today logouts</strong>
                <p>{teamActivity.summary.todayLogoutCount}</p>
              </div>
              <div className="muted-box">
                <strong>Tracked activity today</strong>
                <p>{formatPresenceDuration(teamActivity.summary.trackedSecondsToday)}</p>
              </div>
            </div>

            <div className="two-column-grid admin-team-grid">
              <div className="stack-list">
                <div className="muted-box">
                  <strong>Team status</strong>
                  <p>
                    {activityRefreshedAt
                      ? `Last refreshed ${formatDateTime(activityRefreshedAt)}.`
                      : "Using the currently loaded CRM workspace data."}
                  </p>
                  <p>Each managed session now auto logs out after 5 minutes without activity.</p>
                </div>

                {teamActivity.members.length ? (
                  <div className="stack-list compact integration-run-list">
                    {teamActivity.members.map((member) => (
                      <div className="integration-run-row" key={member.userId}>
                        <div className="team-activity-copy">
                          <div className="team-activity-head">
                            <strong>{member.name}</strong>
                            <StatusPill tone={member.statusTone}>{member.statusLabel}</StatusPill>
                          </div>
                          <div className="team-activity-meta">
                            <span>Role: {member.role}</span>
                            <span>Today: {formatPresenceDuration(member.trackedSecondsToday)}</span>
                            <span>Logins: {member.loginCountToday}</span>
                            <span>Logouts: {member.logoutCountToday}</span>
                            <span>Last seen: {formatDateTime(member.lastSeenAt)}</span>
                          </div>
                        </div>

                        <div className="team-activity-side">
                          <strong>
                            {member.currentSessionStartedAt
                              ? formatPresenceDuration(member.currentSessionSeconds)
                              : "—"}
                          </strong>
                          <p>
                            {member.currentSessionStartedAt
                              ? member.status === "idle"
                                ? "Current idle session"
                                : "Current session"
                              : member.lastLogoutAt
                                ? `Last logout ${formatDateTime(member.lastLogoutAt)}`
                                : "No session ended yet"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted-box">
                    <strong>No managed sessions tracked yet</strong>
                    <p>
                      Once the team signs into the live CRM, their login times, last activity, and
                      automatic idle logouts will appear here.
                    </p>
                  </div>
                )}
              </div>

              <div className="stack-list">
                <div className="muted-box">
                  <strong>Today&apos;s session log</strong>
                  <p>Newest sessions first, including manual sign-outs and automatic idle timeouts.</p>
                </div>

                {activityRefreshError ? (
                  <div className="inline-alert danger">
                    <strong>Refresh hit a problem.</strong>
                    <span>{activityRefreshError}</span>
                  </div>
                ) : null}

                {teamActivity.recentSessions.length ? (
                  <div className="stack-list compact integration-run-list">
                    {teamActivity.recentSessions.map((sessionItem) => (
                      <div className="integration-run-row" key={sessionItem.id}>
                        <div className="team-activity-copy">
                          <div className="team-activity-head">
                            <strong>{sessionItem.userName}</strong>
                            <StatusPill tone={sessionItem.statusTone}>
                              {sessionItem.statusLabel}
                            </StatusPill>
                          </div>
                          <div className="team-activity-meta">
                            <span>Login: {formatDateTime(sessionItem.startedAt)}</span>
                            <span>Last seen: {formatDateTime(sessionItem.lastSeenAt)}</span>
                            <span>
                              {sessionItem.endedAt
                                ? `Logout: ${formatDateTime(sessionItem.endedAt)}`
                                : "Logout: still active"}
                            </span>
                            <span>{sessionItem.endedReasonLabel}</span>
                          </div>
                        </div>

                        <div className="team-activity-side">
                          <strong>{formatPresenceDuration(sessionItem.trackedSeconds)}</strong>
                          <p>Tracked activity</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted-box">
                    <strong>No sessions today yet</strong>
                    <p>
                      The log will fill automatically once the live team signs in and starts using
                      the CRM.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </SectionCard>

      <SectionCard
        title="Shopify connection"
        subtitle="Secure commerce sync scaffold using Supabase Edge Functions rather than browser-side tokens."
      >
        <div className="admin-summary">
          <div className="muted-box">
            <strong>Status</strong>
            <p>
              <StatusPill tone={shopifyIntegration.tone}>{shopifyIntegration.label}</StatusPill>
            </p>
          </div>
          <div className="muted-box">
            <strong>Store domain</strong>
            <p>{shopifyIntegration.storeDomain || "Not set yet"}</p>
          </div>
          <div className="muted-box">
            <strong>API version</strong>
            <p>{shopifyIntegration.apiVersion}</p>
          </div>
          <div className="muted-box">
            <strong>Managed mode</strong>
            <p>{shopifyIntegration.managedModeEnabled ? "Enabled" : "Still in demo mode"}</p>
          </div>
          <div className="muted-box">
            <strong>Shopify sync runs</strong>
            <p>{recentShopifySyncRuns.length}</p>
          </div>
        </div>

        <div className="two-column-grid admin-integration-grid">
          <div className="stack-list">
            <div className="muted-box">
              <strong>What this first pass is for</strong>
              <p>
                This scaffold is designed to confirm the Shopify connection safely first: shop
                healthcheck, preview pulls for recent customers, products, and orders, then webhook
                intake for real-time changes.
              </p>
            </div>

            <div className="muted-box">
              <strong>Function endpoints</strong>
              <div className="stack-list compact integration-endpoint-list">
                <code>{shopifyIntegration.backfillEndpoint || "Set Supabase URL first"}</code>
                <code>{shopifyIntegration.webhookEndpoint || "Set Supabase URL first"}</code>
              </div>
            </div>

            <div className="muted-box">
              <strong>Server secrets still required</strong>
              <p>{shopifyIntegration.summary}</p>
              <div className="chip-row">
                {shopifyIntegration.requiredServerSecrets.map((secret) => (
                  <span className="contact-chip" key={secret}>
                    {secret}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="stack-list">
            <div className="muted-box">
              <strong>Recommended first Shopify webhooks</strong>
              <div className="chip-row">
                {[
                  "orders/create",
                  "orders/updated",
                  "products/create",
                  "products/update",
                  "customers/create",
                  "customers/update",
                ].map((topic) => (
                  <span className="contact-chip" key={topic}>
                    {topic}
                  </span>
                ))}
              </div>
            </div>

            <div className="muted-box">
              <strong>Recent Shopify sync runs</strong>
              {recentShopifySyncRuns.length ? (
                <div className="stack-list compact integration-run-list">
                  {recentShopifySyncRuns.map((run) => (
                    <div className="integration-run-row" key={run.id}>
                      <div>
                        <strong>{run.direction.replaceAll("_", " ")}</strong>
                        <p>{new Date(run.startedAt).toLocaleString("en-GB")}</p>
                      </div>
                      <StatusPill tone={run.status === "completed" ? "positive" : run.status === "failed" ? "danger" : "warning"}>
                        {run.status.replaceAll("_", " ")}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              ) : (
                <p>
                  No Shopify sync runs are recorded yet. Once the Supabase functions are deployed
                  and called, the last few runs will appear here for admins.
                </p>
              )}
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Mailchimp connection"
        subtitle="Turn email-click behaviour into dashboard-ready leads without exposing Mailchimp credentials in the browser."
      >
        <div className="admin-summary">
          <div className="muted-box">
            <strong>Status</strong>
            <p>
              <StatusPill tone={mailchimpIntegration.tone}>{mailchimpIntegration.label}</StatusPill>
            </p>
          </div>
          <div className="muted-box">
            <strong>Managed mode</strong>
            <p>{mailchimpIntegration.managedModeEnabled ? "Enabled" : "Still in demo mode"}</p>
          </div>
          <div className="muted-box">
            <strong>Lookback window</strong>
            <p>Last {mailchimpIntegration.lookbackDays} days</p>
          </div>
          <div className="muted-box">
            <strong>Mailchimp sync runs</strong>
            <p>{recentMailchimpSyncRuns.length}</p>
          </div>
        </div>

        <div className="two-column-grid admin-integration-grid">
          <div className="stack-list">
            <div className="muted-box">
              <strong>What this first pass is for</strong>
              <p>
                This sync reviews recent campaign click activity, matches clickers back to CRM
                email addresses, and turns artist interest into live dashboard opportunities for
                follow-up the next morning.
              </p>
            </div>

            <div className="muted-box">
              <strong>Function endpoint</strong>
              <div className="stack-list compact integration-endpoint-list">
                <code>{mailchimpIntegration.syncEndpoint || "Set Supabase URL first"}</code>
              </div>
            </div>

            <div className="muted-box">
              <strong>Server secrets still required</strong>
              <p>{mailchimpIntegration.summary}</p>
              <div className="chip-row">
                {mailchimpIntegration.requiredServerSecrets.map((secret) => (
                  <span className="contact-chip" key={secret}>
                    {secret}
                  </span>
                ))}
                {mailchimpIntegration.optionalServerSecrets.map((secret) => (
                  <span className="contact-chip" key={secret}>
                    {secret} optional
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="stack-list">
            <div className="muted-box">
              <strong>Sync actions</strong>
              <p>
                Preview first to see who would be surfaced. Run sync to write those leads into the
                live dashboard and opportunity records.
              </p>
              <div className="button-row">
                <button
                  className="secondary-button"
                  disabled={!mailchimpIntegration.managedModeEnabled || Boolean(mailchimpAction)}
                  onClick={() => handleRunMailchimp("preview")}
                  type="button"
                >
                  {mailchimpAction === "preview" ? "Previewing..." : "Preview click leads"}
                </button>
                <button
                  className="primary-button"
                  disabled={!mailchimpIntegration.managedModeEnabled || Boolean(mailchimpAction)}
                  onClick={() => handleRunMailchimp("sync")}
                  type="button"
                >
                  {mailchimpAction === "sync" ? "Syncing..." : "Sync click leads into CRM"}
                </button>
              </div>
            </div>

            <div className="muted-box">
              <strong>Recent Mailchimp sync runs</strong>
              {recentMailchimpSyncRuns.length ? (
                <div className="stack-list compact integration-run-list">
                  {recentMailchimpSyncRuns.map((run) => (
                    <div className="integration-run-row" key={run.id}>
                      <div>
                        <strong>{run.direction.replaceAll("_", " ")}</strong>
                        <p>{new Date(run.startedAt).toLocaleString("en-GB")}</p>
                      </div>
                      <StatusPill tone={run.status === "completed" ? "positive" : run.status === "failed" ? "danger" : "warning"}>
                        {run.status.replaceAll("_", " ")}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              ) : (
                <p>
                  No Mailchimp sync runs are recorded yet. Once the first preview or sync is run,
                  the last few runs will appear here for admins.
                </p>
              )}
            </div>
          </div>
        </div>

        {mailchimpError ? (
          <div className="inline-alert danger">
            <strong>Mailchimp sync hit a problem.</strong>
            <span>{mailchimpError}</span>
          </div>
        ) : null}

        {mailchimpResult ? (
          <div className="stack-list">
            <div className="admin-summary">
              <div className="muted-box">
                <strong>Campaigns scanned</strong>
                <p>{mailchimpResult.summary?.campaignsScanned ?? 0}</p>
              </div>
              <div className="muted-box">
                <strong>Matched clients</strong>
                <p>{mailchimpResult.summary?.matchedClients ?? 0}</p>
              </div>
              <div className="muted-box">
                <strong>{mailchimpResult.mode === "preview" ? "Would create" : "Created opportunities"}</strong>
                <p>{mailchimpResult.summary?.opportunitiesCreated ?? 0}</p>
              </div>
              <div className="muted-box">
                <strong>{mailchimpResult.mode === "preview" ? "Would update" : "Updated opportunities"}</strong>
                <p>{mailchimpResult.summary?.opportunitiesUpdated ?? 0}</p>
              </div>
            </div>

            <div className="stack-list admin-artist-list">
              {(mailchimpResult.leads || []).length ? (
                mailchimpResult.leads.map((lead) => (
                  <div className="muted-box" key={`${lead.clientId}-${lead.artistName}-${lead.artworkTitle}`}>
                    <div className="admin-artist-row">
                      <div>
                        <strong>{lead.clientName}</strong>
                        <p>
                          {[lead.artistName, lead.artworkTitle].filter(Boolean).join(" · ") || "Tracked artwork interest"}
                        </p>
                      </div>
                      <StatusPill tone={lead.action === "create" ? "positive" : "info"}>
                        {lead.action === "create" ? "New lead" : "Updated lead"}
                      </StatusPill>
                    </div>

                    <div className="chip-row">
                      <span className="contact-chip">{lead.totalClicks} clicks</span>
                      <span className="contact-chip">{lead.uniqueLinkCount} links</span>
                      <span className="contact-chip">{lead.ownerName || "Unassigned"}</span>
                      <span className="contact-chip">{lead.trafficLight} lead</span>
                    </div>

                    <p>{lead.explanation}</p>
                  </div>
                ))
              ) : (
                <div className="muted-box">
                  <strong>No matched click leads yet</strong>
                  <p>
                    The preview ran, but no recent Mailchimp artist clicks matched to existing CRM
                    client email addresses.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard title="Artist and style catalogue" subtitle="Control the dropdown choices used on client records.">
        <div className="two-column-grid admin-catalog-grid">
          <div className="stack-list">
            <div className="muted-box">
              <strong>Styles</strong>
              <p>Add the style labels Arkley wants to use consistently across clients and artists.</p>
            </div>

            <form className="inline-form" onSubmit={handleCreateStyle}>
              <label>
                Style name
                <input
                  type="text"
                  value={newStyleName}
                  onChange={(event) => setNewStyleName(event.target.value)}
                  placeholder="Example: Urban contemporary"
                />
              </label>

              <button className="secondary-button" type="submit">
                Add style
              </button>
            </form>

            <div className="chip-row">
              {styleCatalog.map((style) => (
                <span className="contact-chip" key={style.id}>
                  {style.name}
                </span>
              ))}
            </div>
          </div>

          <div className="stack-list">
            <div className="muted-box">
              <strong>Artists</strong>
              <p>Add artists here, then link each one to the styles that suit them.</p>
            </div>

            <form className="inline-form" onSubmit={handleCreateArtist}>
              <label>
                Artist name
                <input
                  type="text"
                  value={newArtistName}
                  onChange={(event) => setNewArtistName(event.target.value)}
                  placeholder="Example: Invader"
                />
              </label>

              <div className="catalog-style-picker">
                {styleCatalog.map((style) => (
                  <label className="catalog-check" key={style.id}>
                    <input
                      type="checkbox"
                      checked={newArtistStyleIds.includes(style.id)}
                      onChange={() =>
                        setNewArtistStyleIds((current) => toggleInList(current, style.id))
                      }
                    />
                    <span>{style.name}</span>
                  </label>
                ))}
              </div>

              <button className="secondary-button" type="submit">
                Add artist
              </button>
            </form>
          </div>
        </div>

        <div className="stack-list admin-artist-list">
          {artistCatalog.map((artist) => (
            <div className="muted-box" key={artist.id}>
              <div className="admin-artist-row">
                <strong>{artist.name}</strong>
                <div className="chip-row">
                  {(artist.styleIds || []).length ? (
                    artist.styleIds.map((styleId) => {
                      const style = styleCatalog.find((item) => item.id === styleId)
                      return (
                        <StatusPill key={styleId} tone="info">
                          {style?.name || "Linked style"}
                        </StatusPill>
                      )
                    })
                  ) : (
                    <span className="admin-inline-note">No styles linked yet.</span>
                  )}
                </div>
              </div>

              <div className="catalog-style-picker compact">
                {styleCatalog.map((style) => (
                  <label className="catalog-check" key={`${artist.id}-${style.id}`}>
                    <input
                      type="checkbox"
                      checked={(artist.styleIds || []).includes(style.id)}
                      onChange={() => handleToggleExistingArtistStyle(artist, style.id)}
                    />
                    <span>{style.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Exports" subtitle="Practical CSV exports with stable identifiers.">
        <div className="export-grid">
          {Object.keys(exportPayload).map((name) => (
            <button className="secondary-button" key={name} onClick={() => handleExport(name)}>
              Export {name.replaceAll("_", " ")}
            </button>
          ))}
        </div>
      </SectionCard>

      <ContactImportPanel
        state={state}
        currentUser={currentUser}
        authMode={authMode}
        onApplyContactImport={onApplyContactImport}
        onReverseContactImport={onReverseContactImport}
        onKeepImportBatchAsIs={onKeepImportBatchAsIs}
        onRemoveImportBatch={onRemoveImportBatch}
      />

      <SalesImportPanel
        state={state}
        currentUser={currentUser}
        authMode={authMode}
        onApplySalesImport={onApplySalesImport}
        onReverseSalesImport={onReverseSalesImport}
        onKeepImportBatchAsIs={onKeepImportBatchAsIs}
        onRemoveImportBatch={onRemoveImportBatch}
      />

      <SectionCard title="Backup readiness" subtitle="Real managed backups are required before importing live Arkley data.">
        <div className="stack-list">
          <div className="muted-box">
            <strong>Demo mode</strong>
            <p>
              Sample data is stored in the browser database. Use exports for local recovery during early testing.
            </p>
          </div>
          <div className="muted-box">
            <strong>Managed mode requirement</strong>
            <p>
              Before live data import, the hosted database must have automated backups, retention, and a tested restore process.
            </p>
          </div>
          <div className="muted-box">
            <strong>Current status</strong>
            <p>
              <StatusPill tone={authMode === "supabase" ? "positive" : "warning"}>
                {authMode === "supabase" ? "Managed mode available for setup" : "Waiting for live Supabase credentials"}
              </StatusPill>
            </p>
          </div>
        </div>
      </SectionCard>

      {currentUser.role === "admin" ? (
        <SectionCard title="Demo controls" subtitle="Safe reset for repeated testing with sample data.">
          <button
            className="ghost-button"
            onClick={() => {
              if (window.confirm("Reset the demo CRM data back to the sample starting point?")) {
                onResetDemoData()
              }
            }}
          >
            Reset sample data
          </button>
        </SectionCard>
      ) : null}
    </div>
  )
}
