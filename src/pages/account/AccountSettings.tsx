import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { LoadingButton } from "../../components/LoadingButton";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { deleteAccount, getAccount, getSession } from "../../lib/api";
import type { AccountConnection, SessionResponse } from "../../types";

export function AccountSettingsPage() {
  const { accountId = "" } = useParams();
  return <AccountSettingsForAccount accountId={accountId} />;
}

export function PrimaryAccountSettingsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading account settings" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <AccountSettingsForAccount accountId={primary.account.accountId} primary />;
}

function AccountSettingsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [account, setAccount] = useState<AccountConnection>();
  const [session, setSession] = useState<SessionResponse>();
  const [notFound, setNotFound] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    getSession().then(setSession).catch(() => setSession({ authenticated: false }));
    getAccount(accountId).then((data) => setAccount(data.account)).catch(() => setNotFound(true));
  }, [accountId]);

  if (notFound) return <EmptyState title="Account not found" cta="Manage accounts" href="/accounts" />;
  if (!account) return <StatusCard title="Loading account settings" />;

  return (
    <section>
      <div className="section-heading split">
        <div><h1>Account Settings</h1><p>Read-only connection information for {account.accountName}.</p></div>
        <Link className="secondary" to={primary ? "/" : `/accounts/${account.accountId}`}>Back to account</Link>
      </div>
      <div className="card account-settings-card">
        <h2>Account information</h2>
        <SettingsDetails rows={[
          ["Cloudflare account name", account.accountName],
          ["Cloudflare account ID", account.accountId],
          ["Token expires", account.tokenExpiresAt ? formatDateTime(account.tokenExpiresAt) : "Not provided"],
          ["Granted scopes", `${account.scopes.length} scopes`],
        ]} />
        <div className="scope-list" aria-label="Granted scopes">{account.scopes.map((scope) => <code key={scope}>{scope}</code>)}</div>
      </div>
      <div className="card danger-zone">
        <div><h2>Delete account</h2><p>Deletes this account from DashDoctor, including its connection, local audits, findings, discovered applications, resources, and source uploads. This does not delete anything in Cloudflare.</p></div>
        <LoadingButton className="danger" disabled={!session?.csrfToken} onClick={() => {
          if (!session?.csrfToken) return;
          const confirmed = confirm(`Delete ${account.accountName} from DashDoctor? This removes local audits, applications, findings, source uploads, and the OAuth connection. This does not delete the Cloudflare account.`);
          if (!confirmed) return;
          return deleteAccount(account.accountId, session.csrfToken).then(() => navigate("/"));
        }}>Delete account</LoadingButton>
      </div>
    </section>
  );
}

function SettingsDetails({ rows }: { rows: Array<[string, string]> }) {
  return <div className="settings-details">{rows.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}
