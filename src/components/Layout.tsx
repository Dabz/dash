import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { LoadingButton } from "./LoadingButton";
import { getSession, listAccounts, listApplications, listProductInstances, logout } from "../lib/api";
import type { AccountConnection, Application, ProductInstance, SessionResponse } from "../types";
import type { ProductKind } from "../utils/productRoutes";

type NavSearchResult = { href: string; kind: "Application" | "D1" | "KV"; subtitle: string; title: string };
type BreadcrumbItem = { label: string; href?: string };

export function Layout() {
  const [session, setSession] = useState<SessionResponse>({ authenticated: false });
  const [account, setAccount] = useState<AccountConnection>();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchData, setSearchData] = useState<{ applications: Application[]; d1: ProductInstance[]; kv: ProductInstance[] }>({ applications: [], d1: [], kv: [] });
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

  useEffect(() => {
    if (!account) return;
    let active = true;
    Promise.all([
      listApplications(account.accountId),
      listProductInstances(account.accountId, "d1"),
      listProductInstances(account.accountId, "kv"),
    ]).then(([applicationData, d1Data, kvData]) => {
      if (!active) return;
      setSearchData({
        applications: applicationData.applications,
        d1: d1Data.instances.filter(isProductInstance),
        kv: kvData.instances.filter(isProductInstance),
      });
    }).catch(() => active && setSearchData({ applications: [], d1: [], kv: [] }));
    return () => { active = false; };
  }, [account]);

  const searchResults = useMemo(() => searchNavigation(searchQuery, searchData), [searchData, searchQuery]);
  const breadcrumbs = useMemo(() => buildBreadcrumbs(routeLocation.pathname, account, searchData), [account, routeLocation.pathname, searchData]);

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
                <LoadingButton onClick={() => logout().then(() => location.assign("/"))}>Log out</LoadingButton>
                <LoadingButton onClick={() => logout().then(() => location.assign("/api/oauth/start"))}>Connect another account</LoadingButton>
              </div>
            </details>
            <div className="quick-search"><NavIcon name="search" /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Quick search..." /><kbd>⌘K</kbd></div>
            {searchQuery.trim() ? <div className="nav-search-results">{searchResults.length ? searchResults.map((result) => <Link key={`${result.kind}:${result.href}`} to={result.href} onClick={() => setSearchQuery("")}><strong>{result.title}</strong><span>{result.kind} · {result.subtitle}</span></Link>) : <p>No applications, D1 databases, or KV namespaces found.</p>}</div> : null}
            <nav className="dash-nav" aria-label="Primary">
              <Link className={routeLocation.pathname === "/" ? "active" : ""} to="/"><NavIcon name="home" />Account home</Link>
              <Link className={routeLocation.pathname.startsWith("/recents") ? "active" : ""} to="/recents"><NavIcon name="clock" />Recents</Link>
              <div className="nav-section">Build</div>
              <Link className={routeLocation.pathname.startsWith("/applications") ? "active" : ""} to="/applications"><NavIcon name="compute" />Applications</Link>
              <Link className={routeLocation.pathname.startsWith("/source") ? "active" : ""} to="/source"><NavIcon name="source" />Source code</Link>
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
              <Link className={routeLocation.pathname.startsWith("/settings") ? "active" : ""} to="/settings"><NavIcon name="settings" />Account Settings</Link>
              <LoadingButton className="nav-button" onClick={() => logout().then(() => location.assign("/"))}><NavIcon name="log-out" />Log out</LoadingButton>
            </nav>
          </aside>
          <header className="dash-topbar">
            <Breadcrumbs items={breadcrumbs} />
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

function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {items.map((item, index) => (
        <Fragment key={`${item.href ?? item.label}:${index}`}>
          {index > 0 ? <span aria-hidden="true">›</span> : null}
          {item.href && index < items.length - 1 ? <Link to={item.href}>{item.label}</Link> : <strong>{item.label}</strong>}
        </Fragment>
      ))}
    </nav>
  );
}

function buildBreadcrumbs(pathname: string, account: AccountConnection | undefined, data: { applications: Application[]; d1: ProductInstance[]; kv: ProductInstance[] }): BreadcrumbItem[] {
  const parts = pathname.split("/").filter(Boolean);
  if (!parts.length) return [{ label: "DashDoctor" }];

  const root: BreadcrumbItem[] = [{ label: "DashDoctor", href: "/" }];
  if (parts[0] === "accounts") {
    if (parts.length === 1) return [...root, { label: "Accounts" }];
    const accountId = parts[1];
    const accountLabel = account?.accountId === accountId ? account.accountName : "Account";
    const accountItems: BreadcrumbItem[] = [...root, { label: "Accounts", href: "/accounts" }, { label: accountLabel, href: `/accounts/${accountId}` }];
    return topicBreadcrumbs(accountItems, parts.slice(2), `/accounts/${accountId}`, data);
  }

  return topicBreadcrumbs(root, parts, "", data);
}

function topicBreadcrumbs(base: BreadcrumbItem[], parts: string[], prefix: string, data: { applications: Application[]; d1: ProductInstance[]; kv: ProductInstance[] }): BreadcrumbItem[] {
  if (!parts.length) return base.map((item, index) => index === base.length - 1 ? { label: item.label } : item);
  const section = parts[0];

  if (section === "applications") return applicationBreadcrumbs(base, parts, prefix, data);
  if (section === "source") return [...base, { label: "Source code" }];
  if (section === "audits") return auditBreadcrumbs(base, parts, prefix);
  if (section === "recommendations" || section === "findings") return [...base, { label: "Recommendations" }];
  if (section === "recents") return [...base, { label: "Recents" }];
  if (section === "limits") return [...base, { label: "Limits" }];
  if (section === "checks") return [...base, { label: "Checks" }];
  if (section === "settings") return [...base, { label: "Account Settings" }];
  if (section === "login") return [...base, { label: "Login" }];
  if (isProductListSection(section)) return [...base, { label: productSectionLabel(section) }];
  return [...base, { label: titleize(section) }];
}

function applicationBreadcrumbs(base: BreadcrumbItem[], parts: string[], prefix: string, data: { applications: Application[]; d1: ProductInstance[]; kv: ProductInstance[] }): BreadcrumbItem[] {
  const applicationsHref = `${prefix}/applications`;
  if (parts.length === 1) return [...base, { label: "Applications" }];

  const applicationId = parts[1];
  const application = data.applications.find((candidate) => candidate.id === applicationId);
  const applicationHref = `${applicationsHref}/${applicationId}`;
  const items: BreadcrumbItem[] = [...base, { label: "Applications", href: applicationsHref }, { label: application?.name ?? "Application", href: applicationHref }];

  if (parts.length === 2) return items.map((item, index) => index === items.length - 1 ? { label: item.label } : item);
  if (parts[2] === "source") return [...items, { label: "Source audit" }];
  if (isApplicationProductSection(parts[2])) {
    const product = parts[2];
    const resourceId = parts[3];
    const productHref = productListHref(product, prefix);
    const productItem: BreadcrumbItem = productHref ? { label: productSectionLabel(product), href: productHref } : { label: productSectionLabel(product) };
    if (!resourceId) return [...items, { label: productItem.label }];
    return [...items, productItem, { label: resourceLabel(product, resourceId, application, data) }];
  }
  return [...items, { label: titleize(parts[2]) }];
}

function auditBreadcrumbs(base: BreadcrumbItem[], parts: string[], prefix: string): BreadcrumbItem[] {
  const auditsHref = `${prefix}/audits`;
  if (parts.length === 1) return [...base, { label: "Audits" }];
  if (parts[1] === "new") return [...base, { label: "Audits", href: auditsHref }, { label: "New audit" }];
  return [...base, { label: "Audits", href: auditsHref }, { label: "Audit report" }];
}

function resourceLabel(product: ProductKind | "d1", resourceId: string, application: Application | undefined, data: { d1: ProductInstance[]; kv: ProductInstance[] }) {
  const fromApplication = application?.resources.find((resource) => resource.resourceId === resourceId || resource.id === resourceId);
  if (fromApplication) return fromApplication.bindingName ?? fromApplication.resourceName;
  if (product === "d1") return data.d1.find((database) => database.resourceId === resourceId || database.id === resourceId)?.resourceName ?? "D1 database";
  if (product === "kv") return data.kv.find((namespace) => namespace.resourceId === resourceId || namespace.id === resourceId)?.resourceName ?? "KV namespace";
  return productSectionLabel(product);
}

function productListHref(product: ProductKind | "d1", prefix: string) {
  if (["d1", "kv", "ai-gateway"].includes(product)) return `${prefix}/${product}`;
  return undefined;
}

function isProductListSection(section: string): section is ProductKind | "d1" {
  return isApplicationProductSection(section) || section === "d1";
}

function isApplicationProductSection(section: string): section is ProductKind | "d1" {
  return ["d1", "kv", "ai", "ai-gateway", "vectorize", "durable-objects"].includes(section);
}

function productSectionLabel(product: ProductKind | "d1") {
  if (product === "d1") return "D1 SQLite Database";
  if (product === "kv") return "Workers KV";
  if (product === "ai") return "Workers AI";
  if (product === "ai-gateway") return "AI Gateway";
  if (product === "vectorize") return "Vectorize";
  return "Durable Objects";
}

function titleize(value: string) {
  return value.split("-").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function isProductInstance(value: unknown): value is ProductInstance {
  return typeof value === "object" && value !== null && "applicationId" in value;
}

function searchNavigation(query: string, data: { applications: Application[]; d1: ProductInstance[]; kv: ProductInstance[] }) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const results: NavSearchResult[] = [];
  for (const application of data.applications) {
    if (matches(normalized, [application.name, application.primaryWorkerName])) results.push({ kind: "Application", title: application.name, subtitle: application.primaryWorkerName, href: `/applications/${application.id}` });
  }
  for (const database of data.d1) {
    if (matches(normalized, [database.resourceName, database.resourceId, database.applicationName, database.bindingName])) results.push({ kind: "D1", title: database.resourceName, subtitle: database.applicationName, href: `/applications/${database.applicationId}/d1/${database.resourceId}` });
  }
  for (const namespace of data.kv) {
    if (matches(normalized, [namespace.resourceName, namespace.resourceId, namespace.applicationName, namespace.bindingName])) results.push({ kind: "KV", title: namespace.resourceName, subtitle: namespace.applicationName, href: `/applications/${namespace.applicationId}/kv/${namespace.resourceId}` });
  }
  return results.slice(0, 8);
}

function matches(query: string, values: Array<string | undefined>) {
  return values.some((value) => value?.toLowerCase().includes(query));
}

function NavIcon({ name }: { name: "activity" | "ai" | "clock" | "cloudflare" | "compute" | "database" | "home" | "log-out" | "search" | "settings" | "source" | "sparkle" }) {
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
      {name === "settings" ? <><circle cx="12" cy="12" r="3" /><path d="M12 3v2" /><path d="M12 19v2" /><path d="M4.2 4.2 5.6 5.6" /><path d="m18.4 18.4 1.4 1.4" /><path d="M3 12h2" /><path d="M19 12h2" /><path d="m4.2 19.8 1.4-1.4" /><path d="m18.4 5.6 1.4-1.4" /></> : null}
      {name === "source" ? <><path d="M7 4h7l4 4v12H7z" /><path d="M14 4v5h5" /><path d="M9.5 13.5 8 15l1.5 1.5" /><path d="M15.5 13.5 17 15l-1.5 1.5" /><path d="m13 13-1 4" /></> : null}
      {name === "sparkle" ? <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8L18 15Z" /></> : null}
    </svg>
  );
}
