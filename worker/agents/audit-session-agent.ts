import { Agent, callable } from "agents";
import type { AppEnv, ProgressEvent } from "../types";
import { createAuditRun, getAuditRun, setWorkflowInstance } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";

type AuditSessionState = {
  activeRunId?: string;
  accountId?: string;
  status: "idle" | "queued" | "running" | "completed" | "failed";
  progressPercent: number;
  currentPhase?: string;
  message?: string;
  findingsCount: number;
};

export class AuditSessionAgent extends Agent<AppEnv, AuditSessionState> {
  initialState: AuditSessionState = {
    status: "idle",
    progressPercent: 0,
    findingsCount: 0,
  };

  @callable()
  async startAudit(input: { userId: string; accountId: string; requestedModules?: string[] }) {
    const connection = await getConnectionForAccount(this.env, input.userId, input.accountId);
    if (!connection) throw new Error("Cloudflare account is not connected");

    const runId = await createAuditRun(this.env, {
      userId: input.userId,
      connectionId: connection.id,
      accountId: input.accountId,
    });
    const instance = await this.env.ACCOUNT_AUDIT_WORKFLOW.create({
      id: runId,
      params: {
        runId,
        userId: input.userId,
        connectionId: connection.id,
        accountId: input.accountId,
        requestedModules: input.requestedModules ?? ["limits", "security", "anti_patterns", "cost", "deployment"],
      },
    });
    await setWorkflowInstance(this.env, runId, instance.id);
    this.setState({
      activeRunId: runId,
      accountId: input.accountId,
      status: "queued",
      progressPercent: 0,
      currentPhase: "queued",
      message: "Audit has been queued",
      findingsCount: 0,
    });
    return { runId, workflowInstanceId: instance.id };
  }

  @callable()
  async refreshRun(input: { userId: string; accountId: string; runId: string }) {
    const run = await getAuditRun(this.env, input.userId, input.accountId, input.runId);
    if (!run) throw new Error("Audit run not found");
    const findings = Array.isArray(run.findings) ? run.findings : [];
    this.setState({
      activeRunId: input.runId,
      accountId: input.accountId,
      status: String(run.status) as AuditSessionState["status"],
      progressPercent: Number(run.progressPercent ?? 0),
      currentPhase: String(run.currentPhase ?? "unknown"),
      message: `Audit is ${String(run.status)}`,
      findingsCount: findings.length,
    });
    return run;
  }

  async applyProgress(progress: ProgressEvent) {
    this.setState({
      activeRunId: progress.runId,
      accountId: this.state.accountId,
      status: progress.status === "completed" || progress.status === "failed" || progress.status === "queued" || progress.status === "running" ? progress.status : "running",
      progressPercent: progress.progressPercent,
      currentPhase: progress.phase,
      message: progress.message,
      findingsCount: progress.findingsCount,
    });
    this.broadcast(JSON.stringify({ type: "progress", progress }));
  }
}
