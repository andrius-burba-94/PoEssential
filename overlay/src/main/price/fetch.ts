/** Electron's fetch as the price check uses it (main.ts adds the app's name and leaves out cookies and redirects). */
export type PriceFetch = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<{ status: number; headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null }>;

/** Reads an answer piece by piece, giving up once it's over `maxBytes` unpacked. Undefined when it's too long, or has no body. */
export async function readBytes(res: { body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<Buffer | undefined> {
  const reader = res.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Reads an answer as JSON. Undefined when it isn't JSON, or over `maxBytes`. */
export async function readJson(res: { body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<unknown> {
  const body = await readBytes(res, maxBytes);
  try {
    return body && JSON.parse(body.toString("utf8"));
  } catch {
    return undefined;
  }
}

/** The wait an answer asks for with Retry-After (ms, a day at most), or 0. */
export function retryAfterMs(headers: { get(name: string): string | null }): number {
  const seconds = Number(headers.get("Retry-After"));
  return seconds > 0 ? Math.min(seconds, 24 * 60 * 60) * 1000 : 0;
}
