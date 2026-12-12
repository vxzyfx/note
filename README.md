# shug 的笔记库

这是一个基于 Astro 的中文笔记站点，主题自行实现（见 `src/layouts`、`src/components` 和 `src/styles/global.css`），内容按主题合集整理，适合直接浏览或本地维护。

## 常用命令

- `npm install`：安装项目依赖，首次克隆后先跑这个命令。
- `npm run dev`：启动本地开发站点，适合边改边看。开发模式下搜索不可用，因为搜索索引只在构建后生成。
- `npm run build`：生成正式构建产物，并用 Pagefind 建立搜索索引，检查站点能否成功打包。
- `npm run docs:check`：执行文档检查流程，包含格式、拼写、链接和构建验证。

## 目录结构

- `src/content/docs/`：笔记内容。每个一级目录是一个文档集，目录下的 `index.md` 是文档集的入口页；同类主题收在同一个文档集的子目录里，例如 `programming/` 下每种编程语言一个子目录。页面顺序由 frontmatter 的 `order` 决定，页面的 `label` 是侧栏、切换器和首页卡片上显示的名称，不写则用 `title`；文件名和目录名不带数字前缀。
- `src/lib/sidebar.ts`：从内容集合生成文档集和侧栏导航。文档页左侧只显示当前文档集的导航，顶部下拉可切换到其他文档集。
- `astro.config.mjs`：Markdown 处理器配置（Sätteri、GFM、公式、tabs、echarts、mermaid）以及 sitemap 集成。
- `integrations/`：项目内自实现的 Astro 集成，每个集成一个子目录：`tabs`（代码标签页）、`mermaid`（构建时把 Mermaid 渲染成 SVG）、`math`（构建时用 Temml 渲染公式）、`echarts`（构建时把 ECharts 渲染成 SVG）。

## 写作规范

提交或修改文档前，先看 [DOCS_STYLE.md](DOCS_STYLE.md)。里面说明了中文优先写法、相对链接路由规则和参考资料要求。

[![Built with Astro](https://astro.badg.es/v2/built-with-astro/tiny.svg)](https://astro.build)
