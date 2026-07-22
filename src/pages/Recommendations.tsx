import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { EmptyState, StatusCard } from "../components/LoadingStates";
import { Findings } from "../components/ReportComponents";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { listApplications, listFindings, listSourceUploads } from "../lib/api";
import type { Application, Finding, SourceUploadListItem } from "../types";

export function FindingsPage() {
  const { accountId = "" } = useParams();
  const [findings, setFindings] = useState<Finding[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  useEffect(() => { listFindings(accountId).then((data) => setFindings(data.findings)); listApplications(accountId).then((data) => setApplications(data.applications)).catch(() => setApplications([])); }, [accountId]);
  return <section><div className="section-heading"><h1>Findings</h1><p>Recurring recommendations across audit history.</p></div><Findings findings={findings} applications={applications} accountId={accountId} /></section>;
}

export function PrimaryRecommendationsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading recommendations" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <RecommendationsForAccount accountId={primary.account.accountId} />;
}

function RecommendationsForAccount({ accountId }: { accountId: string }) {
  const [findings, setFindings] = useState<Finding[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [sourceUploads, setSourceUploads] = useState<SourceUploadListItem[]>([]);
  useEffect(() => { listFindings(accountId).then((data) => setFindings(data.findings)).catch(() => setFindings([])); listApplications(accountId).then((data) => setApplications(data.applications)).catch(() => setApplications([])); listSourceUploads(accountId).then((data) => setSourceUploads(data.uploads)).catch(() => setSourceUploads([])); }, [accountId]);
  const missingSourceApps = applications.filter((application) => !sourceUploads.some((upload) => upload.applicationId === application.id && upload.status === "completed"));
  return <section><div className="section-heading"><h1>Recommendations</h1><p>Recommendations from account audits and completed source code reviews for this Cloudflare account.</p></div>{missingSourceApps.length ? <div className="notice-banner"><strong>Source code audit coverage is incomplete</strong><p>{missingSourceApps.length} application{missingSourceApps.length === 1 ? "" : "s"} do not have completed source code audits: {missingSourceApps.map((application) => application.name).join(", ")}.</p></div> : null}<Findings findings={findings} applications={applications} accountId={accountId} primary /></section>;
}
