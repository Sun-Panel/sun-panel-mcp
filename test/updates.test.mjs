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
    if (url.includes('api.github.com')) return Promise.resolve(jsonResponse(200, { tag_name: 'v1.0.4' }));
    if (url.includes('registry.npmjs.org')) return Promise.resolve(jsonResponse(200, { version: '1.0.4' }));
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
    assert.equal(payload.data.latestVersion, '1.0.4');
    assert.equal(payload.requestId, 'upd-1');
  } finally {
    await c.close();
  }
});

test('check_updates：已是最新版本时提示无需升级', async () => {
  stubFetch((url) => {
    if (url.includes('api.github.com')) return Promise.resolve(jsonResponse(200, { tag_name: 'v1.0.3' }));
    if (url.includes('registry.npmjs.org')) return Promise.resolve(jsonResponse(200, { version: '1.0.3' }));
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

test('MCP instructions 包含“建卡与写入”六条规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const instructions = c.client.getInstructions();
    assert.ok(instructions, 'instructions 不应为空');
    assert.match(instructions, /建卡与写入规则/);
    // 9. URL 先解析再建卡
    assert.match(instructions, /resolve_site_info 解析该 URL/);
    assert.match(instructions, /不要自己编造/);
    assert.match(instructions, /同一个 URL 只解析一次/);
    // 10. onlyName 按需填写、按需查重
    assert.match(instructions, /onlyName 不是必填字段/);
    assert.match(instructions, /用户没有明确要求填写时，直接留空/);
    assert.match(instructions, /只有当用户明确要求填写/);
    assert.match(instructions, /按该 onlyName 查询是否已存在/);
    // 11. 写操作不盲目重试
    assert.match(instructions, /不要盲目自动重试/);
    assert.match(instructions, /不是幂等的/);
    assert.match(instructions, /最多重试一次/);
    assert.match(instructions, /pro\.sun-panel\.top/);
    // 12. 多张改动优先 batch
    assert.match(instructions, /batch_update_cards 批量更新/);
    assert.match(instructions, /不要循环调用 sunpanel_v2_update_card/);
  } finally {
    await c.close();
  }
});

test('MCP instructions 包含“回复语言跟随用户提问”规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const instructions = c.client.getInstructions();
    assert.ok(instructions, 'instructions 不应为空');
    assert.match(instructions, /回复语言规则/);
    assert.match(instructions, /始终使用用户提问所用的语言回复用户/);
    assert.match(instructions, /中文提问用中文/);
    assert.match(instructions, /按用户语言翻译表述/);
    assert.match(instructions, /准确保留等待时长/);
    assert.match(instructions, /pro\.sun-panel\.top/);
    assert.match(instructions, /不要改写数值/);
    assert.match(instructions, /不要遗漏链接/);
  } finally {
    await c.close();
  }
});

test('建卡相关工具描述包含按需查重 / 先解析 / 不重试 / 优先批量指引', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const { tools } = await c.client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.match(byName['sunpanel_v2_create_card'].description, /onlyName 非必填/);
    assert.match(byName['sunpanel_v2_create_card'].description, /用户没要求就留空/);
    assert.match(byName['sunpanel_v2_create_card'].description, /先用 get_card 查重/);
    assert.match(byName['sunpanel_v2_create_card'].description, /先用 resolve_site_info 解析填充/);
    assert.match(byName['sunpanel_v2_create_card'].description, /不要盲目重试/);
    assert.match(byName['sunpanel_v2_create_group'].description, /onlyName 非必填/);
    assert.match(byName['sunpanel_v2_create_group'].description, /先用 get_group 查重/);
    assert.match(byName['sunpanel_v2_batch_update_cards'].description, /不要循环调用 update_card/);
    assert.match(byName['sunpanel_v2_resolve_site_info'].description, /先用本工具解析后填充/);
  } finally {
    await c.close();
  }
});

test('建卡工具 inputSchema 暴露 sort，MCP instructions 说明排序规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const { tools } = await c.client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    const createSort = byName['sunpanel_v2_create_card'].inputSchema.properties.sort;
    const updateSort = byName['sunpanel_v2_update_card'].inputSchema.properties.sort;
    const batchSort = byName['sunpanel_v2_batch_update_cards'].inputSchema.properties.items.items.properties.sort;
    for (const field of [createSort, updateSort, batchSort]) {
      assert.ok(field, 'sort 必须出现在 inputSchema 中');
      assert.match(field.description, /数值越小越靠前/);
    }
    const instructions = c.client.getInstructions();
    assert.match(instructions, /卡片的 sort 是整数排序值/);
    assert.match(instructions, /创建卡片不传会排到末尾/);
    assert.match(instructions, /更新卡片（含批量更新）不传会保持原值/);
  } finally {
    await c.close();
  }
});

test('MCP instructions 与工具描述包含标题显示默认规则', async () => {
  const { connectClient } = await import('./helpers.mjs');
  const c = await connectClient({ baseUrl: 'http://127.0.0.1:1' });
  try {
    const instructions = c.client.getInstructions();
    assert.match(instructions, /1x2 卡片不显示标题/);
    assert.match(instructions, /1x1 卡片显示标题/);
    assert.match(instructions, /显式指定 showTitle 时以用户为准/);
    const { tools } = await c.client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.match(byName['sunpanel_v2_create_card'].description, /1x2 默认不显示标题、1x1 默认显示标题/);
    assert.match(byName['sunpanel_v2_update_card'].description, /1x2 默认隐藏标题、1x1 默认显示标题/);
    assert.match(byName['sunpanel_v2_batch_update_cards'].description, /1x2 隐藏、1x1 显示/);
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
