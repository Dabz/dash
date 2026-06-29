import type { AIAnalysis, DurableObjectAnalysis, KVNamespaceAnalysis, ProductRecommendation, VectorizeAnalysis } from "../types";
import { formatNumber } from "../utils/display";
import type { ProductKind } from "../utils/productRoutes";

export type ProductAnalysis = KVNamespaceAnalysis | AIAnalysis | VectorizeAnalysis | DurableObjectAnalysis;

export function ProductOverview({ product, analysis }: { product: ProductKind; analysis: ProductAnalysis }) {
  const metrics = productMetrics(product, analysis);
  return <div className="metrics">{metrics.map((metric) => <div className="metric" key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}</div>;
}

export function ProductRecommendations({ recommendations }: { recommendations: ProductRecommendation[] }) {
  if (!recommendations.length) return null;
  return <div className="card"><h2>Product recommendations</h2>{recommendations.map((recommendation) => <article className="finding" key={recommendation.id}><span className={`badge ${recommendation.severity}`}>{recommendation.severity}</span><h3>{recommendation.title}</h3><p>{recommendation.description}</p><p><strong>Recommendation:</strong> {recommendation.recommendation}</p></article>)}</div>;
}

function productMetrics(product: ProductKind, analysis: ProductAnalysis) {
  if (product === "kv") {
    const kv = analysis as KVNamespaceAnalysis;
    return [{ label: "Sampled keys", value: formatNumber(kv.keyCount ?? kv.sampledKeys.length) }, { label: "Bindings", value: kv.bindingNames.length.toString() }, { label: "Recommendations", value: kv.recommendations.length.toString() }, { label: "Visibility", value: kv.visibility }];
  }
  if (product === "ai") {
    const ai = analysis as AIAnalysis;
    return [{ label: "Gateways", value: ai.gatewayCount?.toString() ?? "--" }, { label: "Applications", value: ai.applicationNames.length.toString() }, { label: "Recommendations", value: ai.recommendations.length.toString() }, { label: "Visibility", value: ai.visibility }];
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
