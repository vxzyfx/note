/**
 * Temml 渲染器：把 TeX 字符串渲染成 MathML（`<math>` 元素）。
 *
 * Sätteri 只负责把 `$...$` / `$$...$$` 解析成 mdast 节点，渲染由本模块
 * 在构建时完成。Temml 输出 MathML Core，现代浏览器原生支持，页面运行时
 * 不需要加载 MathJax / KaTeX，也不需要 JavaScript。
 *
 * 相比 MathJax SVG：
 * - 输出是语义化的 MathML，体积小得多（不包含每个公式独立的字体路径）；
 * - 只需要一份很小的 CSS 和 10KB 的 Temml.woff2；
 * - Temml 由 MathJax 贡献者维护，仍在活跃更新。
 */

import temml from 'temml';

/**
 * @typedef {Object} MathRenderer
 * @property {(tex: string, display?: boolean) => string} render
 * @property {() => void} dispose
 */

/**
 * @typedef {Object} MathIntegrationOptions
 * @property {boolean} [strict=true] 公式解析失败时是否中断构建，默认 `true`。
 * @property {Record<string, unknown>} [macros] 自定义宏。
 * @property {boolean} [annotate] 是否在输出中保留 TeX 源码的 annotation。
 * @property {'none' | 'tex' | '='} [wrap] 行内公式的软换行模式。
 * @property {boolean} [leqno] 块级公式的编号是否放在左侧。
 * @property {boolean} [colorIsTextColor] `\color` 是否按 MathJax 早期语义工作。
 * @property {[number, number]} [maxSize] 用户指定尺寸的上限。
 * @property {number} [maxExpand] 宏展开次数上限。
 * @property {boolean | ((context: Record<string, unknown>) => boolean)} [trust] 是否信任输入。
 * @property {boolean} [xml] 是否在 `<math>` 上写入 MathML 命名空间。
 */

/**
 * @param {MathIntegrationOptions} [options]
 * @returns {MathRenderer}
 */
export function createMathRenderer(options = {}) {
  const { strict = true, ...temmlOptions } = options;

  return {
    /**
     * @param {string} tex
     * @param {boolean} [display]
     * @returns {string}
     */
    render(tex, display = false) {
      return temml.renderToString(tex, {
        displayMode: display,
        // 总是抛出解析错误，由插件根据 strict 决定是中断构建还是回退为原始文本。
        throwOnError: true,
        ...temmlOptions,
      });
    },

    dispose() {
      // Temml 没有全局状态，不需要清理。
    },
  };
}
