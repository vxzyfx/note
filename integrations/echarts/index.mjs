/**
 * Astro 集成：把 ```echarts 代码块在构建时编译成静态 SVG。
 *
 * 用法（astro.config.mjs）：
 *
 * ```js
 * import echarts from './integrations/echarts/index.mjs';
 *
 * export default defineConfig({
 *   integrations: [echarts()],
 * });
 * ```
 *
 * 需要配合 Sätteri Markdown 处理器（Astro 7 默认）。
 */

import { isSatteriProcessor } from '@astrojs/markdown-satteri';

import { createEChartsPlugin } from './plugin.mjs';
import { createRenderer } from './render.mjs';

/**
 * @typedef {import('./render.mjs').EChartsIntegrationOptions} EChartsIntegrationOptions
 */

/**
 * @param {EChartsIntegrationOptions} [options]
 * @returns {import('astro').AstroIntegration}
 */
export default function echarts(options = {}) {
  const renderer = createRenderer(options);
  const plugin = createEChartsPlugin(renderer, options);

  return {
    name: 'echarts',
    hooks: {
      'astro:config:setup': ({ config, logger }) => {
        const processor = config.markdown?.processor;

        if (!processor) {
          logger.warn(null, '[echarts] 没有找到 Markdown 处理器，```echarts 代码块不会被编译。');
          return;
        }

        if (!isSatteriProcessor(processor)) {
          throw new Error(
            `[echarts] 不支持的 Markdown 处理器 "${processor.name}"。` +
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
