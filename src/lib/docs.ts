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

/** 获取全部笔记，按 id 排序（数字前缀按数值比较，例如 9 在 10 之前） */
export async function getDocs(): Promise<DocEntry[]> {
  const docs = await getCollection('docs');
  return docs.sort((a, b) => collator.compare(a.id, b.id));
}

/** 内容 id 转为站点路由 */
export function docHref(id: string): string {
  return id === HOME_ID ? '/' : `/${id}/`;
}

/** 以 zh-CN 长格式输出日期，例如 2024年12月13日 */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}
