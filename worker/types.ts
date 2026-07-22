import type { AuditSessionAgent } from "./agents/audit-session-agent";

export type AppEnv = Env & {
  DB: D1Database;
  AUDIT_ARTIFACTS: R2Bucket;
  AI: Ai;
  AUDIT_SESSION_AGENT: DurableObjectNamespace<AuditSessionAgent>;
  ACCOUNT_AUDIT_WORKFLOW: Workflow<AuditWorkflowInput>;
  SOURCE_AUDIT_WORKFLOW: Workflow<SourceAuditWorkflowInput>;
  DOCTOR_OAUTH_CLIENT_ID: string;
  DOCTOR_OAUTH_CLIENT_SECRET: string;
  DOCTOR_SESSION_SIGNING_KEY: string;
  DOCTOR_TOKEN_ENCRYPTION_KEY: string;
  ENVIRONMENT: string;
};

export type AuditStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ModuleStatus = "queued" | "running" | "complete" | "partial" | "failed" | "not_authorized" | "not_applicable";
export type FindingCategory = "limits" | "security" | "anti-patterns" | "cost" | "deployment" | "reliability" | "performance" | "observability" | "data modeling" | "maintainability";
export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";
export type FindingConfidence = "high" | "medium" | "low";

export type AuditWorkflowInput = {
  runId: string;
  userId: string;
  connectionId: string;
  accountId: string;
  requestedModules: string[];
};

export type SourceAuditWorkflowInput = {
  uploadId: string;
  accountId: string;
  applicationId: string;
  connectionId: string;
  model: string;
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
  applications: DiscoveredApplication[];
  zones: ZoneFact[];
  workers: WorkerFact[];
  usage: UsageFact[];
  usageGraphs: UsageGraph[];
  limitCards: LimitCard[];
  errorAnalytics?: ErrorAnalytics;
  billing?: BillingInfo;
  d1Databases: D1DatabaseAnalysis[];
  kvNamespaces: KVNamespaceAnalysis[];
  aiBindings: AIAnalysis[];
  aiGateways: AIGatewayAnalysis[];
  vectorizeIndexes: VectorizeAnalysis[];
  durableObjects: DurableObjectAnalysis[];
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
  hasLogpush?: boolean;
  tags: string[];
  domains: Array<{ id: string; hostname: string; zoneId?: string; zoneName?: string }>;
  tailConsumers: string[];
  references: WorkerReferenceFact[];
  routeCount: number;
  broadRouteCount: number;
  environmentVariables: number;
  scriptSizeBytes?: number;
  createdOn?: string;
  updatedOn?: string;
  deployedOn?: string;
};

export type WorkerReferenceFact = {
  type:
    | "ai"
    | "analytics_engine"
    | "browser"
    | "d1"
    | "durable_object"
    | "dispatch_namespace"
    | "domain"
    | "hyperdrive"
    | "kv_namespace"
    | "queue"
    | "r2_bucket"
    | "secret"
    | "service_binding"
    | "tail_consumer"
    | "route"
    | "vectorize"
    | "workflow"
    | "environment_variable"
    | "unknown_binding";
  id: string;
  name: string;
  bindingName?: string;
  metadata: Record<string, unknown>;
};

export type ApplicationResourceFact = {
  resourceType: string;
  resourceId: string;
  resourceName: string;
  bindingName?: string;
  relationshipConfidence: "confirmed" | "inferred" | "manual";
  discoveredBy: string;
  metadata: Record<string, unknown>;
};

export type ApplicationGraph = {
  nodes: Array<{ id: string; label: string; type: string }>;
  edges: Array<{ from: string; to: string; label: string; confidence: "confirmed" | "inferred" | "manual" }>;
};

export type DiscoveredApplication = {
  id?: string;
  name: string;
  cloudflareAccountId: string;
  primaryWorkerName: string;
  discoveryConfidence: "confirmed" | "inferred" | "manual";
  graph: ApplicationGraph;
  resources: ApplicationResourceFact[];
  worker: WorkerFact;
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

export type D1DatabaseAnalysis = {
  id: string;
  name: string;
  bindingNames: string[];
  applicationNames: string[];
  sizeBytes?: number;
  sizeLimitBytes: number;
  analytics?: D1Analytics;
  tables: D1TableAnalysis[];
  recommendations: D1Recommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type D1Analytics = {
  readQueries: number;
  writeQueries: number;
  rowsRead: number;
  rowsWritten: number;
  avgQueryMs?: number;
  p90QueryMs?: number;
  topQueries: D1QueryInsight[];
  notes: string[];
};

export type D1QueryInsight = {
  query: string;
  avgRowsRead?: number;
  totalRowsRead?: number;
  avgRowsWritten?: number;
  totalRowsWritten?: number;
  avgDurationMs?: number;
  totalDurationMs?: number;
  numberOfTimesRun?: number;
  queryEfficiency?: number;
};

export type D1TableAnalysis = {
  name: string;
  columns: Array<{ name: string; type?: string; notNull: boolean; primaryKey: boolean }>;
  indexes: Array<{ name: string; unique: boolean; columns: string[] }>;
  foreignKeys: Array<{ from: string; table: string; to?: string }>;
  rowCount?: number;
};

export type D1Recommendation = {
  id: string;
  severity: FindingSeverity;
  table?: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
};

export type ProductRecommendation = {
  id: string;
  severity: FindingSeverity;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
};

export type KVNamespaceAnalysis = {
  id: string;
  name: string;
  bindingNames: string[];
  applicationNames: string[];
  keyCount?: number;
  sampledKeys: Array<{ name: string; expiration?: number; hasMetadata: boolean }>;
  recommendations: ProductRecommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type AIAnalysis = {
  id: string;
  name: string;
  bindingNames: string[];
  applicationNames: string[];
  neuronUsage?: number;
  estimatedCostUsd?: number;
  freeAllocationNeuronsPerDay?: number;
  paidRateUsdPerThousandNeurons?: number;
  utilizationSource?: "dashboard" | "api" | "unavailable";
  gatewayCount?: number;
  gateways?: AIGatewayAnalysis[];
  recommendations: ProductRecommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type AIGatewayAnalysis = {
  id: string;
  name: string;
  slug?: string;
  createdAt?: string;
  updatedAt?: string;
  loggingEnabled?: boolean;
  cachingEnabled?: boolean;
  rateLimitingEnabled?: boolean;
  spendLimitsEnabled?: boolean;
  unifiedBillingEnabled?: boolean;
  metadata: Record<string, unknown>;
  recommendations: ProductRecommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type VectorizeAnalysis = {
  id: string;
  name: string;
  bindingNames: string[];
  applicationNames: string[];
  dimensions?: number;
  metric?: string;
  vectorCount?: number;
  vectorLimit: number;
  recommendations: ProductRecommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type DurableObjectAnalysis = {
  id: string;
  name: string;
  bindingNames: string[];
  applicationNames: string[];
  className?: string;
  scriptName?: string;
  metrics?: DurableObjectMetrics;
  storageLimitBytes: number;
  recommendations: ProductRecommendation[];
  visibility: "complete" | "partial" | "failed";
  notes: string[];
};

export type DurableObjectMetrics = {
  scope: "account" | "namespace";
  requests: number;
  cpuTimeMs: number;
  responseBodySizeBytes: number;
  storedBytes?: number;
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
