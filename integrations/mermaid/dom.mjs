/**
 * A tiny DOM environment for rendering Mermaid diagrams in Node.
 *
 * Mermaid is a browser library: it creates SVG elements, measures text with
 * canvas / getBBox and reads layout via getBoundingClientRect. jsdom gives us
 * the DOM tree, but it has no layout engine. The helpers below approximate the
 * handful of layout primitives Mermaid actually calls, which is enough for
 * static diagrams (the output is a normal SVG that the browser lays out).
 *
 * This module is only loaded inside the worker thread, so the globals it
 * installs never leak into Astro / Vite.
 */

import { JSDOM } from 'jsdom';

const GLOBAL_KEYS = [
  'window',
  'self',
  'document',
  'location',
  'navigator',
  'DOMParser',
  'Element',
  'HTMLElement',
  'SVGElement',
  'Node',
  'NodeFilter',
  'HTMLCanvasElement',
  'HTMLImageElement',
  'Image',
  'DocumentFragment',
  'XMLSerializer',
  'CustomEvent',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'getComputedStyle',
  'CSSStyleSheet',
  'CSSStyleDeclaration',
  'DOMRect',
  'SVGRect',
  'MutationObserver',
  'ResizeObserver',
  'FontFace',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'matchMedia',
  'screen',
];

/** @typedef {{ window: import('jsdom').DOMWindow, dom: JSDOM }} DomEnvironment */

/** @type {DomEnvironment | undefined} */
let environment;

/**
 * Create (and memoise) the jsdom document used for every render.
 * @returns {DomEnvironment}
 */
export function createDom() {
  if (environment) return environment;

  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    pretendToBeVisual: true,
    url: 'http://localhost/',
  });
  const { window } = dom;

  // --- Canvas -------------------------------------------------------------
  // Mermaid measures labels with a 2D canvas context. jsdom has no canvas
  // implementation, so give it a width estimator. `measureText` is the only
  // method Mermaid calls.
  const measureContext = {
    font: '16px sans-serif',
    /** @param {string} text */
    measureText(text) {
      const fontSize = parseFontSize(this.font) || 16;
      return {
        width: estimateTextWidth(String(text), fontSize),
        actualBoundingBoxAscent: fontSize * 0.8,
        actualBoundingBoxDescent: fontSize * 0.2,
        fontBoundingBoxAscent: fontSize * 0.8,
        fontBoundingBoxDescent: fontSize * 0.2,
      };
    },
  };
  window.HTMLCanvasElement.prototype.getContext = function getContext() {
    return measureContext;
  };

  // --- CSSStyleSheet ------------------------------------------------------
  // Mermaid uses constructable stylesheets to assemble scoped CSS.
  class FakeCSSStyleDeclaration {
    constructor() {
      this._values = new Map();
    }
    get length() {
      return this._values.size;
    }
    setProperty(name, value) {
      this._values.set(String(name), String(value));
    }
    getPropertyValue(name) {
      return this._values.get(String(name)) ?? '';
    }
    removeProperty(name) {
      this._values.delete(String(name));
    }
    [Symbol.iterator]() {
      return [...this._values.keys()][Symbol.iterator]();
    }
  }
  class FakeCSSRule {
    constructor(cssText) {
      this.type = 1;
      this.selectorText = '';
      this.style = new FakeCSSStyleDeclaration();
      this.cssText = cssText;
    }
    get cssText() {
      const declarations = [...this.style._values]
        .map(([name, value]) => `${name}: ${value}`)
        .join('; ');
      return `${this.selectorText} { ${declarations} }`;
    }
    set cssText(value) {
      const match = /^([^{}]*)\{([^}]*)\}$/.exec(String(value).trim());
      this.selectorText = match ? match[1].trim() : '';
      this.style = new FakeCSSStyleDeclaration();
      if (match) {
        for (const declaration of match[2].split(';')) {
          const separator = declaration.indexOf(':');
          if (separator > -1) {
            this.style.setProperty(
              declaration.slice(0, separator).trim(),
              declaration.slice(separator + 1).trim()
            );
          }
        }
      }
    }
  }
  class FakeCSSStyleSheet {
    constructor() {
      this.cssRules = [];
    }
    replaceSync(css) {
      this.cssRules = String(css)
        .split('\n')
        .filter(Boolean)
        .map((rule) => new FakeCSSRule(rule));
      return this.cssRules;
    }
    insertRule(rule) {
      this.cssRules.push(new FakeCSSRule(rule));
      return this.cssRules.length - 1;
    }
    deleteRule(index) {
      this.cssRules.splice(index, 1);
    }
  }
  // @ts-expect-error -- jsdom's CSSStyleSheet is not constructable.
  window.CSSStyleSheet = FakeCSSStyleSheet;

  // --- SVG layout primitives ---------------------------------------------
  window.SVGElement.prototype.getBBox = function getBBox() {
    return svgBBox(this);
  };
  window.SVGElement.prototype.getComputedTextLength = function getComputedTextLength() {
    return estimateTextWidth(this.textContent || '', fontSizeOf(this));
  };
  window.SVGElement.prototype.getTotalLength = function getTotalLength() {
    return 100;
  };
  window.SVGElement.prototype.getPointAtLength = function getPointAtLength() {
    return { x: 0, y: 0 };
  };
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const box = svgBBox(this);
    return {
      ...box,
      top: box.y,
      left: box.x,
      right: box.x + box.width,
      bottom: box.y + box.height,
      toJSON() {
        return {};
      },
    };
  };
  window.Element.prototype.getClientRects = function getClientRects() {
    return [this.getBoundingClientRect()];
  };

  // Gantt reads the temporary container's offsetWidth to size the canvas.
  Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return 1200;
    },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return 800;
    },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 1200;
    },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 800;
    },
  });

  if (!window.matchMedia) {
    window.matchMedia = () => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    });
  }

  environment = { window, dom };
  return environment;
}

/**
 * Install the jsdom globals on the current globalThis. Call this inside the
 * worker thread before importing Mermaid (DOMPurify binds to `window` when it
 * is imported).
 *
 * @param {import('jsdom').DOMWindow} window
 * @returns {() => void} A function that restores the previous globals.
 */
export function installDomGlobals(window) {
  /** @type {Map<string, PropertyDescriptor | undefined>} */
  const previous = new Map();
  const nodeSetTimeout = globalThis.setTimeout;
  const nodeClearTimeout = globalThis.clearTimeout;

  for (const key of GLOBAL_KEYS) {
    if (key === 'window') {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: window,
        configurable: true,
        writable: true,
        enumerable: false,
      });
      continue;
    }
    if (key === 'self') {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: window,
        configurable: true,
        writable: true,
        enumerable: false,
      });
      continue;
    }
    if (key === 'getComputedStyle') {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: window.getComputedStyle.bind(window),
        configurable: true,
        writable: true,
        enumerable: true,
      });
      continue;
    }
    if (key === 'requestAnimationFrame') {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: (callback) => nodeSetTimeout(() => callback(Date.now()), 0),
        configurable: true,
        writable: true,
        enumerable: true,
      });
      continue;
    }
    if (key === 'cancelAnimationFrame') {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: (id) => nodeClearTimeout(id),
        configurable: true,
        writable: true,
        enumerable: true,
      });
      continue;
    }

    const value = window[key];
    if (value === undefined) continue;
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  }

  return function restore() {
    for (const [key, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        // @ts-expect-error -- deleting a possibly missing global
        delete globalThis[key];
      }
    }
    previous.clear();
  };
}

/* ---------------------------------------------------------------------------
 * Text measurement
 * ------------------------------------------------------------------------- */

/**
 * Estimate the rendered width of a string for a given font size. Mermaid uses
 * widths for box sizing and wrapping, so the estimate only needs to be close.
 *
 * @param {string} text
 * @param {number} fontSize
 * @returns {number}
 */
export function estimateTextWidth(text, fontSize) {
  let width = 0;
  for (const char of text) {
    if (char === '\t') {
      width += fontSize * 0.8;
    } else if (char === ' ') {
      width += fontSize * 0.28;
    } else if (isCJK(char)) {
      width += fontSize;
    } else if (/[A-Z]/.test(char)) {
      width += fontSize * 0.66;
    } else if (/[a-z]/.test(char)) {
      width += fontSize * 0.52;
    } else if (/[0-9]/.test(char)) {
      width += fontSize * 0.56;
    } else if (/[.,;:'"!|ilI]/.test(char)) {
      width += fontSize * 0.26;
    } else {
      width += fontSize * 0.58;
    }
  }
  return width;
}

/**
 * @param {string} char
 * @returns {boolean}
 */
function isCJK(char) {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x3000 && code <= 0x303f)
  );
}

/**
 * @param {string} font
 * @returns {number}
 */
function parseFontSize(font) {
  const match = /(\d+(?:\.\d+)?)px/.exec(String(font));
  return match ? Number(match[1]) : 0;
}

/* ---------------------------------------------------------------------------
 * Bounding boxes
 * ------------------------------------------------------------------------- */

/**
 * Approximate `SVGSVGElement.getBBox()` / `Element.getBoundingClientRect()`.
 * The result is in the element's local coordinate system (child transforms are
 * applied, the element's own transform is not).
 *
 * @param {Element} element
 * @returns {{ x: number, y: number, width: number, height: number, toJSON: () => Record<string, never> }}
 */
function svgBBox(element) {
  if (!element || typeof element.tagName !== 'string') {
    return { x: 0, y: 0, width: 0, height: 0, toJSON: () => ({}) };
  }

  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} width
   * @param {number} height
   */
  const union = (x, y, width, height) => {
    if (width <= 0 && height <= 0) return;
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x + width);
    box.maxY = Math.max(box.maxY, y + height);
  };

  /**
   * @param {Element} node
   * @param {number} dx
   * @param {number} dy
   */
  const walk = (node, dx, dy) => {
    const tag = node.tagName.toLowerCase();
    const fontSize = fontSizeOf(node);

    if (tag === 'text' || tag === 'tspan') {
      const text = ownText(node);
      if (text.trim()) {
        const width = estimateTextWidth(text, fontSize);
        const anchor =
          node.getAttribute('text-anchor') || inheritedStyle(node, 'text-anchor') || 'start';
        const anchorOffset =
          anchor === 'middle' ? -width / 2 : anchor === 'end' ? -width : 0;
        const baseline =
          node.getAttribute('dominant-baseline') ||
          node.getAttribute('alignment-baseline') ||
          inheritedStyle(node, 'dominant-baseline') ||
          'alphabetic';
        const ascent =
          baseline === 'central' || baseline === 'middle' ? fontSize * 0.5 : fontSize;
        const height = fontSize * 1.2;

        let baselineOffset = 0;
        const yAttribute = node.getAttribute('y');
        const dyAttribute = node.getAttribute('dy');
        if (yAttribute) baselineOffset += lengthValue(yAttribute, fontSize);
        if (dyAttribute) baselineOffset += lengthValue(dyAttribute, fontSize);
        const xAttribute = node.getAttribute('x');
        const xOffset = xAttribute ? lengthValue(xAttribute, fontSize) : 0;

        union(dx + xOffset + anchorOffset, dy + baselineOffset - ascent, width, height);
      }

      for (const child of Array.from(node.children)) {
        const translate = parseTranslate(child);
        walk(child, dx + translate.x, dy + translate.y);
      }
      return;
    }

    if (tag === 'rect') {
      union(
        dx + number(node.getAttribute('x')),
        dy + number(node.getAttribute('y')),
        number(node.getAttribute('width')),
        number(node.getAttribute('height'))
      );
      return;
    }

    if (tag === 'circle') {
      const cx = number(node.getAttribute('cx'));
      const cy = number(node.getAttribute('cy'));
      const r = number(node.getAttribute('r'));
      union(dx + cx - r, dy + cy - r, r * 2, r * 2);
      return;
    }

    if (tag === 'ellipse') {
      const cx = number(node.getAttribute('cx'));
      const cy = number(node.getAttribute('cy'));
      const rx = number(node.getAttribute('rx'));
      const ry = number(node.getAttribute('ry'));
      union(dx + cx - rx, dy + cy - ry, rx * 2, ry * 2);
      return;
    }

    if (tag === 'line') {
      const x1 = number(node.getAttribute('x1'));
      const y1 = number(node.getAttribute('y1'));
      const x2 = number(node.getAttribute('x2'));
      const y2 = number(node.getAttribute('y2'));
      union(
        dx + Math.min(x1, x2),
        dy + Math.min(y1, y2),
        Math.abs(x2 - x1),
        Math.abs(y2 - y1)
      );
      return;
    }

    if (tag === 'path') {
      const bounds = pathBounds(node.getAttribute('d') || '');
      union(dx + bounds.x, dy + bounds.y, bounds.width, bounds.height);
      return;
    }

    if (tag === 'polygon' || tag === 'polyline') {
      const bounds = pointsBounds(node.getAttribute('points') || '');
      union(dx + bounds.x, dy + bounds.y, bounds.width, bounds.height);
      return;
    }

    if (tag === 'foreignobject' || tag === 'foreignObject') {
      const text = node.textContent || '';
      union(
        dx,
        dy,
        number(node.getAttribute('width')) || estimateTextWidth(text, fontSize),
        number(node.getAttribute('height')) || fontSize * 1.5
      );
      return;
    }

    if (tag === 'image') {
      union(
        dx,
        dy,
        number(node.getAttribute('width')) || 0,
        number(node.getAttribute('height')) || 0
      );
      return;
    }

    // g / svg / div / span: union of children.
    for (const child of Array.from(node.children)) {
      const translate = parseTranslate(child);
      walk(child, dx + translate.x, dy + translate.y);
    }

    // Leaf HTML labels (used when a diagram ignores htmlLabels: false).
    if ((tag === 'div' || tag === 'span') && node.children.length === 0) {
      const text = node.textContent || '';
      if (text.trim()) {
        union(dx, dy, estimateTextWidth(text, fontSize), fontSize * 1.5);
      }
    }
  };

  walk(element, 0, 0);

  if (box.minX === Infinity) {
    return { x: 0, y: 0, width: 0, height: 0, toJSON: () => ({}) };
  }

  return {
    x: box.minX,
    y: box.minY,
    width: box.maxX - box.minX,
    height: box.maxY - box.minY,
    toJSON: () => ({}),
  };
}

/**
 * Text nodes directly attached to an element (not descendants). For a `<text>`
 * with `<tspan>` children this returns only the whitespace between tags, which
 * is exactly what we want.
 *
 * @param {Element} element
 * @returns {string}
 */
function ownText(element) {
  let text = '';
  for (const child of element.childNodes) {
    if (child.nodeType === 3) text += child.nodeValue;
  }
  return text;
}

/**
 * @param {Element} element
 * @returns {number}
 */
function fontSizeOf(element) {
  const tag = element.tagName?.toLowerCase();
  const ownAttribute = element.getAttribute?.('font-size');
  const inlineStyle = element.getAttribute?.('style') ?? '';
  const inlineMatch = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(inlineStyle);
  const explicit = ownAttribute ?? inlineMatch?.[1];

  if (explicit) {
    const parentSize = element.parentElement ? fontSizeOf(element.parentElement) : 16;
    return resolveFontSize(explicit, parentSize) || parentSize;
  }

  // CSS classes usually set font-size on the <g> wrapper, not on the <text>;
  // jsdom reports the un-resolved `0.75em` on both, so inheriting from the
  // parent avoids applying the same em factor twice.
  if (tag === 'text' || tag === 'tspan') {
    return element.parentElement ? fontSizeOf(element.parentElement) : 16;
  }

  const computed = element.ownerDocument?.defaultView?.getComputedStyle?.(element)?.fontSize;
  const parentSize = element.parentElement ? fontSizeOf(element.parentElement) : 16;
  return resolveFontSize(computed, parentSize) || parentSize;
}

/**
 * Resolve a CSS font-size value (`12px`, `0.75em`, `80%`, ...) to pixels.
 *
 * @param {unknown} value
 * @param {number} base
 * @returns {number}
 */
function resolveFontSize(value, base) {
  const text = String(value ?? '').trim();
  const match = /^(-?\d*\.?\d+)(px|em|rem|%)?$/i.exec(text);
  if (!match) return 0;
  const number = Number(match[1]);
  const unit = (match[2] ?? 'px').toLowerCase();
  if (unit === 'em') return number * base;
  if (unit === 'rem') return number * 16;
  if (unit === '%') return (number / 100) * base;
  return number;
}

/**
 * Read a style property from the element's inline style, an attribute, or an
 * ancestor (Mermaid sets `text-anchor` / `dominant-baseline` on `<text>` or
 * `<tspan>` elements).
 *
 * @param {Element} element
 * @param {string} property
 * @returns {string | undefined}
 */
function inheritedStyle(element, property) {
  let node = element;
  while (node && node.nodeType === 1) {
    const style = node.getAttribute?.('style');
    if (style) {
      const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(style);
      if (match) return match[1].trim();
    }
    const attribute = node.getAttribute?.(property);
    if (attribute) return attribute;
    node = node.parentElement;
  }
  const ownerWindow = element.ownerDocument?.defaultView;
  return ownerWindow?.getComputedStyle?.(element)?.[property];
}

/**
 * Parse the translate(...) part of a `transform` attribute. Mermaid only uses
 * translate for node groups, so this covers the layout paths we care about.
 *
 * @param {Element} element
 * @returns {{ x: number, y: number }}
 */
function parseTranslate(element) {
  const transform = element?.getAttribute?.('transform');
  if (!transform) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  const regex = /translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)/g;
  let match;
  while ((match = regex.exec(transform))) {
    x += Number(match[1]);
    y += Number(match[2] || 0);
  }
  return { x, y };
}

/**
 * @param {string} value
 * @param {number} fontSize
 * @returns {number}
 */
function lengthValue(value, fontSize) {
  const text = String(value).trim();
  if (text.endsWith('em')) return parseFloat(text) * fontSize;
  if (text.endsWith('px')) return parseFloat(text);
  return parseFloat(text) || 0;
}

/**
 * @param {string | null} value
 * @returns {number}
 */
function number(value) {
  const parsed = parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Bounding box of an SVG path `d` attribute. Control points are included
 * (they can extend past the endpoints of a curve); arc radii and flags are not.
 *
 * @param {string} d
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function pathBounds(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) || [];
  let index = 0;
  let command = '';
  let currentX = 0;
  let currentY = 0;
  let startX = 0;
  let startY = 0;
  let previousControlX = 0;
  let previousControlY = 0;
  let previousCommand = '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  /** @param {number} x @param {number} y */
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  /** @param {number} count */
  const read = (count) => {
    const values = [];
    while (values.length < count && index < tokens.length && /^[-+.\d]/.test(tokens[index])) {
      values.push(Number(tokens[index++]));
    }
    return values;
  };

  while (index < tokens.length) {
    const token = tokens[index];
    const previousIndex = index;
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      index += 1;
      if (command === 'z' || command === 'Z') {
        currentX = startX;
        currentY = startY;
        previousCommand = command;
        continue;
      }
    }

    const relative = command === command.toLowerCase();
    switch (command.toLowerCase()) {
      case 'm': {
        const values = read(2);
        if (values.length < 2) break;
        currentX = relative ? currentX + values[0] : values[0];
        currentY = relative ? currentY + values[1] : values[1];
        startX = currentX;
        startY = currentY;
        add(currentX, currentY);
        // Subsequent pairs are implicit lineto commands.
        command = relative ? 'l' : 'L';
        break;
      }
      case 'l': {
        const values = read(2);
        if (values.length < 2) break;
        currentX = relative ? currentX + values[0] : values[0];
        currentY = relative ? currentY + values[1] : values[1];
        add(currentX, currentY);
        break;
      }
      case 'h': {
        const values = read(1);
        if (values.length < 1) break;
        currentX = relative ? currentX + values[0] : values[0];
        add(currentX, currentY);
        break;
      }
      case 'v': {
        const values = read(1);
        if (values.length < 1) break;
        currentY = relative ? currentY + values[0] : values[0];
        add(currentX, currentY);
        break;
      }
      case 'c': {
        const values = read(6);
        if (values.length < 6) break;
        const points = relative
          ? [
              currentX + values[0],
              currentY + values[1],
              currentX + values[2],
              currentY + values[3],
              currentX + values[4],
              currentY + values[5],
            ]
          : values;
        add(points[0], points[1]);
        add(points[2], points[3]);
        add(points[4], points[5]);
        previousControlX = points[2];
        previousControlY = points[3];
        currentX = points[4];
        currentY = points[5];
        break;
      }
      case 's': {
        const values = read(4);
        if (values.length < 4) break;
        const points = relative
          ? [
              currentX + values[0],
              currentY + values[1],
              currentX + values[2],
              currentY + values[3],
            ]
          : values;
        const reflectedX = /[cs]/i.test(previousCommand)
          ? currentX * 2 - previousControlX
          : currentX;
        const reflectedY = /[cs]/i.test(previousCommand)
          ? currentY * 2 - previousControlY
          : currentY;
        add(reflectedX, reflectedY);
        add(points[0], points[1]);
        add(points[2], points[3]);
        previousControlX = points[0];
        previousControlY = points[1];
        currentX = points[2];
        currentY = points[3];
        break;
      }
      case 'q': {
        const values = read(4);
        if (values.length < 4) break;
        const points = relative
          ? [
              currentX + values[0],
              currentY + values[1],
              currentX + values[2],
              currentY + values[3],
            ]
          : values;
        add(points[0], points[1]);
        add(points[2], points[3]);
        previousControlX = points[0];
        previousControlY = points[1];
        currentX = points[2];
        currentY = points[3];
        break;
      }
      case 't': {
        const values = read(2);
        if (values.length < 2) break;
        const points = relative
          ? [currentX + values[0], currentY + values[1]]
          : values;
        const reflectedX = /[qt]/i.test(previousCommand)
          ? currentX * 2 - previousControlX
          : currentX;
        const reflectedY = /[qt]/i.test(previousCommand)
          ? currentY * 2 - previousControlY
          : currentY;
        add(reflectedX, reflectedY);
        add(points[0], points[1]);
        previousControlX = reflectedX;
        previousControlY = reflectedY;
        currentX = points[0];
        currentY = points[1];
        break;
      }
      case 'a': {
        const values = read(7);
        if (values.length < 7) break;
        const x = relative ? currentX + values[5] : values[5];
        const y = relative ? currentY + values[6] : values[6];
        add(currentX, currentY);
        add(x, y);
        currentX = x;
        currentY = y;
        break;
      }
      default:
        break;
    }
    previousCommand = command;
    // If the next token is a command letter, the current command ends.
    if (index < tokens.length && /^[a-zA-Z]$/.test(tokens[index])) {
      command = '';
    }
    // Defensive: a malformed path must never spin this loop forever.
    if (index === previousIndex) index += 1;
  }

  if (minX === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * @param {string} points
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function pointsBounds(points) {
  const values = (points.match(/-?\d*\.?\d+/g) || []).map(Number);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = 0; index + 1 < values.length; index += 2) {
    minX = Math.min(minX, values[index]);
    maxX = Math.max(maxX, values[index]);
    minY = Math.min(minY, values[index + 1]);
    maxY = Math.max(maxY, values[index + 1]);
  }
  if (minX === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
