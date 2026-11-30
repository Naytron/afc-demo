import type { ZodType } from "zod";

export class ApiError extends Error {
  readonly status: number;
  readonly kind: string;
  constructor(status: number, kind: string) {
    super(`Football API ${kind} (${status})`);
    this.status = status;
    this.kind = kind;
  }
}

export function origin(value: string | undefined, name: string, local: string) {
  if (!value && process.env.NODE_ENV === "production") throw new Error(`${name} is required`);
  const url = new URL(value ?? local);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`${name} must be an HTTPS origin (HTTP loopback is allowed locally)`);
  }
  return url.origin;
}

export async function readApi<T>(base: string, path: string, schema: ZodType<T>,
  options: { signal?: AbortSignal; timeout?: number; delay?: number } = {}): Promise<T> {
  const traceId = crypto.randomUUID().replaceAll("-", "");
  const spanId = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    options.signal?.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(options.timeout ?? 5000);
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      const response = await fetch(new URL(path, base), {
        cache: "no-store", signal, headers: { traceparent: `00-${traceId}-${spanId}-01` },
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ApiError(response.status, "http");
      }
      const parsed = schema.safeParse(await response.json());
      if (!parsed.success) throw new ApiError(502, "invalid response");
      return parsed.data;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const transient = error instanceof ApiError
        ? error.kind === "http" && [408, 502, 503, 504].includes(error.status)
        : error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError");
      if (!transient || attempt === 1) {
        console.error(JSON.stringify({ event: "football-read-failed", path, traceId,
          elapsedMs: Date.now() - started, status: error instanceof ApiError ? error.status : undefined,
          kind: error instanceof ApiError ? error.kind : error instanceof Error ? error.name : "unknown" }));
        throw error;
      }
      console.warn(JSON.stringify({ event: "football-read-retry", path, traceId, attempt: attempt + 1 }));
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(options.signal?.reason); };
        const timer = setTimeout(() => { options.signal?.removeEventListener("abort", abort); resolve(); }, options.delay ?? 250);
        options.signal?.addEventListener("abort", abort, { once: true });
        if (options.signal?.aborted) abort();
      });
    }
  }
}
