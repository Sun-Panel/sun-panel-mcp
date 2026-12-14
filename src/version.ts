export const SERVER_NAME = 'sunpanel-mcp';
/** 与 package.json 的 version 保持一致；测试会校验两者相等。 */
export const SERVER_VERSION = '1.0.0';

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
5. 本服务的 token 只从环境变量读取；永远不要把 token 当作工具参数或写入输出。`;
