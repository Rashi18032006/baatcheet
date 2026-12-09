// End-to-end check: three real browsers chatting through the running app.
require('fs').mkdirSync(require('path').join(__dirname, 'shots'), { recursive: true });
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const shot = (page, name) => page.screenshot({ path: require('path').join(__dirname, 'shots', `${name}.png`) });
const log = (...a) => console.log('✓', ...a);

async function register(browser, username, name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, ...opts });
  await ctx.grantPermissions(['notifications'], { origin: BASE });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${username} page error]`, e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[${username} console]`, m.text()); });
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Password').fill('password123');
  if (username === 'rashi') await shot(page, '01-register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Search chats, people and messages').waitFor();
  return { ctx, page };
}

const chatRow = (page, name) => page.locator('.sidebar__scroll .row', { has: page.locator('.row__name', { hasText: name }) });
const lastMine = (page) => page.locator('.msg--mine').last();

(async () => {
  const browser = await chromium.launch();
  const rashi = await register(browser, 'rashi', 'Rashi Khandelwal');
  const deshana = await register(browser, 'deshana', 'Deshana Jain');
  const neha = await register(browser, 'neha', 'Neha Sharma');
  log('three users registered');
  await shot(rashi.page, '02-empty');

  // --- Phase 1: start a direct chat and message in real time ---
  const R = rashi.page, A = deshana.page, N = neha.page;
  await R.getByLabel('Search chats, people and messages').fill('deshana');
  await R.locator('.row', { hasText: '@deshana' }).click();
  await R.getByLabel('Message', { exact: true }).fill('Hi Deshana! Did you finish the DBMS assignment?');
  await R.keyboard.press('Enter');
  await chatRow(A, 'Rashi Khandelwal').waitFor();
  assert.equal(await chatRow(A, 'Rashi Khandelwal').locator('.badge').textContent(), '1');
  log('message arrived live with unread badge');
  await R.locator('.ticks--delivered').last().waitFor();
  log('two grey ticks (delivered) while Deshana has not opened it');
  await shot(A, '03-unread-badge');

  await chatRow(A, 'Rashi Khandelwal').click();
  await R.locator('.msg--mine .ticks--read').last().waitFor();
  log('blue ticks after Deshana opened the chat');

  // typing indicator
  await A.getByLabel('Message', { exact: true }).pressSequentially('Almost done', { delay: 40 });
  await R.locator('.chat__status--typing', { hasText: 'typing' }).waitFor();
  log('typing indicator shown');
  await shot(R, '04-typing-and-read');
  await A.getByLabel('Message', { exact: true }).fill('');

  // --- Phase 3: reply ---
  const firstMsg = A.locator('.msg--theirs').last();
  await firstMsg.hover();
  await firstMsg.getByRole('button', { name: 'Reply' }).click();
  await A.getByLabel('Message', { exact: true }).fill('Almost! Sharing my notes now');
  await A.keyboard.press('Enter');
  await R.locator('.msg--theirs .quote', { hasText: 'DBMS assignment' }).waitFor();
  log('reply with quote received');

  // --- Phase 3: files ---
  await A.locator('input[type=file]').setInputFiles(require('path').join(__dirname, 'notes.png'));
  await A.getByLabel('Message', { exact: true }).fill('Page 1 of my notes');
  await A.getByRole('button', { name: 'Send' }).click();
  await R.locator('.msg--theirs .msg__image img').waitFor();
  await A.locator('input[type=file]').setInputFiles(require('path').join(__dirname, 'DBMS_Unit3_Notes.pdf'));
  await A.getByRole('button', { name: 'Send' }).click();
  await R.locator('.msg--theirs .msg__file', { hasText: 'DBMS_Unit3_Notes.pdf' }).waitFor();
  log('image and PDF received');

  // --- Phase 3: edit and delete ---
  await R.getByLabel('Message', { exact: true }).fill('Thnaks, see you in the lab');
  await R.keyboard.press('Enter');
  await lastMine(R).locator('.ticks--read').waitFor();
  await lastMine(R).hover();
  await lastMine(R).getByRole('button', { name: 'Edit' }).click();
  await R.getByLabel('Message', { exact: true }).fill('Thanks, see you in the lab');
  await R.keyboard.press('Enter');
  await A.locator('.msg--theirs', { hasText: 'Thanks, see you in the lab' }).locator('.msg__edited').waitFor();
  log('edit shows on both sides');

  await R.getByLabel('Message', { exact: true }).fill('wrong chat, ignore');
  await R.keyboard.press('Enter');
  await A.locator('.msg--theirs', { hasText: 'wrong chat' }).waitFor();
  R.once('dialog', (d) => d.accept());
  await lastMine(R).hover();
  await lastMine(R).getByRole('button', { name: 'Delete' }).click();
  await A.locator('.msg__text--deleted', { hasText: 'This message was deleted' }).waitFor();
  log('delete for everyone');
  await shot(R, '05-direct-chat');
  await shot(A, '06-direct-chat-deshana');

  // --- Phase 2: group ---
  await R.getByRole('button', { name: 'New group' }).click();
  await R.getByPlaceholder('e.g. Major project team').fill('Major project team');
  await R.getByLabel('Search people').fill('a');
  await R.locator('.picker .row', { hasText: '@deshana' }).click();
  await R.locator('.picker .row', { hasText: '@neha' }).click();
  await shot(R, '07-new-group');
  await R.getByRole('button', { name: /Create group/ }).click();
  await chatRow(N, 'Major project team').waitFor();
  log('group appears for members live');
  await R.getByLabel('Message', { exact: true }).fill('Welcome! Let us pick our project topic by Friday.');
  await R.keyboard.press('Enter');
  await chatRow(N, 'Major project team').click();
  await N.getByLabel('Message', { exact: true }).fill('I vote for the chat app 🙂');
  await N.keyboard.press('Enter');
  await R.locator('.msg--theirs .msg__sender', { hasText: 'Neha Sharma' }).waitFor();
  log('group messages with sender names');
  await chatRow(A, 'Major project team').click();
  await A.getByLabel('Message', { exact: true }).fill('Same, count me in');
  await A.keyboard.press('Enter');
  await R.locator('.msg--theirs', { hasText: 'count me in' }).waitFor();
  await shot(R, '08-group-chat');
  await R.getByRole('button', { name: 'Group info' }).click();
  await shot(R, '09-group-info');
  await R.keyboard.press('Escape');

  // --- Phase 2: presence ---
  await chatRow(R, 'Deshana Jain').click();
  await R.locator('.chat__status', { hasText: 'online' }).waitFor();
  await deshana.ctx.close();
  await R.locator('.chat__status', { hasText: 'last seen today' }).waitFor();
  log('presence: online then last seen');

  // --- Phase 3: search ---
  await R.getByLabel('Search chats, people and messages').fill('notes');
  await R.locator('.row--result mark', { hasText: 'notes' }).first().waitFor();
  await shot(R, '10-search');
  await R.locator('.row--result').last().click();
  await R.locator('.msg--highlight').waitFor();
  log('search jumps to and highlights the message');

  // --- notifications fire for a chat that isn't open ---
  await N.evaluate(() => {
    window.__notes = [];
    const Orig = window.Notification;
    window.Notification = function (title, opts) { window.__notes.push({ title, body: opts.body }); return { close() {} }; };
    window.Notification.permission = 'granted';
    window.Notification.requestPermission = Orig.requestPermission;
  });
  await N.locator('.chat__back').isVisible(); // no-op on desktop
  await chatRow(R, 'Major project team').click();
  await N.evaluate(() => document.querySelector('.chat__back').click()); // Neha closes the group chat
  await R.getByLabel('Message', { exact: true }).fill('Meeting moved to 4 pm');
  await R.keyboard.press('Enter');
  await N.waitForFunction(() => window.__notes.length > 0);
  const note = await N.evaluate(() => window.__notes[0]);
  assert.equal(note.title, 'Rashi Khandelwal in Major project team');
  log('browser notification:', JSON.stringify(note));

  // --- mobile layout ---
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const M = await mobile.newPage();
  await M.goto(BASE);
  await M.getByLabel('Username').fill('rashi');
  await M.getByLabel('Password').fill('password123');
  await M.getByRole('button', { name: 'Log in' }).click();
  await chatRow(M, 'Deshana Jain').waitFor();
  await shot(M, '11-mobile-list');
  await chatRow(M, 'Deshana Jain').click();
  await M.locator('.msg').first().waitFor();
  await M.waitForTimeout(300);
  await shot(M, '12-mobile-chat');
  log('mobile layout');

  await browser.close();
  console.log('\nAll end-to-end checks passed.');
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
