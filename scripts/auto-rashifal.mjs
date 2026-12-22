import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable. Add it in GitHub Repo Settings -> Secrets -> Actions.');
  process.exit(1);
}

const CHANNEL_ID = 'UCobyXrs4OMoSRBsIFZeb4dg'; // https://www.youtube.com/@aapka_rashifal
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const POSTS_DIR = path.resolve('src/content/posts');

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r/g, '')
    .trim();
}

function parseYouTubeFeed(xml) {
  const entries = [];
  const matches = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi);
  for (const m of matches) {
    const block = m[1];
    const videoId = decodeXml((block.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/i) || [])[1] || '');
    const title = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const linkMatch = block.match(/<link[^>]+rel="alternate"[^>]+href="([^"]+)"/i);
    const link = linkMatch ? decodeXml(linkMatch[1]) : '';
    const published = decodeXml((block.match(/<published>([\s\S]*?)<\/published>/i) || [])[1] || '');
    const description = decodeXml((block.match(/<media:description>([\s\S]*?)<\/media:description>/i) || [])[1] || '');
    if (videoId && title && link) {
      entries.push({ videoId, title, link, published, description });
    }
  }
  return entries;
}

function getPostedVideoIds() {
  const ids = new Set();
  if (!fs.existsSync(POSTS_DIR)) return ids;
  for (const file of fs.readdirSync(POSTS_DIR)) {
    if (!file.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(POSTS_DIR, file), 'utf8');
    const ytMatches = raw.matchAll(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g);
    for (const m of ytMatches) ids.add(m[1]);
  }
  return ids;
}

async function resolveThumbnail(videoId) {
  const maxRes = `https://i1.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  try {
    const res = await fetch(maxRes, { method: 'HEAD' });
    if (res.ok) return maxRes;
  } catch (_) {}
  return `https://i1.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function buildPrompt(entry, withVideoInput) {
  return `You are a Hindi digital editor for "All About Uttarakhand" (allaboututtarakhand.com).
Create a concise, Shorts-style brief Hindi "आज का राशिफल (Aaj Ka Rashifal)" article for our "ताजा खबरें" section based on our @aapka_rashifal YouTube video (the long YouTube video is already embedded at the top of the article):

- Video Title: ${entry.title}
- Published: ${entry.published}
- Video Description:
${entry.description}

STRICT RULES:
1. Write in natural, clear Hindi (Devanagari script). DO NOT list video timestamps (like 01:01, 01:21).
2. ${withVideoInput
    ? 'Listen to the attached YouTube video and write:\n   - A short 2-line Panchang / Rajyog highlight\n   - Then a crisp bullet list of ALL 12 RASHIS (♈ मेष to ♓ मीन) with ONLY 1-2 brief sentences per Rashi (prediction + short 1-line upay), matching a Shorts-level summary — concise, NOT overly long!'
    : 'Write a crisp 2-line Panchang / planetary highlight based strictly on the title & description, plus concise brief pointers for all 12 Rashis (♈ मेष to ♓ मीन) guiding readers cleanly to watch the embedded video above for full details without inventing unverified specific claims.'}
3. Target length: 280 to 380 words total — clean, punchy, mobile-readable, zero filler.
4. End with one short line linking to https://www.youtube.com/@aapka_rashifal to watch the embedded video above.
5. Return ONLY valid JSON (no markdown code fences) with these exact keys:
{
  "title": "Engaging Hindi Rashifal news headline with date (under 115 chars)",
  "slug": "short-english-slug-e-g-aaj-ka-rashifal-23-december-2026",
  "description": "2-sentence Hindi summary for Google SEO (under 160 chars)",
  "thumbnailBadge": "आज का राशिफल",
  "thumbnailHook": "Punchy 6-10 word Hindi thumbnail hook (1.5-2 lines, e.g. 'आज बन रहा खास राजयोग! इन 4 राशियों को बड़ा लाभ')",
  "tags": ["Aaj Ka Rashifal", "Rashifal Hindi", "Vedic Astrology", "Aapka Rashifal"],
  "body": "Full Markdown Hindi article body"
}`;
}

function extractJsonPayload(rawText) {
  const cleaned = (rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function generateFromVideo(entry) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': API_KEY,
    },
    body: JSON.stringify({
      model: 'gemini-4-hydrogen',
      input: [
        { type: 'text', text: buildPrompt(entry, true) },
        { type: 'video', uri: entry.link },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Interactions HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const outputs = Array.isArray(data?.outputs) ? data.outputs : [];
  const lastText = [...outputs].reverse().find((o) => typeof o?.text === 'string')?.text || '';
  if (!lastText) throw new Error('Empty output from Interactions API');
  return extractJsonPayload(lastText);
}

async function generateFromMetadataFallback(entry) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildPrompt(entry, false) }] }],
      generationConfig: {
        temperature: 0.5,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Fallback Gemini HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return extractJsonPayload(rawText);
}

async function main() {
  const postedIds = getPostedVideoIds();
  const res = await fetch(FEED_URL, { headers: { 'User-Agent': 'AllAboutUttarakhandBot/1.0' } });
  if (!res.ok) {
    throw new Error(`YouTube RSS fetch failed: HTTP ${res.status}`);
  }

  const xml = await res.text();
  const entries = parseYouTubeFeed(xml);
  // Pick full daily/weekly videos (skip YouTube Shorts)
  const fresh = entries.filter(
    (e) => !e.link.includes('/shorts/') && !/#shorts/i.test(e.title) && !postedIds.has(e.videoId)
  );

  if (fresh.length === 0) {
    console.log('No new @aapka_rashifal full videos to publish right now.');
    return;
  }

  const target = fresh[0];
  console.log('Processing new @aapka_rashifal video:', target.title, target.link);

  let article = null;
  try {
    article = await generateFromVideo(target);
  } catch (err) {
    console.warn('Video understanding fallback triggered:', err.message);
    article = await generateFromMetadataFallback(target);
  }

  if (!article?.title || !article?.body) {
    throw new Error('Generated Rashifal article missing title or body.');
  }

  const today = new Date().toISOString().slice(0, 10);
  const safeSlug =
    (article.slug || `aaj-ka-rashifal-${today}`)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 62) || `aaj-ka-rashifal-${today}`;

  const filename = `auto-rashifal-${today}-${safeSlug}.md`;
  const filePath = path.join(POSTS_DIR, filename);
  if (fs.existsSync(filePath)) {
    console.log('Already exists:', filename);
    return;
  }

  const coverImage = await resolveThumbnail(target.videoId);
  const frontmatter = [
    '---',
    `title: ${JSON.stringify(article.title)}`,
    `urlSlug: ${JSON.stringify(safeSlug)}`,
    `date: ${JSON.stringify(new Date().toISOString())}`,
    `category: "news"`,
    `description: ${JSON.stringify((article.description || '').slice(0, 165))}`,
    `image: ${JSON.stringify(coverImage)}`,
    `thumbnailBadge: ${JSON.stringify(article.thumbnailBadge || 'आज का राशिफल')}`,
    `thumbnailHook: ${JSON.stringify(article.thumbnailHook || 'देखें 12 राशियों का हाल!')}`,
    `youtubeUrl: ${JSON.stringify(target.link)}`,
    `instagramUrl: ""`,
    `featured: false`,
    `tags: ${JSON.stringify(Array.isArray(article.tags) ? article.tags.slice(0, 6) : ['Aaj Ka Rashifal', 'Vedic Astrology'])}`,
    `originalUrl: ${JSON.stringify(target.link)}`,
    '---',
    '',
    article.body.trim(),
    '',
  ].join('\n');

  fs.writeFileSync(filePath, frontmatter, 'utf8');
  console.log('Saved new Rashifal news post:', filename);
}

main().catch((err) => {
  console.error('auto-rashifal failed:', err.message);
  process.exit(1);
});
