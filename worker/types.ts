import type { AuditSessionAgent } from "./agents/audit-session-agent";

export type AppEnv = Env & {
  DB: D1Database;
  AUDIT_ARTIFACTS: R2Bucket;
  AI: Ai;
  AUDIT_SESSION_AGENT: DurableObjectNamespace<AuditSessionAgent>;
  ACCOUNT_AUDIT_WORKFLOW: Workflow<AuditWorkflowInput>;
  DOCTOR_OAUTH_CLIENT_ID: string;
  DOCTOR_OAUTH_CLIENT_SECRET: string;
  DOCTOR_SESSION_SIGNING_KEY: string;
  DOCTOR_TOKEN_ENCRYPTION_KEY: string;
  ENVIRONMENT: string;
};

export type AuditStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ModuleStatus = "queued" | "running" | "complete" | "partial" | "failed" | "not_authorized" | "not_applicable";
export type FindingCategory = "limits" | "security" | "anti-patterns" | "cost" | "deployment";
export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";
export type FindingConfidence = "high" | "medium" | "low";

export type AuditWorkflowInput = {
  runId: string;
  userId: string;
  connectionId: string;
  accountId: string;
  requestedModules: string[];
};

export type ProgressEvent = {
  runId: string;
  phase: string;
  module: string;
  status: AuditStatus | ModuleStatus;
  progressPercent: number;
  message: string;
  findingsCount: number;
};

export type AuditFinding = {
  id: string;
  auditRunId: string;
  moduleKey: string;
  category: FindingCategory;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
  docsUrl?: string;
  fingerprint: string;
  createdAt: string;
};

export type AuditFacts = {
  account?: AccountFact;
  zones: ZoneFact[];
  workers: WorkerFact[];
  usage: UsageFact[];
  usageGraphs: UsageGraph[];
  limitCards: LimitCard[];
  errorAnalytics?: ErrorAnalytics;
  billing?: BillingInfo;
  bestPractices: BestPracticeCheck[];
  visibility: VisibilityFact[];
};

export type AccountFact = {
  id: string;
  name: string;
  planName?: string;
};

export type ZoneFact = {
  id: string;
  name: string;
  status?: string;
  paused?: boolean;
  planName?: string;
  sslMode?: string;
  minTlsVersion?: string;
  alwaysUseHttps?: string;
  browserCacheTtl?: number;
  dnssecStatus?: string;
  wafAvailable?: boolean;
  proxiedRecords: number;
  dnsOnlyRecords: number;
  apiLikeTraffic?: boolean;
  cacheHitRatio?: number;
};

export type WorkerFact = {
  id: string;
  name: string;
  compatibilityDate?: string;
  hasObservability?: boolean;
  routeCount: number;
  broadRouteCount: number;
  environmentVariables: number;
  scriptSizeBytes?: number;
};

export type UsageFact = {
  product: string;
  resourceId: string;
  metric: string;
  value: number;
  limit?: number;
};

export type UsageGraph = {
  id: string;
  title: string;
  description: string;
  unit: string;
  kind: "line" | "bar" | "stacked";
  series: Array<{
    label: string;
    points: Array<{ label: string; value: number }>;
  }>;
};

export type LimitCard = {
  id: string;
  label: string;
  product: string;
  current: number;
  limit: number;
  unit: string;
  source: "api" | "catalog" | "derived";
  docsUrl?: string;
};

export type ErrorAnalytics = {
  source: "graphql-http-analytics" | "log-explorer" | "audit-log" | "unavailable";
  totalRequests: number;
  errorRequests: number;
  errorRate: number;
  logErrorEntries: number;
  byStatus: Array<{ status: string; count: number }>;
  byHour: Array<{ hour: string; errors: number }>;
  notes: string[];
};

export type BillingInfo = {
  source: "api" | "unavailable";
  subscriptions: Array<{
    id: string;
    product: string;
    frequency?: string;
    currency?: string;
    amount?: number;
    status?: string;
  }>;
  totals: Array<{ label: string; amount: number; currency: string }>;
  notes: string[];
};

export type BestPracticeCheck = {
  id: string;
  title: string;
  category: "workers" | "agents" | "storage" | "security" | "observability" | "performance";
  status: "passed" | "warning" | "failed" | "not_applicable";
  resourceName: string;
  recommendation: string;
  sourceUrl: string;
};

export type VisibilityFact = {
  module: string;
  status: "complete" | "partial" | "not_authorized" | "not_applicable" | "failed";
  message: string;
};

export type Session = {
  id: string;
  userId: string;
  csrfToken: string;
  expiresAt: string;
};

export type AccountConnection = {
  id: string;
  userId: string;
  accountId: string;
  accountName: string;
  scopes: string[];
  tokenExpiresAt?: string;
};
