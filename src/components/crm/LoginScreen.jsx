import { DEMO_PASSWORD, DEMO_USERS } from "../../domain/crm/constants.js"

export function LoginScreen({
  mode,
  error,
  onSubmit,
  onDemoLogin,
}) {
  function handleSubmit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSubmit({
      email: String(form.get("email") || ""),
      password: String(form.get("password") || ""),
    })
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="eyebrow">Arkley Fine Art CRM</div>
        <h1>Sales-first CRM foundation</h1>
        <p>
          This build uses sample data first. Live login switches on when Supabase credentials are
          configured.
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input name="email" type="email" placeholder="you@example.com" required />
          </label>
          <label>
            Password
            <input name="password" type="password" placeholder="Password" required />
          </label>
          <button className="primary-button" type="submit">
            {mode === "supabase" ? "Sign in with managed auth" : "Sign in to demo mode"}
          </button>
        </form>

        {error ? <div className="inline-alert danger">{error}</div> : null}

        <div className="demo-accounts">
          <h2>Sample accounts</h2>
          <p>Demo password: <code>{DEMO_PASSWORD}</code></p>
          {DEMO_USERS.map((user) => (
            <button
              className="secondary-button demo-user-button"
              key={user.id}
              onClick={() => onDemoLogin(user.email, DEMO_PASSWORD)}
              type="button"
            >
              <strong>{user.name}</strong>
              <span>
                {user.role} · {user.email}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

