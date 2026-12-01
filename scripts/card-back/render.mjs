// Renders the default Pullforge card back from the HTML source in this folder.
// Usage: node scripts/card-back/render.mjs
//   → public/assets/card-backs/pullforge_card_back.jpg   (the asset the app serves)
//   → scripts/card-back/preview/*.png                    (lossless copy + before/after mockup)
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const preview = join(here, 'preview');
const asset = join(here, '..', '..', 'public', 'assets', 'card-backs', 'pullforge_card_back.jpg');
await mkdir(preview, { recursive: true });

const browser = await chromium.launch();
try {
  const open = async (file, width, height) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(pathToFileURL(join(here, file)).href, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    return page;
  };

  const card = await open('pullforge-card-back.html', 1000, 1400);
  await card.screenshot({ path: join(preview, 'pullforge_card_back.png'), type: 'png' });
  // JPEG keeps the back small enough to be there before the first cards emerge.
  await card.screenshot({ path: asset, type: 'jpeg', quality: 90 });
  await card.close();

  const mockup = await open('mockup.html', 1200, 440);
  await mockup.screenshot({ path: join(preview, 'mockup.png'), type: 'png' });
  await mockup.close();
} finally {
  await browser.close();
}
console.log('Rendered', asset);
