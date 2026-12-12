# ECharts 集成

把 Markdown 中的 ` ```echarts ` 代码块在**构建时**编译成静态 SVG，页面运行时不需要加载 ECharts，也不需要 JavaScript。

## 用法

代码块里写一个 ECharts option 对象，支持 JSON / JSON5（注释、单引号、无引号 key、尾逗号都可以）：

````md
```echarts
{
  // 标题
  title: { text: '用户增长趋势', left: 'center' },
  tooltip: { trigger: 'axis' },
  legend: { data: ['访问量', '注册量'], top: 34 },
  xAxis: { type: 'category', data: ['一月', '二月', '三月', '四月', '五月'] },
  yAxis: { type: 'value' },
  series: [
    { name: '访问量', data: [120, 200, 150, 80, 70], type: 'line', smooth: true },
    { name: '注册量', data: [20, 40, 30, 14, 10], type: 'bar' },
  ],
}
```
````

构建后会变成：

```html
<figure class="echarts-figure" data-echarts>
  <div class="echarts-theme echarts-theme-light"><!-- 明色 SVG --></div>
  <div class="echarts-theme echarts-theme-dark"><!-- 暗色 SVG --></div>
</figure>
```

同一张图会渲染明 / 暗两份，由全局 CSS 按 `data-theme` 切换：

```css
.echarts-figure .echarts-theme-dark { display: none; }
[data-theme="dark"] .echarts-figure .echarts-theme-light { display: none; }
[data-theme="dark"] .echarts-figure .echarts-theme-dark { display: block; }
```

这段样式已经加在 `src/styles/global.css` 中。

### 指定尺寸

默认 `800 × 500`。可以在代码块信息串里覆盖：

````md
```echarts width=500 height=350
{ ... }
```
````

也支持简写：

````md
```echarts 500x350
{ ... }
```
````

## 配置

```js
// astro.config.mjs
import echarts from './integrations/echarts/index.mjs';

export default defineConfig({
  integrations: [
    echarts({
      // 画布尺寸（px）
      width: 800,
      height: 500,

      // 需要渲染的主题，默认 ['light', 'dark']
      themes: ['light', 'dark'],

      // 追加 / 覆盖内置的站点配色主题（深合并）
      theme: { color: ['#0f766e', '#14b8a6'] },
      darkTheme: { color: ['#2dd4bf', '#5eead4'] },

      // SVG 内使用的字体，默认跟随站点的无衬线字体栈
      fontFamily: '-apple-system, "PingFang SC", sans-serif',

      // JSON5 解析失败时是否允许用 JS 对象字面量求值（仅可信内容）
      allowJs: false,

      // 磁盘缓存，默认 true；缓存写入 node_modules/.cache/astro-echarts
      cache: true,
      cacheDir: 'node_modules/.cache/astro-echarts',

      // 图表错误时是否中断构建，默认 true
      strict: true,
    }),
  ],
});
```

本项目现有的 `ai/math-basic` 图表用 JS 表达式（IIFE）生成数据，因此
`astro.config.mjs` 里开启了 `allowJs: true`。内容完全可信，所以这是安全的；如果要渲染不可信内容，请保持默认的 `false`。

## 工作方式

1. 集成在 `astro:config:setup` 阶段把一个 Sätteri MDAST 插件挂到 `markdown.processor` 上。
2. 插件在语法高亮之前拦截 `lang === 'echarts'` 的代码块。
3. 渲染在 **worker thread** 中完成。ECharts 自带 SSR 模式
   ( `renderer: 'svg'` + `ssr: true` )，不需要 jsdom / 浏览器 DOM。
4. 结果按「代码 + 主题 + 字体 + 尺寸 + ECharts 版本」哈希，缓存在内存和
   `node_modules/.cache/astro-echarts/` 中，重复构建时直接复用。

## 说明与限制

- 静态 SVG 不包含交互：tooltip、点击事件、数据缩放等不会在页面运行时生效。
- 动画被强制关闭（`animation: false`），保证输出是完整的一帧。
- ECharts 输出中的 `<style>` 只包含 `:hover` 规则，静态 SVG 用不到，并且
  其中的 `CDATA` 在插入 Markdown 时会被破坏，因此渲染后会移除整个 `<style>` 块。
- option 默认必须是 JSON / JSON5。需要 `formatter` 等 JS 函数时，可以打开
  `allowJs: true`，但这会对 Markdown 内容执行 `new Function`，只适合
  完全可信的内容。
- `echarts` 与 `json5` 只在构建时使用，放在 `devDependencies` 中；部署平台
  构建时需要安装 devDependencies（`npm ci` 默认会安装）。

## 排错

- 图表语法错误会中断构建，并带上 Markdown 文件路径，例如：`[echarts] /path/to/post.md: Invalid ECharts option: ...`
- Astro 的内容层会缓存渲染结果（`node_modules/.astro/data-store.json`）。如果
  只修改了本集成的代码而 Markdown 文件没有变化，Astro 可能继续使用旧的渲染
  结果；此时可以 `touch` 对应的 Markdown 文件，或删除
  `node_modules/.astro/data-store.json` 后重新构建。
