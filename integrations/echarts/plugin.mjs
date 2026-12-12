/**
 * Sätteri MDAST 插件：把 ```echarts 代码块替换成静态 SVG。
 *
 * 插件在语法高亮之前运行，因此 ECharts 源码不会经过 Shiki。
 */

import { fileURLToPath } from 'node:url';

/**
 * @typedef {import('./render.mjs').EChartsIntegrationOptions} EChartsIntegrationOptions
 */

/**
 * @typedef {import('satteri').MdastPluginDefinition} MdastPluginDefinition
 */

/**
 * @param {import('./render.mjs').EChartsRenderer} renderer
 * @param {EChartsIntegrationOptions} [options]
 * @returns {MdastPluginDefinition}
 */
export function createEChartsPlugin(renderer, options = {}) {
  return {
    name: 'echarts',
    async code(node, ctx) {
      if (typeof node.lang !== 'string' || node.lang.toLowerCase() !== 'echarts') return;
      if (typeof node.value !== 'string' || !node.value.trim()) return;

      try {
        const size = parseSize(node.meta);
        const html = await renderer.render(node.value, size);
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
 * 解析代码块信息串里的可选尺寸：
 *
 * ```echarts width=600 height=400
 * ```echarts 600x400
 *
 * @param {unknown} meta
 * @returns {{ width?: number, height?: number }}
 */
function parseSize(meta) {
  if (typeof meta !== 'string' || !meta.trim()) return {};

  /** @type {{ width?: number, height?: number }} */
  const size = {};

  const sizePair = /(\d+)\s*[x×]\s*(\d+)/i.exec(meta);
  if (sizePair) {
    size.width = Number(sizePair[1]);
    size.height = Number(sizePair[2]);
  }

  const width = /(?:^|\s)width\s*=\s*(\d+)/i.exec(meta);
  const height = /(?:^|\s)height\s*=\s*(\d+)/i.exec(meta);
  if (width) size.width = Number(width[1]);
  if (height) size.height = Number(height[1]);

  return size;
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

  return `[echarts] ${location ? `${location}: ` : ''}${detail}`;
}
