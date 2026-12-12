/**
 * Astro 集成：把 ```mermaid 代码块在构建时编译成静态 SVG。
 *
 * 用法（astro.config.mjs）：
 *
 * ```js
 * import mermaid from './integrations/mermaid/index.mjs';
 *
 * export default defineConfig({
 *   integrations: [mermaid()],
 * });
 * ```
 *
 * 需要配合 Sätteri Markdown 处理器（Astro 7 默认）。
 */

import { isSatteriProcessor } from '@astrojs/markdown-satteri';

import { createMermaidPlugin } from './plugin.mjs';
import { createRenderer } from './render.mjs';

/**
 * @typedef {import('./render.mjs').MermaidIntegrationOptions} MermaidIntegrationOptions
 */

/**
 * @param {MermaidIntegrationOptions} [options]
 * @returns {import('astro').AstroIntegration}
 */
export default function mermaid(options = {}) {
  const renderer = createRenderer(options);
  const plugin = createMermaidPlugin(renderer, options);

  return {
    name: 'mermaid',
    hooks: {
      'astro:config:setup': ({ config, logger }) => {
        const processor = config.markdown?.processor;

        if (!processor) {
          logger.warn(null, '[mermaid] 没有找到 Markdown 处理器，```mermaid 代码块不会被编译。');
          return;
        }

        if (!isSatteriProcessor(processor)) {
          throw new Error(
            `[mermaid] 不支持的 Markdown 处理器 "${processor.name}"。` +
              '本集成扩展 Sätteri 处理器（Astro 7 默认）。',
          );
        }

        const mdastPlugins = processor.options.mdastPlugins;
        if (!mdastPlugins.includes(plugin)) {
          mdastPlugins.push(plugin);
        }
      },

      'astro:build:done': () => renderer.dispose(),
      'astro:server:done': () => renderer.dispose(),
    },
  };
}
