// Renders the default Pullforge card back from the HTML source in this folder.
//
//   node scripts/card-back/render.mjs
//     pullforge-card-back.html → public/assets/card-backs/pullforge_card_back_v2.jpg  (the asset the app serves)
//                              → scripts/card-back/preview/pullforge_card_back.png + mockup.png
//
//   node scripts/card-back/render.mjs --draft
//     draft.html (a copy of pullforge-card-back.html you are iterating on)
//                → scripts/card-back/preview/draft.png + mockup-draft.png   (never touches the live asset)
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const draft = process.argv.includes('--draft');
const here = dirname(fileURLToPath(import.meta.url));
const preview = join(here, 'preview');
const asset = join(here, '..', '..', 'public', 'assets', 'card-backs', 'pullforge_card_back_v2.jpg');
await mkdir(preview, { recursive: true });

const browser = await chromium.launch();
try {
  const open = async (file, width, height) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(pathToFileURL(join(here, file)).href, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    return page;
  };

  const card = await open(draft ? 'draft.html' : 'pullforge-card-back.html', 1000, 1400);
  await card.screenshot({
    path: join(preview, draft ? 'draft.png' : 'pullforge_card_back.png'),
    type: 'png',
  });
  if (!draft) {
    // JPEG keeps the back small enough to be there before the first cards emerge.
    await card.screenshot({ path: asset, type: 'jpeg', quality: 86 });
  }
  await card.close();

  const mockup = await open(draft ? 'mockup-draft.html' : 'mockup.html', 1200, 440);
  await mockup.screenshot({ path: join(preview, draft ? 'mockup-draft.png' : 'mockup.png'), type: 'png' });
  await mockup.close();
} finally {
  await browser.close();
}
console.log(draft ? 'Rendered draft preview (live asset untouched)' : `Rendered ${asset}`);
