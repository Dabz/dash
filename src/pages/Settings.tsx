import { useEffect, useState } from "react";
import { LoadingButton } from "../components/LoadingButton";
import { disconnectAccount, getSession, listAccounts } from "../lib/api";
import type { AccountConnection, SessionResponse } from "../types";

export function Settings() {
  const [session, setSession] = useState<SessionResponse>();
  const [accounts, setAccounts] = useState<AccountConnection[]>([]);
  useEffect(() => { getSession().then(setSession); listAccounts().then((data) => setAccounts(data.accounts)).catch(() => setAccounts([])); }, []);
  return <section><div className="section-heading"><h1>Settings</h1><p>User: {session?.user?.name ?? session?.user?.email ?? session?.userId ?? "not signed in"}</p></div><div className="card"><h2>Connected accounts</h2>{accounts.map((account) => <div className="settings-row" key={account.accountId}><span>{account.accountName}</span><LoadingButton disabled={!session?.csrfToken} onClick={() => { if (!session?.csrfToken) return; return disconnectAccount(account.accountId, session.csrfToken).then(() => location.reload()); }}>Disconnect</LoadingButton></div>)}</div></section>;
}
