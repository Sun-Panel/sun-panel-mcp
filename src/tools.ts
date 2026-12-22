import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod';
import { cleanupExpiredBackups, saveBackup } from './backup.js';
import type { Config } from './config.js';
import { SunPanelClient } from './client.js';
import { LocalValidationError, toProblem } from './errors.js';
import {
  addSearchEngineSchema, applyCardTitleDefault, backupSchema, batchUpdateCardsInput, batchUpdateCardsSchema,
  checkUpdatesSchema, createCardInput, createCardSchema, createGroupInput, createGroupSchema,
  currentUserSchema, getCardInput, getCardSchema, getGroupCardsSchema, getGroupInput, getGroupSchema,
  listGroupsSchema, normalizeCardPayload, proAuthSchema, queryGalleryFilesSchema,
  resolveSiteInfoSchema, updateCardInput, updateCardSchema, updateGroupInput, updateGroupSchema,
  uploadSchema, versionSchema,
} from './schemas.js';
import { checkForUpdates } from './updates.js';
import { prepareUpload } from './upload.js';

interface ToolDeps {
  server: McpServer;
  client: SunPanelClient;
  config: Config;
}

function success(data: unknown, requestId: string): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify({ requestId, data }, null, 2) }],
  };
}

function failure(error: unknown): CallToolResult {
  const problem = toProblem(error);
  return {
    content: [{ type: 'text', text: JSON.stringify(problem, null, 2) }],
    isError: true,
  };
}

function parseArgs<S extends z.ZodTypeAny>(schema: S, args: unknown): z.infer<S> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => {
      const field = issue.path.length ? issue.path.join('.') : '(root)';
      return `${field}: ${issue.message}`;
    });
    throw new LocalValidationError(details.join('; '), details.map((detail) => ({
      field: detail.split(':')[0],
      reason: 'INVALID',
      detail,
    })));
  }
  return parsed.data;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const ADMIN_DESCRIPTION = '需要管理员角色和实例 PRO 授权，默认关闭（SUNPANEL_ENABLE_ADMIN_TOOLS=true 才注册）。';

export async function registerTools({ server, client, config }: ToolDeps): Promise<void> {
  void cleanupExpiredBackups(config).catch(() => undefined);

  server.registerTool('sunpanel_v2_get_version', {
    title: '获取版本号 / 连接测试',
    description: '调用 GET /openapi/v2/version，返回服务端版本号，用于连接测试。只读。',
    inputSchema: versionSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(versionSchema, args);
      const res = await client.request({ method: 'GET', path: '/version', requestId: input.requestId, readOnly: true });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_check_updates', {
    title: '检查 MCP 服务新版本',
    description: '查询 GitHub Releases 与 npm registry 的最新版本，与当前版本比较。当用户请求的功能不在工具列表中、或返回未知接口/404 时应先调用本工具，确认是否需要升级。只读，会访问公网，网络失败时优雅降级。',
    inputSchema: checkUpdatesSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args) => {
    try {
      const input = parseArgs(checkUpdatesSchema, args);
      const result = await checkForUpdates(config);
      return success(result, input.requestId ?? 'check-updates');
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_get_current_user', {
    title: '获取当前用户',
    description: '调用 GET /openapi/v2/me，返回当前 token 对应账号的 id 与角色（admin/user/unknown）。只读，不含任何敏感字段。',
    inputSchema: currentUserSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(currentUserSchema, args);
      const res = await client.request({ method: 'GET', path: '/me', requestId: input.requestId, readOnly: true });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_get_pro_auth', {
    title: '查询 PRO 授权状态',
    description: '调用 GET /openapi/v2/proAuth，返回 hasPro 布尔值，判断实例 PRO 授权是否有效。只读。',
    inputSchema: proAuthSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(proAuthSchema, args);
      const res = await client.request({ method: 'GET', path: '/proAuth', requestId: input.requestId, readOnly: true });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_get_card', {
    title: '查询卡片',
    description: '按 id 或 onlyName 查询当前账号下的一张卡片，二者必须且只能提供其一。只读；非 PRO 每 30 分钟限 100 次。',
    inputSchema: getCardInput,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(getCardSchema, args);
      const res = await client.request({
        method: 'GET', path: '/itemCards', readOnly: true, requestId: input.requestId,
        query: { id: input.id, onlyName: input.onlyName },
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_create_card', {
    title: '创建卡片',
    description: '创建图标卡片，url 必填，禁止传 id。cardSize 取 1x1/1x2/2x2，openMethod 取 currentTab/newTab/modal，icon.type 取 text/imageUrl/onlineIcon。用户未明确要求标题显示时，1x2 默认不显示标题、1x1 默认显示标题，服务会自动补 showTitle；用户显式指定的 showTitle 优先。sort 为整数排序值，数值越小越靠前；用户没要求排序时不要传，创建时不传默认排到末尾。用户未指定图标来源时，先用 query_gallery_files 搜私人图库、再搜公共图库（type=cardIcon），都没有再从网上获取，并把查找过程告诉用户。onlyName 非必填：用户没要求就留空、不要编造；用户明确要求填某个 onlyName 时，先用 get_card 查重、确认不存在再建。给了网址却没给标题/描述时，先用 resolve_site_info 解析填充。写操作失败或 429 时不要盲目重试（先查状态再决定）。非 PRO 每 30 分钟限 50 次。',
    inputSchema: createCardInput,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(createCardSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({
        method: 'POST', path: '/itemCards', json: applyCardTitleDefault(normalizeCardPayload(payload), true), requestId,
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_update_card', {
    title: '更新卡片',
    description: '更新卡片，使用 id 或 onlyName 定位（二者必须且只能提供其一），onlyName 仅用于定位不可修改。本次改了 cardSize 且用户没指定 showTitle 时，1x2 默认隐藏标题、1x1 默认显示标题（服务自动补）；没改 cardSize 则不碰原有标题显示设置。sort 为整数排序值，数值越小越靠前；只有用户明确要求调整顺序时才传，不传则保持原值，不要擅自估算。若更新图标且用户未指定来源，先搜私人图库、再搜公共图库（query_gallery_files，type=cardIcon），都没有再从网上获取，并说明查找过程。写操作失败或 429 时不要盲目重试，先查状态再决定。一次改多张卡片请改用 batch_update_cards。非 PRO 每 30 分钟限 50 次。',
    inputSchema: updateCardInput,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(updateCardSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({
        method: 'POST', path: '/itemCards:update', json: applyCardTitleDefault(normalizeCardPayload(payload)), requestId,
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_batch_update_cards', {
    title: '批量更新卡片',
    description: '一次调用更新多张卡片，items 至少 1 项且数量不限；单项失败不影响其他项，返回 successCount/failCount/failItems。单项改了 cardSize 且没指定 showTitle 时，按尺寸补默认（1x2 隐藏、1x1 显示）；没改 cardSize 则不碰原标题设置。单项可传整数 sort 调整排序（数值越小越靠前，不传保持原值），用户没要求排序时不要传。一次修改多张卡片时优先用本工具，不要循环调用 update_card 以免耗尽更新额度。写请求不是幂等的，失败或 429 时不要盲目自动重试，先查状态再决定。',
    inputSchema: batchUpdateCardsInput,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(batchUpdateCardsSchema, args);
      const { requestId, items } = input;
      const res = await client.request({
        method: 'POST', path: '/itemCards:batchUpdate', requestId,
        json: { items: items.map((item) => applyCardTitleDefault(normalizeCardPayload(item as Record<string, unknown>))) },
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_resolve_site_info', {
    title: '解析地址信息',
    description: '请求目标站点并解析标题、描述与 favicon 候选。建卡时若用户只给了网址、没给标题/描述，应先用本工具解析后填充，不要自己编造；同一 URL 只解析一次并复用结果。会访问外部网络（openWorldHint）。非 PRO 每 30 分钟限 20 次。',
    inputSchema: resolveSiteInfoSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args) => {
    try {
      const input = parseArgs(resolveSiteInfoSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({ method: 'POST', path: '/siteInfo:resolve', json: payload, requestId });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_add_search_engine', {
    title: '添加搜索引擎',
    description: '调用 POST /openapi/v2/searchEngines，向当前账号搜索框配置追加一个自定义搜索引擎。非 PRO 实例最多 4 个（含内置 Google/Bing），超出返回 PRO_LICENSE_REQUIRED。写入操作，不要自动重试。',
    inputSchema: addSearchEngineSchema,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(addSearchEngineSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({ method: 'POST', path: '/searchEngines', json: payload, requestId });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_list_groups', {
    title: '列出全部分组',
    description: '不传定位参数，返回当前账号下全部分组。只读。',
    inputSchema: listGroupsSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(listGroupsSchema, args);
      const res = await client.request({ method: 'GET', path: '/itemCardGroups', requestId: input.requestId, readOnly: true });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_get_group', {
    title: '查询单个分组',
    description: '按 id 或 onlyName 查询单个分组，二者必须且只能提供其一。只读。',
    inputSchema: getGroupInput,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(getGroupSchema, args);
      const res = await client.request({
        method: 'GET', path: '/itemCardGroups', readOnly: true, requestId: input.requestId,
        query: { id: input.id, onlyName: input.onlyName },
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_get_group_cards', {
    title: '查询分组内卡片',
    description: '按分组 id 查询组内普通卡片，id 必须是正整数。只读；非 PRO 每 30 分钟限 10 次。',
    inputSchema: getGroupCardsSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(getGroupCardsSchema, args);
      const res = await client.request({
        method: 'GET', path: '/itemCardGroups/itemCards', readOnly: true,
        requestId: input.requestId, query: { id: input.id },
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_create_group', {
    title: '创建分组',
    description: '创建分组，title 必填，禁止传 id。onlyName 非必填：用户没要求就留空、不要编造；用户明确要求填某个 onlyName 时，先用 get_group 查重、确认不存在再建。写操作失败或 429 时不要盲目重试。',
    inputSchema: createGroupInput,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(createGroupSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({ method: 'POST', path: '/itemCardGroups', json: payload, requestId });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_update_group', {
    title: '更新分组',
    description: '更新分组，使用 id 或 onlyName 定位（二者必须且只能提供其一），onlyName 仅用于定位不可修改。',
    inputSchema: updateGroupInput,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(updateGroupSchema, args);
      const { requestId, ...payload } = input;
      const res = await client.request({ method: 'POST', path: '/itemCardGroups:update', json: payload, requestId });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_query_gallery_files', {
    title: '查询图库文件',
    description: '按文件名关键字分页查询图库。scope=private 为当前账号私人图库，public 为实例公共图库；type 取 all/wallpaper/cardIcon。查找卡片图标时先查 private、再查 public，type 用 cardIcon。只读。',
    inputSchema: queryGalleryFilesSchema,
    annotations: READ_ONLY,
  }, async (args) => {
    try {
      const input = parseArgs(queryGalleryFilesSchema, args);
      const { requestId, scope, keyword, type, page, pageSize } = input;
      const res = await client.request({
        method: 'GET', path: '/gallery', readOnly: true, requestId,
        query: { scope, keyword, type, page, pageSize },
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  server.registerTool('sunpanel_v2_upload_gallery_file', {
    title: '上传私人图库文件',
    description: '上传本地文件到当前账号私人图库：filePath 必须是本地路径（不接受 URL），type 取 unknown/wallpaper/cardIcon（不传按 unknown）；使用 multipart 字段 file，文件内容不会进入模型上下文。非 PRO 每 30 分钟限 10 次。',
    inputSchema: uploadSchema,
    annotations: WRITE,
  }, async (args) => {
    try {
      const input = parseArgs(uploadSchema, args);
      const prepared = await prepareUpload(input.filePath, input.type, config.maxUploadBytes);
      const res = await client.request({
        method: 'POST', path: '/gallery/uploads', form: prepared.form, requestId: input.requestId,
      });
      return success(res.data, res.requestId);
    } catch (error) { return failure(error); }
  });

  if (config.enableAdminTools) {
    server.registerTool('sunpanel_v2_upload_public_gallery_file', {
      title: '上传公共图库文件（管理员 / PRO）',
      description: `上传本地文件到实例公共图库。${ADMIN_DESCRIPTION}`,
      inputSchema: uploadSchema,
      annotations: WRITE,
    }, async (args) => {
      try {
        const input = parseArgs(uploadSchema, args);
        const prepared = await prepareUpload(input.filePath, input.type, config.maxUploadBytes);
        const res = await client.request({
          method: 'POST', path: '/publicGallery/uploads', form: prepared.form, requestId: input.requestId,
        });
        return success(res.data, res.requestId);
      } catch (error) { return failure(error); }
    });

    server.registerTool('sunpanel_v2_export_backup', {
      title: '导出备份（管理员 / PRO）',
      description: `导出完整 ZIP 备份包并保存为本地临时文件，返回 artifactPath / fileName / expiresAt，不返回 base64。${ADMIN_DESCRIPTION}`,
      inputSchema: backupSchema,
      annotations: WRITE,
    }, async (args) => {
      try {
        const input = parseArgs(backupSchema, args);
        const res = await client.requestBinary({
          method: 'POST', path: '/backup:export', requestId: input.requestId, responseType: 'binary',
        });
        const artifact = await saveBackup(res.body, res.fileName, config);
        return success(artifact, res.requestId);
      } catch (error) { return failure(error); }
    });
  }
}
