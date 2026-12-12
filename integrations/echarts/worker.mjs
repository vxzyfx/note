/**
 * ECharts 渲染 worker。
 *
 * ECharts 自带服务端渲染模式（`ssr: true` + `renderer: 'svg'`），不需要 DOM。
 * worker 把同步渲染移出构建主线程，并隔离 ECharts 可能触碰的全局状态。
 */

import { parentPort } from 'node:worker_threads';

import * as echarts from 'echarts';
import json5 from 'json5';

const port = parentPort;

/**
 * @param {{ code: string, themes: Array<{ name: string, theme: Record<string, unknown> }>, fontFamily: string, width: number, height: number, allowJs: boolean }} message
 * @returns {string}
 */
function render(message) {
  const option = parseOption(message.code, message.allowJs);
  const svgs = [];

  for (const theme of message.themes) {
    const themeConfig = withFontFamily(theme.theme, message.fontFamily);
    const themeName = `note-echarts-${slug(theme.name)}`;
    echarts.registerTheme(themeName, themeConfig);

    let chart;
    try {
      chart = echarts.init(null, themeName, {
        renderer: 'svg',
        ssr: true,
        width: message.width,
        height: message.height,
      });
      chart.setOption({ ...option, animation: false });
      const svg = chart.renderToSVGString();
      svgs.push(postprocess(svg, theme.name));
    } finally {
      chart?.dispose();
    }
  }

  return wrap(svgs, message.themes.map((theme) => theme.name));
}

/**
 * @param {string} code
 * @param {boolean} allowJs
 * @returns {Record<string, unknown>}
 */
function parseOption(code, allowJs) {
  try {
    return assertOption(json5.parse(code));
  } catch (json5Error) {
    if (!allowJs) {
      throw new Error(
        `Invalid ECharts option: ${json5Error instanceof Error ? json5Error.message : json5Error}`,
      );
    }

    // 可信内容的逃生口：有些 option 需要 JS 函数（tooltip / axis formatter），
    // 或者（本项目现有笔记里）用 IIFE 生成数据。静态 SVG 用不到大部分函数，
    // 但这样可以让直接粘贴的示例继续工作。
    try {
      // 不使用严格模式，兼容现有笔记里 `data = []` 这种未声明就赋值的写法。
      // eslint-disable-next-line no-new-func -- 显式开启，且文档中标注为仅限可信内容。
      const value = new Function(`return (\n${code}\n);`)();
      return assertOption(value);
    } catch (jsError) {
      const json5Message = json5Error instanceof Error ? json5Error.message : String(json5Error);
      const jsMessage = jsError instanceof Error ? jsError.message : String(jsError);
      throw new Error(`Invalid ECharts option: ${json5Message}\nJS fallback failed: ${jsMessage}`);
    }
  }
}

/**
 * @param {unknown} option
 * @returns {Record<string, unknown>}
 */
function assertOption(option) {
  if (!option || typeof option !== 'object' || Array.isArray(option)) {
    throw new Error('Invalid ECharts option: expected a JSON/JSON5 object.');
  }
  return /** @type {Record<string, unknown>} */ (option);
}

/**
 * @param {Record<string, unknown>} theme
 * @param {string} fontFamily
 * @returns {Record<string, unknown>}
 */
function withFontFamily(theme, fontFamily) {
  const textStyle = isObject(theme.textStyle) ? { ...theme.textStyle } : {};
  textStyle.fontFamily = sanitizeFontFamily(
    typeof textStyle.fontFamily === 'string' ? textStyle.fontFamily : fontFamily,
  );
  return { ...theme, textStyle };
}

/**
 * ECharts 会把 fontFamily 原样写进双引号的 style 属性且不转义，
 * 因此 SVG 输出里只能安全地使用单引号。
 *
 * @param {string} fontFamily
 * @returns {string}
 */
function sanitizeFontFamily(fontFamily) {
  return String(fontFamily).replace(/"/g, "'");
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * @param {string} svg
 * @param {string} themeName
 * @returns {string}
 */
function postprocess(svg, themeName) {
  let output = svg;

  // ECharts 会输出一段只包含 :hover 规则的 <style>。静态 SVG 用不到它，
  // 而且其中的 CDATA 在作为 Markdown HTML 插入时会被破坏，因此整块移除。
  output = output.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  // 标记主题，便于 CSS / 调试区分明暗两份副本。
  return output.replace(/^<svg\b/, `<svg data-echarts-theme="${escapeAttribute(themeName)}"`);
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
        `<div class="echarts-theme echarts-theme-${slug(themeNames[index])}">${svg}</div>`,
    )
    .join('');
  return `<figure class="echarts-figure" data-echarts>${panels}</figure>`;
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
    queue = queue.then(() => {
      try {
        const html = render(message);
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
