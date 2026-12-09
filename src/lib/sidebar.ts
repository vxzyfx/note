import { docHref, type DocEntry } from './docs';

export interface DocSetConfig {
  /** 侧栏和切换器中显示的名称 */
  label: string;
  /** src/content/docs 下的一级目录名 */
  dir: string;
}

/**
 * 文档集：src/content/docs 下的每个一级目录就是一个文档集，
 * 这里定义它们的顺序和显示名称。文档集内的页面列表从内容目录自动生成。
 */
export const DOC_SETS: DocSetConfig[] = [
  { label: '前端', dir: '1-frontend' },
  { label: '数据库', dir: '2-database' },
  { label: 'C/CPP', dir: '3-cpp' },
  { label: 'golang', dir: '4-go' },
  { label: 'Flutter', dir: '5-flutter' },
  { label: '苹果', dir: '6-apple' },
  { label: '笔记', dir: '7-note' },
  { label: 'Linux', dir: '8-linux' },
  { label: '协议', dir: '9-protocol' },
  { label: 'Rust', dir: '10-rust' },
  { label: 'Javascript', dir: '11-javascript' },
  { label: 'Kotlin', dir: '12-kotlin' },
  { label: 'Java', dir: '13-java' },
  { label: 'Python', dir: '14-python' },
  { label: '其他语言', dir: '15-other-language' },
  { label: '汇编', dir: '16-asm' },
  { label: 'AI', dir: '17-ai' },
  { label: 'C#', dir: '18-csharp' },
  { label: '区块链', dir: '19-blockchain' },
  { label: '文件系统', dir: '20-fs' },
  { label: '安卓', dir: '21-android' },
  { label: 'Spring', dir: '22-spring' },
  { label: '加密', dir: '23-encryption' },
  { label: '容器技术', dir: '24-container' },
  { label: 'kubernetes', dir: '25-k8s' },
];

export interface SidebarLink {
  kind: 'link';
  id: string;
  href: string;
  label: string;
}

export interface SidebarGroup {
  kind: 'group';
  /** 显示名称 */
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
  /** 目录名，例如 3-cpp */
  key: string;
  /** 来自 DOC_SETS 配置的显示名称 */
  label: string;
  /** 目录的 index 页面 */
  index?: DocEntry;
  /** index 页面路由；没有 index 时不可点击 */
  href?: string;
  /** 目录下的页面和子目录 */
  items: SidebarNode[];
}

const collator = new Intl.Collator('en', { numeric: true });

/**
 * 递归生成 dir 下的直接子节点：页面作为链接，含子目录的作为可展开分组。
 * 排序依据是文件/目录名（而不是中文标题），这样带数字前缀的文件按编号顺序排列。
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
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([name, slot]): SidebarNode => {
      const id = `${dir}/${name}`;
      if (!slot.hasChildren) {
        return {
          kind: 'link',
          id,
          href: docHref(id),
          label: slot.page!.data.title,
        };
      }
      return {
        kind: 'group',
        label: slot.page?.data.title ?? name,
        key: id,
        id: slot.page ? id : undefined,
        href: slot.page ? docHref(id) : undefined,
        items: buildChildren(docs, id),
      };
    });
}

/** 根据配置和内容集合生成全部文档集 */
export function buildDocSets(docs: DocEntry[]): DocSet[] {
  const sets: DocSet[] = [];
  for (const config of DOC_SETS) {
    const index = docs.find((doc) => doc.id === config.dir);
    const items = buildChildren(docs, config.dir);
    if (!index && items.length === 0) continue;
    sets.push({
      key: config.dir,
      label: config.label,
      index,
      href: index ? docHref(index.id) : undefined,
      items,
    });
  }
  return sets;
}

/** 找到某个页面所属的文档集（页面 id 形如 3-cpp、3-cpp/1-c、3-cpp/tools/2-make） */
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
  if (set.index && set.href) links.push({ kind: 'link', id: set.key, href: set.href, label: set.index.data.title });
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
