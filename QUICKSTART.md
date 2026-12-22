# 从零调用 sunpanel-mcp

这份说明解决一个问题：**装好之后，怎么真正跑通第一次调用。**

## 当前状态（重要）

- 代码已写完，`npm test` 38/38 通过。
- **已发布到 npm**：`@sun-panel/sun-panel-mcp@1.0.0`，推荐用 `npx -y @sun-panel/sun-panel-mcp` 接入。
- 本地代码已同步卡片 `sort` 字段及「按尺寸默认标题显示」规则（版本 `1.0.3`），**尚未发布到 npm**；要用新功能请本地构建，或等发布后再用 `npx -y @sun-panel/sun-panel-mcp@latest` 升级。
- 服务只支持 **stdio**：由 AI 客户端（WorkBuddy / Claude Desktop / Cursor 等）启动并通过标准输入输出通信，**不是**你自己用浏览器或 curl 访问的 HTTP 服务。

## 三种分发方式怎么选

| 方式 | 配置写法 | 优点 | 代价 |
| --- | --- | --- | --- |
| **npm 发布（推荐）** | `npx -y @sun-panel/sun-panel-mcp@1.0.0` | 一行命令、版本可锁定、走 npm 镜像快、npx 有本地缓存 | 需要 npm 账号，且要有 `@sun-panel` scope 的发布权限 |
| **仓库直装** | `npx -y github:Sun-Panel/sun-panel-mcp` | 不发 npm 也能用；版本可用 commit/tag 锁定 | 首次要 clone + 装依赖 + 现场编译，依赖 GitHub 网络；比 npm 慢 |
| **本地路径** | `node /绝对路径/dist/index.js` | 零下载、最快，开发调试用 | 每台机器都要先 clone + build，不适合发给别人 |

说明几点常见误解：

- **MCP 客户端不会自动下载仓库**。它只执行配置里的 `command` + `args`。想让它「自动拉仓库」，必须把命令写成 `npx github:...` 这种形式，这是 npx 拉取，不是 AI 主动 clone。
- **npm 上传的是压缩包**：`npm publish` 会把包打成 `.tgz`（gzip 压缩）。本项目实测 **19.7 kB 压缩包 / 65.3 kB 解压后**，只含 `dist/`、`README.md`、`LICENSE`、`package.json`，不含 `node_modules`、源码和测试。
- **速度**：这个体量基本是秒下；npx 还会缓存到 `~/.npm/_npx`，之后启动不再下载。首次需要额外拉依赖（约几 MB）。
- **仓库直装已可用**：`package.json` 里加了 `prepare` 脚本，从 git 安装时会自动编译 TypeScript，所以 `dist/` 虽然不入库也没关系。

## 第 1 步：准备两样东西

1. **Sun-Panel 根地址**：例如 `https://panel.example.com` 或 `http://192.168.3.101:3002`。
2. **OpenAPI V2 token**：在 Sun-Panel 的「设置 → OpenAPI」中查看或刷新。注意 V2 只接受 `Authorization: Bearer <token>`，旧版 V1 token 不通用。

## 第 2 步：确认 npx 可用（可选）

包已发布到 npm，可先验证能否拉到：

```bash
npx -y @sun-panel/sun-panel-mcp --help
```

能看到工具列表和帮助信息就说明 npx 通道正常。若刚发布后短时间内报 404，是 npm registry 复制延迟，稍等几分钟再试。

## 第 3 步：写进 MCP 客户端配置

WorkBuddy 的用户级配置在 `~/.workbuddy/mcp.json`。**把 `sunpanel` 这一项合并进已有的 `mcpServers`，不要覆盖其他服务**：

```json
{
  "mcpServers": {
    "sunpanel": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@sun-panel/sun-panel-mcp"],
      "env": {
        "SUNPANEL_BASE_URL": "https://panel.example.com",
        "SUNPANEL_OPENAPI_TOKEN": "<在这里填 V2 token>"
      }
    }
  }
}
```

如果你用的是旧版客户端（规格文档里提到的路径），配置写在 `~/.codebuddy/mcp.json`。

如需调试本地构建，把 `command` / `args` 改为 `node` / `["/绝对路径/sun-panel-mcp/dist/index.js"]`。

可选环境变量：需要公共图库上传或备份导出时，加 `"SUNPANEL_ENABLE_ADMIN_TOOLS": "true"`（默认关闭）。

## 第 4 步：验证连通

保存配置后重启客户端（或刷新 MCP 连接器），然后让 AI 调用：

```
sunpanel_v2_get_version
```

返回 `version` 和 `requestId` 就说明通了。配置错误会在启动时给出明确提示，并且不会打印 token。

## 第 5 步：一段可以直接复制的“说法”

把下面这段发给 AI 客户端，它会按“先只读、再写入”的顺序完成第一次完整调用：

```
请通过 sunpanel MCP 按以下顺序操作：
1. 调用 sunpanel_v2_get_version 确认连接，告诉我 Sun-Panel 版本号；
2. 调用 sunpanel_v2_get_current_user 和 sunpanel_v2_get_pro_auth，告诉我账号角色和 PRO 状态；
3. 调用 sunpanel_v2_list_groups 列出所有分组；
4. 从分组里挑一个卡片，用 sunpanel_v2_get_card 查询详情（id 或 onlyName 二选一）；
5. 调用 sunpanel_v2_query_gallery_files，scope 填 private、keyword 填一个任意字符，确认图库查询可用；
6. 把结果用表格汇总。如果返回 429，请按 hint 明确告诉我还要等多久，并给出 https://pro.sun-panel.top；
   如果返回 403 PRO_LICENSE_REQUIRED，也提示我开通 PRO。
先只做只读操作，不要创建或修改任何数据。
```

确认只读链路没问题后，再用这段做写入验证：

```
用 sunpanel_v2_create_card 创建一张测试卡片：标题「MCP 连通测试」、url 填 https://example.com、
cardSize 填 2x2、openMethod 填 currentTab，创建后把返回的卡片 id 告诉我，方便我清理。不要传 id 字段。
```

## 图标来源规则（未指定图标时）

创建或更新卡片时，如果你没有说明图标从哪来，AI 会按下面的顺序找图标，并**把每一步的查找过程和结果告诉你**：

1. 先搜**私人图库**（`query_gallery_files`，`scope=private`、`type=cardIcon`，关键词用卡片名）；
2. 没有再搜**公共图库**（`scope=public`、`type=cardIcon`）；
3. 图库都没有，再从**网上获取**（`resolve_site_info` 拿站点 favicon，或 AI 联网搜索图标 URL）。

找到的图标 URL 会写进卡片的 `icon` 字段。想把网上图标存进图库的话，需要先下载到本地、再用 `upload_gallery_file` 上传（它不接受 URL）。三条路都找不到时，AI 会如实告诉你并询问怎么办，不会编造一个图标地址。

想验证这条规则，可以直接对 AI 说：

```
用 sunpanel_v2_create_card 建一张卡片：标题「GitHub」、url 填 https://github.com，
不要指定图标，按你的图标来源规则自己找，并把每一步的查找过程告诉我。
```

## 建卡与写入规则（AI 会自动遵守）

这些规则已注入 MCP instructions，AI 在写操作时会主动执行，你无需每次重复交代：

1. **只给网址时先解析**：你说"加个 github 卡片"但没给标题/描述，AI 会先用 `resolve_site_info` 解析真实标题和描述来填充，不会自己编；同一个网址只解析一次。
2. **onlyName 默认留空**：`onlyName` 不是必填的。你没特别要求时，AI 会让它留空、不会硬造一个；只有你明确要求填某个 `onlyName`，AI 才会先按它查重、确认没重复再建（因为本服务没有删除工具，建重复了只能你去网页手动删）。
3. **失败不盲目重试**：写操作超时或遇到 429 限流，AI 不会直接重发（可能第一次已经成功了）；会先按提示等待、查一下当前状态，确认没成功才重试，且最多一次。429 时会明确告诉你还要等多久，或提示去 https://pro.sun-panel.top 提升额度。
4. **多张改动用批量**：一次改多张卡片，AI 会用 `batch_update_cards`，不会一张张循环改，以免耗尽限流额度。
5. **排序按需设置**：卡片的 `sort` 是整数，数值越小越靠前。你没要求调整顺序时 AI 不会传；创建时不传排到末尾，更新时不传保持原值。
6. **标题显示按尺寸默认**：你没明确说要不要显示标题时，1x2 卡片默认不显示标题、1x1 卡片默认显示标题；你明确指定的以你为准，2x2 不套用这个默认。

## 回复语言

AI 会用**你提问所用的语言**回复你。工具里的提示（429 等待时长、403 PRO 提示等）是中文写的，如果你用其他语言提问，AI 会翻译成你的语言再告诉你,并准确保留等待时长、https://pro.sun-panel.top 链接和数值——不会把中文原文直接贴给你。工具名、参数、字段值保持英文原样。

## 常用调用示例

| 想做什么 | 工具 | 关键参数 |
| --- | --- | --- |
| 测连接 | `sunpanel_v2_get_version` | 无 |
| 检查有没有新版本 | `sunpanel_v2_check_updates` | 无；功能缺失时 AI 会自动调用 |
| 看当前账号 | `sunpanel_v2_get_current_user` | 无，返回 `id` / `role` |
| 看 PRO 状态 | `sunpanel_v2_get_pro_auth` | 无，返回 `hasPro` |
| 查图库 | `sunpanel_v2_query_gallery_files` | `scope` + `keyword` 必填；`type` 取 `all/wallpaper/cardIcon` |
| 列分组 | `sunpanel_v2_list_groups` | 无 |
| 查卡片 | `sunpanel_v2_get_card` | `id` 或 `onlyName`，二选一 |
| 建卡片 | `sunpanel_v2_create_card` | `url` 必填，不能传 `id`；`onlyName` 非必填、用户要求时才填并先查重；`cardSize` 取 `1x1/1x2/2x2`，`openMethod` 取 `currentTab/newTab/modal`；`sort` 为整数排序值，要求排序时才传；标题显示未指定时 1x2 隐藏、1x1 显示 |
| 改卡片 | `sunpanel_v2_update_card` | 用 `id`/`onlyName` 定位，不能改 `onlyName`；`sort` 不传保持原值 |
| 批量改 | `sunpanel_v2_batch_update_cards` | `items` 数组；单项可传 `sort` |
| 加搜索引擎 | `sunpanel_v2_add_search_engine` | `iconSrc`/`title`/`url` 必填；`isDefault` 只能 false |
| 上传图片 | `sunpanel_v2_upload_gallery_file` | `filePath` 必须是本机路径；`type` 取 `unknown/wallpaper/cardIcon` |
| 导出备份 | `sunpanel_v2_export_backup` | 需开启管理员工具，返回临时文件路径 |

> 新版枚举全部是字符串；旧的数字枚举（`cardSize: 2`、`icon.type: 3`、`type: 2` 等）会被拒绝。

## 排错

- **AI 看不到工具**：检查配置是否写进了当前客户端实际读取的 json，保存后是否重启了客户端。
- **401 / token 无效**：确认 token 有效（实测 Sun-Panel 的 V1/V2 token 通用）；确认 `SUNPANEL_BASE_URL` 不带 `/openapi/v2` 后缀，只填根地址。
- **429 限流**：服务会在错误里给出 `hint`，写明还需等待多久，并提示前往 https://pro.sun-panel.top 开通 PRO。
- **403 PRO_LICENSE_REQUIRED**：公共图库上传 / 备份导出需要 PRO 且需开启管理员工具；非 PRO 实例添加第 5 个搜索引擎也会触发。
- **`npx` 报 404**：若刚发布后短时间内出现，是 npm registry 复制延迟，等几分钟再试；持续 404 则检查包名拼写 `@sun-panel/sun-panel-mcp`，或改用本地 `dist/index.js` 方式接入。
- **上传失败**：`filePath` 不能是 URL；扩展名需在白名单内；默认上限 20 MB。
- **想要的功能没有对应工具**：AI 会按 MCP instructions 自动调用 `sunpanel_v2_check_updates` 检查新版本；你也可以直接说「检查一下 MCP 有没有新版本」。
