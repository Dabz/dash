import type { AuditFinding, FindingCategory, FindingConfidence, FindingSeverity } from "../types";
import { newId, nowIso } from "../lib/ids";
import { sha256Base64Url } from "../auth/crypto";

type FindingInput = {
  auditRunId: string;
  moduleKey: string;
  category: FindingCategory;
  severity: FindingSeverity;
  confidence?: FindingConfidence;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
  docsUrl?: string;
};

export async function makeFinding(input: FindingInput): Promise<AuditFinding> {
  const fingerprint = await sha256Base64Url([
    input.category,
    input.moduleKey,
    input.resourceType,
    input.resourceId,
    input.title,
  ].join("|"));
  return {
    id: newId("fnd"),
    auditRunId: input.auditRunId,
    moduleKey: input.moduleKey,
    category: input.category,
    severity: input.severity,
    confidence: input.confidence ?? "high",
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    resourceName: input.resourceName,
    title: input.title,
    description: input.description,
    evidence: input.evidence,
    recommendation: input.recommendation,
    docsUrl: input.docsUrl,
    fingerprint,
    createdAt: nowIso(),
  };
}
