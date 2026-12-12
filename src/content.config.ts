import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const docs = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    /** 侧栏、文档集切换器和首页卡片上显示的名称；不写则用 title（一般只有目录页需要写） */
    label: z.string().optional(),
    /** 同级排序，越小越靠前。首页之外必填，同级不能重复，由 getDocs 校验 */
    order: z.number().min(0).optional(),
  }),
});

export const collections = { docs };
