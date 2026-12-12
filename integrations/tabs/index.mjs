/**
 * Astro 集成：把 ```tabs 代码块转换成可访问的代码标签页。
 *
 * 用法（astro.config.mjs）：
 *
 * ```js
 * import tabs from './integrations/tabs/index.mjs';
 *
 * export default defineConfig({
 *   integrations: [tabs()],
 * });
 * ```
 *
 * 需要配合 Sätteri Markdown 处理器（Astro 7 默认）。tabs 需要排在
 * mermaid() / echarts() 之前，这样标签页里的内层代码块才能被后两者继续处理。
 */

import { isSatteriProcessor } from '@astrojs/markdown-satteri';

import { createTabsPlugin } from './plugin.mjs';

/**
 * @typedef {object} TabsIntegrationOptions
 * @property {boolean} [strict=true] tabs 代码块格式错误时是否中断构建。
 */

/**
 * @param {TabsIntegrationOptions} [options]
 * @returns {import('astro').AstroIntegration}
 */
export default function tabs(options = {}) {
  const plugin = createTabsPlugin(options);

  return {
    name: 'tabs',
    hooks: {
      'astro:config:setup': ({ config, logger }) => {
        const processor = config.markdown?.processor;

        if (!processor) {
          logger.warn(null, '[tabs] 没有找到 Markdown 处理器，```tabs 代码块不会被编译。');
          return;
        }

        if (!isSatteriProcessor(processor)) {
          throw new Error(
            `[tabs] 不支持的 Markdown 处理器 "${processor.name}"。` +
              '本集成扩展 Sätteri 处理器（Astro 7 默认）。',
          );
        }

        const mdastPlugins = processor.options.mdastPlugins;
        if (!mdastPlugins.includes(plugin)) {
          mdastPlugins.push(plugin);
        }
      },
    },
  };
}
