import type { Config } from './config.js';
import { NPM_PACKAGE, NPM_URL, RELEASES_URL, SERVER_VERSION } from './version.js';

const GITHUB_RELEASES_URL = 'https://api.github.com/repos/Sun-Panel/sun-panel-mcp/releases/latest';
const NPM_REGISTRY_URL = 'https://registry.npmjs.org/@sun-panel%2fsun-panel-mcp/latest';

export interface UpdateSource {
  source: 'github' | 'npm';
  latestVersion?: string;
  url: string;
  error?: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  sources: UpdateSource[];
  repositoryUrl: string;
  releasesUrl: string;
  npmUrl: string;
  hint: string;
}

/** 把 v1.2.3 / 1.2 之类的版本字符串拆成可比较的数字数组。 */
function parseVersion(raw: string | undefined): number[] | undefined {
  if (!raw) return undefined;
  const match = String(raw).trim().match(/^v?(\d+(?:\.\d+)*)/i);
  if (!match) return undefined;
  return match[1].split('.').map((part) => Number(part) || 0);
}

/** a > b 返回正数，a < b 返回负数，相等返回 0。 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a) ?? [0];
  const right = parseVersion(b) ?? [0];
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function cleanVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

async function fetchJson(url: string, timeoutMs: number, headers: Record<string, string>, fetchImpl: typeof fetch): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'sunpanel-mcp', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  if (!body || typeof body !== 'object') throw new Error('响应不是 JSON 对象');
  return body as Record<string, unknown>;
}

async function checkGithub(timeoutMs: number, fetchImpl: typeof fetch): Promise<UpdateSource> {
  try {
    const body = await fetchJson(GITHUB_RELEASES_URL, timeoutMs, {
      Accept: 'application/vnd.github+json',
    }, fetchImpl);
    const tag = typeof body.tag_name === 'string' ? body.tag_name : undefined;
    if (!tag) throw new Error('响应缺少 tag_name');
    return { source: 'github', latestVersion: cleanVersion(tag), url: RELEASES_URL };
  } catch (error) {
    return { source: 'github', url: RELEASES_URL, error: error instanceof Error ? error.message : String(error) };
  }
}

async function checkNpm(timeoutMs: number, fetchImpl: typeof fetch): Promise<UpdateSource> {
  try {
    const body = await fetchJson(NPM_REGISTRY_URL, timeoutMs, {}, fetchImpl);
    const version = typeof body.version === 'string' ? body.version : undefined;
    if (!version) throw new Error('响应缺少 version');
    return { source: 'npm', latestVersion: cleanVersion(version), url: NPM_URL };
  } catch (error) {
    return { source: 'npm', url: NPM_URL, error: error instanceof Error ? error.message : String(error) };
  }
}

/** 同时查询 GitHub Releases 与 npm registry，任一成功即可给出最新版本。 */
export async function checkForUpdates(config: Config, fetchImpl: typeof fetch = fetch): Promise<UpdateCheckResult> {
  const timeoutMs = Math.min(Math.max(config.timeoutMs, 2000), 10000);
  const sources = await Promise.all([checkGithub(timeoutMs, fetchImpl), checkNpm(timeoutMs, fetchImpl)]);
  const versions = sources
    .map((source) => source.latestVersion)
    .filter((value): value is string => Boolean(value));

  let latestVersion: string | undefined;
  for (const version of versions) {
    if (!latestVersion || compareVersions(version, latestVersion) > 0) latestVersion = version;
  }

  const base = {
    currentVersion: SERVER_VERSION,
    latestVersion,
    sources,
    repositoryUrl: `https://github.com/Sun-Panel/sun-panel-mcp`,
    releasesUrl: RELEASES_URL,
    npmUrl: NPM_URL,
  };

  if (!latestVersion) {
    return {
      ...base,
      updateAvailable: undefined,
      hint: `暂时无法连接版本数据源（GitHub / npm）。请手动查看 ${RELEASES_URL} 或 ${NPM_URL}。`,
    };
  }

  const updateAvailable = compareVersions(latestVersion, SERVER_VERSION) > 0;
  return {
    ...base,
    updateAvailable,
    hint: updateAvailable
      ? `发现新版本 ${latestVersion}（当前 ${SERVER_VERSION}）。npx 用户请运行 npx -y ${NPM_PACKAGE}@latest；本地构建用户请拉取最新代码后重新 npm run build 并重启 MCP 客户端。发布说明：${RELEASES_URL}`
      : `当前已是最新版本 ${SERVER_VERSION}。若仍缺少需要的功能，请到 ${RELEASES_URL} 反馈。`,
  };
}
