export interface ThumbnailOverlayInput {
  category: 'news' | 'blogs' | 'pahadi-food' | 'jobs';
  title: string;
  thumbnailBadge?: string;
  thumbnailHook?: string;
  customThumbnail?: boolean;
  tags?: string[];
}

export interface ThumbnailOverlayResult {
  mode: 'none' | 'news' | 'blog';
  badge: string;
  hook: string;
  blogAccentLine: string;
  blogWhiteLine: string;
  blogChips: string[];
  blogLocation: string;
}

const CITY_MAP: Array<[RegExp, string]> = [
  [/haridwar|हरिद्वार/i, 'Haridwar'],
  [/rishikesh|ऋषिकेश/i, 'Rishikesh'],
  [/nainital|नैनीताल/i, 'Nainital'],
  [/mussoorie|मसूरी/i, 'Mussoorie'],
  [/dehradun|देहरादून/i, 'Dehradun'],
  [/tehri|टिहरी|dobra\s*chanti/i, 'Tehri Garhwal'],
  [/kedarnath|केदारनाथ/i, 'Kedarnath'],
  [/badrinath|बद्रीनाथ/i, 'Badrinath'],
  [/almora|अल्मोड़ा/i, 'Almora'],
  [/pithoragarh|पिथौरागढ़/i, 'Pithoragarh'],
  [/chamoli|चमोली|auli|औली/i, 'Chamoli'],
  [/uttarkashi|उत्तरकाशी|gangotri/i, 'Uttarkashi'],
  [/chopta|चोपता/i, 'Chopta'],
  [/champawat|चंपावत|tanakpur/i, 'Champawat'],
];

function detectCity(text: string): string {
  for (const [re, city] of CITY_MAP) {
    if (re.test(text)) return city;
  }
  return '';
}

function inferNewsBadge(category: ThumbnailOverlayInput['category'], title: string): string {
  if (category === 'jobs') return 'सरकारी नौकरी';
  const t = (title || '').toLowerCase();
  if (/राशिफल|rashifal|राजयोग|पंचांग|ग्रह/.test(t)) return 'आज का राशिफल';
  if (/भर्ती|नौकरी|uksssc|ukpsc|upsc|अग्निवीर|agniveer|vacancy|रोजगार/.test(t)) return 'सरकारी नौकरी';
  if (/मौसम|बारिश|बर्फबारी|शीतलहर|ओलावृष्टि|weather|rain|snowfall|fog|imd/.test(t)) return 'मौसम अलर्ट';
  if (/धामी|कांग्रेस|भाजपा|bjp|congress|राहुल|मोदी|सियास|चुनाव|विधानसभा|सदन|politics|सरकार|मंत्री/.test(t)) return 'सियासी हलचल';
  if (/वायरल|वीडियो|viral|video/.test(t)) return 'वायरल खबर';
  if (/हादसा|शव|मौत|पुलिस|जांच|घोटाला|हंगामा|हड़कंप|सनसनी|accident|police|fraud/.test(t)) return 'उत्तराखंड अलर्ट';
  return 'बड़ी खबर';
}

function inferBlogBadge(title: string, city: string): string {
  const t = (title || '').toLowerCase();
  const loc = city ? city.toUpperCase() : 'UTTARAKHAND';
  if (/trek|treks|hike|hiking/.test(t)) return `HIMALAYAN TREKS • ${loc}`;
  if (/school|college|btech|engineering|campus|education/.test(t)) return `EDUCATION GUIDE • ${loc}`;
  if (/history|heritage|culture|temple|kedarnath|story/.test(t)) return `HERITAGE & STORIES • ${loc}`;
  if (/place|visit|travel|guide|bridge|lake|tour|trip/.test(t)) return `TRAVEL GUIDE • ${loc}`;
  return `UTTARAKHAND • ${loc}`;
}

function buildAutoHookFromTitle(title: string): string {
  const clean = (title || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

  if (!clean) return '';
  if (clean.length <= 74) return clean;

  const parts = clean.split(/\s*[|:—–-]\s*/);
  if (parts[0] && parts[0].length >= 28 && parts[0].length <= 74) {
    return parts[0].trim();
  }

  const sliced = clean.slice(0, 72);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).replace(/[,:;—–-]+$/, '').trim();
  return `${trimmed}…`;
}

function buildBlogHeadlineLines(source: string): { accent: string; white: string } {
  // Strip parenthetical Hindi/subtitle clutter for ultra-clean magazine display typography
  let clean = (source || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s*[|:—–]\s*(Complete|Full|Ultimate)?\s*(Travel\s*Guide|Guide|202\d).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) clean = (source || '').trim();
  if (clean.length > 54) {
    const sliced = clean.slice(0, 52);
    const sp = sliced.lastIndexOf(' ');
    clean = (sp > 24 ? sliced.slice(0, sp) : sliced).replace(/[,:;—–-]+$/, '').trim();
  }

  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    return { accent: clean, white: 'Uttarakhand Guide' };
  }

  // Split roughly 45%-55% so Line 1 is punchy gold and Line 2 is crisp white
  const splitIdx = Math.max(2, Math.ceil(words.length * 0.5));
  return {
    accent: words.slice(0, splitIdx).join(' '),
    white: words.slice(splitIdx).join(' '),
  };
}

function pickBlogChips(tags: string[] = [], title = ''): string[] {
  const cleaned = tags
    .map((t) => String(t).replace(/^#+/, '').trim())
    .filter((t) => t.length >= 3 && t.length <= 22 && !/^all about uttarakhand$/i.test(t));

  const unique: string[] = [];
  for (const tag of cleaned) {
    if (!unique.some((u) => u.toLowerCase() === tag.toLowerCase())) {
      unique.push(tag);
    }
    if (unique.length >= 2) break;
  }

  if (unique.length >= 2) return unique;

  const t = title.toLowerCase();
  if (/trek/.test(t)) return ['Himalayan Trails', 'Best Season'];
  if (/school|college|btech|campus/.test(t)) return ['Top Ranked', 'Complete Guide'];
  if (/history|heritage/.test(t)) return ['Devbhumi Heritage', 'Complete Story'];
  return ['Must Visit', 'Complete Guide'];
}

export function resolveThumbnailOverlay({
  category,
  title,
  thumbnailBadge = '',
  thumbnailHook = '',
  customThumbnail = false,
  tags = [],
}: ThumbnailOverlayInput): ThumbnailOverlayResult {
  const empty: ThumbnailOverlayResult = {
    mode: 'none',
    badge: '',
    hook: '',
    blogAccentLine: '',
    blogWhiteLine: '',
    blogChips: [],
    blogLocation: '',
  };

  if (customThumbnail) {
    return empty;
  }

  const customHook = (thumbnailHook || '').trim();
  const customBadge = (thumbnailBadge || '').trim();

  // 1. Stylish Editorial Travel-Magazine Overlay for Blogs
  if (category === 'blogs') {
    const city = detectCity(`${title} ${tags.join(' ')}`);
    const displaySource = customHook || title;
    const { accent, white } = buildBlogHeadlineLines(displaySource);
    const badge = customBadge || inferBlogBadge(title, city);
    const chips = pickBlogChips(tags, title);
    const location = city ? `${city}, Uttarakhand` : 'Uttarakhand';

    return {
      mode: 'blog',
      badge,
      hook: displaySource,
      blogAccentLine: accent,
      blogWhiteLine: white,
      blogChips: chips,
      blogLocation: location,
    };
  }

  // 2. High-CTR TV-News Overlay for News & Jobs (or any post with explicit thumbnailHook)
  const isNewsOrJobs = category === 'news' || category === 'jobs';
  if (!customHook && !isNewsOrJobs) {
    return empty;
  }

  const hook = customHook || buildAutoHookFromTitle(title);
  if (!hook) return empty;

  const badge = customBadge || inferNewsBadge(category, title);
  return {
    ...empty,
    mode: 'news',
    badge,
    hook,
  };
}
