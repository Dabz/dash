import { Link } from "react-router";
import type { AuditRun } from "../types";

export function AuditRow({ audit, accountId, primary = false }: { audit: AuditRun; accountId: string; primary?: boolean }) {
  return <Link className="audit-row" to={primary ? `/audits/${audit.id}` : `/accounts/${accountId}/audits/${audit.id}`}><span>{audit.status}</span><strong>{audit.currentPhase}</strong><small>{audit.createdAt}</small></Link>;
}
