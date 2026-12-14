import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../dist/server.js';

const TEST_TOKEN = 'dummy-token-for-mock-server-only';

export async function startMockServer(handler = () => {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    requests.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: raw,
      text: raw.toString('utf8'),
    });
    await handler(req, res, { body: raw, text: raw.toString('utf8'), requests });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    token: TEST_TOKEN,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function connectClient(overrides = {}) {
  const config = {
    SUNPANEL_BASE_URL: overrides.baseUrl ?? 'http://127.0.0.1:1',
    SUNPANEL_OPENAPI_TOKEN: overrides.token ?? TEST_TOKEN,
    SUNPANEL_ENABLE_ADMIN_TOOLS: overrides.admin === true ? 'true' : 'false',
    SUNPANEL_MAX_UPLOAD_BYTES: String(overrides.maxUploadBytes ?? 20 * 1024 * 1024),
    SUNPANEL_BACKUP_DIR: overrides.backupDir ?? '/tmp/sunpanel-mcp-test-backups',
    SUNPANEL_BACKUP_TTL_MINUTES: String(overrides.backupTtlMinutes ?? 30),
  };
  const { loadConfig } = await import('../dist/config.js');
  const server = await createServer(loadConfig(config));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return {
    client,
    server,
    async close() {
      await client.close();
      await server.close();
    },
  };
}

export function readResult(result) {
  return JSON.parse(result.content[0].text);
}

export function json(res, status, payload, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(payload));
}

export function problem(res, status, reason, detail, extra = {}) {
  const { requestId, ...rest } = extra;
  json(res, status, {
    type: `/openapi/v2/problems/${reason}`,
    reason,
    title: 'Request failed',
    status,
    detail,
    instance: '/openapi/v2/itemCards',
    ...rest,
  }, { 'Content-Type': 'application/problem+json', ...(requestId ? { 'Request-Id': requestId } : {}) });
}
