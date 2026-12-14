import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

function getThinPostUrls() {
  const postsDir = path.resolve('./src/content/posts');
  const thinUrls = new Set();
  if (!fs.existsSync(postsDir)) return thinUrls;

  for (const file of fs.readdirSync(postsDir)) {
    if (!file.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
    const match = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n([\s\S]*)$/);
    const body = match ? match[1] : raw;
    const readable = body
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<blockquote[^>]*instagram-media[\s\S]*?<\/blockquote>/gi, ' ')
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[#*_`>|[\]()!]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const wordCount = readable ? readable.split(' ').length : 0;
    if (wordCount < 80) {
      const slug = file.replace(/\.md$/i, '').toLowerCase();
      thinUrls.add(`https://allaboututtarakhand.com/posts/${slug}/`);
    }
  }
  return thinUrls;
}

const thinPostUrls = getThinPostUrls();

export default defineConfig({
  site: 'https://allaboututtarakhand.com',
  integrations: [
    sitemap({
      filter: (page) => !thinPostUrls.has(page),
    }),
  ],
  output: 'static',
});
