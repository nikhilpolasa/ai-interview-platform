
const AI_SERVICE_URL =
  process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8000";

export class AIServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly retryable = false,
    public readonly retryAfterMs = 0
  ) {
    super(message);
    this.name = "AIServiceError";
  }
}

export async function callAIService<T>(
  endpoint: string,
  payload: unknown,
  options: { timeoutMs?: number; origin?: string; managedToken?: string; jobId?: string; offline?: boolean } = {}
): Promise<T> {

  
    const aiServiceUrl = (
        options.origin ?? process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8000"
    ).replace(/\/$/, "");

  let response: globalThis.Response;

  try {
    response = await fetch(
      `${aiServiceUrl}${endpoint}`,
      {
        method: "POST",
        headers: payload instanceof FormData ? {} : {
          "Content-Type": "application/json",
          ...(options.managedToken ? { "X-Aperture-Interview-Token": options.managedToken } : {}),
          ...(options.jobId ? { "X-Aperture-Job": options.jobId } : {}),
          ...(options.offline ? { "X-Aperture-Interview-Offline": "1" } : {}),
        },
        redirect: options.origin ? 'error' : 'follow',
        body: payload instanceof FormData ? payload : JSON.stringify(payload),
        signal: AbortSignal.timeout(options.timeoutMs ?? 120000),
      }
    );
  } catch (error) {
    throw new AIServiceError(
      503,
      "AI service is unreachable or timed out"
    );
  }

  if (!response.ok) {
    await response.body?.cancel(); // Never log provider bodies containing candidate data.
    const retryHeader = response.headers.get('retry-after');
    const retryMs = retryHeader ? /^\d+$/.test(retryHeader) ? Number(retryHeader) * 1000 : Math.max(0, Date.parse(retryHeader) - Date.now()) : 0;

    throw new AIServiceError(
      502,
      `AI service request failed (${response.status})`,
      response.status === 429 || response.status >= 500,
      Number.isFinite(retryMs) ? Math.min(retryMs, 900000) : 0
    );
  }

  try {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Empty response');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > 2 * 1024 * 1024) throw new Error('Response too large');
        chunks.push(next.value);
      }
    } finally { await reader.cancel(); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch (error) {
    if (error instanceof Error && ['AbortError', 'TimeoutError', 'TypeError'].includes(error.name)) {
      throw new AIServiceError(503, 'AI service response was interrupted');
    }
    throw new AIServiceError(
      502,
      "AI service returned invalid JSON"
    );
  }
}
