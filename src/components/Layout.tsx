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
    <div className="shell">
      <div className="atmosphere" aria-hidden="true"><span className="sun" /><span className="cloud cloud-a" /><span className="cloud cloud-b" /><span className="bird bird-a" /><span className="bird bird-b" /></div>
      {session.authenticated && account ? (
        <header className="topbar">
          <Link to="/" className="brand">{account.accountName}</Link>
          <nav>
            <Link to="/">Overview</Link>
            <Link to="/applications">Applications</Link>
            <Link to="/limits">Limits</Link>
            <Link to="/recommendations">Recommendations</Link>
            <Link to="/audits">Audits</Link>
            <button className="link-button" onClick={() => logout().then(() => location.assign("/"))}>Log out</button>
          </nav>
        </header>
      ) : null}
      <main>
        <div className="page-transition" key={routeLocation.pathname}>
          <Outlet context={session} />
        </div>
      </main>
    </div>
  );
}
