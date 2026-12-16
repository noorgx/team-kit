/** Small JSON client for the REST APIs: one retry on 429 or 5xx (honouring Retry-After, capped at
 * 10 s), errors returned as MCP tool errors with the status and the API's message. */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(url: string, init: RequestInit & { headers: Record<string, string> }): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    if ((r.status === 429 || r.status >= 500) && attempt === 0) {
      const wait = Math.min(10, Number(r.headers.get('retry-after') ?? 1)) * 1000;
      await new Promise((s) => setTimeout(s, wait));
      continue;
    }
    const text = await r.text();
    const body = text ? (JSON.parse(text) as unknown) : null;
    if (!r.ok) {
      const msg = (body as { message?: string; errorMessages?: string[] } | null);
      throw new ApiError(r.status, msg?.message ?? msg?.errorMessages?.join('; ') ?? r.statusText);
    }
    return body as T;
  }
}

export const ok = (data: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
export const fail = (e: unknown): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: e instanceof ApiError ? `API error ${e.status}: ${e.message}` : String(e) }],
});

export async function guarded(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}
