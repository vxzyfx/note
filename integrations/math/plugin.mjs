/**
 * Sätteri HAST 插件：把 Sätteri 解析出的数学节点渲染成 MathML。
 *
 * Sätteri 在 `features.math` 开启时会把公式输出为：
 *
 * - 行内：`<code class="language-math math-inline">...</code>`
 * - 块级：`<pre><code class="language-math math-display">...</code></pre>`
 *
 * 本插件在 HAST 阶段把它们替换成构建时生成的 `<math>` 元素，
 * 页面运行时不需要加载 MathJax / KaTeX。
 */

import { fileURLToPath } from 'node:url';

/**
 * @typedef {import('satteri').HastPluginDefinition} HastPluginDefinition
 */

/**
 * @typedef {import('./render.mjs').MathIntegrationOptions} MathIntegrationOptions
 */

/**
 * @param {import('./render.mjs').MathRenderer} renderer
 * @param {MathIntegrationOptions} [options]
 * @returns {HastPluginDefinition}
 */
export function createMathPlugin(renderer, options = {}) {
  return {
    name: 'math',
    element: {
      filter: ['code'],
      visit(node, ctx) {
        const classes = Array.isArray(node.properties?.className)
          ? node.properties.className
          : typeof node.properties?.className === 'string'
            ? [node.properties.className]
            : [];

        if (!classes.includes('language-math')) return;

        const parent = ctx.parent(node);
        const inPre = parent?.type === 'element' && parent.tagName === 'pre';
        const display = classes.includes('math-display') || inPre;
        const tex = ctx.textContent(node);

        try {
          const html = renderer.render(tex, display);
          const target = inPre ? parent : node;
          ctx.replaceNode(target, { type: 'raw', value: html });
        } catch (error) {
          const message = formatError(error, ctx.fileURL);
          if (options.strict === false) {
            ctx.report({ message, node, severity: 'warning' });
            // 回退为原始公式文本（保留分隔符）。这样 shell 文档里 `$TMPDIR/*`
            // 这类被误识别成公式的文本会按原样显示，而不是渲染红色错误。
            const fallback = display ? `$$${tex}$$` : `$${tex}$`;
            const target = inPre ? parent : node;
            ctx.replaceNode(target, { type: 'raw', value: escapeHtml(fallback) });
            return;
          }
          throw new Error(message, { cause: error });
        }
      },
    },
  };
}

/**
 * @param {unknown} error
 * @param {URL | undefined} fileURL
 * @returns {string}
 */
function formatError(error, fileURL) {
  const detail = error instanceof Error ? error.message : String(error);

  let location = '';
  if (fileURL) {
    try {
      location = fileURLToPath(fileURL);
    } catch {
      location = fileURL.pathname;
    }
  }

  return `[math] ${location ? `${location}: ` : ''}${detail}`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
