import { apiUrl, type Config } from './config.js';
import { ApiError, normalizeRequestId, type ProblemDetails, type Violation } from './errors.js';

export interface RequestOptions {
  method?: 'GET' | 'POST';
  path: string;
  query?: Record<string, string | number | undefined>;
  json?: unknown;
  form?: FormData;
  requestId?: string;
  readOnly?: boolean;
  responseType?: 'json' | 'binary';
}

export interface JsonResponse<T = unknown> {
  data: T;
  requestId: string;
  status: number;
  headers: Headers;
}

export interface BinaryResponse {
  body: ArrayBuffer;
  fileName?: string;
  requestId: string;
  status: number;
  headers: Headers;
}

function buildUrl(config: Config, options: RequestOptions): string {
  const url = new URL(apiUrl(config, options.path));
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function buildHeaders(config: Config, options: RequestOptions, requestId: string): HeadersInit {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.token}`,
    Accept: options.responseType === 'binary' ? 'application/zip, application/json' : 'application/json',
    'Request-Id': requestId,
  };
  // 上传时不要手动设置 Content-Type，交给 fetch / FormData 生成 multipart boundary。
  if (options.json !== undefined) headers['Content-Type'] = 'application/json';
  return headers;
}

function parseViolations(value: unknown): Violation[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: Violation[] = [];
  for (const item of value) {
    if (item && typeof item === 'object') {
      const raw = item as Record<string, unknown>;
      result.push({
        field: typeof raw.field === 'string' ? raw.field : '',
        reason: typeof raw.reason === 'string' ? raw.reason : 'INVALID',
        detail: typeof raw.detail === 'string' ? raw.detail : '',
      });
    }
  }
  return result.length ? result : undefined;
}

function parseRetryAfterHeader(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value.trim());
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
}

async function parseProblem(response: Response, fallbackRequestId: string): Promise<ProblemDetails> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const retryAfter = typeof raw.retryAfter === 'number'
    ? raw.retryAfter
    : parseRetryAfterHeader(response.headers.get('retry-after'));

  return {
    type: typeof raw.type === 'string' ? raw.type : undefined,
    reason: typeof raw.reason === 'string' ? raw.reason : `HTTP_${response.status}`,
    title: typeof raw.title === 'string' ? raw.title : response.statusText || 'Request failed',
    status: response.status,
    detail: typeof raw.detail === 'string' ? raw.detail : `服务端返回 HTTP ${response.status}`,
    instance: typeof raw.instance === 'string' ? raw.instance : undefined,
    violations: parseViolations(raw.violations),
    retryAfter,
    requestId: response.headers.get('request-id') || fallbackRequestId,
  };
}

async function isRetryable(status: number, readOnly: boolean): Promise<boolean> {
  return readOnly && (status === 500 || status === 502);
}

export class SunPanelClient {
  constructor(private readonly config: Config) {}

  private async fetchWithRetry(options: RequestOptions, requestId: string): Promise<Response> {
    const url = buildUrl(this.config, options);
    const readOnly = options.readOnly ?? options.method === 'GET';
    const body = options.form ?? (options.json === undefined ? undefined : JSON.stringify(options.json));

    let lastResponse: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(url, {
        method: options.method ?? 'GET',
        headers: buildHeaders(this.config, options, requestId),
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });

      if (response.ok) return response;
      lastResponse = response;
      if (attempt === 0 && await isRetryable(response.status, readOnly)) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        continue;
      }
      break;
    }
    return lastResponse as Response;
  }

  async request<T = unknown>(options: RequestOptions): Promise<JsonResponse<T>> {
    const requestId = normalizeRequestId(options.requestId);
    const response = await this.fetchWithRetry(options, requestId);
    if (!response.ok) throw new ApiError(await parseProblem(response, requestId));

    const text = await response.text();
    let data: T;
    try {
      data = text ? JSON.parse(text) as T : (undefined as T);
    } catch {
      throw new ApiError({
        type: '/openapi/v2/problems/INTERNAL_ERROR',
        reason: 'INTERNAL_ERROR',
        title: 'Invalid response',
        status: response.status,
        detail: '服务端返回了非 JSON 内容',
        requestId: response.headers.get('request-id') || requestId,
      });
    }
    return {
      data,
      requestId: response.headers.get('request-id') || requestId,
      status: response.status,
      headers: response.headers,
    };
  }

  async requestBinary(options: RequestOptions): Promise<BinaryResponse> {
    const requestId = normalizeRequestId(options.requestId);
    const response = await this.fetchWithRetry(options, requestId);
    if (!response.ok) throw new ApiError(await parseProblem(response, requestId));

    const disposition = response.headers.get('content-disposition') ?? '';
    let fileName: string | undefined;
    const quoted = disposition.match(/filename\s*=\s*"([^"]+)"/i);
    const plain = disposition.match(/filename\s*=\s*([^;]+)/i);
    const star = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (quoted) fileName = quoted[1];
    else if (star) {
      try { fileName = decodeURIComponent(star[1]); } catch { fileName = star[1]; }
    } else if (plain) fileName = plain[1].trim();

    return {
      body: await response.arrayBuffer(),
      fileName,
      requestId: response.headers.get('request-id') || requestId,
      status: response.status,
      headers: response.headers,
    };
  }
}
