import type { AIGatewayAnalysis, AIAnalysis, DurableObjectAnalysis, KVNamespaceAnalysis, ProductRecommendation, VectorizeAnalysis } from "../types";
import { formatNumber } from "../utils/display";
import type { ProductKind } from "../utils/productRoutes";

export type ProductAnalysis = KVNamespaceAnalysis | AIAnalysis | AIGatewayAnalysis | VectorizeAnalysis | DurableObjectAnalysis;

export function ProductOverview({ product, analysis }: { product: ProductKind; analysis: ProductAnalysis }) {
  const metrics = productMetrics(product, analysis);
  return <div className="metrics">{metrics.map((metric) => <div className="metric" key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}</div>;
}

export function ProductRecommendations({ recommendations }: { recommendations: ProductRecommendation[] }) {
  if (!recommendations.length) return null;
  return <div className="card"><h2>Product recommendations</h2>{recommendations.map((recommendation) => <article className="finding" key={recommendation.id}><span className={`badge ${recommendation.severity}`}>{recommendation.severity}</span><h3>{recommendation.title}</h3><p>{recommendation.description}</p><p><strong>Recommendation:</strong> {recommendation.recommendation}</p></article>)}</div>;
}

export function AIGatewayDetails({ gateways }: { gateways: AIGatewayAnalysis[] }) {
  if (!gateways.length) return null;
  return (
    <div className="card">
      <h2>AI Gateway</h2>
      <p>Gateway controls observed during the latest audit.</p>
      <div className="data-table-wrap">
        <table className="data-table ai-gateway-table">
          <thead><tr><th>Name</th><th>Gateway ID</th><th>Logging</th><th>Caching</th><th>Rate Limits</th><th>Spend Limits</th><th>Updated At</th></tr></thead>
          <tbody>{gateways.map((gateway) => <tr key={gateway.id}><td>{gateway.name}</td><td className="truncate-cell"><span>{gateway.id}</span></td><td>{displayBoolean(gateway.loggingEnabled)}</td><td>{displayBoolean(gateway.cachingEnabled)}</td><td>{displayBoolean(gateway.rateLimitingEnabled)}</td><td>{displayBoolean(gateway.spendLimitsEnabled)}</td><td>{formatDate(gateway.updatedAt ?? gateway.createdAt)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

export function AIBindingDetails({ analysis }: { analysis: AIAnalysis }) {
  return (
    <div className="card">
      <h2>Workers AI utilization</h2>
      <p>Workers AI usage is measured in Neurons. This view intentionally excludes AI Gateway controls and recommendations.</p>
      <div className="data-table-wrap">
        <table className="data-table">
          <thead><tr><th>Binding</th><th>Neurons</th><th>Free allocation</th><th>Estimated cost</th><th>Source</th></tr></thead>
          <tbody><tr><td>{analysis.bindingNames.join(", ") || analysis.name}</td><td>{formatOptionalNumber(analysis.neuronUsage)}</td><td>{formatOptionalNumber(analysis.freeAllocationNeuronsPerDay)} / day</td><td>{formatMoney(analysis.estimatedCostUsd)}</td><td>{analysis.utilizationSource ?? "unavailable"}</td></tr></tbody>
        </table>
      </div>
    </div>
  );
}

function productMetrics(product: ProductKind, analysis: ProductAnalysis) {
  if (product === "kv") {
    const kv = analysis as KVNamespaceAnalysis;
    return [{ label: "Sampled keys", value: formatNumber(kv.keyCount ?? kv.sampledKeys.length) }, { label: "Bindings", value: kv.bindingNames.length.toString() }, { label: "Recommendations", value: kv.recommendations.length.toString() }, { label: "Visibility", value: kv.visibility }];
  }
  if (product === "ai") {
    const ai = analysis as AIAnalysis;
    return [{ label: "Neurons", value: formatOptionalNumber(ai.neuronUsage) }, { label: "Free allocation", value: `${formatOptionalNumber(ai.freeAllocationNeuronsPerDay)} / day` }, { label: "Estimated cost", value: formatMoney(ai.estimatedCostUsd) }, { label: "Rate", value: ai.paidRateUsdPerThousandNeurons === undefined ? "--" : `$${ai.paidRateUsdPerThousandNeurons.toFixed(3)} / 1k neurons` }];
  }
  if (product === "ai-gateway") {
    const gateway = analysis as AIGatewayAnalysis;
    return [{ label: "Logging", value: displayBoolean(gateway.loggingEnabled) }, { label: "Caching", value: displayBoolean(gateway.cachingEnabled) }, { label: "Rate limits", value: displayBoolean(gateway.rateLimitingEnabled) }, { label: "Spend limits", value: displayBoolean(gateway.spendLimitsEnabled) }];
  }
  if (product === "vectorize") {
    const vectorize = analysis as VectorizeAnalysis;
    return [{ label: "Vectors", value: vectorize.vectorCount === undefined ? "--" : formatNumber(vectorize.vectorCount) }, { label: "Dimensions", value: vectorize.dimensions?.toString() ?? "--" }, { label: "Metric", value: vectorize.metric ?? "--" }, { label: "Recommendations", value: vectorize.recommendations.length.toString() }];
  }
  const durable = analysis as DurableObjectAnalysis;
  return [
    { label: "Requests", value: durable.metrics ? formatNumber(durable.metrics.requests) : "--" },
    { label: "CPU time", value: durable.metrics ? `${formatNumber(durable.metrics.cpuTimeMs)}ms` : "--" },
    { label: "Storage", value: durable.metrics?.storedBytes === undefined ? "--" : `${((durable.metrics.storedBytes / durable.storageLimitBytes) * 100).toFixed(1)}%` },
  ];
}

function displayBoolean(value?: boolean) {
  if (value === undefined) return "--";
  return value ? "On" : "Off";
}

function formatOptionalNumber(value?: number) {
  return value === undefined ? "--" : formatNumber(value);
}

function formatMoney(value?: number) {
  return value === undefined ? "--" : new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(value);
}

function formatDate(value?: string) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}
