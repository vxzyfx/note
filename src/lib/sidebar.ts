import { compareDocs, compareOrder, docHref, isDocSetIndex, type DocEntry } from './docs';

export interface SidebarLink {
  kind: 'link';
  id: string;
  href: string;
  label: string;
}

export interface SidebarGroup {
  kind: 'group';
  /** 显示名称：子目录 index.md 的 label，没有则用 title */
  label: string;
  /** 稳定标识（目录路径），用于记住展开状态 */
  key: string;
  /** 对应子目录 index 页面的 id；没有 index 时不可点击 */
  id?: string;
  href?: string;
  items: SidebarNode[];
}

export type SidebarNode = SidebarLink | SidebarGroup;

/** 一个文档集（一级目录）及其导航树 */
export interface DocSet {
  /** 目录名，例如 encryption */
  key: string;
  /** 来自 index.md frontmatter 的 label */
  label: string;
  /** 目录的 index 页面 */
  index: DocEntry;
  /** index 页面路由 */
  href: string;
  /** 目录下的页面和子目录 */
  items: SidebarNode[];
}

const collator = new Intl.Collator('en', { numeric: true });

/**
 * 递归生成 dir 下的直接子节点：页面作为链接，含子目录的作为可展开分组。
 * 排序依据是 frontmatter 的 order（子目录取它 index.md 的 order），而不是文件名；
 * order 相同时按名称做数值感知比较，保证顺序稳定。
 * 分组和目录页的显示名称取 `label`，没有则用 `title`。
 */
function buildChildren(docs: DocEntry[], dir: string): SidebarNode[] {
  const prefix = `${dir}/`;
  const slots = new Map<string, { page?: DocEntry; hasChildren: boolean }>();

  for (const entry of docs) {
    if (!entry.id.startsWith(prefix)) continue;
    const rest = entry.id.slice(prefix.length);
    const [name, ...deeper] = rest.split('/');
    const slot = slots.get(name) ?? { hasChildren: false };
    if (deeper.length === 0) slot.page = entry;
    else slot.hasChildren = true;
    slots.set(name, slot);
  }

  return [...slots.entries()]
    .sort(([a, sa], [b, sb]) => compareOrder(sa.page?.data.order, sb.page?.data.order) || collator.compare(a, b))
    .map(([name, slot]): SidebarNode => {
      const id = `${dir}/${name}`;
      if (!slot.hasChildren) {
        return {
          kind: 'link',
          id,
          href: docHref(id),
          label: slot.page!.data.label ?? slot.page!.data.title,
        };
      }
      return {
        kind: 'group',
        label: slot.page?.data.label ?? slot.page?.data.title ?? name,
        key: id,
        id: slot.page ? id : undefined,
        href: slot.page ? docHref(id) : undefined,
        items: buildChildren(docs, id),
      };
    });
}

/**
 * 文档集：src/content/docs 下的每个一级目录就是一个文档集，
 * 顺序来自其 index.md 的 order，显示名称来自 label，页面列表从内容目录自动生成。
 */
export function buildDocSets(docs: DocEntry[]): DocSet[] {
  return docs
    .filter(isDocSetIndex)
    .sort(compareDocs)
    .map(
      (index): DocSet => ({
        key: index.id,
        label: index.data.label ?? index.data.title,
        index,
        href: docHref(index.id),
        items: buildChildren(docs, index.id),
      }),
    );
}

/** 找到某个页面所属的文档集（页面 id 形如 programming、programming/rust、programming/cpp/tools/gcc） */
export function findDocSet(sets: DocSet[], pageId: string): DocSet | undefined {
  return sets.find((set) => pageId === set.key || pageId.startsWith(`${set.key}/`));
}

/**
 * 按阅读顺序把文档集摊平成链接列表（index 页在最前），
 * 用于生成文档集内的上一页 / 下一页。
 */
export function flattenDocSet(set: DocSet): SidebarLink[] {
  const links: SidebarLink[] = [];
  const walk = (nodes: SidebarNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'link') {
        links.push(node);
      } else {
        if (node.id && node.href) links.push({ kind: 'link', id: node.id, href: node.href, label: node.label });
        walk(node.items);
      }
    }
  };
  links.push({ kind: 'link', id: set.key, href: set.href, label: set.index.data.title });
  walk(set.items);
  return links;
}

/** 文档集内的页面数量（不含 index 页） */
export function countPages(set: DocSet): number {
  return flattenDocSet(set).filter((link) => link.id !== set.key).length;
}

export function getPagination(links: SidebarLink[], currentId: string) {
  const index = links.findIndex((link) => link.id === currentId);
  return {
    prev: index > 0 ? links[index - 1] : undefined,
    next: index >= 0 && index < links.length - 1 ? links[index + 1] : undefined,
  };
}

/** 判断节点（递归）是否包含当前页面，用于默认展开当前所在的子目录 */
export function containsPage(node: SidebarNode, currentId: string): boolean {
  if (node.kind === 'link') return node.id === currentId;
  return node.id === currentId || node.items.some((child) => containsPage(child, currentId));
}
