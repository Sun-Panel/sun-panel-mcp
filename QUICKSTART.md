# 从零调用 sunpanel-mcp

这份说明解决一个问题：**装好之后，怎么真正跑通第一次调用。**

## 当前状态（重要）

- 代码已写完，`npm test` 18/18 通过，双 Git 远端已配置。
- **尚未发布到 npm**（`npm view @sun-panel/sun-panel-mcp` 返回 404），所以现在只能用本地构建目录接入。
- `npx -y @sun-panel/sun-panel-mcp` 要等发布后才能用；也可以不改包名直接走「仓库直装」方案（见下）。
- 服务只支持 **stdio**：由 AI 客户端（WorkBuddy / Claude Desktop / Cursor 等）启动并通过标准输入输出通信，**不是**你自己用浏览器或 curl 访问的 HTTP 服务。

## 三种分发方式怎么选

| 方式 | 配置写法 | 优点 | 代价 |
| --- | --- | --- | --- |
| **npm 发布（推荐）** | `npx -y @sun-panel/sun-panel-mcp@1.0.0` | 一行命令、版本可锁定、走 npm 镜像快、npx 有本地缓存 | 需要 npm 账号，且要有 `@sun-panel` scope 的发布权限 |
| **仓库直装** | `npx -y github:Sun-Panel/sun-panel-mcp` | 不发 npm 也能用；版本可用 commit/tag 锁定 | 首次要 clone + 装依赖 + 现场编译，依赖 GitHub 网络；比 npm 慢 |
| **本地路径** | `node /绝对路径/dist/index.js` | 零下载、最快，开发调试用 | 每台机器都要先 clone + build，不适合发给别人 |

说明几点常见误解：

- **MCP 客户端不会自动下载仓库**。它只执行配置里的 `command` + `args`。想让它「自动拉仓库」，必须把命令写成 `npx github:...` 这种形式，这是 npx 拉取，不是 AI 主动 clone。
- **npm 上传的是压缩包**：`npm publish` 会把包打成 `.tgz`（gzip 压缩）。本项目实测 **14.8 kB 压缩包 / 49.1 kB 解压后**，只含 `dist/`、`README.md`、`LICENSE`，不含 `node_modules`、源码和测试。
- **速度**：当前 npm 源是 `https://registry.npmmirror.com`（国内镜像），这个体量基本是秒下；npx 还会缓存到 `~/.npm/_npx`，之后启动不再下载。首次需要额外拉依赖（约几 MB）。
- **仓库直装已可用**：`package.json` 里加了 `prepare` 脚本，从 git 安装时会自动编译 TypeScript，所以 `dist/` 虽然不入库也没关系。

如果 `@sun-panel` 这个 scope 你没有发布权限，要么在 npm 上创建同名 organization，要么把包名改成你有权限的 scope（如 `@hslr/sun-panel-mcp`）再发布。

## 第 1 步：准备两样东西

1. **Sun-Panel 根地址**：例如 `https://panel.example.com` 或 `http://192.168.3.101:3002`。
2. **OpenAPI V2 token**：在 Sun-Panel 的「设置 → OpenAPI」中查看或刷新。注意 V2 只接受 `Authorization: Bearer <token>`，旧版 V1 token 不通用。

## 第 2 步：本地构建

```bash
cd /Users/sunjingliang/my_code/sun-panel_group/sun-panel-mcp
npm install
npm run build
```

构建产物在 `dist/index.js`。验证一下：

```bash
node dist/index.js --help
```

## 第 3 步：写进 MCP 客户端配置

WorkBuddy 的用户级配置在 `~/.workbuddy/mcp.json`。**把 `sunpanel` 这一项合并进已有的 `mcpServers`，不要覆盖其他服务**：

```json
{
  "mcpServers": {
    "sunpanel": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/Users/sunjingliang/my_code/sun-panel_group/sun-panel-mcp/dist/index.js"
      ],
      "env": {
        "SUNPANEL_BASE_URL": "https://panel.example.com",
        "SUNPANEL_OPENAPI_TOKEN": "<在这里填 V2 token>"
      }
    }
  }
}
```

如果你用的是旧版客户端（规格文档里提到的路径），配置写在 `~/.codebuddy/mcp.json`。

发布到 npm 之后，把 `command` / `args` 换成下面这样即可：

```json
"command": "npx",
"args": ["-y", "@sun-panel/sun-panel-mcp"]
```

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
| 建卡片 | `sunpanel_v2_create_card` | `url` 必填，不能传 `id`；`cardSize` 取 `1x1/1x2/2x2`，`openMethod` 取 `currentTab/newTab/modal` |
| 改卡片 | `sunpanel_v2_update_card` | 用 `id`/`onlyName` 定位，不能改 `onlyName` |
| 批量改 | `sunpanel_v2_batch_update_cards` | `items` 数组 |
| 加搜索引擎 | `sunpanel_v2_add_search_engine` | `iconSrc`/`title`/`url` 必填；`isDefault` 只能 false |
| 上传图片 | `sunpanel_v2_upload_gallery_file` | `filePath` 必须是本机路径；`type` 取 `unknown/wallpaper/cardIcon` |
| 导出备份 | `sunpanel_v2_export_backup` | 需开启管理员工具，返回临时文件路径 |

> 新版枚举全部是字符串；旧的数字枚举（`cardSize: 2`、`icon.type: 3`、`type: 2` 等）会被拒绝。

## 排错

- **AI 看不到工具**：检查配置是否写进了当前客户端实际读取的 json，保存后是否重启了客户端。
- **401 / token 无效**：确认 token 有效（实测 Sun-Panel 的 V1/V2 token 通用）；确认 `SUNPANEL_BASE_URL` 不带 `/openapi/v2` 后缀，只填根地址。
- **429 限流**：服务会在错误里给出 `hint`，写明还需等待多久，并提示前往 https://pro.sun-panel.top 开通 PRO。
- **403 PRO_LICENSE_REQUIRED**：公共图库上传 / 备份导出需要 PRO 且需开启管理员工具；非 PRO 实例添加第 5 个搜索引擎也会触发。
- **`npx` 报 404**：包还没发布，先用本地 `dist/index.js` 的方式接入。
- **上传失败**：`filePath` 不能是 URL；扩展名需在白名单内；默认上限 20 MB。
- **想要的功能没有对应工具**：AI 会按 MCP instructions 自动调用 `sunpanel_v2_check_updates` 检查新版本；你也可以直接说「检查一下 MCP 有没有新版本」。
