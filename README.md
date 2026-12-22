# @sun-panel/sun-panel-mcp

把 [Sun-Panel](https://github.com/hslr-s/sun-panel) **OpenAPI V2** 的全部接口包装成 MCP tools，让 WorkBuddy、Claude Desktop、Cursor 等支持 MCP 的 AI 客户端读取和管理你的卡片与分组。

- 只调用 OpenAPI V2 HTTP 接口：不访问数据库，不复用后端内部函数。
- 单账号 token：只从环境变量读取，不作为工具参数、不写入日志或错误。
- 仅实现本地 `stdio` 模式；远程 HTTP/SSE 暂不包含。
- Node.js >= 18，TypeScript 编写、构建后以 JS 分发。

## 从零接入

**第一次使用请先看 [QUICKSTART.md](./QUICKSTART.md)**，里面有完整的接入步骤和可直接复制给 AI 客户端的调用话术。

已发布到 npm，可直接运行（无需安装、无需本地构建）：

```bash
npx -y @sun-panel/sun-panel-mcp --help
```

首次运行 npx 会从 npm 下载包并缓存到 `~/.npm/_npx`，之后启动不再重复下载。

## 获取 token

在 Sun-Panel 的 **设置 → OpenAPI** 中查看或刷新 token，并记下 Sun-Panel 根地址（如 `https://panel.example.com`）。V2 只接受 `Authorization: Bearer <token>`。

## 配置

| 环境变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `SUNPANEL_BASE_URL` | 是 | - | Sun-Panel 根地址，如 `https://panel.example.com` |
| `SUNPANEL_OPENAPI_TOKEN` | 是 | - | OpenAPI V2 Bearer token |
| `SUNPANEL_REQUEST_TIMEOUT_MS` | 否 | `20000` | 单次请求超时（毫秒） |
| `SUNPANEL_ENABLE_ADMIN_TOOLS` | 否 | `false` | 为 `true` 时才注册公共图库上传与备份导出 |
| `SUNPANEL_MAX_UPLOAD_BYTES` | 否 | `20971520` | 上传文件大小上限（20 MB） |
| `SUNPANEL_BACKUP_DIR` | 否 | 系统临时目录 `/sunpanel-mcp/backups` | 备份导出临时目录 |
| `SUNPANEL_BACKUP_TTL_MINUTES` | 否 | `30` | 备份临时文件保留分钟数 |

### WorkBuddy 接入

写入用户级配置 `~/.workbuddy/mcp.json`（旧版客户端为 `~/.codebuddy/mcp.json`）。把 `sunpanel` 这一项合并进已有的 `mcpServers`，不要覆盖其他服务：

```json
{
  "mcpServers": {
    "sunpanel": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@sun-panel/sun-panel-mcp"],
      "env": {
        "SUNPANEL_BASE_URL": "https://panel.example.com",
        "SUNPANEL_OPENAPI_TOKEN": "在这里填 token"
      }
    }
  }
}
```

如需调试本地构建版本，把 `command` / `args` 改为 `node` / `["/绝对路径/sun-panel-mcp/dist/index.js"]` 即可。

配置写入不等于连接成功。可用 `sunpanel_v2_get_version` 做连接测试：返回 `version` 即表示连通；配置错误会在启动时给出明确提示（不会打印 token）。

## 工具一览

覆盖 OpenAPI V2 全部 **17 个接口**，注册 **19 个工具**（默认 17 个，管理员工具需手动开启），其中 1 个是 MCP 服务自身的辅助工具。

| MCP Tool | 方法 | 接口 | 说明 |
| --- | --- | --- | --- |
| `sunpanel_v2_get_version` | GET | `/openapi/v2/version` | 只读，连接测试 |
| `sunpanel_v2_check_updates` | - | MCP 辅助工具 | 查询 GitHub Releases + npm 最新版本，功能缺失时先调用它 |
| `sunpanel_v2_get_current_user` | GET | `/openapi/v2/me` | 只读，返回 `id` / `role`（`admin`/`user`/`unknown`） |
| `sunpanel_v2_get_pro_auth` | GET | `/openapi/v2/proAuth` | 只读，返回 `hasPro` |
| `sunpanel_v2_get_card` | GET | `/openapi/v2/itemCards` | `id` / `onlyName` 二选一 |
| `sunpanel_v2_create_card` | POST | `/openapi/v2/itemCards` | 禁止传 `id`；`onlyName` 可空 |
| `sunpanel_v2_update_card` | POST | `/openapi/v2/itemCards:update` | 定位用 `id` 或 `onlyName`，不可修改 `onlyName` |
| `sunpanel_v2_batch_update_cards` | POST | `/openapi/v2/itemCards:batchUpdate` | 保留 `successCount/failCount/failItems` |
| `sunpanel_v2_resolve_site_info` | POST | `/openapi/v2/siteInfo:resolve` | `openWorldHint: true` |
| `sunpanel_v2_add_search_engine` | POST | `/openapi/v2/searchEngines` | 追加自定义搜索引擎；非 PRO 最多 4 个 |
| `sunpanel_v2_list_groups` | GET | `/openapi/v2/itemCardGroups` | 不传定位参数，返回全部 |
| `sunpanel_v2_get_group` | GET | `/openapi/v2/itemCardGroups?id=...` 或 `?onlyName=...` | 单个查询 |
| `sunpanel_v2_get_group_cards` | GET | `/openapi/v2/itemCardGroups/itemCards?id=...` | 只读 |
| `sunpanel_v2_create_group` | POST | `/openapi/v2/itemCardGroups` | 禁止传 `id` |
| `sunpanel_v2_update_group` | POST | `/openapi/v2/itemCardGroups:update` | 定位用 `id` 或 `onlyName`，不可修改 `onlyName` |
| `sunpanel_v2_query_gallery_files` | GET | `/openapi/v2/gallery` | `scope=private/public`、`keyword` 必填，分页 |
| `sunpanel_v2_upload_gallery_file` | POST | `/openapi/v2/gallery/uploads` | multipart，字段 `file` |
| `sunpanel_v2_upload_public_gallery_file` | POST | `/openapi/v2/publicGallery/uploads` | 管理员 + PRO，默认关闭 |
| `sunpanel_v2_export_backup` | POST | `/openapi/v2/backup:export` | 管理员 + PRO，默认关闭，返回临时文件路径 |

工具命名统一 `sunpanel_v2_` 前缀。所有工具均支持可选 `requestId`，会写入 `Request-Id` 请求头并随结果返回。

### 功能缺失时自动检查新版本（MCP instructions）

MCP 服务端**无法监听用户对话**，所以「用户提到当前未实现的功能 → 检查新版本」这条规则由 AI 客户端执行。本服务在 `initialize` 阶段通过标准 `instructions` 字段把规则注入客户端上下文：

- 当用户请求的功能不在工具列表中、或返回未知接口 / `404 NOT_FOUND` 时，AI 会先调用 `sunpanel_v2_check_updates`；
- 该工具同时查 GitHub Releases 和 npm registry，取两者中的最高版本，与当前版本（`1.0.3`）比较；
- 结果包含 `currentVersion`、`latestVersion`、`updateAvailable`、`sources`、`hint`、`upgradeUrl` 等字段，网络失败时优雅降级并给出手动检查地址；
- `hint` 会给出明确的升级命令（`npx -y @sun-panel/sun-panel-mcp@latest`）和发布说明地址。

规则也写在工具描述和 `--help` 里，兼容不读取 `instructions` 的客户端。

### 图标来源优先级（MCP instructions）

同样是注入给 AI 客户端的行为规则：**创建或更新卡片、用户未明确指定图标来源时**，按以下顺序找图标，并把查找过程如实告诉用户：

1. 先搜私人图库：`query_gallery_files`，`scope=private`、`type=cardIcon`、`keyword` 用卡片名称或关键词；
2. 没找到再搜公共图库：同一工具，`scope=public`、`type=cardIcon`；
3. 图库都没有再从网上获取：用 `resolve_site_info` 解析目标 URL 拿 favicon 候选，或由 AI 用自身联网搜索找到图标 URL。

找到后把 URL 写进 `icon={type:"imageUrl",src:"..."}`。若要把网上图标存进图库，需先下载到本地路径再调用 `upload_gallery_file`（它的 `filePath` 只接受本地路径、不接受 URL）。三种途径都找不到时，AI 会如实告知并询问用户，不会编造图标 URL。

这条规则同样写在 `create_card` / `update_card` / `query_gallery_files` 的工具描述和 `--help` 里。它只是行为约定，不改变工具能力——MCP 本身不会自动下载图片，联网搜索由 AI 客户端完成。

### 建卡与写入规则（MCP instructions）

同样是注入给 AI 客户端的行为规则，覆盖"怎么把事做对"和"别把限流、幂等搞砸"两类：

1. **URL 先解析再建卡**：用户只给网址、没给标题/描述时，先用 `resolve_site_info` 解析填充，不要自己编造；同一 URL 只解析一次并复用结果（非 PRO 每 30 分钟限 20 次）。解析出的 favicon 候选可作为图标来源，继续走上面的图标来源规则。
2. **onlyName 按需填写、按需查重**：`onlyName` **不是必填**。用户没明确要求时直接留空、不要主动编造；只有用户明确要求填某个 `onlyName` 时，才先用 `get_card` / `get_group` 按该名称查重，已存在则先告知用户并确认，不直接再建一个（本服务没有删除卡片/分组的工具，重复创建只能去网页端手动清理）。
3. **写操作失败不要盲目重试**：写请求不是幂等的，超时或 429 时第一次可能已成功、只是响应丢失。正确做法：先读 `hint` 按提示等待（429 时明确告知等待时长，或提示前往 `https://pro.sun-panel.top` 提升额度），再用只读工具查状态，确认未成功才重试，且最多重试一次。
4. **多张改动优先批量**：一次改多张卡片用 `batch_update_cards`，不要循环调用 `update_card`，以免快速耗尽非 PRO 每 30 分钟 50 次的更新额度。
5. **排序按需设置**：卡片的 `sort` 是整数排序值，数值越小越靠前。用户没明确要求调整顺序时不要传；创建时不传默认排到末尾，更新（含批量更新）不传保持原值，不要擅自估算或编造排序值。
6. **标题显示按尺寸默认**：用户没明确要求时，1x2 卡片不显示标题（`showTitle=false`），1x1 卡片显示标题（`showTitle=true`）；用户显式指定 `showTitle` 时以用户为准，2x2 不套用该默认。服务在新建卡片、以及本次更新明确改了 `cardSize` 时会自动补默认值，AI 无需自行猜测填写。

这些规则同样写在相关工具描述和 `--help` 里，兼容不读取 `instructions` 的客户端。

### 回复语言（MCP instructions）

注入给 AI 客户端的展示层规则：**AI 始终用用户提问所用的语言回复用户**（中文提问用中文，英文或其他语言提问用对应语言）。本服务的部分提示（429 等待时长、403 PRO 提示、工具 `hint`）是中文写的，AI 向用户转述时会按用户语言翻译表述，并准确保留等待时长、`https://pro.sun-panel.top` 充值链接、字段名与数值等事实——不改写数值、不遗漏链接，也不会把中文原文直接贴给外文用户。工具名、参数名、字段值等机器可读内容不受影响，仍保持英文原样。

### 工具输出格式

- 成功：`{ "requestId": "...", "data": <接口原始响应> }`
- 失败：`isError: true`，内容为 Problem Details（保留 `status` / `reason` / `type` / `detail` / `instance` / `violations` / `retryAfter` / `requestId`）。

## 限流与 PRO 提示

非 PRO 实例下，各接口按「token 对应账号 + 功能桶」独立计数，每 30 分钟限额（如卡片查询 100 次、创建/更新 50 次、批量 20 次、解析地址 20 次、分组内卡片 10 次、私人图库上传 10 次）。触发限流时服务端返回 `429` 和 `retryAfter`。

本服务会在错误的 `hint` 字段用中文明确告知：

- 需要等待的时长（按 `retryAfter` 换算为「42 秒」/「2 分 30 秒」）；
- 可前往 **https://pro.sun-panel.top** 开通 PRO 解除限流。

`403 PRO_LICENSE_REQUIRED`（公共图库上传 / 备份导出 / 非 PRO 添加第 5 个搜索引擎）同样给出充值提示。`upgradeUrl` 字段机器可读。

## 参数约束（摘录）

- 定位：`id` 必须是正整数；`id` 与 `onlyName` 必须且只能提供其中一个；分组查询两者都不传时返回列表。
- 卡片：`url` 创建时必填；`cardSize` ∈ `1x1,1x2,2x2`；`openMethod` ∈ `currentTab,newTab,modal`；`icon.type` ∈ `text,imageUrl,onlineIcon`（不传按 `imageUrl`，`onlineIcon` 的名称放在 `text`）；`title` ≤ 50 字符；`description` ≤ 1000 字符；`onlyName` ≤ 200 字符。旧版数字枚举已废弃。
- 卡片排序：`sort` 必须是整数，数值越小越靠前；创建时不传默认排到末尾，更新（含批量更新）不传保持原值。
- 标题显示默认：用户未指定 `showTitle` 时，1x2 默认 `false`、1x1 默认 `true`（创建时未传 `cardSize` 按 1x1 处理），2x2 不套用；更新时仅在本次显式改了 `cardSize` 才补默认值，显式传入的 `showTitle` 始终优先。
- 分组：`title` 创建时必填且 ≤ 50 字符；`description` ≤ 1000 字符；`onlyName` ≤ 50 字符；`hidden` 与 `publicVisitHide` 独立。
- 图库查询：`scope` 必填（`private`/`public`），`keyword` 必填且 ≤ 100 字符；`type` ∈ `all,wallpaper,cardIcon`；`page` ∈ 1–1000000；`pageSize` ∈ 1–100。
- 搜索引擎：`iconSrc`、`title`、`url` 必填；`iconSrc` 不接受 `data:` base64；`title` ≤ 50 字符；`url` 为绝对 http/https 且 ≤ 2048 字符；`key` ≤ 100 字符；`sort` 为非负整数；`isDefault` 只允许 `false`。
- 布尔字段必须是 JSON `true` / `false`，不接受 `0` / `1` / 字符串。
- 上传：`filePath` 必须是本地路径（不接受 URL）；`type` ∈ `unknown,wallpaper,cardIcon`（不传按 `unknown`，旧数字枚举已废弃）；扩展名白名单 `.png .jpg .gif .jpeg .webp .svg .ico .avif .heic .mp4 .webm .ogg`；超过 `SUNPANEL_MAX_UPLOAD_BYTES` 会拒绝；文件内容不会进入模型上下文。
- 备份：返回 `{ artifactPath, fileName, expiresAt }`，不返回 base64，按 TTL 清理临时文件。

完整字段与错误类型以 [Sun-Panel OpenAPI V2 文档](https://doc.sun-panel.top) 为准。

## 开发

```bash
npm install
npm run build      # tsc -> dist/
npm test           # 构建 + node:test（mock HTTP server，38 个用例）
npm start          # 以 stdio 模式运行 dist/index.js
```

测试覆盖：17 个接口的路径与方法映射、19/17 个工具注册（管理员开关）、`id`/`onlyName` 互斥、创建拒绝 `id`、Problem Details 映射、429 `retryAfter` 与中文提示、403 PRO 提示、字符串枚举（卡片/图库/上传）、新接口参数校验、上传白名单与大小限制、multipart 字段名、备份路径返回、TTL 清理、token 不泄漏、`iconUrl` 兼容写法、布尔字段严格校验、卡片 `sort` 整数校验与透传、按卡片尺寸补 `showTitle` 默认值、版本比较与 check_updates 三分支、MCP instructions 注入。

## 明确不做

- 不访问数据库、不实现 V1 API、不复制后端业务逻辑。
- 不修改 Sun-Panel 对外 API 文档。
- 不实现备份恢复接口。
- 不给批量更新 `items` 增加数量上限。
- 不自动重试写请求（只读请求遇 500/502 最多重试一次）。
- 不在远程模式下共享一个固定 token 给多人使用。

## License

MIT
