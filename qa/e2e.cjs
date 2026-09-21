/* Run: node qa/e2e.cjs. All Google Apps Script requests are intercepted. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let playwright;
if (process.env.PLAYWRIGHT_MODULE) playwright = require(process.env.PLAYWRIGHT_MODULE);
else {
  try { playwright = require('playwright'); }
  catch { playwright = require('C:/Users/user/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); }
}
const { chromium } = playwright;
const VISUAL_ONLY = process.argv.includes('--visual-only');

const root = path.resolve(__dirname, '..');
const BASE = process.env.QUIZ_QA_URL || 'http://127.0.0.1:8796/outputs/plastik-quiz-redesign-20260921/';
const screenshotDir = path.join(__dirname, 'screenshots');
const report = { startedAt: new Date().toISOString(), baseUrl: BASE, safety: { googleAppsScriptIntercepted: true, realSubmissions: 0 }, checks: [], results: [], layouts: [], screenshots: [], requests: [], jsErrors: [], localErrors: [], externalErrors: [], findings: [] };
report.mode = VISUAL_ONLY ? 'visual-recheck' : 'full';
if (VISUAL_ONLY) {
  const baseline = path.join(__dirname, 'report-before-image-sizing-fix.json');
  if (fs.existsSync(baseline)) {
    const previous = JSON.parse(fs.readFileSync(baseline, 'utf8'));
    report.baselineFunctionalReport = 'qa/report-before-image-sizing-fix.json';
    report.baselineFunctionalChecks = previous.checks;
    report.baselineMockedRequests = previous.requests;
    report.resolvedFinding = { problem: 'Homepage and gallery images retained HTML height=1499 while CSS reduced width, stretching the art.', fix: 'Global img height:auto; explicit route and ranking image height rules continue to apply.', evidenceBefore: 'qa/screenshots/desktop-home-before-image-sizing-fix.png' };
  }
}
fs.mkdirSync(screenshotDir, { recursive: true });
const writeReport = () => fs.writeFileSync(path.join(__dirname, 'report.json'), JSON.stringify(report, null, 2));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function check(name, task) {
  const started = Date.now();
  try {
    const details = await task();
    report.checks.push({ name, pass: true, milliseconds: Date.now() - started, ...(details === undefined ? {} : { details }) });
    console.log('PASS ' + name);
    return true;
  } catch (error) {
    report.checks.push({ name, pass: false, milliseconds: Date.now() - started, error: error.message });
    report.findings.push({ name, error: error.message });
    console.log('FAIL ' + name + ': ' + error.message);
    return false;
  } finally { writeReport(); }
}

async function waitForAssets() {
  const needed = ['quiz-data.js', 'art/greenhouse-hero.webp'];
  const deadline = Date.now() + 300000;
  while (needed.some(file => !fs.existsSync(path.join(root, file)))) {
    if (Date.now() > deadline) throw new Error('Still missing required files after five minutes: ' + needed.filter(file => !fs.existsSync(path.join(root, file))).join(', '));
    await sleep(1000);
  }
}

async function installMocks(page, label) {
  const control = { mode: 'success', requests: [] };
  await page.route('https://script.google.com/**', async route => {
    const request = route.request();
    const record = { page: label, mode: control.mode, url: request.url(), method: request.method(), contentType: request.headers()['content-type'], body: request.postData(), mocked: true };
    control.requests.push(record); report.requests.push(record);
    if (control.mode === 'network-error') return route.abort('failed');
    await sleep(250);
    const payload = control.mode === 'logical-error' ? { success: false, status: 'error' } : { success: true, status: 'success' };
    return route.fulfill({ status: control.mode === 'http-error' ? 500 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(payload) });
  });
  // Guard a legacy redirect host too: no test submission may reach Google.
  await page.route('https://script.googleusercontent.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }));
  page.on('pageerror', error => report.jsErrors.push({ page: label, message: error.message, stack: error.stack }));
  page.on('response', response => {
    if (response.status() < 400) return;
    const record = { page: label, status: response.status(), url: response.url() };
    if (response.url().startsWith(new URL(BASE).origin)) report.localErrors.push(record);
    else if (!response.url().startsWith('https://script.google.com/')) report.externalErrors.push(record);
  });
  page.on('requestfailed', request => {
    const error = request.failure()?.errorText;
    if (error === 'net::ERR_ABORTED') return;
    const record = { page: label, error, url: request.url() };
    if (request.url().startsWith(new URL(BASE).origin)) report.localErrors.push(record);
    else if (!request.url().startsWith('https://script.google.com/')) report.externalErrors.push(record);
  });
  await page.addInitScript(() => { window.__qaXssFired = false; window.alert = () => { window.__qaXssFired = true; }; });
  return control;
}

async function expectStage(page, stage) {
  await page.waitForFunction(expected => document.body.dataset.stage === expected, stage);
}

async function reset(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await expectStage(page, 'home');
}

async function profile(page, name = 'QA測試小夏', playTime = 'QA TEST 09/21 19:00') {
  await page.locator('[data-action="start"]').click();
  await expectStage(page, 'info');
  await page.locator('#player-name').fill(name);
  await page.locator('#play-time').fill(playTime);
  await page.locator('#visitor-form button[type="submit"]').click();
  await expectStage(page, 'route');
}

async function getPlans(page) {
  return page.evaluate(async () => {
    const data = await import('./quiz-data.js');
    const plans = [];
    const order = data.routeCharacterOrder;
    for (const route of ['male', 'female']) {
      const list = route === 'male' ? data.maleQuestions : data.femaleQuestions;
      for (const target of order[route]) {
        const answers = list.map(question => question.options.map((option, index) => ({
          index,
          value: (option.scores[target] || 0) * 1000 - Object.entries(option.scores).filter(([name]) => name !== target).reduce((sum, [, score]) => sum + score, 0),
        })).sort((a, b) => b.value - a.value || a.index - b.index)[0].index);
        const manualScores = Object.fromEntries(order[route].map(name => [name, 0]));
        list.forEach((question, index) => {
          for (const [name, score] of Object.entries(question.options[answers[index]].scores)) {
            if (name in manualScores) manualScores[name] += score;
          }
        });
        const total = Object.values(manualScores).reduce((sum, value) => sum + value, 0) || 1;
        const expected = order[route].map(name => ({ name, score: manualScores[name], percentage: Math.round(manualScores[name] / total * 100) })).sort((a, b) => b.score - a.score);
        plans.push({ route, target, count: list.length, answers, expected, moduleResult: data.scoreAnswers(route, answers), endpoint: data.submissionEndpoint, texts: list.map((question, index) => ({ question: question.question, option: question.options[answers[index]].text })) });
      }
    }
    return { plans, maleCount: data.maleQuestions.length, femaleCount: data.femaleQuestions.length };
  });
}

async function capture(page, name, screenshot = true) {
  if (screenshot) {
    await page.evaluate(async () => {
      await Promise.race([document.fonts?.ready || Promise.resolve(), new Promise(resolve => setTimeout(resolve, 3000))]);
      window.scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#main img')).every(img => img.complete && img.naturalWidth > 0));
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  const layout = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const overflowing = Array.from(document.querySelectorAll('#main *')).filter(el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && style.position !== 'absolute' && (rect.left < -1 || rect.right > viewport + 1);
    }).slice(0, 10).map(el => ({ tag: el.tagName, class: el.className, text: el.textContent.trim().slice(0, 60), left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }));
    const cards = Array.from(document.querySelectorAll('.fan-card, .gallery-card img')).filter(img => img.clientWidth > 0).map(img => ({ src: img.getAttribute('src'), width: img.clientWidth, height: img.clientHeight, sourceRatio: img.naturalHeight / img.naturalWidth, displayRatio: img.clientHeight / img.clientWidth }));
    return { viewport, scrollWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, stage: document.body.dataset.stage, overflowing, cards };
  });
  report.layouts.push({ name, ...layout });
  assert.ok(layout.scrollWidth <= layout.viewport + 1, `${name}: horizontal overflow ${layout.scrollWidth}/${layout.viewport}`);
  if (screenshot) {
    const file = path.join(screenshotDir, name + '.png');
    await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
    report.screenshots.push(path.relative(root, file).replaceAll('\\', '/'));
  }
  for (const card of layout.cards) assert.ok(Math.abs(card.displayRatio - card.sourceRatio) < 0.015, `${name}: card stretched: ${card.src}, ${card.width}x${card.height}`);
}

async function answerPlan(page, plan, { backtrack = false, capturePrefix = null } = {}) {
  await page.locator(`[data-action="route"][data-route="${plan.route}"]`).click();
  await expectStage(page, 'quiz');
  assert.equal(await page.locator('[data-action="next"]').isDisabled(), true, 'Next should be disabled before selection');
  assert.equal(await page.locator('[role="progressbar"]').getAttribute('aria-valuemax'), String(plan.count));
  if (capturePrefix) await capture(page, capturePrefix + '-quiz');
  for (let index = 0; index < plan.count; index++) {
    await page.waitForFunction(expected => document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === String(expected), index);
    if (backtrack && index === 0) {
      const options = await page.locator('[data-action="answer"]').count();
      const alternate = (plan.answers[0] + 1) % options;
      await page.locator(`[data-action="answer"][data-option="${alternate}"]`).click();
      await page.locator('[data-action="next"]').click();
      await page.locator('.question-footer [data-action="back"]').click();
      assert.equal(await page.locator(`[data-action="answer"][data-option="${alternate}"]`).getAttribute('aria-pressed'), 'true', 'previous selection should persist');
    }
    await page.locator(`[data-action="answer"][data-option="${plan.answers[index]}"]`).click();
    if (backtrack && index === 0) await page.locator(`[data-action="answer"][data-option="${plan.answers[index]}"]`).click();
    await page.locator('[data-action="next"]').click();
  }
  await expectStage(page, 'result');
  const actual = await page.locator('.rank-item').evaluateAll(items => items.map(item => ({ name: item.querySelector('.rank-name').textContent, percentage: Number.parseInt(item.querySelector('.rank-score').textContent, 10) })));
  assert.equal(await page.locator('.match-title h2').textContent(), plan.target);
  assert.deepEqual(actual, plan.expected.map(({ name, percentage }) => ({ name, percentage })), 'DOM scores must equal fresh independent answer totals');
  const art = await page.locator('.collection-column .personal-card > img').evaluate(img => ({ src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, objectFit: getComputedStyle(img).objectFit, displayWidth: img.getBoundingClientRect().width, displayHeight: img.getBoundingClientRect().height, alt: img.alt }));
  assert.ok(art.src.startsWith('art/') && art.src.endsWith('.webp'));
  assert.ok(art.alt.includes(plan.target));
  assert.equal(art.objectFit, 'contain');
  assert.ok(Math.abs(art.displayHeight / art.displayWidth - art.naturalHeight / art.naturalWidth) < 0.003, 'complete art must retain source aspect ratio');
  report.results.push({ target: plan.target, route: plan.route, questions: plan.count, answers: plan.answers, expected: plan.expected, actual, art, backtrack });
  if (capturePrefix) await capture(page, capturePrefix + '-result');
}

function verifyPayload(record, plan, { name, time, message }) {
  assert.equal(record.method, 'POST');
  assert.match(record.contentType, /^text\/plain/);
  const payload = JSON.parse(record.body);
  const expected = { playerName: name || '未填寫', playTime: time || '未填寫', gender: plan.route === 'male' ? '男角路線' : '女角路線', char1: plan.expected[0].name, score1: plan.expected[0].percentage, char2: plan.expected[1].name, score2: plan.expected[1].percentage, char3: plan.expected[2].name, score3: plan.expected[2].percentage, message: message || '無' };
  assert.deepEqual(payload, expected, 'POST contract differs from original application');
}

async function testSubmission(page, control, plan, values, failures = false) {
  const before = control.requests.length;
  await page.locator('#player-message').fill(values.message || '');
  if (failures) {
    for (const mode of ['http-error', 'logical-error']) {
      control.mode = mode;
      await page.locator('#submission-form button').click();
      assert.equal(await page.locator('#submission-form button').isDisabled(), true);
      assert.equal(await page.locator('#player-message').isDisabled(), true);
      await page.locator('#submission-form .submission-status.error').waitFor();
      assert.equal(await page.locator('#submission-form button').isEnabled(), true);
      assert.equal(await page.locator('#player-message').isEnabled(), true);
      assert.equal(await page.locator('#player-message').inputValue(), values.message);
    }
  }
  control.mode = 'success';
  await page.locator('#submission-form button').click();
  await page.locator('#submission-form button', { hasText: '已傳送給主持人' }).waitFor();
  assert.equal(await page.locator('#submission-form button').isDisabled(), true);
  assert.equal(await page.locator('#player-message').isDisabled(), true);
  const expectedCount = before + (failures ? 3 : 1);
  assert.equal(control.requests.length, expectedCount);
  await page.locator('#submission-form').evaluate(form => form.requestSubmit());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(control.requests.length, expectedCount, 'sent results must not submit twice');
  for (const record of control.requests.slice(before)) verifyPayload(record, plan, values);
}

async function main() {
  await waitForAssets();
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    if (VISUAL_ONLY) {
      for (const width of [1440, 390, 320]) {
        const mobile = width < 500;
        const label = mobile ? 'mobile-' + width : 'desktop';
        const page = await browser.newPage({ viewport: { width, height: mobile ? 844 : 1000 }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
        page.setDefaultTimeout(10000);
        const control = await installMocks(page, label);
        await check(width + 'px corrected home/gallery proportions and refreshed questionnaire/result screenshots', async () => {
          await reset(page);
          await capture(page, label + '-home');
          const data = await getPlans(page);
          await page.locator('[data-action="gallery"]').click();
          await page.locator('.gallery-card').last().scrollIntoViewIfNeeded();
          await page.waitForFunction(() => Array.from(document.querySelectorAll('.gallery-card img')).every(img => img.complete && img.naturalWidth > 0));
          await capture(page, label + '-gallery', false);
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('#art-dialog').open);
          const target = mobile ? '鄭卓英' : '劉憲永';
          const plan = data.plans.find(item => item.target === target);
          await profile(page, '林小夏', '9/28 晚上 7 點');
          await answerPlan(page, plan, { capturePrefix: label });
          assert.equal(control.requests.length, 0);
          assert.equal(await page.locator('.card-save [data-action="download"]').isEnabled(), true);
          assert.equal(await page.locator('#submission-form button').isEnabled(), true);
        });
        await page.close();
      }
      await check('no new JavaScript exceptions or failed local assets after image sizing fix', async () => { assert.deepEqual(report.jsErrors, []); assert.deepEqual(report.localErrors, []); });
    } else {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    page.setDefaultTimeout(10000);
    const control = await installMocks(page, 'desktop');
    await reset(page);
    const data = await getPlans(page);
    await check('original question counts and independently recomputed scoring', async () => {
      assert.equal(data.maleCount, 8); assert.equal(data.femaleCount, 9); assert.equal(data.plans.length, 6);
      for (const plan of data.plans) { assert.equal(plan.expected[0].name, plan.target); assert.deepEqual(plan.moduleResult, plan.expected); }
      return data.plans.map(({ target, count, route, answers }) => ({ target, count, route, answers }));
    });
    await check('desktop home layout, no automatic POST', async () => { await capture(page, 'desktop-home'); assert.equal(control.requests.length, 0); });
    await check('music play and pause controls', async () => {
      await page.locator('#sound-toggle').click();
      await page.waitForFunction(() => document.querySelector('#sound-toggle').getAttribute('aria-pressed') === 'true');
      assert.equal(await page.locator('#soundtrack').evaluate(audio => audio.paused), false);
      await page.locator('#sound-toggle').click();
      assert.equal(await page.locator('#sound-toggle').getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('#soundtrack').evaluate(audio => audio.paused), true);
    });
    await check('six-card gallery, full-card preview and Escape close', async () => {
      await page.locator('[data-action="gallery"]').click();
      assert.equal(await page.locator('.gallery-card').count(), 6);
      await page.locator('.gallery-card').last().scrollIntoViewIfNeeded();
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.gallery-card img')).every(img => img.complete && img.naturalWidth > 0));
      await capture(page, 'desktop-gallery', false);
      await page.locator('[data-action="gallery-card"][data-name="鄭卓英"]').click();
      assert.equal(await page.locator('#dialog-title').textContent(), '鄭卓英');
      assert.equal(await page.locator('#dialog-content .personal-card > img').getAttribute('src'), 'art/05-zheng-zhuoying.webp');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#art-dialog').open);
      assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    });
    await check('name validation: blank, 25 rejected, 24 accepted', async () => {
      await page.locator('[data-action="start"]').click();
      await page.locator('#player-name').fill('   ');
      await page.locator('#visitor-form button').click();
      assert.match(await page.locator('#name-error').textContent(), /請留下/);
      await page.locator('#player-name').fill('夏'.repeat(25));
      await page.locator('#visitor-form button').click();
      assert.match(await page.locator('#name-error').textContent(), /24/);
      await page.locator('#player-name').fill('夏'.repeat(24));
      await page.locator('#visitor-form button').click();
      await expectStage(page, 'route');
    });
    await check('24 composed emoji names remain intact', async () => {
      await reset(page); await page.locator('[data-action="start"]').click();
      const name = '👩‍👩‍👧‍👦'.repeat(24);
      await page.locator('#player-name').fill(name);
      assert.equal(await page.locator('#player-name').inputValue(), name, 'input maxlength truncates valid 24-grapheme name');
      await page.locator('#visitor-form button').click(); await expectStage(page, 'route');
    });

    for (const [index, plan] of data.plans.entries()) {
      const xss = index === data.plans.length - 1;
      const name = xss ? '<svg onload=alert(1)>' : 'QA測試小夏';
      const time = xss ? '' : 'QA TEST 09/21 19:00';
      await check('real questionnaire flow produces ' + plan.target, async () => {
        const requestsBefore = control.requests.length;
        await reset(page); await profile(page, name, time);
        await answerPlan(page, plan, { backtrack: index === 0, capturePrefix: index === 0 ? 'desktop' : null });
        assert.equal(control.requests.length, requestsBefore, 'quiz completion must not automatically POST');
        if (xss) {
          assert.ok((await page.locator('.result-heading h1').textContent()).includes(name));
          assert.equal(await page.locator('#main svg[onload]').count(), 0);
          assert.equal(await page.evaluate(() => window.__qaXssFired), false);
        }
      });
      if ((await page.locator('body').getAttribute('data-stage')) !== 'result') continue;
      if (index === 0) {
        await check('result modal closes with Escape', async () => {
          await page.locator('.card-save [data-action="preview"]').click();
          assert.equal(await page.locator('#dialog-content .owner-name').textContent(), name);
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('#art-dialog').open);
        });
        await check('personalized PNG actual download', async () => {
          const downloadPromise = page.waitForEvent('download');
          await page.locator('.card-save [data-action="download"]').click();
          const download = await downloadPromise;
          assert.ok(download.suggestedFilename().includes(name));
          assert.match(download.suggestedFilename(), /\.png$/);
          const target = path.join(__dirname, 'download-smoke.png');
          await download.saveAs(target);
          const bytes = fs.readFileSync(target);
          assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
          assert.equal(bytes.readUInt32BE(16), 1050);
          assert.ok(bytes.readUInt32BE(20) > 1750 && bytes.readUInt32BE(20) < 1800);
          return { filename: download.suggestedFilename(), width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes: bytes.length };
        });
        await check('explicit submit: original payload, HTTP and logical failure retry, success locked', () => testSubmission(page, control, plan, { name, time, message: 'QA TEST ONLY 已攔截，不會送出真實資料。' }, true));
      }
      if (xss) await check('female route original payload and optional empty defaults', () => testSubmission(page, control, plan, { name, time, message: '' }));
    }

    const mobilePlan = data.plans.find(plan => plan.target === '鄭卓英');
    for (const width of [390, 320]) {
      const mobile = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      mobile.setDefaultTimeout(10000);
      const mock = await installMocks(mobile, 'mobile-' + width);
      await check(width + 'px home, questionnaire and result, full card and overflow', async () => {
        await reset(mobile); await capture(mobile, 'mobile-' + width + '-home');
        await profile(mobile, '林小夏', '9/28 晚上 7 點');
        await capture(mobile, 'mobile-' + width + '-route', false);
        await answerPlan(mobile, mobilePlan, { capturePrefix: 'mobile-' + width });
        assert.equal(mock.requests.length, 0);
        assert.equal(await mobile.locator('.card-save [data-action="download"]').isEnabled(), true);
        assert.equal(await mobile.locator('#submission-form button').isEnabled(), true);
      });
      await mobile.close();
    }
    await check('no JavaScript exceptions or failed local assets', async () => { assert.deepEqual(report.jsErrors, []); assert.deepEqual(report.localErrors, []); });
    }
  } finally { await browser.close(); }
  report.finishedAt = new Date().toISOString();
  report.pass = report.checks.every(item => item.pass) && (report.baselineFunctionalChecks || []).every(item => item.pass);
  writeReport();
  console.log(JSON.stringify({ pass: report.pass, checks: report.checks.length, failed: report.checks.filter(item => !item.pass).map(item => item.name), screenshots: report.screenshots.length, mockedPostCount: report.requests.filter(item => item.method === 'POST').length, report: path.join(__dirname, 'report.json') }, null, 2));
  if (!report.pass) process.exitCode = 1;
}
main().catch(error => { report.fatal = error.stack; report.pass = false; writeReport(); console.error(error); process.exitCode = 1; });
