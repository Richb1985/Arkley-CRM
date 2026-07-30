import { formatCurrency, formatDate, formatDateTime, relativeLabel } from "../../domain/crm/utils.js"

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  )
}

export function SectionCard({ title, subtitle, action, children }) {
  return (
    <section className="section-card">
      <div className="section-card-header">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action ? <div>{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

export function MetricTile({ label, value, hint, onClick, disabled = false }) {
  const className = `metric-tile${onClick ? " interactive" : ""}`

  if (onClick) {
    return (
      <button className={className} disabled={disabled} onClick={onClick} type="button">
        <span>{label}</span>
        <strong>{value}</strong>
        {hint ? <small>{hint}</small> : null}
      </button>
    )
  }

  return (
    <div className={className}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  )
}

export function StatusPill({ tone = "neutral", children }) {
  return <span className={`status-pill ${tone}`}>{children}</span>
}

export function DataList({ items }) {
  return (
    <div className="data-list">
      {items.map((item) => (
        <div className="data-row" key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value || "—"}</strong>
        </div>
      ))}
    </div>
  )
}

export function WarningList({ warnings }) {
  if (!warnings.length) {
    return <div className="muted-box">No active contact warnings.</div>
  }

  return (
    <div className="warning-list">
      {warnings.map((warning) => (
        <div className={`warning-card ${warning.tone}`} key={warning.id}>
          <div className="warning-title">
            <strong>{warning.label}</strong>
            <span>{warning.channel === "all" ? "All channels" : warning.channel}</span>
          </div>
          <p>{warning.reason}</p>
        </div>
      ))}
    </div>
  )
}

export function EmptyState({ title, description }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  )
}

export function TimelineList({ events, usersById = {} }) {
  if (!events.length) {
    return <EmptyState title="No timeline activity yet" description="Activity will appear here." />
  }

  return (
    <div className="timeline-list">
      {events.map((event) => (
        <article className="timeline-item" key={event.id}>
          <div className="timeline-meta">
            <strong>{event.title}</strong>
            <span>{formatDateTime(event.occurredAt)}</span>
          </div>
          <p>{event.summary}</p>
          <small>
            {event.actorType === "system"
              ? "System event"
              : usersById[event.createdByUserId]
                ? `Recorded by ${usersById[event.createdByUserId].name}`
                : "Recorded manually"}
          </small>
        </article>
      ))}
    </div>
  )
}

export function SummaryBar({ client }) {
  return (
    <div className="summary-bar">
      <div>
        <span>Lifetime spend</span>
        <strong>{formatCurrency(client.lifetimeSpend || 0)}</strong>
      </div>
      <div>
        <span>Orders</span>
        <strong>{client.orderCount || 0}</strong>
      </div>
      <div>
        <span>Typical range</span>
        <strong>
          {client.typicalSpendMin || client.typicalSpendMax
            ? `${formatCurrency(client.typicalSpendMin || 0)} - ${formatCurrency(client.typicalSpendMax || 0)}`
            : "—"}
        </strong>
      </div>
      <div>
        <span>Last contacted</span>
        <strong>{formatDate(client.lastPersonalContactAt)}</strong>
      </div>
      <div>
        <span>Next follow-up</span>
        <strong>{relativeLabel(client.nextFollowUpAt)}</strong>
      </div>
    </div>
  )
}
