import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const docs = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    /** 文档集 index.md 专用：侧栏、切换器和首页卡片上显示的名称 */
    label: z.string().optional(),
    /** 同级排序，越小越靠前。首页之外必填，同级不能重复，由 getDocs 校验 */
    order: z.number().min(0).optional(),
  }),
});

export const collections = { docs };
