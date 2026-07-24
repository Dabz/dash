import { routeAgentRequest } from "agents";
import type { AppEnv } from "./types";
import { getSession } from "./auth/sessions";
import { handleAuthRoutes } from "./routes/auth";
import { handleAccounts } from "./routes/accounts";
import { handleApplications } from "./routes/applications";
import { handleAudits } from "./routes/audits";
import { handleProducts } from "./routes/products";
import { handleSourceRoutes } from "./routes/source";
import { json, notFound } from "./lib/json";

export { AuditSessionAgent } from "./agents/audit-session-agent";
export { AccountAuditWorkflow } from "./workflows/account-audit-workflow";
export { SourceAuditWorkflow } from "./workflows/source-audit-workflow";

export default {
  async fetch(request, env) {
    const routedAgent = await routeAgentRequest(request, env);
    if (routedAgent) return routedAgent;

    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response(null, { status: 404 });

    if (url.pathname === "/api/health") return json({ ok: true, service: "dashdoctor" });
    if (["/api/session", "/api/logout", "/api/oauth/start", "/api/oauth/callback"].includes(url.pathname)) {
      return handleAuthRoutes(request, env, url.pathname);
    }

    const session = await getSession(request, env);
    if (!session) return json({ error: "unauthorized" }, { status: 401 });

    const parts = url.pathname.replace(/^\/api\//, "").split("/").filter(Boolean);
    if (parts[0] === "accounts") {
      if (parts.length === 1) return handleAccounts(request, env, session, []);
      const accountId = parts[1];
      if (parts[2] === "applications") return handleApplications(request, env, session, accountId, parts.slice(3));
      if (parts[2] === "audits") return handleAudits(request, env, session, accountId, parts.slice(3));
      if (parts[2] === "findings") return handleAudits(request, env, session, accountId, ["findings"]);
      if (parts[2] === "products") return handleProducts(request, env, session, accountId, parts.slice(3));
      if (parts[2] === "source") return handleSourceRoutes(request, env, session, accountId, parts.slice(3));
      return handleAccounts(request, env, session, parts.slice(1));
    }

    return notFound();
  },
} satisfies ExportedHandler<AppEnv>;
