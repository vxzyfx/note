/**
 * ECharts 渲染器（主线程侧）。
 *
 * 职责：
 * - 解析明 / 暗主题；
 * - 按「代码 + 主题 + 字体 + 尺寸 + ECharts 版本」哈希，缓存渲染结果
 *   （内存 + node_modules/.cache）；
 * - 把渲染请求发给 worker，并附上文件上下文转发错误。
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

/** 渲染结果发生变化、需要让缓存失效时递增。 */
const RENDERER_VERSION = 1;

/** @type {string | undefined} */
let cachedEChartsVersion;

/**
 * @typedef {{ name: string, theme: Record<string, unknown> }} ThemeConfig
 */

/**
 * @typedef {Object} EChartsIntegrationOptions
 * @property {number} [width] 画布宽度（px），默认 `800`。
 * @property {number} [height] 画布高度（px），默认 `500`。
 * @property {string} [fontFamily] SVG 内使用的字体栈。
 * @property {('light' | 'dark')[]} [themes] 需要渲染的主题，默认两个都渲染。
 * @property {Record<string, unknown>} [theme] 合并进明色主题的额外配置。
 * @property {Record<string, unknown>} [darkTheme] 合并进暗色主题的额外配置。
 * @property {boolean} [allowJs] JSON5 解析失败时是否允许求值 JS 对象字面量。
 *   仅对可信内容开启。
 * @property {boolean} [cache] 是否启用磁盘缓存，默认 `true`。
 * @property {string} [cacheDir] 缓存目录，默认 `node_modules/.cache/astro-echarts`。
 * @property {boolean} [strict] 图表错误时是否中断构建，默认 `true`。
 */

/**
 * @typedef {Object} EChartsRenderer
 * @property {(code: string, overrides?: { width?: number, height?: number }) => Promise<string>} render
 * @property {() => void} dispose
 * @property {ThemeConfig[]} themes
 * @property {string} fontFamily
 * @property {number} width
 * @property {number} height
 */

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 500;
const DEFAULT_CACHE_DIR = path.join('node_modules', '.cache', 'astro-echarts');

// ECharts 会把 fontFamily 原样写进双引号的 style 属性且不转义，
// 因此字体栈里只能使用单引号。
const DEFAULT_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', sans-serif";

/** 跟随站点浅色令牌（teal 强调色 + GitHub 风格中性色）的图表主题。 */
const LIGHT_THEME = {
  color: ['#0f766e', '#f59e0b', '#3b82f6', '#14b8a6', '#8b5cf6', '#ef4444', '#64748b', '#ec4899'],
  backgroundColor: 'transparent',
  textStyle: { color: '#1f2328' },
  title: { textStyle: { color: '#1f2328' }, subtextStyle: { color: '#59636e' } },
  legend: { textStyle: { color: '#59636e' } },
  tooltip: {
    backgroundColor: '#ffffff',
    borderColor: '#d0d0cc',
    textStyle: { color: '#1f2328' },
  },
  categoryAxis: {
    axisLine: { lineStyle: { color: '#d0d0cc' } },
    axisTick: { lineStyle: { color: '#d0d0cc' } },
    axisLabel: { color: '#59636e' },
    splitLine: { lineStyle: { color: '#e6e6e3' } },
  },
  valueAxis: {
    axisLine: { lineStyle: { color: '#d0d0cc' } },
    axisTick: { lineStyle: { color: '#d0d0cc' } },
    axisLabel: { color: '#59636e' },
    splitLine: { lineStyle: { color: '#e6e6e3' } },
  },
  line: { symbolSize: 6, lineStyle: { width: 2 } },
  bar: { itemStyle: { borderRadius: [4, 4, 0, 0] } },
  pie: { itemStyle: { borderColor: '#ffffff', borderWidth: 2 }, label: { color: '#1f2328' } },
  radar: {
    axisName: { color: '#59636e' },
    splitLine: { lineStyle: { color: '#e6e6e3' } },
    splitArea: { areaStyle: { color: ['#ffffff', '#f7f7f5'] } },
    axisLine: { lineStyle: { color: '#d0d0cc' } },
  },
  graph: { label: { color: '#1f2328' }, lineStyle: { color: '#8b949e' } },
  candlestick: {
    itemStyle: {
      color: '#0f766e',
      color0: '#ef4444',
      borderColor: '#0f766e',
      borderColor0: '#ef4444',
    },
  },
};

/** 跟随站点 `[data-theme='dark']` 令牌的图表主题。 */
const DARK_THEME = {
  color: ['#2dd4bf', '#fbbf24', '#60a5fa', '#5eead4', '#a78bfa', '#f87171', '#94a3b8', '#f472b6'],
  backgroundColor: 'transparent',
  textStyle: { color: '#e6edf3' },
  title: { textStyle: { color: '#e6edf3' }, subtextStyle: { color: '#9ea7b3' } },
  legend: { textStyle: { color: '#9ea7b3' } },
  tooltip: {
    backgroundColor: '#161b22',
    borderColor: '#444c56',
    textStyle: { color: '#e6edf3' },
  },
  categoryAxis: {
    axisLine: { lineStyle: { color: '#2d333b' } },
    axisTick: { lineStyle: { color: '#2d333b' } },
    axisLabel: { color: '#9ea7b3' },
    splitLine: { lineStyle: { color: '#21262d' } },
  },
  valueAxis: {
    axisLine: { lineStyle: { color: '#2d333b' } },
    axisTick: { lineStyle: { color: '#2d333b' } },
    axisLabel: { color: '#9ea7b3' },
    splitLine: { lineStyle: { color: '#21262d' } },
  },
  line: { symbolSize: 6, lineStyle: { width: 2 } },
  bar: { itemStyle: { borderRadius: [4, 4, 0, 0] } },
  pie: { itemStyle: { borderColor: '#0d1117', borderWidth: 2 }, label: { color: '#e6edf3' } },
  radar: {
    axisName: { color: '#9ea7b3' },
    splitLine: { lineStyle: { color: '#21262d' } },
    splitArea: { areaStyle: { color: ['#0d1117', '#151b23'] } },
    axisLine: { lineStyle: { color: '#2d333b' } },
  },
  graph: { label: { color: '#e6edf3' }, lineStyle: { color: '#6e7681' } },
  candlestick: {
    itemStyle: {
      color: '#2dd4bf',
      color0: '#f87171',
      borderColor: '#2dd4bf',
      borderColor0: '#f87171',
    },
  },
};

/**
 * @param {EChartsIntegrationOptions} [options]
 * @returns {EChartsRenderer}
 */
export function createRenderer(options = {}) {
  const themes = resolveThemes(options);
  const fontFamily = sanitizeFontFamily(options.fontFamily ?? DEFAULT_FONT_FAMILY);
  const width = positiveInteger(options.width, DEFAULT_WIDTH);
  const height = positiveInteger(options.height, DEFAULT_HEIGHT);
  const allowJs = options.allowJs === true;
  const cacheEnabled = options.cache !== false;
  const cacheDir = options.cacheDir
    ? path.resolve(options.cacheDir)
    : path.resolve(process.cwd(), DEFAULT_CACHE_DIR);

  /** @type {Map<string, string>} */
  const memoryCache = new Map();
  /** @type {Worker | undefined} */
  let worker;
  /** @type {Map<number, { resolve: (html: string) => void, reject: (error: Error) => void }>} */
  const pending = new Map();
  let nextId = 0;
  /** @type {Promise<void> | undefined} */
  let cacheDirReady;

  /**
   * @param {string} code
   * @param {{ width?: number, height?: number }} [overrides]
   * @returns {Promise<string>}
   */
  async function render(code, overrides = {}) {
    const renderWidth = positiveInteger(overrides.width, width);
    const renderHeight = positiveInteger(overrides.height, height);
    const key = cacheKey(code, themes, fontFamily, renderWidth, renderHeight, allowJs);

    const cached = memoryCache.get(key);
    if (cached) return cached;

    const file = cacheEnabled ? path.join(cacheDir, `${key}.html`) : undefined;
    if (file) {
      const fromDisk = await readCache(file);
      if (fromDisk) {
        memoryCache.set(key, fromDisk);
        return fromDisk;
      }
    }

    const html = await renderInWorker({
      code,
      themes,
      fontFamily,
      width: renderWidth,
      height: renderHeight,
      allowJs,
    });
    memoryCache.set(key, html);

    if (file) {
      await writeCache(file, html);
    }

    return html;
  }

  /**
   * @param {{ code: string, themes: ThemeConfig[], fontFamily: string, width: number, height: number, allowJs: boolean }} payload
   * @returns {Promise<string>}
   */
  function renderInWorker(payload) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });

      const instance = getWorker();
      instance.postMessage({ type: 'render', id, ...payload });
      instance.ref();
    });
  }

  /**
   * @returns {Worker}
   */
  function getWorker() {
    if (worker) return worker;

    worker = new Worker(new URL('./worker.mjs', import.meta.url), {
      env: process.env,
    });
    // 空闲的 worker 不能阻止进程退出。每次渲染前会 ref()，渲染结果回来后
    // 队列清空时再恢复 unref()。
    worker.unref();

    worker.on('message', (message) => {
      if (!message || typeof message !== 'object') return;
      const job = pending.get(message.id);
      if (!job) return;
      pending.delete(message.id);
      if (message.type === 'result') {
        job.resolve(String(message.html));
      } else {
        const error = new Error(String(message.message || 'ECharts render failed'));
        if (typeof message.stack === 'string') error.stack = message.stack;
        job.reject(error);
      }
      if (pending.size === 0) worker?.unref();
    });

    worker.on('error', (error) => {
      rejectAll(error instanceof Error ? error : new Error(String(error)));
      worker = undefined;
    });

    worker.on('exit', (code) => {
      if (code !== 0) {
        rejectAll(new Error(`ECharts worker exited with code ${code}`));
      }
      worker = undefined;
    });

    return worker;
  }

  /**
   * @param {Error} error
   */
  function rejectAll(error) {
    for (const job of pending.values()) job.reject(error);
    pending.clear();
  }

  /**
   * @param {string} file
   * @returns {Promise<string | undefined>}
   */
  async function readCache(file) {
    try {
      const html = await readFile(file, 'utf8');
      return html.trim() ? html : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * @param {string} file
   * @param {string} html
   * @returns {Promise<void>}
   */
  async function writeCache(file, html) {
    cacheDirReady ??= mkdir(path.dirname(file), { recursive: true }).then(() => {});
    try {
      await cacheDirReady;
      await writeFile(file, html, 'utf8');
    } catch {
      // 缓存目录只读或不存在不应导致构建失败。
    }
  }

  function dispose() {
    worker?.terminate();
    worker = undefined;
    rejectAll(new Error('ECharts renderer disposed'));
  }

  return { render, dispose, themes, fontFamily, width, height };
}

/**
 * @param {EChartsIntegrationOptions} options
 * @returns {ThemeConfig[]}
 */
function resolveThemes(options) {
  const names = options.themes ?? ['light', 'dark'];
  if (names.length === 0) {
    throw new Error('[echarts] `themes` 至少要包含一个主题。');
  }

  const configs = {
    light: { name: 'light', theme: deepMerge(LIGHT_THEME, options.theme) },
    dark: { name: 'dark', theme: deepMerge(DARK_THEME, options.darkTheme) },
  };

  return names.map((name) => {
    const config = configs[name];
    if (!config) {
      throw new Error(`[echarts] 未知主题 "${name}"，只支持 "light" 或 "dark"。`);
    }
    return config;
  });
}

/**
 * @param {Record<string, unknown>} base
 * @param {Record<string, unknown> | undefined} extra
 * @returns {Record<string, unknown>}
 */
function deepMerge(base, extra) {
  /** @type {Record<string, unknown>} */
  const output = { ...base };
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (isPlainObject(value) && isPlainObject(output[key])) {
      output[key] = deepMerge(
        /** @type {Record<string, unknown>} */ (output[key]),
        /** @type {Record<string, unknown>} */ (value),
      );
    } else {
      output[key] = value;
    }
  }
  return output;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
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
 * @param {string} code
 * @param {ThemeConfig[]} themes
 * @param {string} fontFamily
 * @param {number} width
 * @param {number} height
 * @param {boolean} allowJs
 * @returns {string}
 */
function cacheKey(code, themes, fontFamily, width, height, allowJs) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        renderer: RENDERER_VERSION,
        echarts: getEChartsVersion(),
        code,
        themes,
        fontFamily,
        width,
        height,
        allowJs,
      }),
    )
    .digest('hex');
}

/**
 * @returns {string}
 */
function getEChartsVersion() {
  if (cachedEChartsVersion !== undefined) return cachedEChartsVersion;
  try {
    const require = createRequire(import.meta.url);
    const packageJsonPath = require.resolve('echarts/package.json');
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    cachedEChartsVersion = String(packageJson.version ?? 'unknown');
  } catch {
    cachedEChartsVersion = 'unknown';
  }
  return cachedEChartsVersion;
}
