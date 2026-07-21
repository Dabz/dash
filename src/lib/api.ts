import type { AccountConnection, AIGatewayProductInstance, Application, AuditRun, Finding, ProductInstance, SessionResponse, SourceAuditFinding, SourceFile, SourceUpload, SourceUploadListItem } from "../types";

export async function api<T>(path: string, init: RequestInit = {}) {
  const response = await fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return (await response.json()) as T;
}

export function getSession() {
  return api<SessionResponse>("/api/session");
}

export function listAccounts() {
  return api<{ accounts: AccountConnection[] }>("/api/accounts");
}

export function getAccount(accountId: string) {
  return api<{ account: AccountConnection }>(`/api/accounts/${accountId}`);
}

export function listAudits(accountId: string) {
  return api<{ audits: AuditRun[] }>(`/api/accounts/${accountId}/audits`);
}

export function listApplications(accountId: string) {
  return api<{ applications: Application[] }>(`/api/accounts/${accountId}/applications`);
}

export function getApplication(accountId: string, applicationId: string) {
  return api<{ application: Application; audits: AuditRun[]; findings: Finding[] }>(`/api/accounts/${accountId}/applications/${applicationId}`);
}

export function getApplicationSource(accountId: string, applicationId: string) {
  return api<{ upload: SourceUpload | null; files: SourceFile[]; findings: SourceAuditFinding[] }>(`/api/accounts/${accountId}/applications/${applicationId}/source`);
}

export function listSourceUploads(accountId: string) {
  return api<{ uploads: SourceUploadListItem[] }>(`/api/accounts/${accountId}/source`);
}

export function uploadApplicationSource(accountId: string, applicationId: string, body: FormData, csrfToken: string) {
  return fetch(`/api/accounts/${accountId}/applications/${applicationId}/source`, { method: "POST", headers: { "x-csrf-token": csrfToken }, body }).then(async (response) => {
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return await response.json() as { upload: { id: string; status: string }; filesCount: number };
  });
}

export function cancelApplicationSourceAudit(accountId: string, applicationId: string, csrfToken: string) {
  return api<{ upload: { id: string; status: string } }>(`/api/accounts/${accountId}/applications/${applicationId}/source`, { method: "DELETE", headers: { "x-csrf-token": csrfToken } });
}

export function listProductInstances(accountId: string, product: "ai-gateway" | "d1" | "kv") {
  return api<{ product: string; instances: Array<ProductInstance | AIGatewayProductInstance> }>(`/api/accounts/${accountId}/products/${product}`);
}

export function getAudit(accountId: string, runId: string) {
  return api<{ audit: AuditRun }>(`/api/accounts/${accountId}/audits/${runId}`);
}

export function deleteAudit(accountId: string, runId: string, csrfToken: string) {
  return api<{ ok: boolean }>(`/api/accounts/${accountId}/audits/${runId}`, {
    method: "DELETE",
    headers: { "x-csrf-token": csrfToken },
  });
}

export function startAudit(accountId: string, csrfToken: string) {
  return api<{ runId: string; workflowInstanceId: string }>(`/api/accounts/${accountId}/audits`, {
    method: "POST",
    headers: { "x-csrf-token": csrfToken },
    body: JSON.stringify({ requestedModules: ["limits", "security", "anti_patterns", "cost", "deployment"] }),
  });
}

export function listFindings(accountId: string) {
  return api<{ findings: Finding[] }>(`/api/accounts/${accountId}/findings`);
}

export function disconnectAccount(accountId: string, csrfToken: string) {
  return api<{ ok: boolean }>(`/api/accounts/${accountId}/connection`, {
    method: "DELETE",
    headers: { "x-csrf-token": csrfToken },
  });
}

export function logout() {
  return api<{ ok: boolean }>("/api/logout", { method: "POST" });
}
