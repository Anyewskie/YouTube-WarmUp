// Loads dist/ into Chromium. Usage: CHROMIUM_PATH=<path> node tests/e2e.mjs <feed|video|comments|live|shorts>
// Chrome itself ignores --load-extension, so this needs Chromium or Chrome for Testing.
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const suite = process.argv[2] ?? 'feed';
const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'test-output');
await mkdir(shots, { recursive: true });
const profile = await mkdtemp(join(process.env.TEST_TEMP || tmpdir(), 'yba-'));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROMIUM_PATH, headless: true, viewport: { width: 1200, height: 800 },
  args: [`--disable-extensions-except=${join(root, 'dist')}`, `--load-extension=${join(root, 'dist')}`, '--mute-audio'],
});
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const extension = `chrome-extension://${new URL(worker.url()).host}`;
if (!['live', 'shorts'].includes(suite)) {
  const html = await readFile(join(root, 'tests/fake-youtube.html'), 'utf8');
  await context.route('https://www.youtube.com/**', (route) => route.fulfill({ contentType: 'text/html', body: html }));
}

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const value = await test().catch(() => null); if (value) return value; }
  return null;
}
const live = () => worker.evaluate(() => chrome.storage.session.get(['session', 'workerLog', 'pageLog']));
const session = async () => (await live()).session ?? null;
const logs = async () => { const l = await live(); return [...(l.workerLog ?? []), ...(l.pageLog ?? [])].sort((a, b) => a.at - b.at).map((e) => e.text); };
const configure = (settings) => worker.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);

async function openYouTube(path) {
  const page = await context.newPage();
  await page.goto(`https://www.youtube.com${path}`, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  return page;
}
/** Opens the popup as a page and points it at the YouTube tab, which is what a real popup sees as active. */
async function openPopup() {
  const tab = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.youtube.com/*' }))[0] ?? null);
  const popup = await context.newPage();
  popup.on('pageerror', (e) => check('popup has no script errors', false, e.message));
  await popup.setViewportSize({ width: 360, height: 560 });
  await popup.addInitScript((t) => { chrome.tabs.query = async () => (t ? [t] : []); }, tab);
  await popup.goto(`${extension}/popup.html`);
  return popup;
}
const y = (page) => page.evaluate(() => scrollY);
const quick = { durationMin: 5, distancePct: 50, speed: 3000, pauseSec: 1, variationPct: 0, watchMinSec: 5, watchMaxSec: 5, shortMaxSec: 20, quickSkipPct: 0, autoAdvance: true, likePromptPct: 0 };

const suites = {
  async feed() {
    await configure({ ...quick, variationPct: 100 });
    const page = await openYouTube('/');
    const popup = await openPopup();
    check('idle popup shows the configured time', (await popup.textContent('#clock')) === '5:00');
    await popup.waitForFunction(() => !document.querySelector('#home').disabled);
    check('the bundled font loads', await popup.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.includes('Geist') && f.status === 'loaded') && getComputedStyle(document.body).fontFamily.includes('Geist'); }));
    await popup.screenshot({ path: join(shots, 'idle.png') });
    await popup.click('#start');
    check('start scrolls the homepage', await until(async () => (await y(page)) > 300));
    const scrolls = async () => (await logs()).filter((t) => t.startsWith('Scrolled')).map((t) => Number(/\d+/.exec(t)[0]));
    await until(async () => (await scrolls()).length >= 5, 30000);
    const steps = await scrolls();
    check('steps are random', steps.length > 2 && new Set(steps).size >= steps.length - 1, steps.join(', '));
    await popup.click('#tab-log');
    await wait(300);
    await popup.screenshot({ path: join(shots, 'running.png') });

    await popup.click('#pause');
    await wait(150);
    let from = await y(page); const left = await popup.textContent('#clock');
    await wait(2500);
    check('pause freezes scrolling and the clock', from === await y(page) && left === await popup.textContent('#clock'), left);

    await configure(quick);
    for (let i = 0; i < 4; i++) { await popup.click('#resume'); await popup.waitForSelector('#pause:visible'); await popup.click('#pause'); await popup.waitForSelector('#resume:visible'); }
    await popup.click('#resume');
    await wait(300);
    const before = (await logs()).length;
    await wait(5000);
    const added = (await logs()).length - before;
    check('repeated resume leaves one loop', added >= 3 && added <= 5, `${added} steps in 5 s`);

    await page.reload();
    check('a page refresh continues the session', (await session())?.phase === 'running' && await until(async () => (await y(page)) > 300));

    await configure({ ...quick, speed: 200, distancePct: 150 });
    await until(async () => { const a = await y(page); await wait(80); return a !== await y(page); });
    await popup.click('#stop');
    await wait(150);
    from = await y(page);
    await wait(2500);
    check('stop ends a scroll in progress', from === await y(page) && await session() === null);

    await configure(quick);
    await popup.click('#start');
    await until(session);
    await worker.evaluate(async () => { const { session: s } = await chrome.storage.session.get('session'); await chrome.storage.session.set({ session: { ...s, endsAt: Date.now() + 1500 } }); });
    check('the session ends when time is up', await until(async () => await session() === null, 4000) && (await logs()).includes('Time is up. Session ended'));
    from = await y(page); await wait(2000);
    check('nothing scrolls after time is up', from === await y(page));

    await page.goto('https://www.youtube.com/results?search_query=short_page');
    await popup.waitForFunction(() => !document.querySelector('#home').disabled);
    await popup.click('#start');
    check('a page that cannot scroll pauses the session', await until(async () => (await session())?.phase === 'paused', 15000), (await logs()).at(-1));
    await page.close();
    check('closing the tab ends the session', await until(async () => await session() === null));
  },

  async video() {
    await configure(quick);
    const page = await openYouTube('/results?search_query=cats');
    const popup = await openPopup();
    await popup.waitForFunction(() => !document.querySelector('#home').disabled);
    await popup.click('#tab-videos');
    await popup.waitForSelector('#videos button');
    const titles = await popup.$$eval('#videos button', (b) => b.map((e) => e.textContent));
    check('list shows videos on screen without ads', titles.includes('Video number 0') && !titles.includes('Video number 1'), `${titles.length} listed`);
    await popup.screenshot({ path: join(shots, 'videos.png') });

    await popup.click('#start');
    await until(async () => (await y(page)) > 300);
    await popup.click('#refresh');
    await popup.click('#random');
    check('random pick opens a video', await until(async () => /watch|shorts/.test(page.url())), page.url());
    await page.evaluate(() => go('/results?search_query=cats'));
    await until(async () => (await popup.isDisabled('#like')));
    await page.evaluate(() => document.querySelector('a[href^="/watch"]').click());
    const began = Date.now();
    check('returns to the feed after the watch time', await until(async () => page.url().includes('/results'), 12000), `${((Date.now() - began) / 1000).toFixed(1)} s for a 5 s watch`);
    check('no like happened by itself', await page.evaluate(() => likeClicks) === 0);

    await configure({ ...quick, watchMinSec: 60, watchMaxSec: 60 });
    await page.evaluate(() => go('/watch?v=vid00000020'));
    await popup.waitForFunction(() => document.querySelector('#toggle-label').textContent === 'Pause');
    await popup.click('#toggle');
    check('popup pauses the video', await until(() => page.evaluate(() => document.querySelector('video').paused)));
    await popup.click('#toggle');
    check('popup plays the video', await until(() => page.evaluate(() => !document.querySelector('video').paused)));
    await popup.click('#like');
    await popup.waitForSelector('#confirm:visible');
    await wait(400);
    await popup.screenshot({ path: join(shots, 'confirm.png') });
    check('like waits for confirmation', await page.evaluate(() => likeClicks) === 0);
    await popup.click('#like-no');
    await wait(300);
    check('declining does not like', await page.evaluate(() => likeClicks) === 0);
    await popup.click('#like');
    await popup.click('#like-yes');
    check('confirming likes once', await until(async () => (await logs()).includes('You liked this video')) && await page.evaluate(() => likeClicks) === 1);
    check('a liked video cannot be liked again', await until(() => popup.isDisabled('#like')));
    await popup.click('#skip');
    check('skip opens the next video', await until(async () => page.url().endsWith('vid00000021')));

    await configure({ ...quick, shortMaxSec: 16, likePromptPct: 100 });
    await page.evaluate(() => { likeClicks = 0; go('/shorts/vid00000030'); });
    check('random prompt asks on a Short', await until(async () => popup.isVisible('#confirm'), 14000));
    check('toolbar badge shows the question', await until(async () => await worker.evaluate(() => chrome.action.getBadgeText({})) === '?'));
    check('Shorts advance by themselves', await until(async () => page.url().endsWith('vid00000031'), 18000));
    check('an unanswered prompt never likes', await page.evaluate(() => likeClicks) === 0 && await until(async () => await worker.evaluate(() => chrome.action.getBadgeText({})) === ''));
    await page.evaluate(() => go('/shorts/vid00000030'));
    await popup.waitForFunction(() => document.querySelector('#toggle-label').textContent === 'Pause');
    await popup.click('#skip');
    check('skip retries until the next Short is ready', await until(async () => page.url().endsWith('vid00000031'), 5000));
    await configure({ ...quick, quickSkipPct: 100 });
    await popup.click('#shorts');
    check('Shorts button opens Shorts', await until(async () => page.url().endsWith('vid00000050')));
    const arrived = Date.now();
    check('a Short can be left after about 2 seconds', await until(async () => page.url().endsWith('vid00000051')), `${((Date.now() - arrived) / 1000).toFixed(1)} s`);
    await configure({ ...quick, shortMaxSec: 5 });
    let since = Date.now();
    await page.evaluate(() => go('/shorts/vid00000070'));
    check('a Short never passes the limit', await until(async () => page.url().endsWith('vid00000071'), 5000), `${((Date.now() - since) / 1000).toFixed(1)} s of 5 s`);
    await configure(quick);
    since = Date.now();
    await page.evaluate(() => go('/shorts/vid00000060'));
    check('an ad between Shorts is scrolled past', await until(async () => page.url().endsWith('vid00000061'), 4500) && (await logs()).includes('Ad, scrolling past'), `${((Date.now() - since) / 1000).toFixed(1)} s`);
    await wait(3500);
    check('the Short after an ad is watched', page.url().endsWith('vid00000061') && (await logs()).filter((t) => t.startsWith('Ad,')).length === 1);
    await page.evaluate(() => go('/shorts/vid00000064'));
    check('an ad with only a badge is scrolled past', await until(async () => page.url().endsWith('vid00000065'), 4500));
    await page.evaluate(() => go('/shorts/vid00000031'));
    await popup.click('#stop');
    await wait(7000);
    check('stop ends watching too', page.url().endsWith('vid00000031'));
    await popup.click('#home');
    check('home works without a session', await until(async () => new URL(page.url()).pathname === '/'));
    await popup.click('#back');
    check('back works without a session', await until(async () => page.url().includes('/shorts/')));
  },

  async comments() {
    await configure({ ...quick, watchMinSec: 12, watchMaxSec: 12 });
    const page = await openYouTube('/');
    const popup = await openPopup();
    await popup.waitForFunction(() => !document.querySelector('#home').disabled);
    check('comments button is off without a video', await popup.isDisabled('#comments'));
    await popup.click('#start');
    await page.evaluate(() => go('/watch?v=vid00000004'));
    const opened = Date.now();
    await wait(2500);
    check('comments never open by themselves', await y(page) === 0);
    await popup.click('#comments');
    const top = () => page.evaluate(() => document.querySelector('ytd-comments').getBoundingClientRect().top);
    check('button scrolls to the comments', await until(async () => await top() < 100));
    check('then scrolls through them', await until(async () => await top() < -200));
    await wait(300);
    await popup.screenshot({ path: join(shots, 'comments.png') });
    await wait(Math.max(3500, opened + 15_000 - Date.now())); // Well past the watch time.
    check('the video stays open while reading', page.url().endsWith('vid00000004'));
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -50);
    check('scrolling yourself stops it', await until(async () => await popup.getAttribute('#comments', 'aria-pressed') === 'false', 2000));
    check('the session then moves on', await until(async () => new URL(page.url()).pathname === '/'));

    await configure({ ...quick, watchMinSec: 300, watchMaxSec: 300 });
    await page.evaluate(() => go('/watch?v=vid00000008'));
    await popup.waitForFunction(() => !document.querySelector('#comments').disabled);
    await popup.click('#comments');
    check('stops at the last comment, not the page end', await until(async () => (await logs()).includes('Reached the end of the comments'), 30000) &&
      await page.evaluate(() => Math.abs([...document.querySelectorAll('ytd-comment-thread-renderer')].at(-1).getBoundingClientRect().bottom - innerHeight) < 3));

    check('waits for comments that load slowly', await page.evaluate(() => document.querySelectorAll('ytd-comment-thread-renderer').length) === 25);

    await page.evaluate(() => go('/shorts/vid00000040'));
    await popup.waitForFunction(() => !document.querySelector('#comments').disabled);
    await popup.click('#comments');
    const panel = () => page.evaluate(() => document.querySelector('#panel').scrollTop);
    check('scrolls the comments panel of a Short', await until(async () => await panel() > 200));
    await popup.click('#stop');
    await wait(150);
    const from = await panel();
    await wait(2500);
    check('stop ends reading', from === await panel() && await popup.getAttribute('#comments', 'aria-pressed') === 'false');
    check('reading liked nothing', await page.evaluate(() => likeClicks + commentLikes) === 0);
    await popup.click('#like');
    await popup.click('#like-yes');
    check('like presses the video, never a comment', await until(() => page.evaluate(() => likeClicks === 1 && commentLikes === 0)));
  },

  async live() {
    await configure({ ...quick, variationPct: 50 });
    const page = await openYouTube('/results?search_query=nature+documentary');
    await page.waitForSelector('ytd-video-renderer, yt-lockup-view-model', { timeout: 20000 }).catch(() => undefined);
    console.log('     page:', page.url(), '|', await page.title());
    const popup = await openPopup();
    await popup.waitForFunction(() => !document.querySelector('#home').disabled);
    await popup.click('#start');
    check('scrolls real search results', await until(async () => (await y(page)) > 500, 25000), `at ${await y(page)} px`);
    await popup.click('#tab-videos');
    await popup.waitForSelector('#videos button', { timeout: 8000 }).catch(() => undefined);
    const titles = await popup.$$eval('#videos button', (b) => b.map((e) => e.textContent));
    check('lists real videos', titles.length > 0, titles.slice(0, 3).join(' | '));
    await popup.click('#pause');
    if (titles.length) {
      await popup.click('#refresh'); await wait(300);
      await popup.click('#videos button');
      check('opens a real video in place', await until(async () => /\/(watch|shorts)/.test(page.url())), page.url());
      await wait(4000);
      check('finds the real like button and player', await page.evaluate(() => ({
        like: !!document.querySelector('like-button-view-model button, #segmented-like-button button, #like-button button'),
        next: !!document.querySelector('#movie_player .ytp-next-button, #navigation-button-down button'),
        video: !!document.querySelector('#movie_player video, #shorts-player video, ytd-reel-video-renderer video') })).then((r) => { console.log('     found:', JSON.stringify(r)); return r.like && r.video && r.next; }));
      await popup.click('#comments');
      const seen = () => page.evaluate(() => [...document.querySelectorAll('ytd-comment-thread-renderer')].filter((e) => e.checkVisibility())[0]?.getBoundingClientRect().top ?? null);
      check('scrolls real comments', await until(async () => { const top = await seen(); return top !== null && top < -100; }, 65000), `${(await logs()).at(-1)}, ${await page.evaluate(() => document.querySelectorAll('ytd-comments#comments ytd-comment-thread-renderer').length)} comments loaded`);
      await popup.click('#comments');
      await popup.click('#back');
      check('back returns to the real results', await until(async () => page.url().includes('/results')));
    }
  },

  async shorts() {
    await configure({ ...quick, variationPct: 50 });
    const page = await openYouTube('/shorts/');
    const popup = await openPopup();
    await page.goto('https://www.youtube.com/shorts/', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await until(async () => /\/shorts\/[\w-]{11}/.test(page.url()), 20000);
    await wait(3000);
    const short = page.url();
    if (/\/shorts\/[\w-]{11}/.test(short)) {
      await popup.waitForFunction(() => !document.querySelector('#skip').disabled, null, { timeout: 8000 }).catch(() => undefined);
      await popup.click('#skip', { timeout: 3000 }).catch(() => undefined);
      check('skips a real Short', await until(async () => page.url() !== short), `${short} to ${page.url()}`);
    } else check('real Shorts opened', false, short);
    await popup.waitForFunction(() => !document.querySelector('#comments').disabled, null, { timeout: 8000 }).catch(() => undefined);
    await popup.click('#comments', { timeout: 3000 }).catch(() => undefined);
    check('opens and scrolls real Shorts comments', await until(() => page.evaluate(() => { const c = [...document.querySelectorAll('ytd-comment-thread-renderer')].filter((e) => e.checkVisibility()); return c.length > 0 && c[0].getBoundingClientRect().top < 150; }), 45000), `${page.url()} ${(await logs()).at(-1)}`);
    await page.screenshot({ path: join(shots, 'live.png') });

    await configure({ ...quick, quickSkipPct: 50, shortMaxSec: 8 });
    await popup.click('#start');
    await popup.click('#shorts');
    const seen = new Map();
    await until(async () => { const u = page.url(); if (/shorts\/[\w-]{11}/.test(u) && !seen.has(u)) seen.set(u, Date.now()); return seen.size >= 4; }, 45000);
    const times = [...seen.values()];
    check('watches real Shorts one after another', times.length >= 4, `${times.slice(1).map((t, i) => ((t - times[i]) / 1000).toFixed(1)).join(', ')} s each, last: ${(await logs()).at(-1)}`);
  },
};

const guard = setTimeout(() => { console.log('FAIL suite took longer than 100 s'); process.exit(1); }, 100_000);
try { await suites[suite](); } catch (error) { failed++; console.log('FAIL', error.message.split('\n').slice(0, 6).join(' ')); console.log('     log:', (await logs().catch(() => [])).slice(-6)); }
clearTimeout(guard);
await context.close();
await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
console.log(failed ? `${suite}: ${failed} failed` : `${suite}: all passed`);
process.exit(failed ? 1 : 0);
