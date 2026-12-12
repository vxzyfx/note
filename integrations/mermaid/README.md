# Mermaid 集成

把 Markdown 中的 ` ```mermaid ` 代码块在**构建时**编译成静态 SVG，页面运行时不需要加载 Mermaid，也不需要 JavaScript。

## 用法

在文章里直接写 Mermaid：

````md
```mermaid
graph TD
    A[用户请求] --> B[API 网关]
    B --> C[业务服务]
    C --> D[(数据库)]
```
````

构建后会变成：

```html
<figure class="mermaid-figure" data-mermaid>
  <div class="mermaid-theme mermaid-theme-light"><!-- 明色 SVG --></div>
  <div class="mermaid-theme mermaid-theme-dark"><!-- 暗色 SVG --></div>
</figure>
```

同一张图会渲染明 / 暗两份，由全局 CSS 按 `data-theme` 切换：

```css
.mermaid-figure .mermaid-theme-dark { display: none; }
[data-theme="dark"] .mermaid-figure .mermaid-theme-light { display: none; }
[data-theme="dark"] .mermaid-figure .mermaid-theme-dark { display: block; }
```

这段样式已经加在 `src/styles/global.css` 中。

## 配置

```js
// astro.config.mjs
import mermaid from './integrations/mermaid/index.mjs';

export default defineConfig({
  integrations: [
    mermaid({
      // 需要渲染的主题，默认 ['light', 'dark']
      themes: ['light', 'dark'],

      // Mermaid 主题名，默认 'base'
      theme: 'base',
      darkTheme: 'base',

      // 覆盖主题变量（会与内置的站点配色合并）
      themeVariables: { lineColor: '#0f766e' },
      darkThemeVariables: { lineColor: '#2dd4bf' },

      // SVG 内使用的字体，默认跟随站点的无衬线字体栈
      fontFamily: '-apple-system, "PingFang SC", sans-serif',

      // 磁盘缓存，默认 true；缓存写入 node_modules/.cache/astro-mermaid
      cache: true,
      cacheDir: 'node_modules/.cache/astro-mermaid',

      // 图表语法错误时是否中断构建，默认 true
      strict: true,
    }),
  ],
});
```

## 工作方式

1. 集成在 `astro:config:setup` 阶段把一个 Sätteri MDAST 插件挂到 `markdown.processor` 上。
2. 插件在语法高亮之前拦截 `lang === 'mermaid'` 的代码块。
3. 渲染在 **worker thread** 中完成：Mermaid 需要浏览器 DOM（`document`、`getBBox`、`getBoundingClientRect`、`CSSStyleSheet` 等），worker 里用 jsdom 提供这些全局对象，不会污染 Astro / Vite 的构建环境，也不会阻塞主线程。
4. 结果按「代码 + 主题 + 字体 + Mermaid 版本」哈希，缓存在内存和
   `node_modules/.cache/astro-mermaid/` 中，重复构建时直接复用。

> `mermaid` 与 `jsdom` 只在构建时使用，放在 `devDependencies` 中。> 部署平台的构建步骤需要安装 devDependencies（`npm ci` 默认会安装；> 如果使用了 `--omit=dev`，构建会找不到这两个包）。

## 已处理的 Mermaid 输出问题

- jsdom 会把 `feDropShadow` 序列化成小写，导致部分 SVG 渲染器丢弃带滤镜的元素；输出前会修正大小写。
- Mermaid 用带前导空格的 `<tspan>` 拼接单词，SVG 空白规范化会吞掉这个空格（`+String name` 变成 `+Stringname`）；输出前会替换成 `&#160;`。
- 强制 `htmlLabels: false`，避免 `foreignObject` + HTML，生成的 SVG 更容易被
  静态渲染器 / 阅读器支持。

## 限制

- Mermaid 的布局依赖文本测量，jsdom 没有真实字体排版，节点尺寸是估算值。常见图表（流程图、时序图、类图、状态图、ER、饼图、甘特图、Git 图、C4 等）的输出已经过检查；如果遇到极端长文本，可能需要手动换行。
- Mermaid 的 `requirementDiagram` 对部分非 ASCII 文本支持有限，这是上游解析器的限制。
- 图表在构建时生成，修改 Mermaid 代码后需要重新构建（dev server 会自动重建）。
- Astro 的内容层会缓存渲染结果（`node_modules/.astro/data-store.json`）。如果只修改了
  本集成的代码而 Markdown 文件没有变化，Astro 可能继续使用旧的渲染结果；此时可以 `touch` 对应的 Markdown 文件，或删除 `node_modules/.astro/data-store.json`
  后重新构建。
