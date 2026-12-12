/**
 * Mermaid 渲染器（主线程侧）。
 *
 * 职责：
 * - 解析明 / 暗主题与稳定的 SVG id；
 * - 按「代码 + 主题 + 字体 + Mermaid 版本」哈希，缓存渲染结果（内存 + node_modules/.cache）；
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
let cachedMermaidVersion;

/**
 * @typedef {{ name: string, theme: string, themeVariables: Record<string, unknown> }} ThemeConfig
 */

/**
 * @typedef {Object} MermaidRenderer
 * @property {(code: string) => Promise<string>} render
 * @property {() => void} dispose
 * @property {ThemeConfig[]} themes
 * @property {string} fontFamily
 */

/**
 * @typedef {Object} MermaidIntegrationOptions
 * @property {('light' | 'dark')[]} [themes] 需要渲染的主题，默认两个都渲染。
 * @property {string} [theme] 明色副本使用的 Mermaid 主题名。
 * @property {Record<string, unknown>} [themeVariables] 明色主题变量。
 * @property {string} [darkTheme] 暗色副本使用的 Mermaid 主题名。
 * @property {Record<string, unknown>} [darkThemeVariables] 暗色主题变量。
 * @property {string} [fontFamily] SVG 内使用的字体栈。
 * @property {boolean} [cache] 是否启用磁盘缓存，默认 `true`。
 * @property {string} [cacheDir] 缓存目录，默认 `node_modules/.cache/astro-mermaid`。
 * @property {boolean} [strict] 图表语法错误时是否中断构建，默认 `true`。
 */

/** 跟随站点浅色令牌（teal 强调色 + GitHub 风格中性色）的主题变量。 */
const LIGHT_THEME_VARIABLES = {
  background: '#ffffff',
  primaryColor: '#f0fdfa',
  primaryTextColor: '#1f2328',
  primaryBorderColor: '#99f6e4',
  lineColor: '#59636e',
  secondaryColor: '#ccfbf1',
  tertiaryColor: '#f7f7f5',
  textColor: '#1f2328',
  clusterBkg: '#f7f7f5',
  clusterBorder: '#d0d0cc',
  edgeLabelBackground: '#f7f7f5',
  actorBkg: '#f7f7f5',
  actorBorder: '#d0d0cc',
  actorTextColor: '#1f2328',
  actorLineColor: '#8b949e',
  signalColor: '#1f2328',
  signalTextColor: '#1f2328',
  labelBoxBkgColor: '#f7f7f5',
  labelBoxBorderColor: '#d0d0cc',
  labelTextColor: '#1f2328',
  loopTextColor: '#1f2328',
  noteBkgColor: '#f0fdfa',
  noteBorderColor: '#99f6e4',
  noteTextColor: '#1f2328',
  activationBkgColor: '#f7f7f5',
  activationBorderColor: '#d0d0cc',
  sequenceNumberColor: '#1f2328',
  taskBkgColor: '#f0fdfa',
  taskBorderColor: '#5eead4',
  taskTextColor: '#1f2328',
  taskTextOutsideColor: '#59636e',
  activeTaskBkgColor: '#2dd4bf',
  activeTaskBorderColor: '#0f766e',
  gridColor: '#e6e6e3',
  todayLineColor: '#0f766e',
  sectionBkgColor: '#f7f7f5',
  altSectionBkgColor: '#ffffff',
  classText: '#1f2328',
  stateBkg: '#f7f7f5',
  stateBorder: '#d0d0cc',
  labelBackgroundColor: '#f7f7f5',
  pie1: '#0f766e',
  pie2: '#14b8a6',
  pie3: '#2dd4bf',
  pie4: '#5eead4',
  pie5: '#99f6e4',
  pie6: '#f59e0b',
  pie7: '#3b82f6',
  pie8: '#8b5cf6',
  pie9: '#ef4444',
  pie10: '#64748b',
  pie11: '#ec4899',
  pie12: '#8b949e',
};

/** 跟随站点 `[data-theme='dark']` 令牌的主题变量。 */
const DARK_THEME_VARIABLES = {
  background: '#0d1117',
  primaryColor: '#161b22',
  primaryTextColor: '#e6edf3',
  primaryBorderColor: '#2dd4bf',
  lineColor: '#9ea7b3',
  secondaryColor: '#134e4a',
  tertiaryColor: '#151b23',
  textColor: '#e6edf3',
  clusterBkg: '#151b23',
  clusterBorder: '#2d333b',
  edgeLabelBackground: '#161b22',
  actorBkg: '#161b22',
  actorBorder: '#2d333b',
  actorTextColor: '#e6edf3',
  actorLineColor: '#6e7681',
  signalColor: '#e6edf3',
  signalTextColor: '#e6edf3',
  labelBoxBkgColor: '#161b22',
  labelBoxBorderColor: '#2d333b',
  labelTextColor: '#e6edf3',
  loopTextColor: '#e6edf3',
  noteBkgColor: '#134e4a',
  noteBorderColor: '#2dd4bf',
  noteTextColor: '#e6edf3',
  activationBkgColor: '#161b22',
  activationBorderColor: '#2d333b',
  sequenceNumberColor: '#e6edf3',
  taskBkgColor: '#134e4a',
  taskBorderColor: '#2dd4bf',
  taskTextColor: '#e6edf3',
  taskTextOutsideColor: '#9ea7b3',
  activeTaskBkgColor: '#2dd4bf',
  activeTaskBorderColor: '#0d9488',
  gridColor: '#21262d',
  todayLineColor: '#2dd4bf',
  sectionBkgColor: '#151b23',
  altSectionBkgColor: '#161b22',
  classText: '#e6edf3',
  stateBkg: '#161b22',
  stateBorder: '#2d333b',
  labelBackgroundColor: '#161b22',
  pie1: '#2dd4bf',
  pie2: '#5eead4',
  pie3: '#14b8a6',
  pie4: '#0d9488',
  pie5: '#fbbf24',
  pie6: '#60a5fa',
  pie7: '#a78bfa',
  pie8: '#f87171',
  pie9: '#94a3b8',
  pie10: '#f472b6',
  pie11: '#4b5563',
  pie12: '#6e7681',
};

const DEFAULT_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', sans-serif";

const DEFAULT_CACHE_DIR = path.join('node_modules', '.cache', 'astro-mermaid');

/**
 * @param {MermaidIntegrationOptions} [options]
 * @returns {MermaidRenderer}
 */
export function createRenderer(options = {}) {
  const themes = resolveThemes(options);
  const fontFamily = options.fontFamily ?? DEFAULT_FONT_FAMILY;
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
   * @returns {Promise<string>}
   */
  async function render(code) {
    const key = cacheKey(code, themes, fontFamily);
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

    const svgId = `mermaid-${key.slice(0, 12)}`;
    const html = await renderInWorker({ code, fontFamily, themes, svgId });
    memoryCache.set(key, html);

    if (file) {
      await writeCache(file, html);
    }

    return html;
  }

  /**
   * @param {{ code: string, fontFamily: string, themes: ThemeConfig[], svgId: string }} payload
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
        const error = new Error(String(message.message || 'Mermaid render failed'));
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
        rejectAll(new Error(`Mermaid worker exited with code ${code}`));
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
    rejectAll(new Error('Mermaid renderer disposed'));
  }

  return { render, dispose, themes, fontFamily };
}

/**
 * @param {MermaidIntegrationOptions} options
 * @returns {ThemeConfig[]}
 */
function resolveThemes(options) {
  const names = options.themes ?? ['light', 'dark'];
  if (names.length === 0) {
    throw new Error('[mermaid] `themes` 至少要包含一个主题。');
  }
  const configs = {
    light: {
      name: 'light',
      theme: options.theme ?? 'base',
      themeVariables: { ...LIGHT_THEME_VARIABLES, ...options.themeVariables },
    },
    dark: {
      name: 'dark',
      theme: options.darkTheme ?? 'base',
      themeVariables: { ...DARK_THEME_VARIABLES, ...options.darkThemeVariables },
    },
  };

  return names.map((name) => {
    const config = configs[name];
    if (!config) {
      throw new Error(`[mermaid] 未知主题 "${name}"，只支持 "light" 或 "dark"。`);
    }
    return config;
  });
}

/**
 * @param {string} code
 * @param {ThemeConfig[]} themes
 * @param {string} fontFamily
 * @returns {string}
 */
function cacheKey(code, themes, fontFamily) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        renderer: RENDERER_VERSION,
        mermaid: getMermaidVersion(),
        code,
        fontFamily,
        themes,
      }),
    )
    .digest('hex');
}

/**
 * @returns {string}
 */
function getMermaidVersion() {
  if (cachedMermaidVersion !== undefined) return cachedMermaidVersion;
  try {
    const require = createRequire(import.meta.url);
    const packageJsonPath = require.resolve('mermaid/package.json');
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    cachedMermaidVersion = String(packageJson.version ?? 'unknown');
  } catch {
    cachedMermaidVersion = 'unknown';
  }
  return cachedMermaidVersion;
}
