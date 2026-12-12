/**
 * Astro 集成：在构建时用 MathJax 渲染 `$...$` / `$$...$$` 公式。
 *
 * 用法（astro.config.mjs）：
 *
 * ```js
 * import math from './integrations/math/index.mjs';
 *
 * export default defineConfig({
 *   integrations: [math()],
 * });
 * ```
 *
 * 需要配合 Sätteri Markdown 处理器（Astro 7 默认）。本集成会打开
 * Sätteri 的 `features.math`，然后在 HAST 阶段把数学节点渲染成 SVG。
 */

import { isSatteriProcessor } from '@astrojs/markdown-satteri';

import { createMathPlugin } from './plugin.mjs';
import { createMathRenderer } from './render.mjs';

/**
 * @typedef {import('./render.mjs').MathIntegrationOptions} MathIntegrationOptions
 */

/**
 * @param {MathIntegrationOptions} [options]
 * @returns {import('astro').AstroIntegration}
 */
export default function math(options = {}) {
  const renderer = createMathRenderer(options);
  const plugin = createMathPlugin(renderer, options);

  return {
    name: 'math',
    hooks: {
      'astro:config:setup': ({ config, logger }) => {
        const processor = config.markdown?.processor;

        if (!processor) {
          logger.warn(null, '[math] 没有找到 Markdown 处理器，数学公式不会被渲染。');
          return;
        }

        if (!isSatteriProcessor(processor)) {
          throw new Error(
            `[math] 不支持的 Markdown 处理器 "${processor.name}"。` +
              '本集成扩展 Sätteri 处理器（Astro 7 默认）。',
          );
        }

        // 打开 Sätteri 的数学语法解析；渲染由下面的 HAST 插件完成。
        // 如果用户已经配置了 math（例如关闭单 $ 行内公式），保留其设置。
        processor.options.features ??= {};
        if (processor.options.features.math == null) {
          processor.options.features.math = true;
        }

        const hastPlugins = processor.options.hastPlugins;
        if (!hastPlugins.includes(plugin)) {
          hastPlugins.push(plugin);
        }
      },

      'astro:build:done': () => renderer.dispose(),
      'astro:server:done': () => renderer.dispose(),
    },
  };
}
