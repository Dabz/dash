export const limitsCatalog = {
  workers: {
    free: { scripts: 100, envVars: 64, cronTriggers: 5, bundleBytes: 3 * 1024 * 1024 },
    paid: { scripts: 500, envVars: 128, cronTriggers: 250, bundleBytes: 10 * 1024 * 1024 },
    source: "https://developers.cloudflare.com/workers/platform/limits/",
    checkedAt: "2026-06-26",
  },
};

export function planLimit(planName: string | undefined, key: "scripts" | "envVars" | "cronTriggers" | "bundleBytes") {
  const plan = planName?.toLowerCase().includes("free") ? "free" : "paid";
  return limitsCatalog.workers[plan][key];
}
