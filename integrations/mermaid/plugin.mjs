/**
 * Sätteri MDAST 插件：把 ```mermaid 代码块替换成静态 SVG。
 *
 * 插件在语法高亮之前运行，因此 Mermaid 源码不会经过 Shiki。
 */

import { fileURLToPath } from 'node:url';

/**
 * @typedef {import('./render.mjs').MermaidIntegrationOptions} MermaidIntegrationOptions
 */

/**
 * @typedef {import('satteri').MdastPluginDefinition} MdastPluginDefinition
 */

/**
 * @param {import('./render.mjs').MermaidRenderer} renderer
 * @param {MermaidIntegrationOptions} [options]
 * @returns {MdastPluginDefinition}
 */
export function createMermaidPlugin(renderer, options = {}) {
  return {
    name: 'mermaid',
    async code(node, ctx) {
      if (typeof node.lang !== 'string' || node.lang.toLowerCase() !== 'mermaid') return;
      if (typeof node.value !== 'string' || !node.value.trim()) return;

      try {
        const html = await renderer.render(node.value);
        // `mdxExpressions: false` 让 SVG 文本里的 `{` / `}` 在 MDX 中保持字面量。
        ctx.replaceNode(node, { raw: html, mdxExpressions: false });
      } catch (error) {
        const message = formatError(error, ctx.fileURL);
        if (options.strict === false) {
          ctx.report({ message, node, severity: 'warning' });
          return;
        }
        throw new Error(message, { cause: error });
      }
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

  return `[mermaid] ${location ? `${location}: ` : ''}${detail}`;
}
