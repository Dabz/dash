import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { AppEnv, SourceAuditWorkflowInput } from "../types";
import { getSourceUpload, getSourceUploadFiles, isSourceUploadCancelled, replaceSourceAuditFindings, replaceSourceAuditGlobalFindings, updateSourceUploadStatus, writeSourceUploadFiles } from "../audit/repository";
import { getAccessToken } from "../auth/oauth";
import { reviewSource } from "../source-audit/reviewer";
import { sourceFilesFromGitUrl } from "../source-audit/upload";

export class SourceAuditWorkflow extends WorkflowEntrypoint<AppEnv, SourceAuditWorkflowInput> {
  async run(event: WorkflowEvent<SourceAuditWorkflowInput>, step: WorkflowStep) {
    const input = event.payload;
    try {
      await step.do("mark_running", () => updateSourceUploadStatus(this.env, input.uploadId, "running", 5, "Starting source audit"));
      const files = await step.do("load_source", async () => {
        await updateSourceUploadStatus(this.env, input.uploadId, "running", 20, "Loading source files");
        let loadedFiles = await getSourceUploadFiles(this.env, input.uploadId);
        const upload = await getSourceUpload(this.env, input.uploadId);
        if (!loadedFiles.length && upload?.gitUrl) {
          await updateSourceUploadStatus(this.env, input.uploadId, "running", 35, "Fetching Git repository archive");
          loadedFiles = await sourceFilesFromGitUrl(upload.gitUrl);
          await writeSourceUploadFiles(this.env, input.uploadId, loadedFiles);
        }
        return loadedFiles;
      });
      const findingsJson = await step.do("review_source", async () => {
        if (await isSourceUploadCancelled(this.env, input.uploadId)) return JSON.stringify([]);
        await updateSourceUploadStatus(this.env, input.uploadId, "running", 25, "Reviewing source architecture with AI");
        const accessToken = await getAccessToken(this.env, input.connectionId);
        return JSON.stringify(await reviewSource(files, {
          accountId: input.accountId,
          accessToken,
          model: input.model,
          isCancelled: () => isSourceUploadCancelled(this.env, input.uploadId),
          onProgress: (message, progress) => updateSourceUploadStatus(this.env, input.uploadId, "running", progress, message),
        }));
      });
      const findings = JSON.parse(findingsJson) as Array<{ severity: string; category: string; filePath?: string; title: string; description: string; evidence: Record<string, unknown>; recommendation: string }>;
      await step.do("write_findings", async () => {
        if (await isSourceUploadCancelled(this.env, input.uploadId)) return;
        await updateSourceUploadStatus(this.env, input.uploadId, "running", 90, "Writing source findings");
        await replaceSourceAuditFindings(this.env, input.uploadId, input.applicationId, findings);
        await replaceSourceAuditGlobalFindings(this.env, input.accountId, input.uploadId, input.applicationId, findings);
        await updateSourceUploadStatus(this.env, input.uploadId, "completed", 100, "Completed");
      });
    } catch (error) {
      await updateSourceUploadStatus(this.env, input.uploadId, "failed", 100, error instanceof Error ? error.message : "Source audit failed");
      throw error;
    }
  }
}
