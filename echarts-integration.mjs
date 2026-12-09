import { unified } from '@astrojs/markdown-remark';
import { visit } from 'unist-util-visit';
import { init } from 'echarts';

/**
 * remark 插件：把 ```echarts 代码块在构建时渲染成 SVG，输出为 HTML 节点。
 */
function remarkEchartsPlugin(options = {}) {
  return function transformer(tree, file) {
    let count = 0;

    visit(tree, 'code', (node, index, parent) => {
      if (node.lang !== 'echarts') return;
      count++;

      const option = Function(`return (${node.value})`)();
      const chart = init(null, null, {
        renderer: 'svg', // 必须使用 SVG 模式
        ssr: true, // 开启 SSR
        width: option.width || 600,
        height: option.height || 400,
      });
      chart.setOption(option);
      const svg = chart.renderToSVGString();

      if (parent && typeof index === 'number') {
        parent.children[index] = {
          type: 'html',
          value: `<div class="echarts">${svg}</div>`,
        };
      }

      if (options.logger) {
        options.logger.info(
          `Remark transformed echarts block #${count} in ${file.path || 'unknown file'}`,
        );
      }
    });

    if (count > 0 && options.logger) {
      options.logger.info(`Remark total echarts blocks transformed: ${count}`);
    }
  };
}

export default function astroEcharts() {
  return {
    name: 'astro-echarts',
    hooks: {
      'astro:config:setup': async ({ config, updateConfig, logger }) => {
        logger.info('Setting up Echarts integration');

        const processor = config.markdown?.processor;
        const remarkPlugins = [
          ...(processor?.options?.remarkPlugins ?? config.markdown?.remarkPlugins ?? []),
          [remarkEchartsPlugin, { logger }],
        ];

        const vite = {
          optimizeDeps: { include: ['echarts'] },
        };

        if (processor?.name === 'unified') {
          // 当前使用 unified() 处理器：复制其全部选项并追加插件，避免丢失已有配置
          updateConfig({
            markdown: { processor: unified({ ...processor.options, remarkPlugins }) },
            vite,
          });
        } else {
          updateConfig({ markdown: { remarkPlugins }, vite });
        }
      },
    },
  };
}
