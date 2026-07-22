import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationSideNav } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { AIBindingDetails, ProductOverview, ProductRecommendations, type ProductAnalysis } from "../../components/ProductComponents";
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
  if (!application) return <StatusCard title="Loading product" />;
  const analysis = audits.map((audit) => findProductAnalysis(audit, product, resourceId, application)).find(Boolean);
  if (!analysis) return <EmptyState title="No product analysis yet" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} />;
  const displayAnalysis = product === "ai" ? aiBindingAnalysis(analysis as AIAnalysis, application, resourceId) : analysis;
  const visibleFindings = product === "ai" ? findings.filter((finding) => !isAIGatewayFinding(finding)) : findings;
  const visibleRecommendations = product === "ai" ? [] : displayAnalysis.recommendations;
  return <section className="application-detail-layout"><ApplicationSideNav application={application} accountId={accountId} primary={primary} active={`${product}:${resourceId}`} />
    <div className="application-detail-main">
      <div className="section-heading split">
        <div>
          <h1>{displayAnalysis.name}</h1>
          <p>{displayProductKind(product)} used by {application.name}. {bindingSummary(displayAnalysis)}</p>
          </div>
          <Link className="secondary" to={primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`}>Application</Link>
          </div>
          <ProductOverview product={product} analysis={displayAnalysis} />
          {product === "ai" ? <AIBindingDetails analysis={displayAnalysis as AIAnalysis} /> : null}
          <ProductNotes notes={displayAnalysis.notes} />
          <ProductRecommendations recommendations={visibleRecommendations} />
          <Findings findings={visibleFindings} applications={[application]} accountId={accountId} primary={primary} />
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

function aiBindingAnalysis(analysis: AIAnalysis, application: Application, resourceId: string): AIAnalysis {
  const resource = application.resources.find((item) => item.resourceType === "ai" && (item.resourceId === resourceId || item.bindingName === resourceId));
  if (!resource) return analysis;
  return {
    ...analysis,
    id: resource.resourceId,
    name: resource.bindingName ?? resource.resourceName,
    bindingNames: resource.bindingName ? [resource.bindingName] : analysis.bindingNames,
    applicationNames: [application.name],
  };
}

function findProductAnalysis(audit: AuditRun, product: ProductKind, resourceId: string, application?: Application): ProductAnalysis | undefined {
  if (product === "kv") return audit.summary?.kvNamespaces?.find((item) => item.id === resourceId);
  if (product === "ai") return findAIAnalysis(audit.summary?.aiBindings ?? [], resourceId, application);
  if (product === "ai-gateway") return audit.summary?.aiGateways?.find((item) => item.id === resourceId);
  if (product === "vectorize") return audit.summary?.vectorizeIndexes?.find((item) => item.id === resourceId);
  return audit.summary?.durableObjects?.find((item) => item.id === resourceId);
}

function findAIAnalysis(analyses: AIAnalysis[], resourceId: string, application?: Application) {
  const resource = application?.resources.find((item) => item.resourceType === "ai" && (item.resourceId === resourceId || item.bindingName === resourceId));
  return analyses.find((item) => item.id === resourceId)
    ?? analyses.find((item) => item.bindingNames.includes(resourceId))
    ?? analyses.find((item) => resource?.bindingName && item.bindingNames.includes(resource.bindingName))
    ?? analyses.find((item) => resource?.resourceId && item.id === resource.resourceId);
}

function isAIGatewayFinding(finding: Finding) {
  const text = `${finding.title} ${finding.description} ${finding.recommendation} ${finding.docsUrl ?? ""}`.toLowerCase();
  return finding.resourceType === "ai" && text.includes("ai gateway");
}
