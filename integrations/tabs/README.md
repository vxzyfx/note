# Tabs 集成

把 Markdown 中的 ` ```tabs ` 代码块在**构建时**转换成可切换的代码标签页，效果类似 [Astro 文档](https://docs.astro.build/en/install-and-setup/)里的
npm / pnpm / yarn 切换。

- 标签栏、面板和 ARIA 属性在构建时生成，页面加载即可用
- 每个面板都会经过站点现有的 Shiki 高亮（明暗双主题）
- 点击 / 键盘（← → Home End）切换
- 同名 `sync` 组在页面内同步，并通过 `localStorage` 跨页面记住选择
- 无 JavaScript 时自动展开全部面板，内容不丢失

## 用法

### 写法一：嵌套代码围栏（推荐）

外层围栏使用**至少四个反引号**，内层就是普通代码围栏。内层信息串的第一项是
标签名，第二项可选，是代码语言：

`````md
````tabs
```npm
npm create astro@latest
```

```pnpm
pnpm create astro@latest
```

```yarn
yarn create astro
```
````
`````

内层围栏要比外层短（例如外层四个反引号、内层三个），否则内层的结束围栏会提前
关闭外层代码块。标签名可以加引号以包含空格：` ```"Package Manager" bash `。

内层代码块也可以是 `mermaid` 或 `echarts`，它们会被对应的集成继续处理。`astro.config.mjs` 中 `tabs()` 需要排在 `mermaid()` / `echarts()` 之前（当前配置已经如此）：

`````md
````tabs
```diagram mermaid
graph TD
    A --> B
```

```chart echarts
{
  xAxis: { data: ['a', 'b'] },
  yAxis: {},
  series: [{ type: 'bar', data: [1, 2] }],
}
```
````
`````

### 写法二：分隔符

外层仍然使用三个反引号，用 `--- 标签名 | 语言 ---` 分隔每个标签页：

````md
```tabs
--- npm | bash ---
npm install astro
--- pnpm ---
pnpm add astro
--- yarn ---
yarn add astro
```
````

语言可以省略。标签名同样支持引号：`--- "Package Manager" | bash ---`。

### 标签页选项

在外层信息串中添加：

| 选项 | 说明 |
| --- | --- |
| `sync=<key>` | 使用相同 key 的标签组会同步选择，并记住选择 |
| `sync=none` | 关闭同步（包括包管理器标签的自动同步） |
| `default=<tab>` | 初始选中的标签，默认第一个 |
| `lang=<lang>` | 没有指定语言的面板使用的回退语言 |

`````md
````tabs sync=js-ts default=TypeScript lang=ts
```TypeScript
const message: string = 'Hello';
```

```JavaScript js
const message = 'Hello';
```
````
`````

## 自动行为

- 如果所有标签名都是 `npm` / `pnpm` / `yarn` / `bun`（不区分大小写），会自动使用 `package-managers` 作为同步 key，和 Astro 文档的行为一致。可以用 `sync=none` 关闭。
- 包管理器标签在没有指定语言时自动推断为 `bash`；其他标签默认 `plaintext`。可以用 `lang=` 或内层信息串的第二项覆盖。
- 每个面板都会经过站点现有的 Shiki 高亮，因此自动支持 `astro.config.mjs`
  中配置的明暗主题。

## 工作方式

1. 集成在 `astro:config:setup` 阶段把一个 Sätteri MDAST 插件挂到 `markdown.processor` 上。
2. 插件在语法高亮之前拦截 `lang === "tabs"` 的代码块，解析出标签页，然后用 HTML 节点包裹普通的 `code` 节点替换原节点。
3. 后续的 Shiki 插件照常高亮每个面板里的 `pre`，所以标签页和普通代码块
   共享同一套主题。
4. 运行时脚本在 `src/layouts/DocLayout.astro` 的 `setupTabs()` 中：绑定点击 / 键盘事件、同步 `data-sync-key` 相同的标签组、恢复 `localStorage` 中的选择，并为每个标签组添加复制按钮。
5. 样式在 `src/styles/global.css` 的 `.code-tabs-*` 规则中。

## 配置

```js
// astro.config.mjs
import tabs from './integrations/tabs/index.mjs';

export default defineConfig({
  integrations: [
    tabs({
      // 标签块格式错误时是否中断构建，默认 true
      strict: true,
    }),
  ],
});
```

`strict: false` 时解析错误会降级为警告，并保留原始的 `tabs` 代码块。

## 无障碍

- 标签栏使用 `role="tablist"`，每个标签是 `role="tab"` 的 `<button>`，面板使用 `role="tabpanel"`。
- 支持 `←` / `→` / `Home` / `End`，切换时焦点跟随标签。
- 非活动面板通过 CSS 隐藏，不会被屏幕阅读器读取。
- 无 JavaScript 时，`<noscript>` 样式会隐藏标签栏并展开全部面板。

## 注意事项

- 标签名在同一组内必须唯一；重复会在构建时报错。
- `default=` 指向不存在的标签会在构建时报错。
- 外层围栏必须比内层围栏长；这是 Markdown 围栏本身的规则。
- 分隔符写法中，代码行如果恰好是 `--- 标签 ---` 会被当作分隔符。复杂内容建议使用嵌套写法。
- 修改本集成代码但未修改 Markdown 时，Astro 的内容层可能继续使用缓存的
  渲染结果。可以 `touch` 对应的 Markdown 文件，或删除
  `node_modules/.astro/data-store.json` 后重新构建。
