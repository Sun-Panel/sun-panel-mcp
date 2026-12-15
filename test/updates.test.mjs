import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareVersions, checkForUpdates } from '../dist/updates.js';

const originalFetch = globalThis.fetch;

after(() => {
  globalThis.fetch = originalFetch;
});

/** 用可控响应替换全局 fetch，避免测试访问真实 GitHub / npm。 */
function stubFetch(handler) {
  globalThis.fetch = async (url, init) => handler(String(url), init);
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

test('compareVersions：正确比较 x.y.z 与带 v 前缀的版本', () => {
  assert.ok(compareVersions('1.1.0', '1.0.0') > 0);
  assert.ok(compareVersions('1.0.0', '1.0.1') < 0);
  assert.equal(compareVersions('v2.0.0', '2.0.0'), 0);
  assert.ok(compareVersions('2.0', '1.9.9') > 0);
});

test('checkForUpdates：GitHub 与 npm 都有新版本时取最高版本', async () => {
  stubFetch((url) => {
    if (url.includes('api.github.com')) return Promise.resolve(jsonResponse(200, { tag_name: 'v1.2.0' }));
    if (url.includes('registry.npmjs.org')) return Promise.resolve(jsonResponse(200, { version: '1.3.0' }));
    throw new Error('unexpected url ' + url);
  });
  const { loadConfig } = await import('../dist/config.js');
  const result = await checkForUpdates(loadConfig({
    SUNPANEL_BASE_URL: 'http://127.0.0.1:1',
    SUNPANEL_OPENAPI_TOKEN: 'dummy',
  }));
  assert.equal(result.latestVersion, '1.3.0');
  assert.equal(result.updateAvailable, true);
  assert.match(result.hint, /1\.3\.0/);
  assert.match(result.hint, /npx -y @sun-panel\/sun-panel-mcp@latest/);
  assert.equal(result.sources.length, 2);
  assert.ok(result.sources.every((s) => !s.error));
});

test('check_updates：工具调用返回最新版本且 readOnly/openWorld 注解正确', async () => {
  stubFetch((url) => {
    if (url.includes('api.github.com')) return Promise.resolve(jsonResponse(200, { tag_name: 'v1.0.2' }));
    if (url.includes('registry.npmjs.org')) return Promise.resolve(jsonResponse(200, { version: '1.0.2' }));
    throw new Error('unexpected url ' + url);
  });
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const { tools } = await c.client.listTools();
    const tool = tools.find((t) => t.name === 'sunpanel_v2_check_updates');
    assert.ok(tool);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.openWorldHint, true);

    const result = await c.client.callTool({ name: 'sunpanel_v2_check_updates', arguments: { requestId: 'upd-1' } });
    assert.equal(result.isError, undefined, JSON.stringify(result));
    const payload = JSON.parse(result.content[0].text);
    assert.equal(payload.data.updateAvailable, true);
    assert.equal(payload.data.latestVersion, '1.0.2');
    assert.equal(payload.requestId, 'upd-1');
  } finally {
    await c.close();
  }
});

test('check_updates：已是最新版本时提示无需升级', async () => {
  stubFetch((url) => {
    if (url.includes('api.github.com')) return Promise.resolve(jsonResponse(200, { tag_name: 'v1.0.1' }));
    if (url.includes('registry.npmjs.org')) return Promise.resolve(jsonResponse(200, { version: '1.0.1' }));
    throw new Error('unexpected url ' + url);
  });
  const { loadConfig } = await import('../dist/config.js');
  const result = await checkForUpdates(loadConfig({
    SUNPANEL_BASE_URL: 'http://127.0.0.1:1',
    SUNPANEL_OPENAPI_TOKEN: 'dummy',
  }));
  assert.equal(result.updateAvailable, false);
  assert.match(result.hint, /已是最新版本/);
});

test('check_updates：两个数据源都失败时优雅降级', async () => {
  stubFetch(() => Promise.resolve(jsonResponse(503, {})));
  const { loadConfig } = await import('../dist/config.js');
  const result = await checkForUpdates(loadConfig({
    SUNPANEL_BASE_URL: 'http://127.0.0.1:1',
    SUNPANEL_OPENAPI_TOKEN: 'dummy',
  }));
  assert.equal(result.latestVersion, undefined);
  assert.equal(result.updateAvailable, undefined);
  assert.ok(result.sources.every((s) => s.error));
  assert.match(result.hint, /无法连接版本数据源/);
});

test('MCP instructions 包含“功能缺失先检查新版本”的规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const instructions = c.client.getInstructions();
    assert.ok(instructions, 'instructions 不应为空');
    assert.match(instructions, /工具列表/);
    assert.match(instructions, /sunpanel_v2_check_updates/);
    assert.match(instructions, /404 NOT_FOUND/);
  } finally {
    await c.close();
  }
});

test('MCP instructions 包含“图标来源优先级”规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const instructions = c.client.getInstructions();
    assert.ok(instructions, 'instructions 不应为空');
    assert.match(instructions, /图标来源规则/);
    assert.match(instructions, /私人图库/);
    assert.match(instructions, /公共图库/);
    assert.match(instructions, /query_gallery_files/);
    assert.match(instructions, /scope=private/);
    assert.match(instructions, /scope=public/);
    assert.match(instructions, /cardIcon/);
    assert.match(instructions, /resolve_site_info/);
    assert.match(instructions, /从网上获取/);
    assert.match(instructions, /把每一步的查找过程和结果如实告诉用户/);
    // 明确 upload 只能吃本地路径，不能直接下载 URL。
    assert.match(instructions, /filePath 只接受本地路径、不接受 URL/);
  } finally {
    await c.close();
  }
});

test('create/update_card 与 query_gallery_files 工具描述包含图标来源指引', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const { tools } = await c.client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.match(byName['sunpanel_v2_create_card'].description, /搜私人图库、再搜公共图库/);
    assert.match(byName['sunpanel_v2_update_card'].description, /先搜私人图库、再搜公共图库/);
    assert.match(byName['sunpanel_v2_query_gallery_files'].description, /先查 private、再查 public/);
  } finally {
    await c.close();
  }
});

test('SERVER_VERSION 与 package.json 版本保持一致', async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(await fs.readFile(path.join(here, '..', 'package.json'), 'utf8'));
  const { SERVER_VERSION } = await import('../dist/version.js');
  assert.equal(SERVER_VERSION, pkg.version);
});
