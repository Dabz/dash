export type CloudflareResult<T> = {
  success: boolean;
  result: T;
  result_info?: { page: number; per_page: number; total_pages: number; count: number; total_count: number };
  errors?: Array<{ code: number; message: string }>;
};

export class CloudflareApiError extends Error {
  status: number;
  errors: Array<{ code: number; message: string }>;

  constructor(
    message: string,
    status: number,
    errors: Array<{ code: number; message: string }> = [],
  ) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

export class CloudflareApiClient {
  private token: string;
  private baseUrl: string;

  constructor(token: string, baseUrl = "https://api.cloudflare.com/client/v4") {
    this.token = token;
    this.baseUrl = baseUrl;
  }

  async get<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return this.request<T>(url.toString());
  }

  async getRaw(path: string, params: Record<string, string | number | boolean | undefined> = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return this.rawRequest(url.toString());
  }

  async post<T>(path: string, body: unknown, params: Record<string, string | number | boolean | undefined> = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return this.request<T>(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async list<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}) {
    const results: T[] = [];
    let page = 1;
    while (true) {
      const data = await this.get<T[]>(path, { ...params, page, per_page: params.per_page ?? 50 });
      results.push(...data.result);
      const totalPages = data.result_info?.total_pages ?? 1;
      if (page >= totalPages) break;
      page += 1;
    }
    return results;
  }

  private async request<T>(url: string, init: RequestInit = {}): Promise<CloudflareResult<T>> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const headers = new Headers(init.headers);
        headers.set("authorization", `Bearer ${this.token}`);
        headers.set("accept", "application/json");
        const response = await fetch(url, { ...init, headers });
        const data = (await response.json()) as CloudflareResult<T>;
        if (response.ok && data.success !== false) return data;
        if ((response.status === 429 || response.status >= 500) && attempt < 2) {
          await sleep(250 * (attempt + 1));
          continue;
        }
        throw new CloudflareApiError(data.errors?.[0]?.message ?? "Cloudflare API request failed", response.status, data.errors ?? []);
      } catch (error) {
        lastError = error;
        if (attempt < 2) await sleep(250 * (attempt + 1));
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Cloudflare API request failed");
  }

  private async rawRequest(url: string, init: RequestInit = {}): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const headers = new Headers(init.headers);
        headers.set("authorization", `Bearer ${this.token}`);
        const response = await fetch(url, { ...init, headers });
        if (response.ok) return response;
        if ((response.status === 429 || response.status >= 500) && attempt < 2) {
          await sleep(250 * (attempt + 1));
          continue;
        }
        throw new CloudflareApiError(`Cloudflare API request failed: ${response.status}`, response.status);
      } catch (error) {
        lastError = error;
        if (attempt < 2) await sleep(250 * (attempt + 1));
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Cloudflare API request failed");
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
