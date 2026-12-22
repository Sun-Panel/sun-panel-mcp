import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { connectClient, json, problem, readResult, startMockServer } from './helpers.mjs';

let mock;
let ctx;

before(async () => {
  mock = await startMockServer((req, res, { body }) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const requestId = req.headers['request-id'] || 'server-generated-id';

    if (pathname === '/openapi/v2/version') return json(res, 200, { version: 'v2.0.3', versionCode: 105 }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/me') return json(res, 200, { id: 1, role: 'admin' }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/proAuth') return json(res, 200, { hasPro: false }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/gallery') {
      return json(res, 200, { items: [], total: 0, page: 1, pageSize: 20 }, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/searchEngines') {
      return json(res, 201, { iconSrc: '/a.svg', title: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', key: 'duckduckgo', isDefault: false, sort: 2 }, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/itemCards' && req.method === 'GET') {
      return json(res, 200, { id: 123, onlyName: url.searchParams.get('onlyName'), title: 'Baidu' }, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/itemCards' && req.method === 'POST') {
      return json(res, 201, { id: 124, url: JSON.parse(body.toString()).url }, { 'Request-Id': requestId, Location: '/openapi/v2/itemCards?id=124' });
    }
    if (pathname === '/openapi/v2/itemCards:update') return json(res, 200, { id: 123, title: JSON.parse(body.toString()).title ?? '' }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/itemCards:batchUpdate') {
      return json(res, 200, { successCount: 1, failCount: 1, failItems: [{ id: 124, reason: 'NOT_FOUND', detail: 'not found' }] }, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/siteInfo:resolve') return json(res, 200, { title: 'Site', host: 'xxx.cc', faviconList: [] }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/itemCardGroups' && req.method === 'GET') {
      const payload = url.searchParams.get('id') || url.searchParams.get('onlyName')
        ? { id: 45, onlyName: url.searchParams.get('onlyName'), title: 'Group 1' }
        : [{ id: 45, title: 'Group 1' }, { id: 46, title: 'Group 2' }];
      return json(res, 200, payload, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/itemCardGroups' && req.method === 'POST') return json(res, 201, { id: 45, title: JSON.parse(body.toString()).title }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/itemCardGroups/itemCards') return json(res, 200, [{ id: 123, title: 'Baidu' }], { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/itemCardGroups:update') return json(res, 200, { id: 45, title: 'Renamed' }, { 'Request-Id': requestId });
    if (pathname === '/openapi/v2/gallery/uploads' || pathname === '/openapi/v2/publicGallery/uploads') {
      return json(res, 201, { fileUrl: '/uploads/test.png' }, { 'Request-Id': requestId });
    }
    if (pathname === '/openapi/v2/backup:export') {
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="Sun-Panel_backup_test.zip"',
        'Request-Id': requestId,
      });
      res.end(Buffer.from('PK\x03\x04fake-zip-data'));
      return;
    }
    if (pathname === '/openapi/v2/rate-limited') {
      return problem(res, 429, 'ITEM_CARD_READ_RATE_LIMIT_NON_PRO', 'Non-PRO item card reads are limited to 100 calls per 30 minutes.', { retryAfter: 42 });
    }
    return problem(res, 404, 'NOT_FOUND', 'The requested OpenAPI v2 route does not exist.');
  });

  ctx = await connectClient({ baseUrl: mock.baseUrl, admin: true });
});

after(async () => {
  await ctx?.close();
  await mock?.close();
});

beforeEach(() => mock.requests.length = 0);

test('注册 19 个工具，名称统一使用 sunpanel_v2_ 前缀', async () => {
  const { tools } = await ctx.client.listTools();
  assert.equal(tools.length, 19);
  assert.ok(tools.every((t) => t.name.startsWith('sunpanel_v2_')));
});

test('管理员工具默认不注册', async () => {
  const other = await connectClient({ baseUrl: mock.baseUrl });
  try {
    const { tools } = await other.client.listTools();
    assert.equal(tools.length, 17);
    assert.ok(!tools.some((t) => t.name === 'sunpanel_v2_export_backup'));
    assert.ok(!tools.some((t) => t.name === 'sunpanel_v2_upload_public_gallery_file'));
  } finally {
    await other.close();
  }
});

test('工具注解：只读工具 readOnlyHint=true，resolve_site_info openWorldHint=true', async () => {
  const { tools } = await ctx.client.listTools();
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const name of ['sunpanel_v2_get_version', 'sunpanel_v2_get_current_user', 'sunpanel_v2_get_pro_auth', 'sunpanel_v2_query_gallery_files', 'sunpanel_v2_get_card', 'sunpanel_v2_list_groups', 'sunpanel_v2_get_group', 'sunpanel_v2_get_group_cards']) {
    assert.equal(byName[name].annotations?.readOnlyHint, true, name);
  }
  assert.equal(byName['sunpanel_v2_resolve_site_info'].annotations?.openWorldHint, true);
  assert.equal(byName['sunpanel_v2_create_card'].annotations?.readOnlyHint, false);
  assert.match(byName['sunpanel_v2_export_backup'].description, /管理员/);
  assert.match(byName['sunpanel_v2_export_backup'].description, /PRO/);
});

test('get_version 返回服务端版本，并记录请求头', async () => {
  const result = await ctx.client.callTool({ name: 'sunpanel_v2_get_version', arguments: { requestId: 'trace-001' } });
  const payload = readResult(result);
  assert.equal(payload.data.version, 'v2.0.3');
  assert.equal(payload.requestId, 'trace-001');
  const req = mock.requests[0];
  assert.equal(req.url, '/openapi/v2/version');
  assert.equal(req.headers.authorization, `Bearer ${mock.token}`);
  assert.equal(req.headers['request-id'], 'trace-001');
});

test('17 个 OpenAPI 接口 + 检查更新工具，均使用正确的方法与路径', async () => {
  const calls = [
    ['sunpanel_v2_get_version', {}, 'GET', '/openapi/v2/version'],
    ['sunpanel_v2_get_current_user', {}, 'GET', '/openapi/v2/me'],
    ['sunpanel_v2_get_pro_auth', {}, 'GET', '/openapi/v2/proAuth'],
    ['sunpanel_v2_query_gallery_files', { scope: 'private', keyword: 'icon', type: 'cardIcon', page: 1, pageSize: 20 }, 'GET', '/openapi/v2/gallery?scope=private&keyword=icon&type=cardIcon&page=1&pageSize=20'],
    ['sunpanel_v2_add_search_engine', { iconSrc: '/a.svg', title: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' }, 'POST', '/openapi/v2/searchEngines'],
    ['sunpanel_v2_get_card', { id: 123 }, 'GET', '/openapi/v2/itemCards?id=123'],
    ['sunpanel_v2_create_card', { url: 'https://example.com' }, 'POST', '/openapi/v2/itemCards'],
    ['sunpanel_v2_update_card', { id: 123, title: 'Updated' }, 'POST', '/openapi/v2/itemCards:update'],
    ['sunpanel_v2_batch_update_cards', { items: [{ id: 123, title: 'A' }] }, 'POST', '/openapi/v2/itemCards:batchUpdate'],
    ['sunpanel_v2_resolve_site_info', { url: 'https://example.com' }, 'POST', '/openapi/v2/siteInfo:resolve'],
    ['sunpanel_v2_list_groups', {}, 'GET', '/openapi/v2/itemCardGroups'],
    ['sunpanel_v2_get_group', { onlyName: 'group1' }, 'GET', '/openapi/v2/itemCardGroups?onlyName=group1'],
    ['sunpanel_v2_get_group_cards', { id: 45 }, 'GET', '/openapi/v2/itemCardGroups/itemCards?id=45'],
    ['sunpanel_v2_create_group', { title: 'Group 1' }, 'POST', '/openapi/v2/itemCardGroups'],
    ['sunpanel_v2_update_group', { id: 45, title: 'Renamed' }, 'POST', '/openapi/v2/itemCardGroups:update'],
    ['sunpanel_v2_upload_gallery_file', { filePath: path.join(os.tmpdir(), 'sunpanel-test-upload.png') }, 'POST', '/openapi/v2/gallery/uploads'],
    ['sunpanel_v2_upload_public_gallery_file', { filePath: path.join(os.tmpdir(), 'sunpanel-test-upload.png') }, 'POST', '/openapi/v2/publicGallery/uploads'],
    ['sunpanel_v2_export_backup', {}, 'POST', '/openapi/v2/backup:export'],
  ];
  await fs.writeFile(path.join(os.tmpdir(), 'sunpanel-test-upload.png'), Buffer.from('fake-png'));
  for (const [name, args, method, url] of calls) {
    mock.requests.length = 0;
    const result = await ctx.client.callTool({ name, arguments: args });
    assert.equal(result.isError, undefined, `${name}: ${JSON.stringify(result)}`);
    assert.equal(mock.requests[0].method, method, name);
    assert.equal(mock.requests[0].url, url, name);
  }
});

test('id / onlyName 互斥校验（查询与更新）', async () => {
  const cases = [
    ['sunpanel_v2_get_card', {}],
    ['sunpanel_v2_get_card', { id: 1, onlyName: 'x' }],
    ['sunpanel_v2_update_card', {}],
    ['sunpanel_v2_update_card', { id: 1, onlyName: 'x' }],
    ['sunpanel_v2_get_group', { id: 1, onlyName: 'g' }],
    ['sunpanel_v2_update_group', {}],
    ['sunpanel_v2_update_group', { id: 1, onlyName: 'g' }],
    ['sunpanel_v2_get_group_cards', { id: 0 }],
  ];
  for (const [name, args] of cases) {
    const result = await ctx.client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, `${name} ${JSON.stringify(args)}`);
    const text = result.content[0].text;
    // 字段级不合法由 MCP SDK 返回协议错误；跨字段不合法由 handler 返回结构化 Problem Details。
    assert.ok(text.includes('必须且只能提供') || text.includes('正整数') || text.includes('VALIDATION_FAILED'), text);
  }
});

test('创建接口拒绝 id，并保留 Problem Details 机器可读字段', async () => {
  const result = await ctx.client.callTool({ name: 'sunpanel_v2_create_card', arguments: { id: 9, url: 'https://example.com' } });
  assert.equal(result.isError, true);
  const payload = readResult(result);
  assert.equal(payload.reason, 'VALIDATION_FAILED');
  assert.equal(payload.status, 422);
  assert.ok(payload.detail);
});

test('批量更新保留 successCount/failCount/failItems', async () => {
  const result = await ctx.client.callTool({
    name: 'sunpanel_v2_batch_update_cards',
    arguments: { items: [{ id: 123, title: 'A' }, { id: 124, title: 'B' }] },
  });
  const payload = readResult(result);
  assert.equal(payload.data.successCount, 1);
  assert.equal(payload.data.failCount, 1);
  assert.deepEqual(payload.data.failItems[0].reason, 'NOT_FOUND');
});

test('bad request: Problem Details 原样映射（status/reason/detail/requestId）', async () => {
  const other = await startMockServer((req, res) => {
    problem(res, 404, 'NOT_FOUND', 'The item card does not exist in the current account.', { requestId: 'trace-problem' });
  });
  const c = await connectClient({ baseUrl: other.baseUrl });
  try {
    const result = await c.client.callTool({ name: 'sunpanel_v2_get_card', arguments: { id: 999 } });
    assert.equal(result.isError, true);
    const payload = readResult(result);
    assert.equal(payload.status, 404);
    assert.equal(payload.reason, 'NOT_FOUND');
    assert.equal(payload.detail, 'The item card does not exist in the current account.');
    assert.equal(payload.requestId, 'trace-problem');
  } finally {
    await c.close();
    await other.close();
  }
});

test('429 限流：保留 retryAfter，并给出中文等待提示和充值地址', async () => {
  const other = await startMockServer((req, res) => {
    res.writeHead(429, {
      'Content-Type': 'application/problem+json',
      'Retry-After': '42',
      'Request-Id': 'trace-429',
    });
    res.end(JSON.stringify({
      type: '/openapi/v2/problems/ITEM_CARD_READ_RATE_LIMIT_NON_PRO',
      reason: 'ITEM_CARD_READ_RATE_LIMIT_NON_PRO',
      title: 'Rate limit exceeded',
      status: 429,
      detail: 'Non-PRO item card reads are limited to 100 calls per 30 minutes.',
      instance: '/openapi/v2/itemCards',
    }));
  });
  const c = await connectClient({ baseUrl: other.baseUrl });
  try {
    const result = await c.client.callTool({ name: 'sunpanel_v2_get_card', arguments: { id: 1 } });
    assert.equal(result.isError, true);
    const payload = readResult(result);
    assert.equal(payload.status, 429);
    assert.equal(payload.reason, 'ITEM_CARD_READ_RATE_LIMIT_NON_PRO');
    assert.equal(payload.retryAfter, 42);
    assert.equal(payload.requestId, 'trace-429');
    assert.match(payload.hint, /42 秒/);
    assert.match(payload.hint, /等待/);
    assert.equal(payload.upgradeUrl, 'https://pro.sun-panel.top');
  } finally {
    await c.close();
    await other.close();
  }
});

test('403 PRO_LICENSE_REQUIRED：给出充值地址', async () => {
  const other = await startMockServer((req, res) => {
    problem(res, 403, 'PRO_LICENSE_REQUIRED', 'Instance PRO authorization is required for backup export.');
  });
  const c = await connectClient({ baseUrl: other.baseUrl, admin: true });
  try {
    const result = await c.client.callTool({ name: 'sunpanel_v2_export_backup', arguments: {} });
    assert.equal(result.isError, true);
    const payload = readResult(result);
    assert.equal(payload.reason, 'PRO_LICENSE_REQUIRED');
    assert.match(payload.hint, /PRO/);
    assert.equal(payload.upgradeUrl, 'https://pro.sun-panel.top');
  } finally {
    await c.close();
    await other.close();
  }
});

test('上传：扩展名白名单与大小限制', async () => {
  const badExt = path.join(os.tmpdir(), 'sunpanel-test-upload.exe');
  await fs.writeFile(badExt, Buffer.from('exe'));
  const bad = await ctx.client.callTool({ name: 'sunpanel_v2_upload_gallery_file', arguments: { filePath: badExt } });
  assert.equal(bad.isError, true);
  assert.equal(readResult(bad).reason, 'UNSUPPORTED_FILE_FORMAT');

  const small = await connectClient({ baseUrl: mock.baseUrl, maxUploadBytes: 3 });
  try {
    const result = await small.client.callTool({
      name: 'sunpanel_v2_upload_gallery_file',
      arguments: { filePath: path.join(os.tmpdir(), 'sunpanel-test-upload.png') },
    });
    assert.equal(result.isError, true);
    assert.match(readResult(result).detail, /超过上限/);
  } finally {
    await small.close();
  }

  const url = await ctx.client.callTool({ name: 'sunpanel_v2_upload_gallery_file', arguments: { filePath: 'https://example.com/a.png' } });
  assert.equal(url.isError, true);
});

test('上传使用 multipart/form-data，字段名必须是 file，且不手动设置 Content-Type', async () => {
  mock.requests.length = 0;
  await ctx.client.callTool({
    name: 'sunpanel_v2_upload_gallery_file',
    arguments: { filePath: path.join(os.tmpdir(), 'sunpanel-test-upload.png'), type: 'cardIcon' },
  });
  const req = mock.requests[0];
  assert.match(req.headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.match(req.text, /name="file"/);
  assert.match(req.text, /name="type"/);
});

test('备份导出返回临时文件路径，不返回 base64', async () => {
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sunpanel-backup-test-'));
  const c = await connectClient({ baseUrl: mock.baseUrl, admin: true, backupDir });
  try {
    const result = await c.client.callTool({ name: 'sunpanel_v2_export_backup', arguments: {} });
    const payload = readResult(result);
    assert.equal(payload.data.fileName, 'Sun-Panel_backup_test.zip');
    assert.equal(payload.data.artifactPath, path.join(backupDir, 'Sun-Panel_backup_test.zip'));
    assert.ok(payload.data.expiresAt);
    assert.ok(!JSON.stringify(result).includes('fake-zip-data'));
    const content = await fs.readFile(payload.data.artifactPath);
    assert.equal(content.toString(), 'PK\x03\x04fake-zip-data');
  } finally {
    await c.close();
    await fs.rm(backupDir, { recursive: true, force: true });
  }
});

test('备份临时文件按 TTL 清理', async () => {
  const { cleanupExpiredBackups } = await import('../dist/backup.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sunpanel-ttl-test-'));
  const old = path.join(dir, 'old.zip');
  const fresh = path.join(dir, 'fresh.zip');
  await fs.writeFile(old, 'old');
  await fs.writeFile(fresh, 'fresh');
  const oldTime = new Date(Date.now() - 60 * 60 * 1000);
  await fs.utimes(old, oldTime, oldTime);
  const removed = await cleanupExpiredBackups({ backupDir: dir, backupTtlMinutes: 30 });
  assert.deepEqual(removed, [old]);
  await fs.rm(dir, { recursive: true, force: true });
});

test('token 不出现在工具参数、错误信息和日志中', async () => {
  const { tools } = await ctx.client.listTools();
  const schemaText = JSON.stringify(tools.map((t) => t.inputSchema));
  assert.ok(!schemaText.includes('token'), '工具参数不应包含 token');
  assert.ok(!schemaText.includes('SUNPANEL_OPENAPI_TOKEN'));

  const result = await ctx.client.callTool({ name: 'sunpanel_v2_get_card', arguments: {} });
  assert.ok(!JSON.stringify(result).includes(mock.token));
  assert.ok(!JSON.stringify(readResult(result)).includes(mock.token));
});

test('iconUrl 兼容写法转换为 icon 对象，icon 优先', async () => {
  mock.requests.length = 0;
  await ctx.client.callTool({ name: 'sunpanel_v2_create_card', arguments: { url: 'https://example.com', iconUrl: 'https://x/favicon.ico' } });
  let body = JSON.parse(mock.requests[0].text);
  assert.deepEqual(body.icon, { type: 'imageUrl', src: 'https://x/favicon.ico' });
  assert.equal(body.iconUrl, undefined);

  await ctx.client.callTool({
    name: 'sunpanel_v2_create_card',
    arguments: { url: 'https://example.com', iconUrl: 'https://x/favicon.ico', icon: { type: 'onlineIcon', text: 'mdi:home' } },
  });
  body = JSON.parse(mock.requests[1].text);
  assert.deepEqual(body.icon, { type: 'onlineIcon', text: 'mdi:home' });
});

test('布尔字段必须是 JSON 布尔值，不接受 0/1/字符串', async () => {
  for (const value of [0, 1, 'true']) {
    const result = await ctx.client.callTool({
      name: 'sunpanel_v2_create_card',
      arguments: { url: 'https://example.com', showTitle: value },
    });
    assert.equal(result.isError, true, `showTitle=${value}`);
  }
});

test('卡片 sort 整数透传：创建、更新、批量更新原样发送，非整数被拒绝', async () => {
  mock.requests.length = 0;
  const created = await ctx.client.callTool({
    name: 'sunpanel_v2_create_card', arguments: { url: 'https://example.com', sort: 3 },
  });
  assert.equal(created.isError, undefined, JSON.stringify(created));
  assert.equal(JSON.parse(mock.requests[0].text).sort, 3);

  mock.requests.length = 0;
  const updated = await ctx.client.callTool({
    name: 'sunpanel_v2_update_card', arguments: { id: 123, sort: 0 },
  });
  assert.equal(updated.isError, undefined, JSON.stringify(updated));
  assert.equal(JSON.parse(mock.requests[0].text).sort, 0);

  mock.requests.length = 0;
  const batch = await ctx.client.callTool({
    name: 'sunpanel_v2_batch_update_cards',
    arguments: { items: [{ id: 123, sort: -2 }, { id: 124, title: 'B' }] },
  });
  assert.equal(batch.isError, undefined, JSON.stringify(batch));
  const items = JSON.parse(mock.requests[0].text).items;
  assert.equal(items[0].sort, -2);
  assert.equal(items[1].sort, undefined);

  for (const value of [1.5, '3', true]) {
    const bad = await ctx.client.callTool({
      name: 'sunpanel_v2_create_card', arguments: { url: 'https://example.com', sort: value },
    });
    assert.equal(bad.isError, true, `sort=${JSON.stringify(value)}`);
  }
});

test('标题显示默认按卡片尺寸生效，用户显式指定优先', async () => {
  const created = async (args) => {
    mock.requests.length = 0;
    const result = await ctx.client.callTool({
      name: 'sunpanel_v2_create_card', arguments: { url: 'https://example.com', ...args },
    });
    assert.equal(result.isError, undefined, JSON.stringify(result));
    return JSON.parse(mock.requests[0].text);
  };
  assert.equal((await created({ cardSize: '1x2' })).showTitle, false);
  assert.equal((await created({ cardSize: '1x1' })).showTitle, true);
  assert.equal((await created({})).showTitle, true);
  assert.equal((await created({ cardSize: '2x2' })).showTitle, undefined);
  assert.equal((await created({ cardSize: '1x2', showTitle: true })).showTitle, true);

  mock.requests.length = 0;
  await ctx.client.callTool({ name: 'sunpanel_v2_update_card', arguments: { id: 123, cardSize: '1x2' } });
  assert.equal(JSON.parse(mock.requests[0].text).showTitle, false);
  mock.requests.length = 0;
  await ctx.client.callTool({ name: 'sunpanel_v2_update_card', arguments: { id: 123, title: 'X' } });
  assert.equal(JSON.parse(mock.requests[0].text).showTitle, undefined);

  mock.requests.length = 0;
  await ctx.client.callTool({
    name: 'sunpanel_v2_batch_update_cards',
    arguments: { items: [{ id: 123, cardSize: '1x1' }, { id: 124, title: 'B' }] },
  });
  const items = JSON.parse(mock.requests[0].text).items;
  assert.equal(items[0].showTitle, true);
  assert.equal(items[1].showTitle, undefined);
});

test('卡片字段改为字符串枚举，旧数字枚举被拒绝', async () => {
  mock.requests.length = 0;
  const ok = await ctx.client.callTool({
    name: 'sunpanel_v2_create_card',
    arguments: {
      url: 'https://example.com', cardSize: '2x2', openMethod: 'modal',
      icon: { type: 'onlineIcon', text: 'mdi:home' },
    },
  });
  assert.equal(ok.isError, undefined);
  const body = JSON.parse(mock.requests[0].text);
  assert.equal(body.cardSize, '2x2');
  assert.equal(body.openMethod, 'modal');
  assert.equal(body.icon.type, 'onlineIcon');

  for (const args of [
    { url: 'https://example.com', cardSize: 2 },
    { url: 'https://example.com', openMethod: 3 },
    { url: 'https://example.com', icon: { type: 3, text: 'mdi:home' } },
    { url: 'https://example.com', cardSize: '3x3' },
  ]) {
    const result = await ctx.client.callTool({ name: 'sunpanel_v2_create_card', arguments: args });
    assert.equal(result.isError, true, JSON.stringify(args));
  }
});

test('图库查询与上传 type 使用新字符串枚举', async () => {
  mock.requests.length = 0;
  const bad = await ctx.client.callTool({
    name: 'sunpanel_v2_query_gallery_files', arguments: { scope: 'private', keyword: 'icon', type: 1 },
  });
  assert.equal(bad.isError, true);
  assert.equal(mock.requests.length, 0);

  const ok = await ctx.client.callTool({
    name: 'sunpanel_v2_query_gallery_files', arguments: { scope: 'public', keyword: 'icon', type: 'wallpaper' },
  });
  assert.equal(ok.isError, undefined, JSON.stringify(ok));
  assert.equal(mock.requests[0].url, '/openapi/v2/gallery?scope=public&keyword=icon&type=wallpaper');

  const upload = await ctx.client.callTool({
    name: 'sunpanel_v2_upload_gallery_file',
    arguments: { filePath: path.join(os.tmpdir(), 'sunpanel-test-upload.png'), type: 'wallpaper' },
  });
  assert.equal(upload.isError, undefined);
  assert.match(mock.requests[1].text, /name="type"\r?\n\r?\nwallpaper/);
});

test('新增接口参数校验：图库必填项与搜索引擎约束', async () => {
  const cases = [
    ['sunpanel_v2_query_gallery_files', {}],
    ['sunpanel_v2_query_gallery_files', { scope: 'bad', keyword: 'x' }],
    ['sunpanel_v2_query_gallery_files', { scope: 'private', keyword: 'x', pageSize: 101 }],
    ['sunpanel_v2_add_search_engine', {}],
    ['sunpanel_v2_add_search_engine', { iconSrc: 'data:image/png;base64,xxx', title: 'X', url: 'https://example.com' }],
    ['sunpanel_v2_add_search_engine', { iconSrc: '/a.svg', title: 'X', url: 'example.com' }],
    ['sunpanel_v2_add_search_engine', { iconSrc: '/a.svg', title: 'X', url: 'https://example.com', isDefault: true }],
    ['sunpanel_v2_add_search_engine', { iconSrc: '/a.svg', title: 'X', url: 'https://example.com', sort: -1 }],
  ];
  for (const [name, args] of cases) {
    const result = await ctx.client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, `${name} ${JSON.stringify(args)}`);
  }
});

test('新增接口响应原样透传：me / proAuth / gallery / searchEngines', async () => {
  const me = readResult(await ctx.client.callTool({ name: 'sunpanel_v2_get_current_user', arguments: {} }));
  assert.deepEqual(me.data, { id: 1, role: 'admin' });
  const pro = readResult(await ctx.client.callTool({ name: 'sunpanel_v2_get_pro_auth', arguments: {} }));
  assert.equal(pro.data.hasPro, false);
  const gallery = readResult(await ctx.client.callTool({ name: 'sunpanel_v2_query_gallery_files', arguments: { scope: 'private', keyword: 'x' } }));
  assert.equal(gallery.data.total, 0);
  const engine = readResult(await ctx.client.callTool({
    name: 'sunpanel_v2_add_search_engine',
    arguments: { iconSrc: '/a.svg', title: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', key: 'duckduckgo' },
  }));
  assert.equal(engine.data.isDefault, false);
  assert.equal(engine.data.sort, 2);
});
