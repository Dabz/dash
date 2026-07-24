import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listAccounts } from "../lib/api";
import type { AccountConnection } from "../types";
import { EmptyState, StatusCard } from "../components/LoadingStates";

export function Accounts() {
  const [accounts, setAccounts] = useState<AccountConnection[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    listAccounts().then((data) => setAccounts(data.accounts)).finally(() => setLoading(false));
  }, []);
  if (loading) return <StatusCard title="Loading accounts" />;
  if (!accounts.length) return <EmptyState title="No connected accounts" cta="Connect Cloudflare" href="/api/oauth/start" />;
  return (
    <section>
      <div className="section-heading"><h1>Connected accounts</h1><p>Select an account to inspect usage, risks, and recommendations.</p></div>
      <div className="grid cards">
        {accounts.map((account) => <article className="card account-card" key={account.accountId}><span>Cloudflare account</span><strong>{account.accountName}</strong><small>{account.scopes.length} granted scopes</small><div className="actions compact"><Link className="secondary" to={`/accounts/${account.accountId}`}>Open</Link><Link className="secondary" to={`/accounts/${account.accountId}/settings`}>Settings</Link></div></article>)}
      </div>
    </section>
  );
}
