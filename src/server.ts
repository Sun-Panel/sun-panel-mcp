import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SunPanelClient } from './client.js';
import type { Config } from './config.js';
import { registerTools } from './tools.js';
import { SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_VERSION } from './version.js';

export { SERVER_NAME, SERVER_VERSION } from './version.js';

export async function createServer(config: Config): Promise<McpServer> {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  await registerTools({
    server,
    client: new SunPanelClient(config),
    config,
  });
  return server;
}
