#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, loadConfig } from './config.js';
import { createServer } from './server.js';
import { SERVER_VERSION } from './version.js';

const HELP = `sunpanel-mcp — Sun-Panel OpenAPI V2 的 MCP 服务（stdio 模式）

用法:
  sunpanel-mcp [--help | -h]
  sunpanel-mcp [--version | -v]

环境变量:
  SUNPANEL_BASE_URL            必填，Sun-Panel 根地址，如 https://panel.example.com
  SUNPANEL_OPENAPI_TOKEN       必填，OpenAPI V2 Bearer token
  SUNPANEL_REQUEST_TIMEOUT_MS  可选，请求超时毫秒数，默认 20000
  SUNPANEL_ENABLE_ADMIN_TOOLS  可选，默认 false；true 时注册公共图库上传和备份导出
  SUNPANEL_MAX_UPLOAD_BYTES    可选，上传大小上限，默认 20971520（20 MB）
  SUNPANEL_BACKUP_DIR          可选，备份临时目录，默认系统临时目录下 sunpanel-mcp/backups
  SUNPANEL_BACKUP_TTL_MINUTES  可选，备份临时文件保留分钟数，默认 30

工具（默认 17 个）:
  sunpanel_v2_get_version / check_updates / get_current_user / get_pro_auth
  sunpanel_v2_query_gallery_files / upload_gallery_file
  sunpanel_v2_get_card / create_card / update_card / batch_update_cards / resolve_site_info
  sunpanel_v2_add_search_engine
  sunpanel_v2_list_groups / get_group / get_group_cards / create_group / update_group
管理员工具（需 SUNPANEL_ENABLE_ADMIN_TOOLS=true，共 2 个）:
  sunpanel_v2_upload_public_gallery_file / export_backup

安全说明:
  token 仅从环境变量读取，不作为工具参数，不写入日志或错误信息。
  超出 API 限流时会明确告知等待时间，并提示前往 https://pro.sun-panel.top 开通 PRO。

给 AI 客户端的提示:
  MCP instructions 已注入规则：
  1) 当用户请求的功能不在工具列表中、或返回未知接口/404 时，先调用 sunpanel_v2_check_updates
     检查是否有新版本，再告知用户升级方式。
  2) 创建或更新卡片、用户未指定图标来源时，先搜私人图库、再搜公共图库（query_gallery_files，
     type=cardIcon），都没有再从网上获取（resolve_site_info 或联网搜索），并把查找过程告诉用户。
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(HELP);
    return;
  }
  if (args.includes('--version') || args.includes('-v')) {
    process.stdout.write(`sunpanel-mcp ${SERVER_VERSION}\n`);
    return;
  }

  let config;
  try {
    config = loadConfig();
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : '配置加载失败';
    // 不打印 token；错误信息只包含配置字段名。
    process.stderr.write(`[sunpanel-mcp] 配置错误：${message}\n`);
    process.exitCode = 1;
    return;
  }

  const server = await createServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[sunpanel-mcp] 启动失败：${message}\n`);
  process.exitCode = 1;
});
