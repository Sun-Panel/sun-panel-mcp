export const SERVER_NAME = 'sunpanel-mcp';
/** 与 package.json 的 version 保持一致；测试会校验两者相等。 */
export const SERVER_VERSION = '1.0.1';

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
   若三种途径都找不到，如实告知并询问用户如何处置，不要凭空编造图标 URL。`;
