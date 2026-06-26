export class CloudflareGraphqlClient {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  async query<T>(query: string, variables: Record<string, unknown>) {
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
    const data = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (!response.ok || data.errors?.length) throw new Error(data.errors?.[0]?.message ?? "Cloudflare GraphQL request failed");
    return data.data as T;
  }
}
