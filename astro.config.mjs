import { defineConfig } from 'astro/config';
import { satteri } from '@astrojs/markdown-satteri';
import sitemap from '@astrojs/sitemap';
import tabs from './integrations/tabs/index.mjs';
import mermaid from './integrations/mermaid/index.mjs';
import math from './integrations/math/index.mjs';
import echarts from './integrations/echarts/index.mjs';

export default defineConfig({
  site: 'https://note.shug.site',
  markdown: {
    processor: satteri({
      features: {
        // 文档大量使用表格等 GFM 语法，Sätteri 默认开启 GFM
        gfm: true,
        // 数学公式由 integrations/math 在构建时渲染成 MathML
        math: true,
        smartPunctuation: false,
      },
    }),
    // 代码高亮：明暗双主题，由 CSS 根据 [data-theme] 切换
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
  integrations: [
    // 需要排在 mermaid / echarts 之前：标签页里的内层代码块由后两者继续处理
    tabs(),
    mermaid(),
    math(),
    // 现有笔记里的图表用 JS 表达式生成数据；内容可信，因此开启 allowJs
    echarts({ allowJs: true }),
    sitemap(),
  ],
});
