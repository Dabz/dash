import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { getSession, listAccounts, logout } from "../lib/api";
import type { AccountConnection, SessionResponse } from "../types";

export function Layout() {
  const [session, setSession] = useState<SessionResponse>({ authenticated: false });
  const [account, setAccount] = useState<AccountConnection>();
  const routeLocation = useLocation();

  useEffect(() => {
    let active = true;
    getSession()
      .then(async (sessionData) => {
        if (!active) return;
        setSession(sessionData);
        if (sessionData.authenticated) {
          const accounts = await listAccounts();
          if (active) setAccount(accounts.accounts[0]);
        }
      })
      .catch(() => active && setSession({ authenticated: false }));
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className={`shell ${session.authenticated && account ? "dash-shell" : "public-shell"}`}>
      {session.authenticated && account ? (
        <>
          <aside className="dash-sidebar">
            <details className="account-menu">
              <summary className="account-switcher">
                <div className="cf-logo" aria-hidden="true"><NavIcon name="cloudflare" /></div>
                <strong>{account.accountName}</strong>
                <span className="nav-chevron">⌄</span>
              </summary>
              <div className="account-menu-panel">
                <button onClick={() => logout().then(() => location.assign("/"))}>Log out</button>
                <button onClick={() => logout().then(() => location.assign("/api/oauth/start"))}>Connect another account</button>
              </div>
            </details>
            <div className="quick-search"><NavIcon name="search" /><span>Quick search...</span><kbd>⌘K</kbd></div>
            <nav className="dash-nav" aria-label="Primary">
              <Link className={routeLocation.pathname === "/" ? "active" : ""} to="/"><NavIcon name="home" />Account home</Link>
              <Link className={routeLocation.pathname.startsWith("/recents") ? "active" : ""} to="/recents"><NavIcon name="clock" />Recents</Link>
              <div className="nav-section">Build</div>
              <Link className={routeLocation.pathname.startsWith("/applications") ? "active" : ""} to="/applications"><NavIcon name="compute" />Applications</Link>
              <Link className={routeLocation.pathname.startsWith("/audits") ? "active" : ""} to="/audits"><NavIcon name="activity" />Audits</Link>
              <Link className={routeLocation.pathname.startsWith("/recommendations") ? "active" : ""} to="/recommendations"><NavIcon name="sparkle" />Recommendations</Link>
              <div className="nav-section">Primitives</div>
              <details className="nav-group" open>
                <summary><span className="nav-label"><NavIcon name="ai" />AI</span><span className="nav-chevron">⌄</span></summary>
                <div className="nav-subitems">
                  <Link className={routeLocation.pathname.startsWith("/ai-gateway") ? "active" : ""} to="/ai-gateway">AI Gateway</Link>
                </div>
              </details>
              <details className="nav-group" open>
                <summary><span className="nav-label"><NavIcon name="database" />Storage & databases</span><span className="nav-chevron">⌄</span></summary>
                <div className="nav-subitems">
                  <Link className={routeLocation.pathname.startsWith("/kv") ? "active" : ""} to="/kv">Workers KV</Link>
                  <Link className={routeLocation.pathname.startsWith("/d1") ? "active" : ""} to="/d1">D1 SQLite Database</Link>
                </div>
              </details>
              <div className="nav-section">Manage account</div>
              <button className="nav-button" onClick={() => logout().then(() => location.assign("/"))}><NavIcon name="log-out" />Log out</button>
            </nav>
          </aside>
          <header className="dash-topbar">
            <div className="breadcrumbs"><span>Developer Platform</span><span>›</span><strong>DashDoctor</strong></div>
            <div className="top-actions"><span>✦ Ask AI</span><span>♟</span></div>
          </header>
        </>
      ) : null}
      <main>
        <div className="page-transition" key={routeLocation.pathname}>
          <Outlet context={session} />
        </div>
      </main>
    </div>
  );
}

function NavIcon({ name }: { name: "activity" | "ai" | "clock" | "cloudflare" | "compute" | "database" | "home" | "log-out" | "search" | "sparkle" }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {name === "activity" ? <><path d="M4 19h16" /><path d="M7 16V9" /><path d="M12 16V5" /><path d="M17 16v-4" /></> : null}
      {name === "ai" ? <><path d="M12 3l1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4L12 3Z" /><path d="M18 13l.9 2.1L21 16l-2.1.9L18 19l-.9-2.1L15 16l2.1-.9L18 13Z" /><path d="M6 14l.6 1.4L8 16l-1.4.6L6 18l-.6-1.4L4 16l1.4-.6L6 14Z" /></> : null}
      {name === "clock" ? <><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></> : null}
      {name === "cloudflare" ? <><path d="M7.5 15.5H17a3 3 0 0 0 .4-6 5 5 0 0 0-9.2-1.7A4 4 0 0 0 7.5 15.5Z" /><path d="M5.5 15.5h2" /></> : null}
      {name === "compute" ? <><rect x="5" y="5" width="14" height="14" rx="2" /><path d="M9 3v4" /><path d="M15 3v4" /><path d="M9 17v4" /><path d="M15 17v4" /><path d="M3 9h4" /><path d="M17 9h4" /><path d="M3 15h4" /><path d="M17 15h4" /></> : null}
      {name === "database" ? <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></> : null}
      {name === "home" ? <><path d="M4 11.5 12 5l8 6.5" /><path d="M6.5 10.5V19h11v-8.5" /><path d="M10 19v-5h4v5" /></> : null}
      {name === "log-out" ? <><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10" /><path d="M14 8l4 4-4 4" /><path d="M18 12H9" /></> : null}
      {name === "search" ? <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 4 4" /></> : null}
      {name === "sparkle" ? <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8L18 15Z" /></> : null}
    </svg>
  );
}
