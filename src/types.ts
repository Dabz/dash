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
    usageGraphs?: UsageGraph[];
    limitCards?: LimitCard[];
    errorAnalytics?: ErrorAnalytics;
    billing?: BillingInfo;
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

export type AgentState = {
  activeRunId?: string;
  accountId?: string;
  status: "idle" | "queued" | "running" | "completed" | "failed";
  progressPercent: number;
  currentPhase?: string;
  message?: string;
  findingsCount: number;
};
