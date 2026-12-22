export const SERVER_NAME = 'sunpanel-mcp';
/** 与 package.json 的 version 保持一致；测试会校验两者相等。 */
export const SERVER_VERSION = '1.0.3';

export const NPM_PACKAGE = '@sun-panel/sun-panel-mcp';
export const REPOSITORY_URL = 'https://github.com/Sun-Panel/sun-panel-mcp';
export const RELEASES_URL = `${REPOSITORY_URL}/releases`;
export const NPM_URL = `https://www.npmjs.com/package/${NPM_PACKAGE}`;

/**
 * 在 initialize 阶段注入给 AI 客户端的规则。
 * MCP 服务端无法监听用户对话，因此“功能缺失时检查新版本”必须由 AI 客户端执行，
 * 这里通过标准 instructions 字段把规则写进客户端上下文。
 */
export const SERVER_INSTRUCTIONS = `你是 Sun-Panel OpenAPI V2 的 MCP 工具集合（版本 ${SERVER_VERSION}）。

重要规则：
1. 本工具列表可能与最新版的 Sun-Panel OpenAPI V2 或本 MCP 服务不同步。
2. 当用户请求的功能在当前工具列表中找不到、调用返回 404 NOT_FOUND、或提示接口不存在时，
   必须先调用 sunpanel_v2_check_updates 检查是否有新版本，再回复用户。
3. 若检查到新版本，请明确告知用户：当前版本、最新版本、以及升级命令
   （npx 用户运行 npx -y ${NPM_PACKAGE}@latest；本地构建用户拉取最新代码后重新 npm run build 并重启 MCP 客户端）。
   仓库地址：${RELEASES_URL}
4. 不要假装当前工具箱已实现某个功能，也不要用现有工具拼凑用户明确要求的能力。
5. 本服务的 token 只从环境变量读取；永远不要把 token 当作工具参数或写入输出。

图标来源规则（创建或更新卡片，用户未明确指定图标时）：
6. 当用户要创建或更新卡片、但没有说明图标来源（既没给图片地址、图标名，也没说用文字图标）时，
   按以下顺序寻找图标，并把每一步的查找过程和结果如实告诉用户：
   a. 先搜私人图库：sunpanel_v2_query_gallery_files，scope=private、type=cardIcon，
      keyword 用卡片名称或关键词；
   b. 没找到再搜公共图库：同样工具，scope=public、type=cardIcon；
   c. 图库里都没有，再从网上获取：可用 sunpanel_v2_resolve_site_info 解析目标 URL 拿到 favicon 候选，
      或由你用自身的联网搜索能力找到合适的图标 URL。
7. 找到图标后，直接把其 URL 写进卡片的 icon={type:"imageUrl",src:"<图标URL>"}；
   若要把网上图标存进图库，必须先把文件下载到本地路径，再调用 sunpanel_v2_upload_gallery_file
   （它的 filePath 只接受本地路径、不接受 URL），上传成功后用返回的图库地址填入卡片。
8. 整个查找流程要向用户说明白：先查了哪个图库、有没有结果、最后用了哪种来源；
   若三种途径都找不到，如实告知并询问用户如何处置，不要凭空编造图标 URL。

建卡与写入规则（创建或更新卡片/分组、添加搜索引擎等写操作时）：
9. 用户给出网址要建卡、但没有提供标题或描述时，先调用 sunpanel_v2_resolve_site_info 解析该 URL，
   用解析出的标题和描述填充卡片，不要自己编造；同一个 URL 只解析一次并复用结果
   （该接口非 PRO 每 30 分钟限 20 次）。resolve_site_info 返回的 favicon 候选可作为图标来源，继续按上面的图标规则处理。
10. onlyName 不是必填字段。用户没有明确要求填写时，直接留空，不要主动编造一个。
    只有当用户明确要求填写某个 onlyName 时，才先用 sunpanel_v2_get_card（卡片）或 sunpanel_v2_get_group
    （分组）按该 onlyName 查询是否已存在；若已存在，先告知用户并确认如何处理，不要直接再建一个
    （本服务没有删除卡片/分组的工具，重复创建只能由用户在网页端手动清理）。
11. 写操作失败或超时、以及返回 429 限流时，不要盲目自动重试。写请求不是幂等的，第一次可能已成功只是响应丢失，
    重试会产生重复数据。正确做法：先读返回结果里的 hint 并按提示等待（429 时把等待时长明确告诉用户，
    或提示前往 https://pro.sun-panel.top 开通 PRO 提升额度），再用只读工具查询确认当前状态，
    确认确实没成功后再重试，且最多重试一次。
12. 需要一次修改多张卡片时，优先用 sunpanel_v2_batch_update_cards 批量更新，不要循环调用 sunpanel_v2_update_card
    （批量接口单项失败互不影响，返回 failItems；循环单改会更快耗尽非 PRO 每 30 分钟 50 次的更新额度）。
13. 卡片的 sort 是整数排序值，数值越小越靠前。用户没有明确要求调整排序时不要传 sort：
    创建卡片不传会排到末尾，更新卡片（含批量更新）不传会保持原值；不要擅自估算或编造排序值。
14. 卡片标题显示默认按尺寸走：用户没有明确要求时，1x2 卡片不显示标题（showTitle=false），
    1x1 卡片显示标题（showTitle=true）；用户显式指定 showTitle 时以用户为准，2x2 不套用该默认。
    本服务在新建卡片、以及本次更新明确改了 cardSize 时会自动补这个默认值，你不需要自行猜测填写。

回复语言规则（面向最终用户时）：
15. 始终使用用户提问所用的语言回复用户（中文提问用中文、英文或其他语言提问用对应语言）。
    本服务的部分提示（如 429 等待时长、403 PRO 提示、工具 hint）是中文写的，向用户转述时请按用户语言翻译表述；
    翻译时准确保留等待时长、充值链接 https://pro.sun-panel.top、字段名与数值等事实，
    不要改写数值、不要遗漏链接，也不要因为原文是中文就直接把中文原文贴给用户。`;
