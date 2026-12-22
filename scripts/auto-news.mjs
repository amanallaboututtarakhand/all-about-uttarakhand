import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable. Add it in GitHub Repo Settings -> Secrets -> Actions.');
  process.exit(1);
}

const POSTS_DIR = path.resolve('src/content/posts');
const MAX_NEW_POSTS = 1; // Publish 1 fresh Uttarakhand news article per run (2/day total: 8 AM & 6 PM IST)

// Google News RSS feed for latest Uttarakhand news (Hindi)
const RSS_URLS = [
  'https://news.google.com/rss/search?q=Uttarakhand+OR+%E0%A4%89%E0%A4%A4%E0%A5%8D%E0%A4%A4%E0%A4%B0%E0%A4%BE%E0%A4%96%E0%A4%82%E0%A4%A1+when:2d&hl=hi&gl=IN&ceid=IN:hi',
  'https://news.google.com/rss/search?q=Uttarakhand+news+when:2d&hl=en-IN&gl=IN&ceid=IN:en',
];

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(xml) {
  const items = [];
  const matches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of matches) {
    const block = m[1];
    const title = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const link = decodeXml((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const pubDate = decodeXml((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
    const source = decodeXml((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1] || 'News Desk');
    const description = decodeXml((block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
    if (title && link) {
      items.push({ title, link, pubDate, source, description });
    }
  }
  return items;
}

function getExistingTitles() {
  if (!fs.existsSync(POSTS_DIR)) return [];
  const files = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith('.md'));
  return files.map((f) => {
    const text = fs.readFileSync(path.join(POSTS_DIR, f), 'utf8');
    const m = text.match(/^title:\s*"(.+)"/m);
    return (m ? m[1] : f).toLowerCase();
  });
}

function isDuplicate(title, existingTitles) {
  const words = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  if (words.length === 0) return false;
  return existingTitles.some((existing) => {
    const overlap = words.filter((w) => existing.includes(w)).length;
    return overlap / words.length >= 0.55;
  });
}

async function generateArticle(item) {
  const prompt = `You are a senior digital journalist for "All About Uttarakhand" (allaboututtarakhand.com), a trusted Uttarakhand news & culture portal.

Write a fresh, completely original, reader-friendly Hindi news article based on this trending Uttarakhand headline:
- Headline: ${item.title}
- Source: ${item.source}
- Brief: ${item.description}

STRICT RULES:
1. Write in clear, natural Hindi (Devanagari script) suitable for Uttarakhand readers.
2. Length: 280 to 380 words, well-structured with 2-3 short H2 subheadings (##) and bullet points where helpful.
3. Do NOT copy-paste text verbatim. Write original journalistic context relevant to Uttarakhand residents/travelers.
4. Do NOT invent fake quotes, fake statistics, or unverified claims. Stick to what is known and provide helpful background context about the Uttarakhand location/topic.
5. End with a short credit line: *स्रोत संदर्भ: ${item.source}*
6. Return ONLY valid JSON (no markdown code fences) with these exact keys:
{
  "title": "Crisp, engaging Hindi headline (under 110 chars)",
  "slug": "short-english-url-slug-using-only-lowercase-letters-numbers-and-hyphens",
  "description": "2-sentence Hindi summary for Google SEO (under 160 chars)",
  "thumbnailBadge": "Pick one: बड़ी खबर | सियासी हलचल | मौसम अलर्ट | उत्तराखंड अलर्ट | वायरल खबर | सरकारी नौकरी | खास खबर",
  "thumbnailHook": "Punchy, curiosity-driven 7-11 word Hindi thumbnail headline (1.5-2 lines, 42-75 chars, 100% factual & legally safe, e.g. 'CM धामी के बयान से सियासी हंगामा! जानें क्या बोले?', 'पहाड़ों में फिर बदलेगा मौसम! इन जिलों में भारी अलर्ट')",
  "imageQuery": "2-4 English keywords for a relevant Uttarakhand photo (e.g. 'Kedarnath temple snow', 'Nainital lake Uttarakhand', 'Dehradun Uttarakhand mountains', 'Rishikesh Ganga')",
  "tags": ["Uttarakhand", "Uttarakhand News", "tag3", "tag4"],
  "body": "Full Markdown article body in Hindi"
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned);
}

const FALLBACK_IMAGES = [
  'https://allaboututtarakhandin.wordpress.com/wp-content/uploads/2021/03/xxxxxx-4.jpg?w=1440',
  'https://upload.wikimedia.org/wikipedia/commons/thumb/5/56/Kedarnath_Temple_in_Rainy_season.jpg/1280px-Kedarnath_Temple_in_Rainy_season.jpg',
  'https://upload.wikimedia.org/wikipedia/commons/thumb/3/30/Nainital_Lake_View.jpg/1280px-Nainital_Lake_View.jpg',
  'https://upload.wikimedia.org/wikipedia/commons/thumb/0/03/Auli_Uttarakhand.jpg/1280px-Auli_Uttarakhand.jpg',
];

async function fetchCopyrightFreeImage(query) {
  const searchTerms = [query, 'Uttarakhand Himalayas'].filter(Boolean);
  for (const term of searchTerms) {
    try {
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(term)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1200&format=json&origin=*`;
      const res = await fetch(apiUrl, { headers: { 'User-Agent': 'AllAboutUttarakhandBot/1.0' } });
      if (!res.ok) continue;
      const json = await res.json();
      const pages = Object.values(json?.query?.pages || {});
      for (const p of pages) {
        const info = p?.imageinfo?.[0];
        if (!info) continue;
        const mime = (info.mime || '').toLowerCase();
        const isPhoto = mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
        const wideEnough = (info.width || 0) >= 600 && (info.width || 0) >= (info.height || 0) * 0.9;
        const url = info.thumburl || info.url;
        if (isPhoto && wideEnough && url && !/map|logo|flag|coat_of_arms|svg/i.test(url)) {
          return url;
        }
      }
    } catch (err) {
      console.warn('Wikimedia image fetch warning:', err.message);
    }
  }
  return FALLBACK_IMAGES[Math.floor(Math.random() * FALLBACK_IMAGES.length)];
}

async function main() {
  const existingTitles = getExistingTitles();
  let candidates = [];

  for (const rssUrl of RSS_URLS) {
    try {
      const res = await fetch(rssUrl, { headers: { 'User-Agent': 'AllAboutUttarakhandBot/1.0' } });
      if (res.ok) {
        const xml = await res.text();
        candidates = candidates.concat(parseRssItems(xml));
      }
    } catch (err) {
      console.warn('RSS fetch warning:', err.message);
    }
  }

  console.log(`Fetched ${candidates.length} RSS headlines.`);
  let created = 0;

  for (const item of candidates) {
    if (created >= MAX_NEW_POSTS) break;
    if (isDuplicate(item.title, existingTitles)) continue;

    try {
      console.log('Generating article for:', item.title);
      const article = await generateArticle(item);
      if (!article?.title || !article?.body) continue;

      const today = new Date().toISOString().slice(0, 10);
      const safeSlug =
        (article.slug || `uttarakhand-news-${Date.now()}`)
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || `uttarakhand-news-${Date.now()}`;

      const filename = `auto-${today}-${safeSlug}.md`;
      const filePath = path.join(POSTS_DIR, filename);
      if (fs.existsSync(filePath)) continue;

      const coverImage = await fetchCopyrightFreeImage(article.imageQuery || 'Uttarakhand mountains');

      const frontmatter = [
        '---',
        `title: ${JSON.stringify(article.title)}`,
        `urlSlug: ${JSON.stringify(safeSlug)}`,
        `date: ${JSON.stringify(new Date().toISOString())}`,
        `category: "news"`,
        `description: ${JSON.stringify((article.description || '').slice(0, 165))}`,
        `image: ${JSON.stringify(coverImage)}`,
        `thumbnailBadge: ${JSON.stringify(article.thumbnailBadge || 'बड़ी खबर')}`,
        `thumbnailHook: ${JSON.stringify((article.thumbnailHook || article.title || '').trim().slice(0, 90))}`,
        `youtubeUrl: ""`,
        `instagramUrl: ""`,
        `featured: false`,
        `tags: ${JSON.stringify(Array.isArray(article.tags) ? article.tags.slice(0, 6) : ['Uttarakhand News'])}`,
        `originalUrl: ${JSON.stringify(item.link)}`,
        '---',
        '',
        article.body.trim(),
        '',
      ].join('\n');

      fs.writeFileSync(filePath, frontmatter, 'utf8');
      existingTitles.push(article.title.toLowerCase());
      console.log('Saved:', filename);
      created++;
    } catch (err) {
      console.error('Failed to generate article:', err.message);
    }
  }

  console.log(`Done! Created ${created} new automated news post(s).`);
}

main();
