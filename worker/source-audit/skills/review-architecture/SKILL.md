---
name: review-architecture
description: Duplicated local source architecture review rubric for DashDoctor source uploads.
---

# Source Architecture Review Rubric

This file is duplicated from the local architecture review skill and scoped for DashDoctor's automated source upload workflow.

The source audit is architecture-focused only. It should not report ordinary source code quality, style, lint, type, or test issues unless they directly prove a Cloudflare platform architecture risk.

Core checks to apply when source code is uploaded:

1. Find Wrangler configuration files (`wrangler.jsonc`, `wrangler.json`, `wrangler.toml`) and use them as primary deployment evidence.
2. Identify Workers entrypoints, compatibility date, compatibility flags, assets, routes, custom domains, environments, observability, and bindings.
3. Identify Cloudflare products in use from config and code, especially Workers, D1, KV, R2, Queues, Workflows, Durable Objects, Vectorize, Hyperdrive, Workers AI, AI Gateway, and service bindings.
4. Prefer bindings over direct Cloudflare REST API calls from application runtime code when possible.
5. Check compatibility date strategy and flag stale or missing compatibility dates.
6. Check observability/logging configuration for production Workers.
7. Check environment separation and avoid secrets or credentials committed as plaintext source.
8. Produce evidence-backed recommendations tied to file paths and concrete remediation.

Every finding should include severity, category, file path when available, evidence, impact, and a concrete recommendation.
