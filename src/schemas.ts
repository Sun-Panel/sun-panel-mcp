import { z } from 'zod';

/** id 必须是正整数，不接受 0、负数、字符串数字。 */
export const positiveId = z.number().int().positive({ message: 'id 必须是正整数' });

const runeMax = (max: number, field: string) =>
  z.string().refine((value) => [...value].length <= max, { message: `${field} 最多 ${max} 个字符` });

export const requestIdField = z.string()
  .max(128, 'requestId 最多 128 个字符')
  .regex(/^[^\r\n]*$/, 'requestId 不能包含换行')
  .optional()
  .describe('可选追踪 ID，会写入 Request-Id 请求头；不传则自动生成');

export const cardSizeSchema = z.enum(['1x1', '1x2', '2x2'])
  .describe('卡片尺寸：1x1 / 1x2 / 2x2（普通卡片仅支持三种）');

export const openMethodSchema = z.enum(['currentTab', 'newTab', 'modal'])
  .describe('打开方式：currentTab 当前标签 / newTab 新标签 / modal 浮层');

export const iconSchema = z.object({
  type: z.enum(['text', 'imageUrl', 'onlineIcon'])
    .optional()
    .describe('图标类型：text 文字、imageUrl 图片地址、onlineIcon 在线图标名；不传按 imageUrl 处理'),
  src: z.string().optional().describe('type=imageUrl 时为图片 URL；type=text/onlineIcon 时可为空'),
  text: z.string().optional().describe('type=text 为显示文字，type=onlineIcon 为在线图标名（如 mdi:home）'),
  svgShrink: z.boolean().optional().describe('SVG 是否缩小显示，默认 false'),
}).describe('图标信息；type=onlineIcon 时图标名放在 text，src 留空');

export const customUrlSchema = z.object({
  name: z.string(),
  url: z.string(),
});

/** 卡片可写字段（创建与更新共用）。布尔字段用 z.boolean()，拒绝 0/1/字符串。 */
const cardWritableFields = {
  icon: iconSchema.optional(),
  iconUrl: z.string().optional().describe('兼容写法，等价于 icon={type:"imageUrl",src:iconUrl}；同时传时 icon 优先'),
  title: runeMax(50, 'title').optional(),
  url: z.string().optional(),
  lanUrl: z.string().optional(),
  description: runeMax(1000, 'description').optional(),
  cardSize: cardSizeSchema.optional(),
  showTitle: z.boolean().optional(),
  showDescription: z.boolean().optional(),
  background: z.string().optional(),
  openMethod: openMethodSchema.optional(),
  textColor: z.string().optional(),
  customUrls: z.array(customUrlSchema).optional(),
  remarks: z.string().optional(),
  itemCardGroupId: positiveId.optional(),
  sort: z.number().int().optional()
    .describe('卡片排序值，数值越小越靠前；创建时不传默认排到末尾，更新时不传保持原值'),
};

const hasExactlyOneLocator = (value: { id?: unknown; onlyName?: unknown }) =>
  (value.id === undefined) !== (value.onlyName === undefined || value.onlyName === '');

/** inputSchema 只描述字段，跨字段规则交给 handler 内的 zod 校验，保证错误是结构化的 Problem Details。 */
export const createCardInput = z.object({
  ...cardWritableFields,
  id: positiveId.optional().describe('创建卡片时禁止传 id'),
  url: z.string().min(1, 'url 为必填项'),
  onlyName: runeMax(200, 'onlyName').optional(),
  requestId: requestIdField,
});
export const createCardSchema = createCardInput.refine((value) => value.id === undefined, { message: '创建卡片时不允许传 id' });

export const updateCardInput = z.object({
  ...cardWritableFields,
  id: positiveId.optional(),
  onlyName: runeMax(200, 'onlyName').optional(),
  requestId: requestIdField,
});
export const updateCardSchema = updateCardInput.refine(hasExactlyOneLocator, { message: 'id 与 onlyName 必须且只能提供其中一个' });

const updateCardItemInput = z.object({
  ...cardWritableFields,
  id: positiveId.optional(),
  onlyName: runeMax(200, 'onlyName').optional(),
});
const updateCardItemSchema = updateCardItemInput.refine(hasExactlyOneLocator, {
  message: '每一项必须且只能提供 id 或 onlyName 其中一个',
});

export const batchUpdateCardsInput = z.object({
  items: z.array(updateCardItemInput).min(1, 'items 至少 1 项').describe('要更新的卡片数组，数量不限'),
  requestId: requestIdField,
});
export const batchUpdateCardsSchema = z.object({
  items: z.array(updateCardItemSchema).min(1, 'items 至少 1 项'),
  requestId: requestIdField,
});

export const getCardInput = z.object({
  id: positiveId.optional(),
  onlyName: runeMax(200, 'onlyName').optional(),
  requestId: requestIdField,
});
export const getCardSchema = getCardInput.refine(hasExactlyOneLocator, { message: 'id 与 onlyName 必须且只能提供其中一个' });

export const resolveSiteInfoSchema = z.object({
  url: z.string().min(1, 'url 为必填项，必须包含 http:// 或 https://').describe('目标站点地址'),
  requestId: requestIdField,
});

export const listGroupsSchema = z.object({
  requestId: requestIdField,
});

export const getGroupInput = z.object({
  id: positiveId.optional(),
  onlyName: runeMax(50, 'onlyName').optional(),
  requestId: requestIdField,
});
export const getGroupSchema = getGroupInput.refine(hasExactlyOneLocator, { message: 'id 与 onlyName 必须且只能提供其中一个' });

export const getGroupCardsSchema = z.object({
  id: positiveId.describe('分组 ID，必须是正整数'),
  requestId: requestIdField,
});

const groupWritableFields = {
  title: runeMax(50, 'title').optional(),
  description: runeMax(1000, 'description').optional(),
  sort: z.number().int().optional(),
  publicVisitHide: z.boolean().optional(),
  hidden: z.boolean().optional().describe('顶层字段：是否隐藏分组，与 publicVisitHide 相互独立'),
  style: z.object({ showTitle: z.boolean().optional() }).optional(),
};

export const createGroupInput = z.object({
  ...groupWritableFields,
  id: positiveId.optional().describe('创建分组时禁止传 id'),
  title: z.string().min(1, 'title 为必填项').refine((v) => [...v].length <= 50, { message: 'title 最多 50 个字符' }),
  onlyName: runeMax(50, 'onlyName').optional(),
  requestId: requestIdField,
});
export const createGroupSchema = createGroupInput.refine((value) => value.id === undefined, { message: '创建分组时不允许传 id' });

export const updateGroupInput = z.object({
  ...groupWritableFields,
  id: positiveId.optional(),
  onlyName: runeMax(50, 'onlyName').optional(),
  requestId: requestIdField,
});
export const updateGroupSchema = updateGroupInput.refine(hasExactlyOneLocator, { message: 'id 与 onlyName 必须且只能提供其中一个' });

export const uploadSchema = z.object({
  filePath: z.string().min(1, 'filePath 为必填项，必须是本地文件路径，不接受 URL')
    .refine((value) => !/^https?:\/\//i.test(value), { message: 'filePath 不接受 URL，请传本地文件路径' }),
  type: z.enum(['unknown', 'wallpaper', 'cardIcon'])
    .optional()
    .describe('文件分类：unknown 未知 / wallpaper 壁纸 / cardIcon 图标；不传按 unknown 处理'),
  requestId: requestIdField,
});

/** 图库文件查询：scope/keyword 必填，type/page/pageSize 可选。 */
export const queryGalleryFilesSchema = z.object({
  scope: z.enum(['private', 'public']).describe('private 当前账号私人图库；public 实例公共图库'),
  keyword: z.string().min(1, 'keyword 为必填项')
    .refine((value) => [...value].length <= 100, { message: 'keyword 最多 100 个字符' })
    .describe('文件名模糊关键字，% 和 _ 按普通字符处理'),
  type: z.enum(['all', 'wallpaper', 'cardIcon']).optional().describe('文件分类：all 全部（默认）/ wallpaper / cardIcon'),
  page: z.number().int().min(1, 'page 最小为 1').max(1000000, 'page 最大为 1000000').optional(),
  pageSize: z.number().int().min(1, 'pageSize 最小为 1').max(100, 'pageSize 最大为 100').optional(),
  requestId: requestIdField,
});

/** 添加搜索引擎：新增项始终为自定义引擎，isDefault 只允许 false。 */
export const addSearchEngineSchema = z.object({
  iconSrc: z.string().min(1, 'iconSrc 为必填项')
    .refine((value) => [...value].length <= 2048, { message: 'iconSrc 最多 2048 个字符' })
    .refine((value) => !/^data:/i.test(value), { message: 'iconSrc 不接受 data: 开头的 base64 图片' })
    .describe('图标地址，不接受 data: 开头的 base64 图片'),
  title: z.string().min(1, 'title 为必填项')
    .refine((value) => [...value].length <= 50, { message: 'title 最多 50 个字符' }),
  url: z.string().min(1, 'url 为必填项')
    .refine((value) => [...value].length <= 2048, { message: 'url 最多 2048 个字符' })
    .refine((value) => {
      try {
        const parsed = new URL(value);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.host);
      } catch { return false; }
    }, { message: 'url 必须是绝对 http 或 https URL' })
    .describe('搜索地址，支持 %s 关键字占位符'),
  key: z.string().max(100, 'key 最多 100 个字符').optional()
    .describe('引擎标识；不传时服务端生成 15 位唯一 key，与已有 key 重复返回 409'),
  sort: z.number().int().nonnegative('sort 必须为非负整数').optional()
    .describe('排序值；不传时取当前最大 sort + 1'),
  isDefault: z.literal(false).optional().describe('只允许传 false；新增项始终是自定义引擎'),
  requestId: requestIdField,
});

export const versionSchema = z.object({ requestId: requestIdField });
export const checkUpdatesSchema = z.object({ requestId: requestIdField });
export const currentUserSchema = z.object({ requestId: requestIdField });
export const proAuthSchema = z.object({ requestId: requestIdField });
export const backupSchema = z.object({ requestId: requestIdField });

/** iconUrl 兼容写法：未提供 icon 时转换为 icon={type:"imageUrl",src:iconUrl}，icon 优先。 */
export function normalizeCardPayload<T extends Record<string, unknown>>(payload: T): T {
  const result = { ...payload } as Record<string, unknown>;
  if (result.icon === undefined && typeof result.iconUrl === 'string') {
    result.icon = { type: 'imageUrl', src: result.iconUrl };
  }
  delete result.iconUrl;
  if (result.icon && typeof result.icon === 'object') {
    const icon = { ...(result.icon as Record<string, unknown>) };
    if (icon.type === undefined) icon.type = 'imageUrl';
    result.icon = icon;
  }
  return result as T;
}

/**
 * 用户未明确指定 showTitle 时按卡片尺寸补默认值：
 * 1x2 默认不显示标题，1x1 默认显示标题；创建时没传 cardSize 按 1x1 处理。
 * 2x2 不干预；更新时只有本次显式改了 cardSize 才补默认值，避免覆盖用户原有设置。
 */
export function applyCardTitleDefault<T extends Record<string, unknown>>(payload: T, isCreate = false): T {
  const result = { ...payload } as Record<string, unknown>;
  if (result.showTitle !== undefined) return result as T;
  const size = result.cardSize ?? (isCreate ? '1x1' : undefined);
  if (size === '1x2') result.showTitle = false;
  else if (size === '1x1') result.showTitle = true;
  return result as T;
}
