import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationSideNav } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { AIGatewayDetails, ProductOverview, ProductRecommendations, type ProductAnalysis } from "../../components/ProductComponents";
import { Findings } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getApplication } from "../../lib/api";
import type { AIAnalysis, Application, AuditRun, Finding } from "../../types";
import { displayProductKind, type ProductKind } from "../../utils/productRoutes";

export function ProductDetailPage({ product }: { product: ProductKind }) {
  const { applicationId = "", resourceId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading product" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <ProductDetailForAccount accountId={primary.account.accountId} applicationId={applicationId} resourceId={resourceId} product={product} primary />;
}

export function AccountProductDetailPage({ product }: { product: ProductKind }) {
  const { accountId = "", applicationId = "", resourceId = "" } = useParams();
  return <ProductDetailForAccount accountId={accountId} applicationId={applicationId} resourceId={resourceId} product={product} />;
}

function ProductDetailForAccount({ accountId, applicationId, resourceId, product, primary = false }: { accountId: string; applicationId: string; resourceId: string; product: ProductKind; primary?: boolean }) {
  const [application, setApplication] = useState<Application>();
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  useEffect(() => { getApplication(accountId, applicationId).then((data) => { setApplication(data.application); setAudits(data.audits); setFindings(data.findings.filter((finding) => finding.resourceId === resourceId || finding.resourceName === resourceId)); }); }, [accountId, applicationId, resourceId]);
  const analysis = audits.map((audit) => findProductAnalysis(audit, product, resourceId)).find(Boolean);
  if (!application) return <StatusCard title="Loading product" />;
  if (!analysis) return <EmptyState title="No product analysis yet" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} />;
  return <section className="application-detail-layout"><ApplicationSideNav application={application} accountId={accountId} primary={primary} active={`${product}:${resourceId}`} />
    <div className="application-detail-main">
      <div className="section-heading split">
        <div>
          <h1>{analysis.name}</h1>
          <p>{displayProductKind(product)} used by {application.name}. {bindingSummary(analysis)}</p>
          </div>
          <Link className="secondary" to={primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`}>Application</Link>
          </div>
          <ProductOverview product={product} analysis={analysis} />
          {product === "ai" ? <AIGatewayDetails gateways={(analysis as AIAnalysis).gateways ?? []} /> : null}
          <ProductNotes notes={analysis.notes} />
          <ProductRecommendations recommendations={analysis.recommendations} />
          <Findings findings={findings} applications={[application]} accountId={accountId} primary={primary} />
          </div>
          </section>;
}

function bindingSummary(analysis: ProductAnalysis) {
  return "bindingNames" in analysis ? `Bindings: ${analysis.bindingNames.join(", ") || "unknown"}` : "Account-level gateway.";
}

function ProductNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return <div className="card">{notes.map((note) => <p className="note" key={note}>{note}</p>)}</div>;
}

function findProductAnalysis(audit: AuditRun, product: ProductKind, resourceId: string): ProductAnalysis | undefined {
  if (product === "kv") return audit.summary?.kvNamespaces?.find((item) => item.id === resourceId);
  if (product === "ai") return audit.summary?.aiBindings?.find((item) => item.id === resourceId);
  if (product === "ai-gateway") return audit.summary?.aiGateways?.find((item) => item.id === resourceId);
  if (product === "vectorize") return audit.summary?.vectorizeIndexes?.find((item) => item.id === resourceId);
  return audit.summary?.durableObjects?.find((item) => item.id === resourceId);
}
