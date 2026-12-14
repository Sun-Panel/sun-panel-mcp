import { randomUUID } from 'node:crypto';

export const PRO_UPGRADE_URL = 'https://pro.sun-panel.top';

export interface Violation {
  field: string;
  reason: string;
  detail: string;
}

export interface ProblemDetails {
  type?: string;
  reason?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  violations?: Violation[];
  retryAfter?: number;
  requestId?: string;
  /** 面向用户的中文提示（限流 / PRO 授权等），由 MCP 服务补充，不影响机器可读字段 */
  hint?: string;
  /** 需要升级 PRO 时给出的充值地址 */
  upgradeUrl?: string;
}

/** 非 2xx 响应统一抛出的错误，保留 Problem Details 的全部机器可读字段。 */
export class ApiError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail || problem.title || `HTTP ${problem.status ?? 'error'}`);
    this.name = 'ApiError';
    this.problem = problem;
  }
}

/** 本地（MCP 层）校验失败，映射为与服务端一致的 Problem Details。 */
export class LocalValidationError extends Error {
  readonly problem: ProblemDetails;

  constructor(detail: string, violations: Violation[] = [], reason = 'VALIDATION_FAILED', status = 422) {
    super(detail);
    this.name = 'LocalValidationError';
    this.problem = {
      type: `/openapi/v2/problems/${reason}`,
      reason,
      title: reason === 'INVALID_ARGUMENT' ? 'Invalid argument' : 'Validation failed',
      status,
      detail,
      violations: violations.length ? violations : undefined,
    };
  }
}

/** 客户端侧错误（文件不存在、扩展名不支持、大小超限等）。 */
export class ClientError extends Error {
  readonly problem: ProblemDetails;

  constructor(detail: string, reason = 'INVALID_ARGUMENT', status = 400) {
    super(detail);
    this.name = 'ClientError';
    this.problem = {
      type: `/openapi/v2/problems/${reason}`,
      reason,
      title: reason === 'UNSUPPORTED_FILE_FORMAT' ? 'Unsupported file format' : 'Invalid argument',
      status,
      detail,
    };
  }
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
}

/**
 * 根据用户要求补充中文提示：
 * - 429 且为 NON_PRO 限流：告知需要等待多久，并给出 PRO 充值地址；
 * - 403 PRO_LICENSE_REQUIRED：告知需要开通 PRO，并给出充值地址。
 * 提示只放在 hint 字段，不改写服务端的 detail，保证机器可读字段原样保留。
 */
export function withUserHint(problem: ProblemDetails): ProblemDetails {
  const reason = problem.reason ?? '';
  const status = problem.status ?? 0;
  const isNonProRateLimit = status === 429 || reason.endsWith('_RATE_LIMIT_NON_PRO') || reason === 'RATE_LIMIT_EXCEEDED';

  if (isNonProRateLimit) {
    const seconds = typeof problem.retryAfter === 'number' && problem.retryAfter > 0 ? problem.retryAfter : 60;
    return {
      ...problem,
      retryAfter: seconds,
      hint: `已触发非 PRO 限流：请等待 ${formatWait(seconds)} 后再试；也可以前往 ${PRO_UPGRADE_URL} 开通 PRO 解除限流。`,
      upgradeUrl: PRO_UPGRADE_URL,
    };
  }

  if (reason === 'PRO_LICENSE_REQUIRED') {
    return {
      ...problem,
      hint: `此接口需要实例 PRO 授权（且账号为管理员），请前往 ${PRO_UPGRADE_URL} 开通或续费后重试。`,
      upgradeUrl: PRO_UPGRADE_URL,
    };
  }

  return problem;
}

export function normalizeRequestId(raw: string | undefined): string {
  if (!raw) return randomUUID();
  const cleaned = raw.replace(/[\r\n]/g, '').slice(0, 128);
  return cleaned || randomUUID();
}

export function toProblem(error: unknown): ProblemDetails {
  if (error instanceof ApiError || error instanceof LocalValidationError || error instanceof ClientError) {
    return withUserHint(error.problem);
  }
  if (error instanceof Error) {
    return {
      type: '/openapi/v2/problems/INTERNAL_ERROR',
      reason: 'INTERNAL_ERROR',
      title: 'Internal server error',
      status: 500,
      detail: error.message,
      requestId: randomUUID(),
    };
  }
  return {
    type: '/openapi/v2/problems/INTERNAL_ERROR',
    reason: 'INTERNAL_ERROR',
    title: 'Internal server error',
    status: 500,
    detail: String(error),
    requestId: randomUUID(),
  };
}
