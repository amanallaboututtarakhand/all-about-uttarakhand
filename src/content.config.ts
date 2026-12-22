import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    urlSlug: z.string().optional().default(''),
    date: z.coerce.date(),
    category: z.enum(['news', 'blogs', 'pahadi-food', 'jobs']).default('news'),
    description: z.string().default(''),
    image: z.string().optional().default(''),
    thumbnailBadge: z.string().optional().default(''),
    thumbnailHook: z.string().optional().default(''),
    customThumbnail: z.boolean().optional().default(false),
    youtubeUrl: z.string().optional().default(''),
    instagramUrl: z.string().optional().default(''),
    jobBoard: z.string().optional().default(''),
    vacancies: z.string().optional().default(''),
    qualification: z.string().optional().default(''),
    lastDate: z.string().optional().default(''),
    applyUrl: z.string().optional().default(''),
    featured: z.boolean().optional().default(false),
    tags: z.array(z.string()).optional().default([]),
    originalUrl: z.string().optional().default(''),
  }),
});

export const collections = { posts };
