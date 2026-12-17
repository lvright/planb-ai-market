# planb-ai-market

iuniva 插件市场索引。这里**不存放插件源码**，只存放：

- `plugins.json`：收录哪些插件仓库；
- `index.json`：由 GitHub Releases 自动生成的市场索引；
- GitHub Pages：给 iuniva 客户端读取索引。

客户端只需要一个地址：

```text
https://lvright.github.io/planb-ai-market/index.json
```

> 迁移期说明：`plugins.json` 当前登记 `lvright/fabbox-plugins`（已有 Release）；`lvright/planb-ai-plugins` 发布首个 Release 后，把 `plugins.json` 切回该仓库并重新运行工作流即可。

## 工作方式

```text
插件仓库 tag v1.2.0
  → GitHub Actions 打包 plugin-1.2.0.tgz + .sha256 + market-entry.json
  → 创建 GitHub Release
  → 本仓库 Actions 聚合各仓库 Release
  → 生成 index.json 并部署 GitHub Pages
  → iuniva 刷新市场，安装 / 更新 / 回滚
```

## 收录一个插件

1. 插件仓库按 `templates/plugin-repo/` 配置发布工作流：
   - 复制 `templates/plugin-repo/.github/workflows/release.yml` 到插件仓库；
   - 复制 `templates/plugin-repo/scripts/build-market-entry.mjs` 到插件仓库 `scripts/`；
   - 确保插件根目录有 `plugin.json`。
2. 在 `plugins.json` 中添加：

```json
{
  "plugins": [
    { "repo": "lvright/planb-ai-plugin-example", "id": "planb-example" }
  ]
}
```

`id` 可省略；填写时会校验 Release 里 `market-entry.json` 的 id。

3. 推送后打开 Actions → **Build market index** → Run workflow。

## 排除插件

不再进入市场的插件在 `plugins.json` 的 `exclude` 中列出其 id；Release 保留，但不会写入索引：

```json
{
  "exclude": ["fabbox-cnc-sim"],
  "plugins": [
    { "repo": "lvright/fabbox-plugins" }
  ]
}
```

修改后重新运行 **Build market index** 工作流，Pages 索引即刷新。

## 插件发布

在插件仓库：

```bash
# 修改 plugin.json 的 version
git tag v1.2.0
git push origin v1.2.0
```

Release 会包含：

- `plugin-1.2.0.tgz`：插件包，`plugin.json` 在压缩包根目录；
- `plugin-1.2.0.tgz.sha256`：sha256 校验文件；
- `market-entry.json`：市场元数据与下载地址。

同一个插件仓库的每个 `v*` Release 都会进入版本历史；市场按版本号排序，最新版作为默认安装版本。

## 本地手动生成索引

没有 token 时受 GitHub 匿名限流（60 次/小时）；本地调试建议配置：

```bash
export GITHUB_TOKEN=ghp_xxx
node scripts/build-index.mjs \
  --config plugins.json \
  --out public/index.json \
  --name "iuniva 插件市场"
```

检查结果：

```bash
cat public/index.json
```

## GitHub Actions

`.github/workflows/index.yml`：

- 每 30 分钟运行一次；
- 支持手动触发；
- 支持 `repository_dispatch`（`plugin-release`）；
- 使用 GitHub Pages 部署 `public/`。

首次使用需要在 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**。

### 立即触发（可选）

插件仓库的 Release 工作流末尾有一段可选的 `Notify market`：

- 在插件仓库配置仓库变量 `MARKET_REPO=lvright/planb-ai-market`；
- 配置 secret `MARKET_DISPATCH_TOKEN`（对市场仓库有 contents: write 的 fine-grained token 或 PAT）；
- 插件 Release 后会立即触发市场聚合。

不配置也可以，最多等 30 分钟定时任务。

## 约束

- 插件仓库必须**公开**：iuniva 当前不携带 GitHub token 下载 Release；
- 单个插件包建议小于 50 MB，iuniva 上限 128 MB；
- Release 的 tag 不要复用，资产不要原地替换；
- 市场信任 GitHub 仓库与 Release 的发布权限，不在索引层做代码签名；
- 如果某个仓库的 Release 读不到，构建会失败并保留上一版 Pages 索引。

## 目录

```text
plugins.json                 收录插件仓库
public/index.json            构建产物，Pages 读取
scripts/build-index.mjs      GitHub Releases → index.json
.github/workflows/index.yml  聚合 + Pages 部署
templates/plugin-repo/       插件仓库发布模板
```
