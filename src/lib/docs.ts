import { getCollection, type CollectionEntry } from 'astro:content';

export type DocEntry = CollectionEntry<'docs'>;

export interface Heading {
  depth: number;
  slug: string;
  text: string;
}

/** 根目录 index.md 对应的 id，渲染为站点首页，不出现在侧栏和翻页中 */
export const HOME_ID = 'index';

const collator = new Intl.Collator('en', { numeric: true });

/** order 升序；没有 order 的排在最后 */
export function compareOrder(a: number | undefined, b: number | undefined): number {
  const x = a ?? Number.POSITIVE_INFINITY;
  const y = b ?? Number.POSITIVE_INFINITY;
  return x === y ? 0 : x - y;
}

/** 先按 frontmatter 的 order，再按 id（数字按数值比较），保证顺序稳定 */
export function compareDocs(a: DocEntry, b: DocEntry): number {
  return compareOrder(a.data.order, b.data.order) || collator.compare(a.id, b.id);
}

/** 文档集的 index 页：一级目录，id 形如 encryption，不含斜杠 */
export function isDocSetIndex(entry: Pick<DocEntry, 'id'>): boolean {
  return entry.id !== HOME_ID && !entry.id.includes('/');
}

/**
 * 校验排序字段，不满足时抛错并列出全部问题，dev 和 build 都会失败：
 * 1. 首页之外，每个页面都必须有 order，同一目录下不能重复；
 * 2. 文档集的 index 页必须有 label；
 * 3. 每个页面都必须属于某个文档集。
 */
function assertOrder(docs: DocEntry[]): void {
  const problems: string[] = [];
  const sets = new Set(docs.filter(isDocSetIndex).map((doc) => doc.id));
  const seen = new Map<string, Map<number, string>>(); // 父目录 -> order -> id

  for (const doc of docs) {
    if (doc.id === HOME_ID) continue;

    const set = doc.id.split('/')[0];
    if (!sets.has(set)) problems.push(`${doc.id}: 所属文档集 ${set} 没有 index.md`);

    const { order } = doc.data;
    if (order === undefined) {
      problems.push(`${doc.id}: 缺少 order`);
    } else {
      const parent = doc.id.includes('/') ? doc.id.slice(0, doc.id.lastIndexOf('/')) : '';
      const bucket = seen.get(parent) ?? new Map<number, string>();
      const dup = bucket.get(order);
      if (dup) problems.push(`${parent || '文档集'}: order ${order} 重复（${dup}、${doc.id}）`);
      bucket.set(order, doc.id);
      seen.set(parent, bucket);
    }

    if (isDocSetIndex(doc) && !doc.data.label) problems.push(`${doc.id}: 文档集 index 缺少 label`);
  }

  if (problems.length) {
    throw new Error(`文档排序字段校验失败：\n${problems.join('\n')}`);
  }
}

/** 获取全部笔记并按 order 排序；order 只在同一目录内比较，不同文档集之间的数值没有相对意义 */
export async function getDocs(): Promise<DocEntry[]> {
  const docs = await getCollection('docs');
  assertOrder(docs);
  return docs.sort(compareDocs);
}

/** 内容 id 转为站点路由 */
export function docHref(id: string): string {
  return id === HOME_ID ? '/' : `/${id}/`;
}
