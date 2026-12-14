# BJD STL 改鞋工具

独立的浏览器端单鞋 STL 编辑器。拖入单只鞋模后，先核对鞋头方向，再调整鞋长、脚面宽、脚背高、后帮高和后帮宽。导出前可对照原件，保存的参数 JSON 需要配合原始 STL 使用。

模型解析与变形由浏览器本地执行。分区是几何估计，导出后仍需检查壁厚和合脚程度。

## 开发

在仓库根目录使用 Node.js 22 和 npm。

```sh
npm ci
npm run dev
```

## 验证与构建

```sh
npm run lint
npm test
npm run build
npm run preview
```

## Cloudflare Pages

| 设置 | 值 |
| --- | --- |
| 生产分支 | `main` |
| 根目录 | 仓库根目录 |
| 构建命令 | `npm run build` |
| 构建输出目录 | `dist` |

也可以直接上传构建后的 `dist` 目录。保留其中的 `assets` 目录和 WebAssembly 文件。使用 HTTP 或 HTTPS 访问。
