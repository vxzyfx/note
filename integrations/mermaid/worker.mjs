/**
 * Mermaid 渲染 worker。
 *
 * Mermaid 需要浏览器 DOM，并且会修改全局状态（document、CSSStyleSheet、
 * requestAnimationFrame 等）。放在 worker 线程里渲染，既不会污染
 * Astro / Vite 的构建环境，也不会阻塞构建主线程。
 */

import { parentPort } from 'node:worker_threads';

import { createDom, installDomGlobals } from './dom.mjs';

const port = parentPort;

/** @type {import('mermaid').Mermaid | undefined} */
let mermaid;

async function getMermaid() {
  if (mermaid) return mermaid;
  const module = await import('mermaid');
  mermaid = module.default;
  return mermaid;
}

/**
 * @param {{ code: string, fontFamily: string, themes: Array<{ name: string, theme: string, themeVariables: Record<string, unknown> }>, svgId: string }} message
 * @returns {Promise<string>}
 */
async function render(message) {
  const instance = await getMermaid();
  const svgs = [];

  for (const theme of message.themes) {
    // worker 队列是串行的，所以每次渲染前 initialize() 是安全的。
    // 不用 `%%{init}%%` 指令，是为了让图表的 frontmatter（`---`）
    // 仍然可以出现在源码最前面。
    instance.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      logLevel: 'fatal',
      // 用户代码里的指令不能放宽安全设置。
      secure: ['securityLevel', 'suppressErrorRendering', 'startOnLoad', 'logLevel'],
      theme: theme.theme,
      themeVariables: theme.themeVariables,
      fontFamily: message.fontFamily,
      // SVG 标签比 foreignObject + HTML 更便于静态渲染。
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    });
    const id = `${message.svgId}-${slug(theme.name)}`;
    const { svg } = await instance.render(id, message.code);
    svgs.push(postprocess(svg, theme.name));
  }

  return wrap(svgs, message.themes.map((theme) => theme.name));
}

/**
 * @param {string} svg
 * @param {string} themeName
 * @returns {string}
 */
function postprocess(svg, themeName) {
  let output = svg;

  // jsdom 会把 SVG 滤镜原语序列化成小写，而浏览器（以及其他 SVG 渲染器）
  // 需要驼峰的 `feDropShadow`；不修正的话带滤镜的元素会被整个丢弃。
  output = output.replace(/<\/?fedropshadow\b/gi, (tag) =>
    tag.startsWith('</') ? '</feDropShadow>' : '<feDropShadow>',
  );

  // Mermaid 会把 Markdown 单词拆成带前导空格的 <tspan>，SVG 的空白规范化
  // 会吞掉这个空格（"+String name" 变成 "+Stringname"）。改用不换行空格，
  // 并为忽略该特性的渲染器保留 xml:space。
  output = output.replace(/(<tspan\b[^>]*>)[ \t]+(?=\S)/g, '$1&#160;');
  output = output.replace(/<text\b(?![^>]*\bxml:space=)/g, '<text xml:space="preserve"');

  // 保留 Mermaid 自带的 max-width（避免很窄的类图被拉伸到正文宽度），
  // 同时让它响应式。
  output = output.replace(/style="max-width:\s*([\d.]+px);"/g, 'style="max-width: min(100%, $1);"');

  // 标记主题，便于 CSS / 调试区分明暗两份副本。
  output = output.replace(/^<svg\b/, `<svg data-mermaid-theme="${escapeAttribute(themeName)}"`);

  return output;
}

/**
 * @param {string[]} svgs
 * @param {string[]} themeNames
 * @returns {string}
 */
function wrap(svgs, themeNames) {
  const panels = svgs
    .map(
      (svg, index) =>
        `<div class="mermaid-theme mermaid-theme-${slug(themeNames[index])}">${svg}</div>`,
    )
    .join('');
  return `<figure class="mermaid-figure" data-mermaid>${panels}</figure>`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function slug(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

if (port) {
  /** @type {Promise<void>} */
  let queue = Promise.resolve();

  port.on('message', (message) => {
    if (!message || message.type !== 'render') return;
    queue = queue.then(async () => {
      try {
        const html = await render(message);
        port.postMessage({ type: 'result', id: message.id, html });
      } catch (error) {
        port.postMessage({
          type: 'error',
          id: message.id,
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        });
      }
    });
  });
}

// 必须在导入 Mermaid 之前安装 DOM：DOMPurify 在导入时就会绑定 `window`。
const environment = createDom();
installDomGlobals(environment.window);
