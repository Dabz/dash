export type SessionResponse = {
  authenticated: boolean;
  csrfToken?: string;
  userId?: string;
  user?: { email?: string; name?: string } | null;
};

export type AccountConnection = {
  id: string;
  userId: string;
  accountId: string;
  accountName: string;
  scopes: string[];
  tokenExpiresAt?: string;
};

export type ApplicationResource = {
  id: string;
  applicationId: string;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  bindingName?: string;
  relationshipConfidence: "confirmed" | "inferred" | "manual";
  discoveredBy: string;
  metadata: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type ProductInstance = ApplicationResource & {
  applicationName: string;
  primaryWorkerName: string;
};

export type AIGatewayProductInstance = {
  id: string;
  applicationId?: string;
  applicationName?: string;
  primaryWorkerName?: string;
  resourceType: "ai_gateway";
  resourceId: string;
  resourceName: string;
  metadata: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type Application = {
  id: string;
  cloudflareAccountId: string;
  name: string;
  primaryWorkerName: string;
  graph: {
    nodes: Array<{ id: string; label: string; type: string }>;
    edges: Array<{ from: string; to: string; label: string; confidence: "confirmed" | "inferred" | "manual" }>;
  };
  discoveryConfidence: "confirmed" | "inferred" | "manual";
  resources: ApplicationResource[];
  firstSeenAt: string;
  lastSeenAt: string;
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
  severity: string;
  table?: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
};

export type ProductRecommendation = {
  id: string;
  severity: string;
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
  subrequests: number;
  cpuTimeMs: number;
  responseBodySizeBytes: number;
  storedBytes?: number;
};

export type Finding = {
  id: string;
  auditRunId: string;
  moduleKey: string;
  category: string;
  severity: string;
  confidence: string;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
  docsUrl?: string;
  createdAt: string;
};

export type SourceFile = {
  path: string;
  content: string;
  size: number;
};

export type SourceAuditFinding = {
  id: string;
  uploadId: string;
  applicationId: string;
  severity: string;
  category: string;
  filePath?: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
  createdAt: string;
};

export type SourceUpload = {
  id: string;
  accountId: string;
  applicationId: string;
  status: string;
  fileName: string;
  gitUrl?: string;
  sourceAiModel?: string;
  filesCount: number;
  progressPercent: number;
  currentStep?: string;
  createdAt: string;
  updatedAt: string;
};

export type SourceUploadListItem = SourceUpload & {
  applicationName: string;
  primaryWorkerName: string;
  findingsCount: number;
};

export type WorkerSourceSnapshot = {
  id: string;
  accountId: string;
  applicationId: string;
  workerName: string;
  fileName: string;
  filesCount: number;
  scriptSizeBytes?: number;
  contentType?: string;
  createdAt: string;
  updatedAt: string;
  applicationName?: string;
  primaryWorkerName?: string;
};

export type AuditRun = {
  id: string;
  accountId?: string;
  workflowInstanceId?: string;
  status: string;
  currentPhase: string;
  progressPercent: number;
  startedAt?: string;
  completedAt?: string;
  errorMessage?: string;
  summary?: {
    score?: number;
    findingsCount?: number;
    bySeverity?: Record<string, number>;
    byCategory?: Record<string, number>;
    zonesScanned?: number;
    workersScanned?: number;
    workerSourceSnapshotsStored?: number;
    workerSourceSnapshots?: Array<{ workerName: string; status: "stored" | "failed"; filesCount?: number; error?: string }>;
    applications?: Application[];
    applicationsScanned?: number;
    d1Databases?: D1DatabaseAnalysis[];
    kvNamespaces?: KVNamespaceAnalysis[];
    aiBindings?: AIAnalysis[];
    aiGateways?: AIGatewayAnalysis[];
    vectorizeIndexes?: VectorizeAnalysis[];
    durableObjects?: DurableObjectAnalysis[];
    usageGraphs?: UsageGraph[];
    limitCards?: LimitCard[];
    errorAnalytics?: ErrorAnalytics;
    bestPractices?: BestPracticeCheck[];
    topActions?: TopAction[];
  };
  findings?: Finding[];
  createdAt?: string;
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

export type TopAction = {
  title: string;
  severity: string;
  category: string;
  resourceName: string;
  recommendation: string;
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

export type AgentState = {
  activeRunId?: string;
  accountId?: string;
  status: "idle" | "queued" | "running" | "completed" | "failed";
  progressPercent: number;
  currentPhase?: string;
  message?: string;
  findingsCount: number;
};
