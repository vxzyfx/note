# Math 集成

把 Markdown 中的 `$...$`（行内）和 `$$...$$`（块级）公式在**构建时**用
Temml 渲染成 MathML，页面运行时不需要加载 MathJax / KaTeX，也不需要 JavaScript。

## 为什么用 Temml

- **活跃维护**：Temml 由 MathJax 贡献者 Ron Kok 维护，仍在持续发布；`mathjax-full`（MathJax v3）已经停止功能更新。
- **体积小**：输出是语义化的 MathML Core，不像 MathJax SVG 那样为每个公式
  内嵌字体路径，页面 HTML 小很多。
- **无运行时依赖**：只需要一份约 9KB 的 CSS 和 10KB 的 `Temml.woff2`，不需要客户端 JavaScript。
- **覆盖面好**：Temml 的 LaTeX 支持接近 MathJax，优于 KaTeX。

## 用法

````md
行内公式：$e^{i\pi} + 1 = 0$

块级公式：

$$
\lim_{x \to 0} \frac{\sin x}{x} = 1
$$
````

构建后会变成：

```html
<math><!-- MathML --></math>
<math display="block" class="tml-display"><!-- MathML --></math>
```

## 工作方式

1. 集成打开 Sätteri 处理器的 `features.math`，让 Sätteri 把公式解析成
   mdast 的 `math` / `inlineMath` 节点。
2. 集成注册一个 Sätteri HAST 插件，在 HAST 阶段找到
   `<code class="language-math ...">`（以及包着它的 `<pre>`），用 Temml
   渲染成 MathML 后替换原节点。
3. Temml 的 CSS（`Temml-Local.css`）和字体在 `src/styles/global.css` 中
   通过 `@import` 引入，由 Vite 打包。

## 配置

```js
// astro.config.mjs
import math from './integrations/math/index.mjs';

export default defineConfig({
  integrations: [
    math({
      // 公式解析失败时是否中断构建，默认 true
      strict: true,

      // 自定义宏
      macros: { '\\R': '\\mathbb{R}' },

      // 行内公式的软换行模式：'none' | 'tex' | '='
      wrap: 'none',
    }),
  ],
});
```

`strict: true` 时，公式语法错误会中断构建，并带上 Markdown 文件路径；`strict: false` 时，解析失败的公式会回退为原始文本（保留 `$` 分隔符），并在构建日志中输出警告。

## 说明

- 行内公式默认用单 `$...$`，块级公式用 `$$...$$`。如果只想启用 `$$...$$`，可以在处理器里设置 `features: { math: { singleDollarTextMath: false } }`。
- 公式在构建时渲染，修改公式后需要重新构建（dev server 会自动重建）。
- Temml 使用系统数学字体（Cambria Math / STIX TWO / NotoSans Math），并用 `Temml.woff2` 补充 `\mathscr` 等字形。如果需要跨平台完全一致的
  排版，可以改用 Temml 的 Latin Modern 字体方案。
- Temml 只在构建时使用，放在 `devDependencies` 中。
