import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable. Add it in GitHub Repo Settings -> Secrets -> Actions.');
  process.exit(1);
}

const POSTS_DIR = path.resolve('src/content/posts');
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const MAX_POSTS_PER_RUN = Math.max(1, parseInt(limitArg ? limitArg.split('=')[1] : process.env.MAX_HOOK_POSTS || '12', 10) || 12);

const ALLOWED_BADGES = [
  'बड़ी खबर',
  'सियासी हलचल',
  'मौसम अलर्ट',
  'उत्तराखंड अलर्ट',
  'वायरल खबर',
  'सरकारी नौकरी',
  'खास खबर',
  'आज का राशिफल',
];

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;

  const fmBlock = match[1];
  const body = raw.slice(match[0].length).trim();
  const lines = fmBlock.split(/\r?\n/);
  const data = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();

    if (val === '>-' || val === '>' || val === '|-' || val === '|') {
      const chunks = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1].trim() === '')) {
        i++;
        if (lines[i].trim()) chunks.push(lines[i].trim());
      }
      val = chunks.join(' ').trim();
    } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      try {
        val = val.startsWith('"') ? JSON.parse(val) : val.slice(1, -1);
      } catch {
        val = val.slice(1, -1);
      }
    }
    data[key] = val;
  }

  return { fmBlock, body, data, fullMatch: match[0] };
}

function upsertFrontmatterFields(raw, updates) {
  const match = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!match) return raw;

  const lineEnding = raw.includes('\r\n') ? '\r\n' : '\n';
  let lines = match[2].split(/\r?\n/);

  for (const [key, value] of Object.entries(updates)) {
    const formatted = `${key}: ${JSON.stringify(value)}`;
    const idx = lines.findIndex((l) => new RegExp(`^${key}:\\s*`).test(l));
    if (idx !== -1) {
      lines[idx] = formatted;
    } else {
      const imageIdx = lines.findIndex((l) => /^image:\s*/.test(l));
      if (imageIdx !== -1) {
        lines.splice(imageIdx + 1, 0, formatted);
      } else {
        lines.push(formatted);
      }
    }
  }

  return `${match[1]}${lines.join(lineEnding)}${match[3]}${raw.slice(match[0].length)}`;
}

async function generateHook(post) {
  const snippet = (post.body || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`>|[\]()!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 650);

  const isBlog = (post.data.category || '').toLowerCase() === 'blogs';
  const prompt = isBlog
    ? `You are a travel & editorial magazine art director for "All About Uttarakhand" (allaboututtarakhand.com).

BLOG DETAILS:
- Title: ${post.data.title}
- Description: ${post.data.description || ''}
- Content Excerpt: ${snippet}

TASK:
Create a stylish, crisp magazine-style thumbnail headline ("thumbnailHook") and uppercase editorial pill ("thumbnailBadge") like a premium Uttarakhand travel guide cover (e.g., "Dobra Chanti Bridge Travel Guide", "11 Best Places to Visit in Mussoorie").

STRICT RULES:
1. "thumbnailHook": 4 to 8 crisp words (22 to 52 characters) in English (or clean Hinglish matching the article title). Punchy, aspirational, clean, zero clutter or parentheses.
2. "thumbnailBadge": Short uppercase editorial tag (2 to 4 words, e.g., "TRAVEL GUIDE • HARIDWAR", "TRAVEL GUIDE • RISHIKESH", "HIMALAYAN TREKS • UTTARAKHAND", "HERITAGE • UTTARAKHAND", "EDUCATION GUIDE • UTTARAKHAND").
3. 100% factual and grounded in the article.
4. Return ONLY valid JSON (no markdown fences):
{
  "thumbnailBadge": "UPPERCASE EDITORIAL PILL",
  "thumbnailHook": "4-8 word stylish magazine headline"
}`
    : `You are the senior Hindi thumbnail editor for "All About Uttarakhand" (allaboututtarakhand.com), creating TV-news / Lallantop style high-CTR thumbnail headlines.

ARTICLE DETAILS:
- Category: ${post.data.category}
- Title: ${post.data.title}
- Description: ${post.data.description || ''}
- Content Excerpt: ${snippet}

TASK:
Write a short, punchy 1.5 to 2 line Hindi thumbnail headline ("thumbnailHook") that makes readers immediately curious to click when they see the image card — while staying 100% factually true and legally safe.

STRICT RULES:
1. Length: 7 to 11 Hindi words (approx 42 to 76 characters) so it fills 1.5 to 2 bold lines on a 16:9 thumbnail cleanly.
2. Language: Natural, sharp Hindi (Devanagari script). Short English acronyms like CM, UKSSSC, UKPSC, IMD, BJP are okay where natural.
3. Click-worthy curiosity (Legally Safe):
   - Spark genuine curiosity based strictly on the real facts in the article.
   - Example (Politics): "CM धामी के बयान से सियासी हंगामा! राहुल गांधी पर क्या बोले?"
   - Example (Weather): "उत्तराखंड में फिर बदलेगा मौसम! इन जिलों में भारी अलर्ट"
   - Example (Jobs): "उत्तराखंड में सरकारी नौकरी का बड़ा मौका! जानें आवेदन की अंतिम तारीख"
   - Example (Event/Viral): "टनकपुर में CM धामी संग हनी सिंह का धमाल! जिले को मिली बड़ी सौगात"
   - Example (Crime/Tragedy — keep respectful & factual, zero sensationalism): "देहरादून के बंद घर में 3 शव मिलने से हड़कंप! पुलिस जांच में जुटी"
4. NEVER invent fake claims, fake quotes, defamation, or unverified accusations. Everything must be 100% supported by the article.
5. Pick the best matching "thumbnailBadge" from ONLY this list:
   ${ALLOWED_BADGES.join(' | ')}
6. Return ONLY valid JSON (no markdown fences):
{
  "thumbnailBadge": "chosen badge from list",
  "thumbnailHook": "7-11 word punchy, legally-safe Hindi thumbnail headline"
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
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
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);

  const hook = String(parsed?.thumbnailHook || '').replace(/\s+/g, ' ').trim();
  const rawBadge = String(parsed?.thumbnailBadge || '').replace(/\s+/g, ' ').trim();
  const badge = isBlog
    ? (rawBadge || 'TRAVEL GUIDE • UTTARAKHAND').slice(0, 36).toUpperCase()
    : ALLOWED_BADGES.includes(rawBadge)
      ? rawBadge
      : post.data.category === 'jobs'
        ? 'सरकारी नौकरी'
        : 'बड़ी खबर';

  if (!hook || hook.length < 10) {
    throw new Error('Generated thumbnailHook was empty or too short');
  }

  return { thumbnailBadge: badge, thumbnailHook: hook.slice(0, 95) };
}

async function main() {
  if (!fs.existsSync(POSTS_DIR)) {
    console.log('Posts directory not found.');
    return;
  }

  const files = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith('.md'));
  const pending = [];

  for (const file of files) {
    const filePath = path.join(POSTS_DIR, file);
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = parseFrontmatter(raw);
    if (!parsed) continue;

    const category = (parsed.data.category || '').toLowerCase();
    if (category !== 'news' && category !== 'jobs' && category !== 'blogs') continue;

    if (String(parsed.data.customThumbnail || '').toLowerCase() === 'true') continue;

    const existingHook = (parsed.data.thumbnailHook || '').trim();
    if (existingHook) continue;

    pending.push({
      file,
      filePath,
      raw,
      data: parsed.data,
      body: parsed.body,
      sortDate: parsed.data.date || '',
    });
  }

  // Always prioritize newest posts first so newly published CMS posts get hooks immediately
  pending.sort((a, b) => b.sortDate.localeCompare(a.sortDate));

  console.log(`Found ${pending.length} news/jobs post(s) missing thumbnailHook. Processing up to ${MAX_POSTS_PER_RUN}.`);
  let updated = 0;

  for (const post of pending.slice(0, MAX_POSTS_PER_RUN)) {
    try {
      console.log(`Generating thumbnail hook for: ${post.file}`);
      const { thumbnailBadge, thumbnailHook } = await generateHook(post);
      const nextRaw = upsertFrontmatterFields(post.raw, {
        thumbnailBadge: post.data.thumbnailBadge?.trim() || thumbnailBadge,
        thumbnailHook,
      });
      fs.writeFileSync(post.filePath, nextRaw, 'utf8');
      console.log(`  -> [${thumbnailBadge}] ${thumbnailHook}`);
      updated++;
    } catch (err) {
      console.error(`Failed for ${post.file}:`, err.message);
    }
  }

  console.log(`Done! Updated ${updated} post(s) with AI thumbnail hooks.`);
}

main().catch((err) => {
  console.error('auto-thumbnail-hooks failed:', err.message);
  process.exit(1);
});
