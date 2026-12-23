/** Drives the built page in Chrome. Run `npm run build` first; set CHROME to override the browser path. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, test } from 'node:test';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { checkCertificate, generate, solve } from '../src/core/index.ts';

const PAGE = new URL('../dist/index.html', import.meta.url).href;
const CHROME = process.env['CHROME'] ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));

let browser: Browser;
before(async () => {
  assert.ok(CHROME, 'Chrome not found; set CHROME');
  browser = await puppeteer.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
after(() => browser?.close());

const text = (page: Page, selector: string): Promise<string> => page.$eval(selector, (e) => e.textContent ?? '');
const notches = (page: Page): Promise<number[]> =>
  page.$$eval('#boards input', (all) => all.map((i) => Number((i as HTMLInputElement).value)));
const made = (page: Page) => page.waitForFunction(() => /box opens in/.test(document.querySelector('#status')!.textContent!), { timeout: 60_000 });
const slide = (page: Page, panel: number, to: number): Promise<void> => page.$$eval('#boards input', (all, p, t) => {
  const input = all[p as number] as HTMLInputElement;
  input.value = String(t);
  input.dispatchEvent(new Event('input'));
}, panel, to);

async function open(hash: string, size = { width: 1200, height: 800 }, setup?: (p: Page) => Promise<unknown>) {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewport(size);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await setup?.(page);
  await page.goto(PAGE + hash);
  await made(page);
  return { page, errors };
}

test('the page shows the same box as the core library, and its own solution opens it', async () => {
  const { page, errors } = await open('#name=Ada&level=trinket');
  const { design } = generate('Ada', 'trinket');
  const solution = solve(design);
  assert.match(await text(page, '#tally'), new RegExp(`${solution.fewest} is the fewest`));
  for (const m of solution.path) await slide(page, m.panel, m.to);
  assert.equal(await text(page, '#status'), `Open in ${solution.fewest} moves. Nobody can do it in fewer.`);
  await page.click('#undo');
  assert.equal((await notches(page))[4], solution.path.at(-1)!.from);
  await page.click('#reset');
  assert.deepEqual(await notches(page), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a blocked board stops short and says why', async () => {
  const { page } = await open('#name=Ada&level=vault');
  const { design } = generate('Ada', 'vault');
  await slide(page, 4, design.notches[4]! - 1);
  assert.notEqual((await notches(page))[4], design.notches[4]! - 1);
  assert.match(await text(page, '#status'), /A catch holds the lid/);
  await page.close();
});

test('hints and self-opening finish the box, and say help was used', async () => {
  const { page } = await open('#name=Ada&level=trinket');
  await page.click('#hint');
  assert.match(await text(page, '#status'), /Slide the .+ to notch \d of \d\. 12 moves to go\./);
  await page.click('#auto');
  await page.waitForFunction(() => /Open, with some help/.test(document.querySelector('#status')!.textContent!), { timeout: 30_000 });
  await page.close();
});

test('dragging on the box slides a board; dragging beside it only turns the view', async () => {
  const { page } = await open('#name=Ben&level=keepsake');
  const box = (await (await page.$('#box'))!.boundingBox())!;
  const drag = async (x: number, y: number, dx: number, dy: number): Promise<void> => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    await page.mouse.up();
  };
  await drag(box.x + 12, box.y + 12, 60, 30);
  await drag(box.x + 72, box.y + 42, -60, -30);
  assert.deepEqual(await notches(page), [0, 0, 0, 0, 0, 0]);

  // The front board slides vertically, shows right of centre, and is free to move in this box.
  const { design } = generate('Ben', 'keepsake');
  const x = box.x + box.width * 0.58;
  const y = box.y + box.height * 0.55;
  await drag(x, y, 0, -design.signs[3]! * 260);
  const after = await notches(page);
  const before = [0, 0, 0, 0, 0, 0];
  assert.ok(after[3]! > 0, `front board did not move: ${after}`);
  assert.deepEqual(after.with(3, 0), before);
  assert.match(await text(page, '#tally'), /^1 made/);
  await drag(x, y, 0, design.signs[3]! * 300);
  assert.deepEqual(await notches(page), before);
  assert.match(await text(page, '#tally'), /^0 made/);
  await page.close();
});

test('typing a name makes its box, updates the link, and the link makes it again', async () => {
  const { page } = await open('');
  await page.$eval('#name', (e) => { (e as HTMLInputElement).value = ''; });
  await page.type('#name', 'Σταμάτης <b>&');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Σταμάτης <b>&’s box'), { timeout: 60_000 });
  assert.equal(await page.$('#status b'), null);
  const link = page.url();
  const mechanism = await text(page, '#facts');
  await page.close();
  const again = await open(link.slice(link.indexOf('#')));
  assert.equal(await text(again.page, '#facts'), mechanism);
  await again.page.close();
});

test('the downloaded proof passes the checker', async () => {
  const { page } = await open('#name=Ada&level=heirloom', undefined, (p) => p.evaluateOnNewDocument(() => {
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      if (b instanceof Blob && b.type === 'application/json') void b.text().then((t) => { (globalThis as any).proof = t; });
      return real(b);
    };
  }));
  await page.click('#download');
  const proof = await (await page.waitForFunction(() => (globalThis as any).proof)).jsonValue();
  const cert = JSON.parse(proof as string);
  assert.equal(cert.name, 'Ada');
  assert.ok(checkCertificate(cert).valid);
  await page.close();
});

test('without workers or WebGL the box can still be made and played', async () => {
  const { page } = await open('#name=Ada&level=trinket', undefined, (p) => p.evaluateOnNewDocument(() => {
    (globalThis as any).Worker = class { constructor() { throw new Error('blocked'); } };
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply: (f, self, args) => (String(args[0]).startsWith('webgl') ? null : Reflect.apply(f, self, args)),
    });
  }));
  assert.match(await text(page, '.no-3d'), /cannot draw/);
  for (const m of solve(generate('Ada', 'trinket').design).path) await slide(page, m.panel, m.to);
  assert.match(await text(page, '#status'), /^Open in 12 moves/);
  await page.close();
});

test('nothing overflows sideways, from small phones to desktop, even with a long name', async () => {
  for (const width of [320, 390, 768, 900, 1440]) {
    const { page } = await open(`#name=${'W'.repeat(40)}&level=keepsake`, { width, height: 800 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 0, `${width}px wide: ${over}px too wide`);
    await page.close();
  }
});
