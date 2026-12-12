/**
 * Sätteri MDAST 插件：把 ```tabs 代码块转换成可访问、可同步的代码标签页。
 *
 * 支持两种写法：
 *
 * 1. 嵌套代码围栏（外层围栏至少四个反引号）：
 *
 *    ````tabs
 *    ```npm
 *    npm create astro@latest
 *    ```
 *
 *    ```pnpm
 *    pnpm create astro@latest
 *    ```
 *    ````
 *
 *    内层信息串的第一项是标签名，第二项可选，是代码语言（例如 ```TypeScript ts）。
 *
 * 2. 分隔符写法（普通三个反引号即可）：
 *
 *    ```tabs
 *    --- npm ---
 *    npm create astro@latest
 *    --- pnpm | bash ---
 *    pnpm create astro@latest
 *    ```
 *
 * 外层信息串选项（两种写法通用）：
 *
 *    sync=<key>     与其他标签组 / 页面共享选中的标签
 *    sync=none      关闭自动同步（包括包管理器标签的同步）
 *    default=<tab>  初始选中的标签（默认第一个）
 *    lang=<lang>    没有指定语言的面板使用的回退语言
 *
 * 包管理器标签（npm / pnpm / yarn / bun）在没有指定语言时自动推断为 bash，
 * 并自动使用 `package-managers` 作为同步 key，除非显式关闭同步。
 *
 * 标签页里的内层代码块会保留为普通 `code` 节点，因此：
 * - 后续的 mermaid / echarts 集成可以继续处理它们；
 * - 站点现有的 Shiki 高亮会照常生效。
 */

import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ label: string, lang: string, value: string }} TabPane
 */

/**
 * @typedef {{
 *   panes: TabPane[],
 *   activeIndex: number,
 *   settings: { sync: string | null | undefined, defaultLabel: string | undefined, lang: string | undefined },
 * }} ParsedTabs
 */

/**
 * @typedef {import('satteri').MdastPluginDefinition} MdastPluginDefinition
 */

const PACKAGE_MANAGERS = new Set([
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'npm@latest',
  'yarn@berry',
]);

/**
 * @param {{ strict?: boolean }} [options]
 * @returns {MdastPluginDefinition}
 */
export function createTabsPlugin(options = {}) {
  return {
    name: 'tabs',
    code(node, ctx) {
      if (typeof node.lang !== 'string' || node.lang.toLowerCase() !== 'tabs') return;
      if (typeof node.value !== 'string') return;

      try {
        const { panes, activeIndex, settings } = parseTabs(node.value, node.meta);
        if (!panes.length) return;
        ctx.replaceNode(node, render(panes, activeIndex, settings, ctx));
      } catch (error) {
        const message = formatError(error, ctx.fileURL);
        if (options.strict === false) {
          ctx.report({ message, node, severity: 'warning' });
          return;
        }
        throw new Error(message, { cause: error });
      }
    },
  };
}

/* ------------------------------ 解析 ------------------------------- */

/**
 * @param {string} value
 * @param {unknown} meta
 * @returns {ParsedTabs}
 */
function parseTabs(value, meta) {
  const source = value.replace(/\r\n?/g, '\n');
  const settings = parseMeta(typeof meta === 'string' ? meta : '');
  const nested = /^(`{3,}|~{3,})/.test(source.trimStart());
  const panes = nested ? parseNested(source, settings.lang) : parseDelimited(source, settings.lang);

  if (!panes.length) {
    throw new Error('tabs 代码块是空的，至少需要一个标签页。');
  }

  const seen = new Set();
  for (const pane of panes) {
    if (seen.has(pane.label)) {
      throw new Error(`tabs 代码块中有重复的标签名 "${pane.label}"。`);
    }
    seen.add(pane.label);
  }

  return { panes, activeIndex: resolveActiveIndex(panes, settings), settings };
}

/**
 * @param {string} source
 * @param {string | undefined} fallbackLang
 * @returns {TabPane[]}
 */
function parseNested(source, fallbackLang) {
  /** @type {TabPane[]} */
  const panes = [];
  /** @type {{ marker: string, info: string, lines: string[] } | null} */
  let current = null;

  for (const line of source.split('\n')) {
    if (current) {
      const closeRe = fenceCloseRegex(current.marker);
      if (closeRe.test(line)) {
        panes.push(createPane(current.info, current.lines, fallbackLang));
        current = null;
        continue;
      }
      current.lines.push(line);
      continue;
    }

    const open = /^\s{0,3}(`{3,}|~{3,})\s*(.*)$/.exec(line);
    if (open) {
      current = { marker: open[1], info: open[2].trim(), lines: [] };
      continue;
    }

    if (line.trim() !== '') {
      throw new Error(
        `tabs 代码块开头出现了多余的文本 "${line.trim()}"。` +
          '嵌套写法中，标签页必须放在内层代码围栏里（外层围栏需要至少四个反引号）。',
      );
    }
  }

  if (current) {
    throw new Error('tabs 代码块中有未闭合的内层代码围栏。');
  }

  return panes;
}

/**
 * @param {string} source
 * @param {string | undefined} fallbackLang
 * @returns {TabPane[]}
 */
function parseDelimited(source, fallbackLang) {
  /** @type {TabPane[]} */
  const panes = [];
  /** @type {{ label: string, lang: string | undefined, lines: string[] } | null} */
  let current = null;
  let sawDelimiter = false;

  for (const line of source.split('\n')) {
    const delimiter = /^---\s+(.+?)\s+---\s*$/.exec(line);

    if (delimiter) {
      if (current) panes.push(createPaneFromParts(current, fallbackLang));
      const parts = delimiter[1].split('|').map((part) => part.trim());
      current = { label: unquote(parts[0]), lang: parts[1] || undefined, lines: [] };
      sawDelimiter = true;
      continue;
    }

    if (!current) {
      if (line.trim() !== '') {
        throw new Error(
          `tabs 代码块开头出现了多余的文本 "${line.trim()}"。` +
            '请使用 "--- 标签名 ---" 分隔标签页，或改用嵌套代码围栏写法。',
        );
      }
      continue;
    }

    current.lines.push(line);
  }

  if (current) panes.push(createPaneFromParts(current, fallbackLang));
  if (!sawDelimiter) {
    throw new Error(
      'tabs 代码块中没有找到 "--- 标签名 ---" 分隔符。' +
        '请为每个标签页添加分隔符，或改用嵌套代码围栏写法。',
    );
  }

  return panes;
}

/**
 * @param {string} info
 * @param {string[]} lines
 * @param {string | undefined} fallbackLang
 * @returns {TabPane}
 */
function createPane(info, lines, fallbackLang) {
  let label = '';
  let lang = '';

  const quoted = /^"([^"]+)"\s*(.*)$/.exec(info) || /^'([^']+)'\s*(.*)$/.exec(info);
  if (quoted) {
    label = quoted[1].trim();
    lang = quoted[2].trim();
  } else {
    const [first = '', second = ''] = info.split(/\s+/).filter(Boolean);
    label = first;
    lang = second;
  }

  if (!label) {
    throw new Error('tabs 代码块中有一个内层代码围栏缺少标签名。');
  }

  return {
    label,
    lang: lang || inferLanguage(label) || fallbackLang || 'plaintext',
    value: lines.join('\n').replace(/^\n+/, '').replace(/\n+$/, ''),
  };
}

/**
 * @param {{ label: string, lang: string | undefined, lines: string[] }} pane
 * @param {string | undefined} fallbackLang
 * @returns {TabPane}
 */
function createPaneFromParts(pane, fallbackLang) {
  if (!pane.label) {
    throw new Error('tabs 代码块中有一个分隔符缺少标签名。');
  }
  return {
    label: pane.label,
    lang: pane.lang || inferLanguage(pane.label) || fallbackLang || 'plaintext',
    value: pane.lines.join('\n').replace(/^\n+/, '').replace(/\n+$/, ''),
  };
}

/**
 * @param {string} value
 * @returns {string}
 */
function unquote(value) {
  const match = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value);
  return match ? match[1] : value;
}

/**
 * @param {string} label
 * @returns {string | undefined}
 */
function inferLanguage(label) {
  return PACKAGE_MANAGERS.has(label.toLowerCase()) ? 'bash' : undefined;
}

/**
 * @param {string} marker
 * @returns {RegExp}
 */
function fenceCloseRegex(marker) {
  const char = marker[0] === '`' ? '`' : '~';
  return new RegExp(`^\\s{0,3}\\${char}{${marker.length},}\\s*$`);
}

/**
 * @param {string} meta
 * @returns {{ sync: string | null | undefined, defaultLabel: string | undefined, lang: string | undefined }}
 */
function parseMeta(meta) {
  /** @type {{ sync: string | null | undefined, defaultLabel: string | undefined, lang: string | undefined }} */
  const settings = { sync: undefined, defaultLabel: undefined, lang: undefined };

  for (const token of tokenize(meta)) {
    const eq = token.indexOf('=');
    if (eq < 0) continue;

    const key = token.slice(0, eq);
    const value = token.slice(eq + 1);

    if (key === 'sync') {
      settings.sync = /^(none|off|false)$/i.test(value) ? null : value;
    } else if (key === 'default') {
      settings.defaultLabel = value;
    } else if (key === 'lang') {
      settings.lang = value;
    }
  }

  return settings;
}

/**
 * @param {string} value
 * @returns {string[]}
 */
function tokenize(value) {
  /** @type {string[]} */
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(value))) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

/**
 * @param {TabPane[]} panes
 * @param {{ sync: string | null | undefined, defaultLabel: string | undefined }} settings
 * @returns {number}
 */
function resolveActiveIndex(panes, settings) {
  if (!settings.defaultLabel) return 0;

  const index = panes.findIndex((pane) => pane.label === settings.defaultLabel);
  if (index === -1) {
    const available = panes.map((pane) => `"${pane.label}"`).join('、');
    throw new Error(
      `default=${JSON.stringify(settings.defaultLabel)} 没有匹配到任何标签页（可用：${available}）。`,
    );
  }

  return index;
}

/* ------------------------------ 渲染 ------------------------------- */

/**
 * @param {TabPane[]} panes
 * @param {number} activeIndex
 * @param {{ sync: string | null | undefined, defaultLabel: string | undefined, lang: string | undefined }} settings
 * @param {import('satteri').MdastVisitorContext} ctx
 * @returns {import('satteri').MdastContent[]}
 */
function render(panes, activeIndex, settings, ctx) {
  const autoSync = panes.every((pane) => PACKAGE_MANAGERS.has(pane.label.toLowerCase()))
    ? 'package-managers'
    : null;
  const syncKey = settings.sync === undefined ? autoSync : settings.sync;

  const docKey = hashString(ctx.fileURL?.href ?? 'fragment');
  const groupIndex = nextGroupIndex(ctx);
  const base = `tabs-${docKey}-${groupIndex}`;
  const labels = panes.map((pane) => pane.label).join('、');

  const tabButtons = panes
    .map((pane, index) => {
      const selected = index === activeIndex;
      const tabId = `${base}-tab-${index}`;
      const panelId = `${base}-panel-${index}`;
      return (
        `<button type="button" class="code-tab" role="tab" id="${tabId}"` +
        ` aria-selected="${selected}" aria-controls="${panelId}" tabindex="${selected ? 0 : -1}"` +
        ` data-tab-label="${escapeAttribute(pane.label)}">${escapeHtml(pane.label)}</button>`
      );
    })
    .join('');

  /** @type {import('satteri').MdastContent[]} */
  const content = [];
  content.push({
    type: 'html',
    value:
      `<div class="code-block code-tabs" data-tabs${syncKey ? ` data-sync-key="${escapeAttribute(syncKey)}"` : ''}>` +
      `<div class="code-tabs-bar"><div class="code-tabs-list" role="tablist" aria-label="${escapeAttribute(`代码示例：${labels}`)}">${tabButtons}</div></div>` +
      '<div class="code-tabs-panels">',
  });

  panes.forEach((pane, index) => {
    const tabId = `${base}-tab-${index}`;
    const panelId = `${base}-panel-${index}`;
    const active = index === activeIndex ? ' is-active' : '';
    content.push({
      type: 'html',
      value:
        `<div class="code-tabs-panel${active}" role="tabpanel" id="${panelId}"` +
        ` aria-labelledby="${tabId}" tabindex="0">`,
    });
    content.push({ type: 'code', lang: pane.lang, value: pane.value });
    content.push({ type: 'html', value: '</div>' });
  });

  content.push({ type: 'html', value: '</div></div>' });
  return content;
}

/**
 * 每个文档内的标签组序号，用于生成稳定的 id。
 *
 * @param {import('satteri').MdastVisitorContext} ctx
 * @returns {number}
 */
function nextGroupIndex(ctx) {
  const data = /** @type {Record<string, unknown>} */ (ctx.data);
  const current = typeof data.noteTabsIndex === 'number' ? data.noteTabsIndex : 0;
  data.noteTabsIndex = current + 1;
  return current + 1;
}

/* ------------------------------ 工具 ------------------------------- */

/**
 * @param {unknown} error
 * @param {URL | undefined} fileURL
 * @returns {string}
 */
function formatError(error, fileURL) {
  const detail = error instanceof Error ? error.message : String(error);

  let location = '';
  if (fileURL) {
    try {
      location = fileURLToPath(fileURL);
    } catch {
      location = fileURL.pathname;
    }
  }

  return `[tabs] ${location ? `${location}: ` : ''}${detail}`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeAttribute(value) {
  return escapeHtml(value);
}

/**
 * 稳定的短哈希（djb2），用作文档级 id 前缀。
 *
 * @param {string} value
 * @returns {string}
 */
function hashString(value) {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}
