import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { getAgentByName } from "agents";
import type { AppEnv, AuditFacts, AuditFinding, AuditWorkflowInput, ProgressEvent } from "../types";
import { collectAccountFacts } from "../cloudflare/collectors/account";
import { getAccessToken } from "../auth/oauth";
import { evaluateRules } from "../audit/rule-engine";
import { persistApplications, replaceFindings, updateRun, upsertModule, writeReportArtifact, writeSummary } from "../audit/repository";
import { auditSessionAgentName } from "../agents/names";
import { downloadAndStoreWorkerSources } from "../source-audit/worker-source";

export class AccountAuditWorkflow extends WorkflowEntrypoint<AppEnv, AuditWorkflowInput> {
  async run(event: Readonly<WorkflowEvent<AuditWorkflowInput>>, step: WorkflowStep) {
    const input = event.payload;
    const progress = (phase: string, module: string, progressPercent: number, message: string, findingsCount = 0): ProgressEvent => ({
      runId: input.runId,
      phase,
      module,
      status: "running",
      progressPercent,
      message,
      findingsCount,
    });

    try {
      await step.do("initialize_run", async () => {
        await updateRun(this.env, input.runId, "running", "initialize_run", 5);
        await upsertModule(this.env, input.runId, "account", "running", 5);
        const event = progress("initialize_run", "account", 5, "Preparing account audit");
        await notifyAgent(this.env, input, event);
        return event;
      });

      const token = await step.do("load_access_token", async () => getAccessToken(this.env, input.connectionId));

      const factsJson = await step.do("collect_account_configuration", async () => {
        await updateRun(this.env, input.runId, "running", "collect_account_configuration", 25);
        await upsertModule(this.env, input.runId, "security", "running", 25);
        await upsertModule(this.env, input.runId, "deployment", "running", 25);
        await notifyAgent(this.env, input, progress("collect_account_configuration", "security", 25, "Collecting zones, DNS, security settings, and Workers configuration"));
        return JSON.stringify(await collectAccountFacts(token, input.accountId));
      });
      const facts = JSON.parse(factsJson) as AuditFacts;

      const findingsJson = await step.do("run_rules", async () => {
        await updateRun(this.env, input.runId, "running", "run_rules", 70);
        await notifyAgent(this.env, input, progress("run_rules", "recommendations", 70, "Evaluating deterministic audit rules"));
        const evaluated = await evaluateRules(input.runId, facts);
        return JSON.stringify(evaluated);
      });
      const findings = JSON.parse(findingsJson) as AuditFinding[];
      const applicationsJson = await step.do("persist_applications", async () => {
        await updateRun(this.env, input.runId, "running", "persist_applications", 78);
        await notifyAgent(this.env, input, progress("persist_applications", "applications", 78, "Persisting discovered applications and resource graph", findings.length));
        const persisted = await persistApplications(this.env, input.accountId, facts.applications);
        return JSON.stringify(persisted);
      });
      const applications = JSON.parse(applicationsJson) as typeof facts.applications;

      const sourceSnapshotsJson = await step.do("download_worker_source", async () => {
        await updateRun(this.env, input.runId, "running", "download_worker_source", 82);
        await notifyAgent(this.env, input, progress("download_worker_source", "source_code", 82, "Downloading Worker source code from Cloudflare", findings.length));
        return JSON.stringify(await downloadAndStoreWorkerSources(this.env, token, input.accountId, applications));
      });
      const workerSourceSnapshots = JSON.parse(sourceSnapshotsJson) as Array<{ status: "stored" | "failed"; workerName: string; filesCount?: number; error?: string }>;

      const summaryJson = await step.do("score_results", async () => {
        const bySeverity = findings.reduce<Record<string, number>>((acc, finding) => {
          acc[finding.severity] = (acc[finding.severity] ?? 0) + 1;
          return acc;
        }, {});
        const byCategory = findings.reduce<Record<string, number>>((acc, finding) => {
          acc[finding.category] = (acc[finding.category] ?? 0) + 1;
          return acc;
        }, {});
        const score = Math.max(0, 100 - (bySeverity.critical ?? 0) * 25 - (bySeverity.high ?? 0) * 15 - (bySeverity.medium ?? 0) * 7 - (bySeverity.low ?? 0) * 3);
        const severityRank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
        const topActions = findings
          .filter((finding) => finding.severity !== "info")
          .sort((a, b) => (severityRank[a.severity] ?? 5) - (severityRank[b.severity] ?? 5))
          .slice(0, 6)
          .map((finding) => ({
            title: finding.title,
            severity: finding.severity,
            category: finding.category,
            resourceName: finding.resourceName,
            recommendation: finding.recommendation,
          }));
        return JSON.stringify({
          score,
          findingsCount: findings.length,
          bySeverity,
          byCategory,
          topActions,
          applications,
          applicationsScanned: applications.length,
          d1Databases: facts.d1Databases,
          kvNamespaces: facts.kvNamespaces,
          aiBindings: facts.aiBindings,
          aiGateways: facts.aiGateways,
          vectorizeIndexes: facts.vectorizeIndexes,
          durableObjects: facts.durableObjects,
          zonesScanned: facts.zones.length,
          workersScanned: facts.workers.length,
          workerSourceSnapshots,
          workerSourceSnapshotsStored: workerSourceSnapshots.filter((snapshot) => snapshot.status === "stored").length,
          usageGraphs: facts.usageGraphs,
          limitCards: facts.limitCards,
          errorAnalytics: facts.errorAnalytics,
          bestPractices: facts.bestPractices,
          visibility: facts.visibility,
        });
      });
      const summary = JSON.parse(summaryJson) as Record<string, unknown> & { byCategory: Record<string, number> };

      await step.do("write_report", async () => {
        await replaceFindings(this.env, input.runId, findings);
        await writeSummary(this.env, input.runId, summary);
        await writeReportArtifact(this.env, input.runId, JSON.stringify({ summary, findings }, null, 2));
        await notifyAgent(this.env, input, progress("write_report", "report", 90, "Writing report and recommendations", findings.length));
        await upsertModule(this.env, input.runId, "limits", "complete", 100, summary.byCategory as Record<string, unknown>);
        await upsertModule(this.env, input.runId, "security", "complete", 100, summary.byCategory as Record<string, unknown>);
        await upsertModule(this.env, input.runId, "anti_patterns", "complete", 100, summary.byCategory as Record<string, unknown>);
        await upsertModule(this.env, input.runId, "cost", "complete", 100, summary.byCategory as Record<string, unknown>);
        await upsertModule(this.env, input.runId, "deployment", "complete", 100, summary.byCategory as Record<string, unknown>);
      });

      await step.do("finalize_run", async () => {
        await updateRun(this.env, input.runId, "completed", "completed", 100);
        const event = progress("completed", "report", 100, "Audit completed", findings.length);
        await notifyAgent(this.env, input, { ...event, status: "completed" });
        return event;
      });

      return { runId: input.runId, summary };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown workflow error";
      await updateRun(this.env, input.runId, "failed", "failed", 100, message);
      throw error;
    }
  }
}

async function notifyAgent(env: AppEnv, input: AuditWorkflowInput, progress: ProgressEvent) {
  try {
    const agent = await getAgentByName(env.AUDIT_SESSION_AGENT, auditSessionAgentName(input.userId, input.accountId));
    await agent.applyProgress(progress);
  } catch (error) {
    console.warn("agent_progress_notify_failed", { runId: input.runId, error: error instanceof Error ? error.message : "unknown" });
  }
}
