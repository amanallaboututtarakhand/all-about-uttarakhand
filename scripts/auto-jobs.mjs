import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
const DRY_RUN = process.argv.includes('--dry-run');

if (!API_KEY && !DRY_RUN) {
  console.error('Missing GEMINI_API_KEY environment variable. Add it in GitHub Repo Settings -> Secrets -> Actions.');
  process.exit(1);
}

const POSTS_DIR = path.resolve('src/content/posts');
const MAX_NEW_JOBS = 2;
const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
};

function cleanHtml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#039;/gi, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function absUrl(base, href = '') {
  if (!href || href === '#') return '';
  try {
    return new URL(href.trim(), base).toString();
  } catch {
    return '';
  }
}

async function fetchText(url, timeoutMs = 14000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPdfBase64(url) {
  if (!url || !/\.pdf(?:$|\?)/i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > 3_500_000) return null; // Keep Gemini inline PDF payload compact
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 3_500_000) return null;
    if (buf.subarray(0, 4).toString('ascii') !== '%PDF') return null;
    return buf.toString('base64');
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 1. Official UKSSSC Recruitment Portal + Homepage Notices
async function fetchUkssscCandidates() {
  const items = [];
  try {
    const html = await fetchText('https://ukssscrecruitment.in/');
    const rows = html.matchAll(/<tr[\s\S]*?<\/tr>/gi);
    for (const r of rows) {
      const cells = [...r[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
      if (cells.length < 5) continue;
      const type = cleanHtml(cells[0]);
      const advtNo = cleanHtml(cells[1]);
      const name = cleanHtml(cells[2]);
      const startDate = cleanHtml(cells[3]);
      const endDate = cleanHtml(cells[4]);
      const pdfMatch = (cells[5] || '').match(/href=["']([^"']+\.pdf[^"']*)["']/i);
      const pdfUrl = pdfMatch ? absUrl('https://ukssscrecruitment.in/', pdfMatch[1]) : '';
      if (!name || name.length < 8) continue;
      items.push({
        board: 'UKSSSC',
        advtNo,
        rawTitle: `${advtNo ? `[${advtNo}] ` : ''}${name}`,
        startDate,
        lastDate: endDate || 'Check Official Portal',
        vacancies: 'See Notification',
        pdfUrl,
        applyUrl: 'https://ukssscrecruitment.in/',
        sourceName: 'UKSSSC Official Portal (ukssscrecruitment.in)',
        sourceUrl: pdfUrl || 'https://ukssscrecruitment.in/',
        extraText: `Recruitment Type: ${type}, Start Date: ${startDate}, End Date: ${endDate}`,
      });
    }
  } catch (err) {
    console.warn('UKSSSC portal warning:', err.message);
  }

  try {
    const home = await fetchText('https://sssc.uk.gov.in/');
    const anchors = home.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
    for (const a of anchors) {
      const href = absUrl('https://sssc.uk.gov.in/', a[1]);
      const label = cleanHtml(a[2]);
      if (!href || label.length < 20) continue;
      if (!/विज्ञापन|भर्ती|प्रवेश पत्र|admit|advt|अभिलेख/i.test(label)) continue;
      if (!/\.pdf|ukssscrecruitment\.in/i.test(href)) continue;
      if (/निरस्तीकरण|cancellation/i.test(label)) continue;
      // Only treat homepage notices as active if recent month PDF OR explicitly marked "New"
      const ymMatch = href.match(/\/uploads\/(20[0-9]{2})\/([0-9]{2})\//);
      if (ymMatch) {
        const ymVal = Number(ymMatch[1]) * 100 + Number(ymMatch[2]);
        const now = new Date();
        const curYm = now.getUTCFullYear() * 100 + (now.getUTCMonth() + 1);
        if (ymVal < curYm) continue;
      }
      if (/^https?:\/\/ukssscrecruitment\.in\/?$/i.test(href)) continue;
      // Skip homepage duplicates of active advertisements already tracked by Advt 84/85/86/87
      if (/वर्दीधारी सिपाही|वर्दीधारी उप निरीक्षक|प्रारूपकार\/सर्वेयर|सहायक समीक्षा अधिकारी\/सहायक समाज कल्याण/i.test(label)) continue;
      const advMatch = label.match(/(?:Advt\.?\s*No\.?[-–:\s]*|संख्या\s*|No\.?[-–:\s]*)([0-9]+\/UKSSSC\/[0-9]+|[0-9]{2,3})/i);
      items.push({
        board: 'UKSSSC',
        advtNo: advMatch ? advMatch[1] : '',
        rawTitle: label,
        startDate: '',
        lastDate: 'Check Official Notice',
        vacancies: 'See Notification',
        pdfUrl: /\.pdf/i.test(href) ? href : '',
        applyUrl: 'https://sssc.uk.gov.in/',
        sourceName: 'UKSSSC Official Notice (sssc.uk.gov.in)',
        sourceUrl: href,
        extraText: label,
      });
    }
  } catch (err) {
    console.warn('UKSSSC home warning:', err.message);
  }
  return items;
}

// 2. Official UKPSC Portal (pscuk.net.in)
async function fetchUkpscCandidates() {
  const items = [];
  try {
    const html = await fetchText('https://pscuk.net.in/');
    const rows = html.matchAll(/<tr[\s\S]*?<\/tr>/gi);
    for (const r of rows) {
      const cells = [...r[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
      if (cells.length < 6) continue;
      const type = cleanHtml(cells[0]);
      const advtNo = cleanHtml(cells[1]);
      const name = cleanHtml(cells[2]);
      const totalPosts = cleanHtml(cells[3]);
      const startDate = cleanHtml(cells[4]);
      const endDate = cleanHtml(cells[5]);
      const pdfMatch = (cells[6] || '').match(/href=["']([^"']+\.pdf[^"']*)["']/i);
      const pdfUrl = pdfMatch ? absUrl('https://pscuk.net.in/', pdfMatch[1]) : '';
      if (!name || name.length < 10) continue;
      items.push({
        board: 'UKPSC',
        advtNo,
        rawTitle: `${advtNo ? `[${advtNo}] ` : ''}${name}`,
        startDate,
        lastDate: endDate || 'Check Official Notice',
        vacancies: totalPosts ? `${totalPosts} Posts` : 'See Notification',
        pdfUrl,
        applyUrl: 'https://pscuk.net.in/',
        sourceName: 'UKPSC Official Portal (pscuk.net.in)',
        sourceUrl: pdfUrl || 'https://pscuk.net.in/',
        extraText: `Recruitment Type: ${type}, Total Posts: ${totalPosts}, Start: ${startDate}, End: ${endDate}`,
      });
    }
  } catch (err) {
    console.warn('UKPSC portal warning:', err.message);
  }
  return items;
}

// 3. Official UPSC Active Examinations (Open Direct Exams like NDA, CDS, CSE, CAPF, IES, CMS)
async function fetchUpscCandidates() {
  const items = [];
  try {
    const html = await fetchText('https://upsc.gov.in/active-examinations/');
    const cards = html.matchAll(/<a[^>]+href=["'](\/active-examinations\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
    const seenHref = new Set();
    for (const c of cards) {
      const href = absUrl('https://upsc.gov.in/', c[1]);
      const text = cleanHtml(c[2]);
      if (!href || seenHref.has(href) || text.length < 20) continue;
      seenHref.add(href);
      // Skip narrow internal departmental exams (LDCE) and closed exams
      if (/\bLDCE\b/i.test(text)) continue;
      const lastMatch = text.match(/Last date[^0-9]*([0-9]{1,2}\s+[A-Za-z]{3,9}\s+20[0-9]{2}(?:,\s*[0-9:]+\s*[AP]M)?)/i);
      if (!lastMatch) continue;
      const parsedEnd = Date.parse(lastMatch[1].replace(/,\s*/g, ' '));
      if (!Number.isNaN(parsedEnd) && parsedEnd < Date.now() - 86400000) continue;

      const noticeMatch = text.match(/Examination Notice No\.\s*([^\s]+)/i);
      const isDefence = /Defence|NDA|CDS|CAPF/i.test(text);
      items.push({
        board: isDefence ? 'Sena Bharti' : 'UPSC',
        advtNo: noticeMatch && noticeMatch[1] !== 'NA' ? noticeMatch[1] : '',
        rawTitle: text.replace(/^View Exam Details\s*/i, ''),
        startDate: '',
        lastDate: lastMatch[1],
        vacancies: 'See Official Notice',
        pdfUrl: '',
        applyUrl: 'https://upsconline.nic.in/',
        sourceName: 'UPSC Official Portal (upsc.gov.in)',
        sourceUrl: href,
        extraText: text,
      });
    }
  } catch (err) {
    console.warn('UPSC active exams warning:', err.message);
  }
  return items;
}

// 4. Defence / Agniveer / Rojgar Prayag Public News Fallback (non-CAPTCHA)
async function fetchDefenceRojgarFeed() {
  const items = [];
  const rssUrls = [
    'https://news.google.com/rss/search?q=("Join+Indian+Army"+OR+"Agniveer"+OR+"Rojgar+Prayag"+Uttarakhand)+(recruitment+OR+bharti+OR+rally+OR+notification)+when:3d&hl=en-IN&gl=IN&ceid=IN:en',
  ];
  for (const rss of rssUrls) {
    try {
      const xml = await fetchText(rss);
      const entries = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
      let count = 0;
      for (const m of entries) {
        if (count >= 4) break;
        const block = m[1];
        const title = cleanHtml((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
        const link = cleanHtml((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
        const desc = cleanHtml((block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
        if (!title || !/agniveer|army|officer|rojgar|bharti|recruitment|uksssc|ukpsc/i.test(title)) continue;
        const isArmy = /army|agniveer|sena|tes|tgc|ncc/i.test(title);
        items.push({
          board: isArmy ? 'Sena Bharti' : 'State / Other',
          advtNo: '',
          rawTitle: title,
          startDate: '',
          lastDate: 'Check Official Portal',
          vacancies: 'See Notification',
          pdfUrl: '',
          applyUrl: isArmy ? 'https://joinindianarmy.nic.in/' : 'https://rojgarprayag.uk.gov.in/',
          sourceName: isArmy ? 'Indian Army Recruitment News' : 'Uttarakhand Employment Updates',
          sourceUrl: link,
          extraText: `${title}\n${desc}`,
        });
        count++;
      }
    } catch (err) {
      console.warn('Defence RSS warning:', err.message);
    }
  }
  return items;
}

function normalizeCode(code = '') {
  return code.toLowerCase().replace(/\s+/g, '').replace('/uksssc/', '/');
}

function loadExistingJobIndex() {
  const advtNos = new Set();
  const urls = new Set();
  const titles = [];
  if (!fs.existsSync(POSTS_DIR)) return { advtNos, urls, titles };

  for (const f of fs.readdirSync(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(POSTS_DIR, f), 'utf8');
    const titleMatch = raw.match(/^title:\s*["']?(.+?)["']?$/m);
    if (titleMatch) titles.push(titleMatch[1].toLowerCase());
    const origMatch = raw.match(/^originalUrl:\s*["']?(.+?)["']?$/m);
    if (origMatch && origMatch[1].trim()) urls.add(origMatch[1].trim());
    // Capture standard UKSSSC/UKPSC/UPSC advt codes mentioned in existing posts
    const codeMatches = raw.matchAll(/\b(?:\d{2}\/UKSSSC\/\d{4}|A-\d+\/E-\d+\/[^\n\r"'<>]{0,40}?20\d{2}(?:-\d{2})?|\d{2}\/\d{4}(?:-[A-Z]+)?)\b/gi);
    for (const cm of codeMatches) advtNos.add(normalizeCode(cm[0]));
    const shortUk = raw.matchAll(/\b(?:8[0-9]|9[0-9])\/(?:UKSSSC\/)?202[67]\b/gi);
    for (const sm of shortUk) advtNos.add(normalizeCode(sm[0]));
  }
  return { advtNos, urls, titles };
}

function isDuplicateCandidate(candidate, index) {
  if (candidate.sourceUrl && index.urls.has(candidate.sourceUrl)) return true;
  if (candidate.advtNo) {
    if (index.advtNos.has(normalizeCode(candidate.advtNo))) return true;
  }
  // Treat CDS/NDA 2027 variants as covered if already posted
  if (/\b(?:Combined Defence Services|CDS|National Defence Academy|NDA)\b.*\b2027\b/i.test(candidate.rawTitle)) {
    if (index.titles.some((t) => /\bcds\b.*\b2027\b|\bnda\b.*\b2027\b/.test(t))) return true;
  }
  const words = candidate.rawTitle
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  if (words.length === 0) return false;
  return index.titles.some((t) => {
    const hits = words.filter((w) => t.includes(w)).length;
    return hits / words.length >= 0.58;
  });
}

function pickLocalCoverImage(candidate) {
  const txt = `${candidate.board} ${candidate.rawTitle}`.toLowerCase();
  if (/army|agniveer|sena|nda|cds|officer|defence|ima/.test(txt)) {
    return '/uploads/indian-army-officer-ima-dehradun-cover.jpg';
  }
  if (/draftsman|surveyor|manchitrakar|engineer|technical|iti|diploma|je\b/.test(txt)) {
    return '/uploads/uksssc-draftsman-surveyor-2026-cover.jpg';
  }
  if (/sub-inspector|sub inspector|उप निरीक्षक|\bsi\b|dsp|police|inspector/.test(txt)) {
    return '/uploads/uksssc-si-sub-inspector-2026-cover.jpg';
  }
  if (/constable|सिपाही|guard|forest|फायरमैन|बंदीरक्षक/.test(txt)) {
    return '/uploads/uksssc-constable-bharti-2026-cover.jpg';
  }
  return '/uploads/uksssc-graduate-level-2026-cover.jpg';
}

async function generateJobArticle(candidate, pdfBase64) {
  const prompt = `You are a factual, careful Hindi + English career editor for "All About Uttarakhand" (allaboututtarakhand.com).
We need an original, SEO-friendly Hindi/Hinglish recruitment news article for both our Jobs (/jobs/) and ताजा खबरें (/news/) sections based ONLY on this verified official recruitment notice (and attached official PDF if provided):

- Board / Organization: ${candidate.board}
- Advertisement No.: ${candidate.advtNo || 'Official Notice'}
- Raw Notification Title: ${candidate.rawTitle}
- Start Date: ${candidate.startDate || 'Refer Official Portal'}
- End / Last Date: ${candidate.lastDate}
- Reported Vacancies: ${candidate.vacancies}
- Source Info: ${candidate.extraText}
- Official Apply / Portal URL: ${candidate.applyUrl}
- Source Notification URL: ${candidate.sourceUrl}

STRICT ACCURACY RULES:
1. ONLY state vacancy numbers, age limits, eligibility criteria, fees, and dates that appear in the source info or attached PDF. NEVER guess or invent numbers! If a specific detail is not listed in the notice/PDF (for example if it is an Admit Card or Answer Key Objection notice), say clearly to verify full details on the official PDF/portal linked below.
2. Write in clear Hindi (Devanagari script) with common searchable English exam terms (like UKSSSC, UKPSC, UPSC, Admit Card, Apply Online, Last Date, Eligibility).
3. Structure (320 to 460 words):
   - Engaging opening paragraph explaining what the notification is and who benefits.
   - "## मुख्य विवरण (Key Highlights)" bullet points (Board, Advt No., Posts, Start/End Date).
   - "## योग्यता व जरूरी निर्देश (Eligibility / Instructions)"
   - "## आवेदन / डाउनलोड कैसे करें?" with clickable Markdown link to Official Portal (${candidate.applyUrl}) and PDF (${candidate.sourceUrl}).
   - "## अक्सर पूछे जाने वाले सवाल (FAQs)" (2–3 practical Q&As) + natural links to [Know Your District](/districts/) or [Uttarakhand Jobs Hub](/jobs/).
4. Return ONLY valid JSON (no code fences) with these exact keys:
{
  "title": "Bilingual searchable Hindi/English headline with board & date/post count (under 118 chars)",
  "slug": "clean-english-url-slug-lowercase-hyphens-max-55-chars",
  "description": "140-160 char Hindi/Hinglish SEO summary",
  "thumbnailBadge": "सरकारी नौकरी",
  "thumbnailHook": "Punchy 4-6 word Hindi hook for thumbnail card (factual)",
  "vacancies": "Concise vacancy/update summary (e.g. '11 Posts' or 'Admit Card Release')",
  "qualification": "Concise qualification from notice (e.g. 'Graduation / Check Notice')",
  "lastDate": "Concise last date string (e.g. '06 Jan 2027')",
  "tags": ["Uttarakhand Jobs", "${candidate.board}", "Sarkari Naukri Uttarakhand", "tag4", "tag5"],
  "body": "Full Markdown article body"
}`;

  const parts = [{ text: prompt }];
  if (pdfBase64) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned);
}

async function main() {
  const index = loadExistingJobIndex();
  const [uksssc, ukpsc, upsc, defence] = await Promise.all([
    fetchUkssscCandidates(),
    fetchUkpscCandidates(),
    fetchUpscCandidates(),
    fetchDefenceRojgarFeed(),
  ]);

  // Prioritize Uttarakhand state portals (UKPSC, UKSSSC) first, then UPSC & Defence
  const allCandidates = [...ukpsc, ...uksssc, ...upsc, ...defence];
  const fresh = allCandidates.filter((c) => !isDuplicateCandidate(c, index));

  console.log(
    `Scanned portals -> UKPSC:${ukpsc.length}, UKSSSC:${uksssc.length}, UPSC:${upsc.length}, DefenceFeed:${defence.length} | New/Unposted:${fresh.length}`
  );

  if (DRY_RUN) {
    for (const c of fresh.slice(0, 6)) {
      console.log(`  [DRY-RUN] ${c.board} | ${c.advtNo || '-'} | ${c.rawTitle.slice(0, 90)} | End: ${c.lastDate}`);
    }
    return;
  }

  let created = 0;
  for (const cand of fresh) {
    if (created >= MAX_NEW_JOBS) break;
    try {
      console.log(`Researching notice (${cand.board}): ${cand.rawTitle}`);
      const pdfBase64 = await fetchPdfBase64(cand.pdfUrl);
      console.log(pdfBase64 ? `  Attached official PDF (${Math.round(pdfBase64.length * 0.75 / 1024)} KB)` : '  Using structured portal metadata');

      let article;
      try {
        article = await generateJobArticle(cand, pdfBase64);
      } catch (err) {
        if (pdfBase64) {
          console.warn('Retrying without inline PDF:', err.message);
          article = await generateJobArticle(cand, null);
        } else {
          throw err;
        }
      }

      if (!article?.title || !article?.body) continue;

      const today = new Date().toISOString().slice(0, 10);
      const safeSlug =
        (article.slug || `${cand.board.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-update-${Date.now()}`)
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || `uttarakhand-job-${Date.now()}`;

      const filename = `auto-job-${today}-${safeSlug}.md`;
      const filePath = path.join(POSTS_DIR, filename);
      if (fs.existsSync(filePath)) continue;

      const coverImage = pickLocalCoverImage(cand);
      const frontmatter = [
        '---',
        `title: ${JSON.stringify(article.title)}`,
        `urlSlug: ${JSON.stringify(safeSlug)}`,
        `date: ${JSON.stringify(new Date().toISOString())}`,
        `category: "jobs"`,
        `description: ${JSON.stringify((article.description || '').slice(0, 165))}`,
        `image: ${JSON.stringify(coverImage)}`,
        `thumbnailBadge: ${JSON.stringify(article.thumbnailBadge || 'सरकारी नौकरी')}`,
        `thumbnailHook: ${JSON.stringify(article.thumbnailHook || '')}`,
        `jobBoard: ${JSON.stringify(cand.board)}`,
        `vacancies: ${JSON.stringify(article.vacancies || cand.vacancies)}`,
        `qualification: ${JSON.stringify(article.qualification || 'Check Notification')}`,
        `lastDate: ${JSON.stringify(article.lastDate || cand.lastDate)}`,
        `applyUrl: ${JSON.stringify(cand.applyUrl)}`,
        `youtubeUrl: ""`,
        `instagramUrl: ""`,
        `featured: false`,
        `tags: ${JSON.stringify(Array.isArray(article.tags) ? article.tags.slice(0, 6) : ['Uttarakhand Jobs', cand.board])}`,
        `originalUrl: ${JSON.stringify(cand.sourceUrl || cand.applyUrl)}`,
        '---',
        '',
        article.body.trim(),
        '',
      ].join('\n');

      fs.writeFileSync(filePath, frontmatter, 'utf8');
      index.titles.push(article.title.toLowerCase());
      if (cand.sourceUrl) index.urls.add(cand.sourceUrl);
      if (cand.advtNo) index.advtNos.add(cand.advtNo.toLowerCase());
      console.log('Saved official job post:', filename);
      created++;
    } catch (err) {
      console.error('Failed to process job notice:', err.message);
    }
  }

  console.log(`Done! Published ${created} official job update(s).`);
}

main().catch((err) => {
  console.error('auto-jobs fatal:', err.message);
  process.exit(1);
});
