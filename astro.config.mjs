import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import mermaid from 'astro-mermaid';
import echarts from './integrations/echarts/index.mjs';
import remarkMath from 'remark-math';
import rehypeMathJax from 'rehype-mathjax';

export default defineConfig({
  site: 'https://note.shug.site',
  markdown: {
    processor: unified({
      // 文档大量使用表格等 GFM 语法，必须开启
      gfm: true,
      smartypants: false,
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeMathJax],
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
    // 需要排在 echarts 之前：它读取已有的 processor 并追加自己的插件
    mermaid({ theme: 'forest', autoTheme: true }),
    echarts(),
    sitemap(),
  ],
});
