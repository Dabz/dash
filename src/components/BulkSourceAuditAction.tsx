import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { auditDiscoveredSources, getSession, listSourceUploads } from "../lib/api";
import { LoadingButton } from "./LoadingButton";

export function BulkSourceAuditAction({ accountId, label = "Audit all discovered source" }: { accountId: string; label?: string }) {
  const [csrfToken, setCsrfToken] = useState<string>();
  const [auditableCount, setAuditableCount] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  const loadCoverage = useCallback(() => listSourceUploads(accountId).then((data) => {
    const latestUploadByApplication = new Map<string, string>();
    for (const upload of data.uploads) {
      if (!latestUploadByApplication.has(upload.applicationId)) latestUploadByApplication.set(upload.applicationId, upload.status);
    }
    const discoveredApplicationIds = new Set(data.discoveredSources.map((source) => source.applicationId));
    const count = Array.from(discoveredApplicationIds).filter((applicationId) => !["completed", "queued", "running"].includes(latestUploadByApplication.get(applicationId) ?? "")).length;
    setAuditableCount(count);
  }), [accountId]);

  useEffect(() => { getSession().then((session) => setCsrfToken(session.csrfToken)).catch(() => setCsrfToken(undefined)); }, []);
  useEffect(() => { loadCoverage().catch(() => setAuditableCount(0)); }, [loadCoverage]);

  if (!auditableCount && !message) return null;
  return <><div className="bulk-source-action"><LoadingButton className="primary" loading={pending} disabled={!csrfToken || !auditableCount} onClick={() => setShowModal(true)}>{label}</LoadingButton>{message ? <p className="form-help">{message} {message.includes("expired") ? <a href="/api/oauth/start">Log in again</a> : null}</p> : null}</div>{showModal ? <BulkSourcePricingModal count={auditableCount} onClose={() => setShowModal(false)} onAccept={() => { if (!csrfToken) return; setShowModal(false); setPending(true); setMessage(""); return auditDiscoveredSources(accountId, csrfToken).then((result) => { setMessage(`Started ${result.started.length} source audit${result.started.length === 1 ? "" : "s"}. ${result.skipped.length ? `${result.skipped.length} skipped.` : ""}`.trim()); return loadCoverage(); }).catch((error) => setMessage(error instanceof Error && error.message === "token_expired" ? "Your Cloudflare token expired." : "Source audits could not be started.")).finally(() => setPending(false)); }} /> : null}</>;
}

function BulkSourcePricingModal({ count, onAccept, onClose }: { count: number; onAccept: () => void | Promise<void>; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className="badge medium">AI cost notice</span><h2>Audit all discovered source?</h2><p>This will start source-code audits for {count} discovered application{count === 1 ? "" : "s"} using Cloudflare Workers AI in your connected Cloudflare account.</p><p>Workers AI usage can incur Cloudflare charges depending on your plan, free allocation, and current usage. Continue only if you accept those potential costs.</p><div className="actions compact"><LoadingButton className="primary" onClick={onAccept}>Accept pricing risk and start</LoadingButton><button className="secondary" onClick={onClose}>Cancel</button></div></section></div>, document.body);
}
