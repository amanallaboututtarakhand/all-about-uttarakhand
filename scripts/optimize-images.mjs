import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Fail-safe wrapper: NEVER allow image optimization to break website deployment
async function run() {
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    console.log('[optimize-images] sharp not available — skipping image optimization safely.');
    return;
  }

  const distDir = fileURLToPath(new URL('../dist', import.meta.url));
  const uploadsDir = path.join(distDir, 'uploads');
  if (!fs.existsSync(uploadsDir)) return;

  const MAX_WIDTH = 1600; // Full HD+ crispness for desktop & Retina mobile
  const SKIP_UNDER_BYTES = 320 * 1024; // Leave images <= 320 KB completely untouched
  const urlReplacements = new Map(); // originalUrl -> optimizedWebpUrl

  function walkFiles(dir) {
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkFiles(full));
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
    return results;
  }

  const files = walkFiles(uploadsDir);
  let optimizedCount = 0;
  let savedBytes = 0;

  for (const filePath of files) {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size <= SKIP_UNDER_BYTES) continue;

      const ext = path.extname(filePath).toLowerCase();
      // Never touch vector SVGs or animated GIFs
      if (!ext || ext === '.svg' || ext === '.gif' || ext === '.gitkeep') continue;

      const inputBuf = fs.readFileSync(filePath);
      const relFromDist = '/' + path.relative(distDir, filePath).split(path.sep).join('/');

      if (ext === '.jpg' || ext === '.jpeg' || ext === '.jfif') {
        const outBuf = await sharp(inputBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: MAX_WIDTH, withoutEnlargement: true })
          .jpeg({ quality: 88, mozjpeg: true, progressive: true })
          .toBuffer();

        if (outBuf.length < stat.size) {
          fs.writeFileSync(filePath, outBuf);
          savedBytes += stat.size - outBuf.length;
          optimizedCount++;
          console.log(
            `[optimize-images] JPG ${relFromDist}: ${(stat.size / 1024).toFixed(0)}KB -> ${(outBuf.length / 1024).toFixed(0)}KB`
          );
        }
      } else if (ext === '.webp') {
        const outBuf = await sharp(inputBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: MAX_WIDTH, withoutEnlargement: true })
          .webp({ quality: 88, effort: 4 })
          .toBuffer();

        if (outBuf.length < stat.size) {
          fs.writeFileSync(filePath, outBuf);
          savedBytes += stat.size - outBuf.length;
          optimizedCount++;
          console.log(
            `[optimize-images] WEBP ${relFromDist}: ${(stat.size / 1024).toFixed(0)}KB -> ${(outBuf.length / 1024).toFixed(0)}KB`
          );
        }
      } else if (ext === '.avif') {
        const outBuf = await sharp(inputBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: MAX_WIDTH, withoutEnlargement: true })
          .avif({ quality: 82, effort: 4 })
          .toBuffer();

        if (outBuf.length < stat.size) {
          fs.writeFileSync(filePath, outBuf);
          savedBytes += stat.size - outBuf.length;
          optimizedCount++;
          console.log(
            `[optimize-images] AVIF ${relFromDist}: ${(stat.size / 1024).toFixed(0)}KB -> ${(outBuf.length / 1024).toFixed(0)}KB`
          );
        }
      } else if (ext === '.png' || ext === '.bmp' || ext === '.tif' || ext === '.tiff') {
        // 1. Create ultra-crisp Full HD WebP version for instant page rendering
        const webpBuf = await sharp(inputBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: MAX_WIDTH, withoutEnlargement: true })
          .webp({ quality: 90, effort: 4 })
          .toBuffer();

        if (webpBuf.length < stat.size) {
          const webpPath = `${filePath}.webp`;
          fs.writeFileSync(webpPath, webpBuf);
          urlReplacements.set(relFromDist, `${relFromDist}.webp`);
          // Also handle URL-encoded path variants if filename contains spaces
          const encodedRel = relFromDist
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          if (encodedRel !== relFromDist) {
            urlReplacements.set(encodedRel, `${encodedRel}.webp`);
          }
          savedBytes += stat.size - webpBuf.length;
          optimizedCount++;
          console.log(
            `[optimize-images] ${ext.toUpperCase()}->WEBP ${relFromDist}: ${(stat.size / 1024).toFixed(0)}KB -> ${(webpBuf.length / 1024).toFixed(0)}KB`
          );
        }

        // 2. Also optimize the original PNG fallback in-place (for WhatsApp/social og:image crawlers)
        if (ext === '.png') {
          const pngFallback = await sharp(inputBuf, { failOn: 'none' })
            .rotate()
            .resize({ width: 1200, withoutEnlargement: true })
            .png({ compressionLevel: 9, palette: true, quality: 90 })
            .toBuffer();
          if (pngFallback.length < stat.size) {
            fs.writeFileSync(filePath, pngFallback);
          }
        }
      }
    } catch (err) {
      // Never fail build on an unexpected or non-standard image file
      console.warn(`[optimize-images] Skipped ${path.basename(filePath)} safely:`, err?.message || err);
    }
  }

  // Update <img> and <link rel="preload" as="image"> references in built HTML files for heavy PNG->WebP upgrades
  if (urlReplacements.size > 0) {
    const htmlFiles = walkFiles(distDir).filter((f) => f.endsWith('.html'));
    for (const htmlFile of htmlFiles) {
      try {
        let html = fs.readFileSync(htmlFile, 'utf8');
        let changed = false;
        for (const [origUrl, webpUrl] of urlReplacements.entries()) {
          const escaped = origUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          // Replace inside <img ... src="..."> and <link rel="preload" as="image" href="..."> while keeping og:image intact
          const updated = html
            .replace(new RegExp(`(<img\\b[^>]*?\\bsrc=["'])${escaped}(["'])`, 'gi'), `$1${webpUrl}$2`)
            .replace(new RegExp(`(<link\\b[^>]*?\\bhref=["'])${escaped}(["'])`, 'gi'), `$1${webpUrl}$2`);
          if (updated !== html) {
            html = updated;
            changed = true;
          }
        }
        if (changed) {
          fs.writeFileSync(htmlFile, html, 'utf8');
        }
      } catch (err) {
        console.warn(`[optimize-images] HTML update skipped for ${htmlFile}:`, err?.message || err);
      }
    }
  }

  if (optimizedCount > 0) {
    console.log(
      `[optimize-images] Done! Optimized ${optimizedCount} heavy image(s), saved ${(savedBytes / (1024 * 1024)).toFixed(2)} MB.`
    );
  } else {
    console.log('[optimize-images] All uploaded images are already fast & lightweight.');
  }
}

run().catch((err) => {
  console.warn('[optimize-images] Non-fatal error (continuing deploy safely):', err?.message || err);
  process.exit(0);
});
