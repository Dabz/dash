import type { Application, Finding } from "../types";

export type ApplicationRecommendationCounts = Record<string, { total: number; highOrMore: number }>;

export function buildApplicationRecommendationCounts(applications: Application[], findings: Finding[]): ApplicationRecommendationCounts {
  const counts: ApplicationRecommendationCounts = {};
  for (const application of applications) {
    const applicationFindings = findings.filter((finding) => applicationHasFinding(application, finding));
    counts[application.id] = {
      total: applicationFindings.length,
      highOrMore: applicationFindings.filter((finding) => ["critical", "high"].includes(finding.severity)).length,
    };
  }
  return counts;
}

function applicationHasFinding(application: Application, finding: Finding) {
  if (finding.resourceType === "worker" && finding.resourceName === application.primaryWorkerName) return true;
  return application.resources.some((resource) => resource.resourceId === finding.resourceId || resource.resourceName === finding.resourceName);
}
