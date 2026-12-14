import os from 'node:os';
import path from 'node:path';

export interface Config {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  enableAdminTools: boolean;
  maxUploadBytes: number;
  backupDir: string;
  backupTtlMinutes: number;
}

export class ConfigError extends Error {}

function parsePositiveInt(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(`${name} 必须是正整数，当前值：${raw}`);
  }
  return value;
}

function parseBoolean(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = raw.trim().toLowerCase();
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new ConfigError(`${name} 必须是 true 或 false，当前值：${raw}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const baseUrl = (env.SUNPANEL_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const token = (env.SUNPANEL_OPENAPI_TOKEN ?? '').trim();

  if (!baseUrl) throw new ConfigError('缺少 SUNPANEL_BASE_URL，请设置为 Sun-Panel 根地址，例如 https://panel.example.com');
  if (!token) throw new ConfigError('缺少 SUNPANEL_OPENAPI_TOKEN，请在 Sun-Panel「设置 → OpenAPI」中获取 token');

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new ConfigError(`SUNPANEL_BASE_URL 不是合法的 URL：${baseUrl}`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new ConfigError(`SUNPANEL_BASE_URL 只支持 http 或 https，当前协议：${parsedUrl.protocol}`);
  }

  return {
    baseUrl,
    token,
    timeoutMs: parsePositiveInt('SUNPANEL_REQUEST_TIMEOUT_MS', env.SUNPANEL_REQUEST_TIMEOUT_MS, 20000),
    enableAdminTools: parseBoolean('SUNPANEL_ENABLE_ADMIN_TOOLS', env.SUNPANEL_ENABLE_ADMIN_TOOLS, false),
    maxUploadBytes: parsePositiveInt('SUNPANEL_MAX_UPLOAD_BYTES', env.SUNPANEL_MAX_UPLOAD_BYTES, 20971520),
    backupDir: (env.SUNPANEL_BACKUP_DIR ?? '').trim() || path.join(os.tmpdir(), 'sunpanel-mcp', 'backups'),
    backupTtlMinutes: parsePositiveInt('SUNPANEL_BACKUP_TTL_MINUTES', env.SUNPANEL_BACKUP_TTL_MINUTES, 30),
  };
}

export function apiUrl(config: Config, endpoint: string): string {
  const suffix = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${config.baseUrl}/openapi/v2${suffix}`;
}
