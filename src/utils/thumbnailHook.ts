export interface ThumbnailOverlayInput {
  category: 'news' | 'blogs' | 'pahadi-food' | 'jobs';
  title: string;
  thumbnailBadge?: string;
  thumbnailHook?: string;
}

export interface ThumbnailOverlayResult {
  showOverlay: boolean;
  badge: string;
  hook: string;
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

function buildAutoHookFromTitle(title: string): string {
  const clean = (title || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

  if (!clean) return '';

  // Keep it crisp for 1.5 - 2 lines on the thumbnail (~72 chars max)
  if (clean.length <= 74) return clean;

  // Prefer breaking cleanly at a natural separator if it yields a strong 1.5-2 line hook
  const parts = clean.split(/\s*[|:—–-]\s*/);
  if (parts[0] && parts[0].length >= 28 && parts[0].length <= 74) {
    return parts[0].trim();
  }

  const sliced = clean.slice(0, 72);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).replace(/[,:;—–-]+$/, '').trim();
  return `${trimmed}…`;
}

export function resolveThumbnailOverlay({
  category,
  title,
  thumbnailBadge = '',
  thumbnailHook = '',
}: ThumbnailOverlayInput): ThumbnailOverlayResult {
  const customHook = (thumbnailHook || '').trim();
  const customBadge = (thumbnailBadge || '').trim();
  const isNewsOrJobs = category === 'news' || category === 'jobs';

  // Always show thumbnail hook overlay on news & jobs posts (with auto fallback if custom hook is empty),
  // and on other categories only when an explicit thumbnailHook was provided.
  if (!customHook && !isNewsOrJobs) {
    return { showOverlay: false, badge: customBadge, hook: '' };
  }

  const hook = customHook || buildAutoHookFromTitle(title);
  if (!hook) {
    return { showOverlay: false, badge: customBadge, hook: '' };
  }

  const badge = customBadge || inferNewsBadge(category, title);
  return {
    showOverlay: true,
    badge,
    hook,
  };
}
