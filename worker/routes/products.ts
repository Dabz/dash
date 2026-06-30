import { getConnectionForAccount } from "../auth/oauth";
import { listAIGatewayInstances, listProductInstances } from "../audit/repository";
import { json, methodNotAllowed, notFound } from "../lib/json";
import type { AppEnv, Session } from "../types";

const PRODUCT_RESOURCE_TYPES: Record<string, string> = {
  d1: "d1",
  kv: "kv_namespace",
};

export async function handleProducts(request: Request, env: AppEnv, session: Session, accountId: string, pathParts: string[]) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });
  if (request.method !== "GET") return methodNotAllowed();

  const product = pathParts[0];
  if (product === "ai-gateway") return json({ product, instances: await listAIGatewayInstances(env, accountId) });
  const resourceType = PRODUCT_RESOURCE_TYPES[product];
  if (!resourceType) return notFound();

  return json({ product, instances: await listProductInstances(env, accountId, resourceType) });
}
