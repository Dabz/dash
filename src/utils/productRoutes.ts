import type { Application } from "../types";

export type ProductKind = "kv" | "ai" | "ai-gateway" | "vectorize" | "durable-objects";

export function productKindForResource(resourceType: string): ProductKind | "d1" | null {
  if (resourceType === "d1") return "d1";
  if (resourceType === "kv_namespace") return "kv";
  if (resourceType === "ai") return "ai";
  if (resourceType === "ai_gateway") return "ai-gateway";
  if (resourceType === "vectorize") return "vectorize";
  if (resourceType === "durable_object") return "durable-objects";
  return null;
}

export function productResourceHref(resourceType: string, applicationId: string, resourceId: string, accountId: string, primary: boolean) {
  const product = productKindForResource(resourceType);
  if (!product) return null;
  return primary ? `/applications/${applicationId}/${product}/${resourceId}` : `/accounts/${accountId}/applications/${applicationId}/${product}/${resourceId}`;
}

export function displayProductKind(product: ProductKind) {
  if (product === "kv") return "KV Namespace";
  if (product === "ai") return "Workers AI";
  if (product === "ai-gateway") return "AI Gateway";
  if (product === "vectorize") return "Vectorize Index";
  return "Durable Object";
}

export function productResources(application: Application, product: ProductKind) {
  const typeByProduct: Record<ProductKind, string> = {
    kv: "kv_namespace",
    ai: "ai",
    "ai-gateway": "ai_gateway",
    vectorize: "vectorize",
    "durable-objects": "durable_object",
  };
  return application.resources.filter((resource) => resource.resourceType === typeByProduct[product]);
}
