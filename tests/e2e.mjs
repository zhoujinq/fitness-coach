import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const REPO = path.resolve(process.env.FC_REPO || path.join(__dirname, '..'));
const OUT = process.env.FC_OUT || path.join(os.tmpdir(), 'fc-e2e');
const PORT = Number(process.env.FC_E2E_PORT || 9377);
fs.mkdirSync(OUT, { recursive: true });
const userDataDir = path.join(OUT, 'chrome-profile');
fs.rmSync(userDataDir, { recursive: true, force: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + userDataDir,
  '--window-size=1440,900', '--hide-scrollbars', 'about:blank'
], { stdio: 'ignore' });

let ws;
let msgId = 0;
const pending = new Map();
const listeners = new Map();
const errors = [];
const netFailures = [];

function send(method, params = {}, sessionId) {
  const id = ++msgId;
  const payload = { id, method, params };
  if (sessionId) payload.sessionId = sessionId;
  ws.send(JSON.stringify(payload));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 20000);
  });
}
function on(method, fn) {
  if (!listeners.has(method)) listeners.set(method, []);
  listeners.get(method).push(fn);
}
async function waitForWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      const j = await res.json();
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl;
    } catch (e) { /* retry */ }
    await sleep(250);
  }
  throw new Error('Chrome CDP not reachable');
}

let passed = 0, failed = 0;
const failures = [];
function assert(cond, name, detail = '') {
  if (cond) { passed++; console.log('  ok  ' + name + (detail ? ' — ' + detail : '')); }
  else { failed++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

async function main() {
  const browserWs = await waitForWs();
  ws = new WebSocket(browserWs);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (d.exception && d.exception.description || d.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
      errors.push('CONSOLE ' + msg.params.type + ': ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push('LOG: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
    if (msg.method === 'Network.loadingFailed') {
      const f = msg.params;
      if (!f.canceled) netFailures.push((f.errorText || 'failed') + ' ' + (f.requestId || ''));
    }
    const arr = listeners.get(msg.method) || [];
    arr.forEach(fn => fn(msg.params, msg.sessionId));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Log.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);
  // Keep E2E deterministic and offline: block live GitHub API so live data never alters seed assertions.
  await send('Network.setBlockedURLs', { urls: ['https://api.github.com/*', 'https://raw.githubusercontent.com/*'] }, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

  // Freeze the page clock at the fixture date the seed demo data was written for.
  // The seed (core.js buildSeedRecords) pins demo logs to 2026-12-07..12-19 and the baseline
  // body measurement to 2026-12-20 (a Sunday, same week); assertions like "本周完成 3/3",
  // "周容量 2,613 kg" and "new measurement merges with baseline date" only hold when "today"
  // is 2026-12-20. Pinning the clock here keeps E2E deterministic forever without changing
  // product code or the dated seed. Override with FC_E2E_TODAY=YYYY-MM-DD for time-travel checks.
  const E2E_TODAY = process.env.FC_E2E_TODAY || '2026-12-20';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(E2E_TODAY)) throw new Error('FC_E2E_TODAY must be YYYY-MM-DD, got ' + E2E_TODAY);
  const [fy, fm, fd] = E2E_TODAY.split('-').map(Number);
  const fixedNow = new Date(fy, fm - 1, fd, 12, 0, 0, 0).getTime(); // local noon, immune to TZ edges
  const clockScript = '(() => {\n' +
    '  const RealDate = Date;\n' +
    '  const FIXED = ' + fixedNow + ';\n' +
    '  class FrozenDate extends RealDate {\n' +
    '    constructor(...args) { if (args.length === 0) super(FIXED); else super(...args); }\n' +
    '    static now() { return FIXED; }\n' +
    '  }\n' +
    '  Object.defineProperty(window, "Date", { value: FrozenDate, writable: true, configurable: true });\n' +
    '})();';
  await send('Page.addScriptToEvaluateOnNewDocument', { source: clockScript }, sessionId);
  console.log('   E2E page clock frozen at', E2E_TODAY, '12:00 local');

  async function evalJs(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, sessionId);
    if (res.exceptionDetails) {
      throw new Error('eval failed: ' + (res.exceptionDetails.exception && res.exceptionDetails.exception.description || res.exceptionDetails.text) + ' :: ' + expression.slice(0, 120));
    }
    return res.result ? res.result.value : undefined;
  }
  async function screenshot(name, fullPage = false) {
    let params = { format: 'png', captureBeyondViewport: fullPage };
    if (fullPage) {
      const lm = await send('Page.getLayoutMetrics', {}, sessionId);
      const cs = lm.cssContentSize || lm.contentSize;
      params.clip = { x: 0, y: 0, width: cs.width, height: cs.height, scale: 1 };
    }
    const { data } = await send('Page.captureScreenshot', params, sessionId);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
  }
  async function loadPage() {
    const loaded = new Promise(res => on('Page.loadEventFired', function once() { res(); }));
    await send('Page.navigate', { url: pathToFileURL(path.join(REPO, 'index.html')).href + '#overview' }, sessionId);
    await loaded;
    await sleep(1600);
  }
  const js = s => JSON.stringify(s);

  console.log('== 1. load & overview ==');
  await loadPage();
  assert(await evalJs(`document.title.length > 0`), 'page title exists', await evalJs('document.title'));
  assert(await evalJs(`document.querySelectorAll('#view-overview .kpi').length === 5`), 'overview has 5 KPI cards');
  const kpiTexts = await evalJs(`Array.from(document.querySelectorAll('#view-overview .kpi')).map(el => el.innerText.replace(/\\n/g,' | '))`);
  console.log('   KPIs:', JSON.stringify(kpiTexts));
  assert(kpiTexts[0].includes('3/3'), 'KPI1 本周完成 3/3', kpiTexts[0]);
  assert(kpiTexts[1].includes('2,613'), 'KPI2 周容量 2,613 kg', kpiTexts[1]);
  assert(kpiTexts[2].includes('15'), 'KPI3 本周 PR 15 次', kpiTexts[2]);
  assert(kpiTexts[3].includes('19.27'), 'KPI4 BMI 19.27', kpiTexts[3]);
  assert(kpiTexts[4].includes('57.0'), 'KPI5 体重 57.0 kg', kpiTexts[4]);
  assert(await evalJs(`!document.querySelector('#demoBanner').hidden && document.querySelector('#demoPill').hidden === false`), 'demo banner and pill visible');
  assert(await evalJs(`document.querySelectorAll('#coachInsights .insight').length >= 4`), 'coach insights rendered', String(await evalJs(`document.querySelectorAll('#coachInsights .insight').length`)));
  assert(await evalJs(`document.querySelectorAll('#overviewPlan .ov-day').length === 3 && document.querySelectorAll('#overviewPlan .ov-day.done').length === 3`), 'overview plan 3 days all done in demo week');
  assert(await evalJs(`document.querySelectorAll('#overviewVolume .vol-col').length === 4`), 'volume chart 4 weeks');
  assert(await evalJs(`document.querySelectorAll('#overviewPRs .pr-mini-item').length === 4`), 'overview PR list 4 items');
  assert(await evalJs(`document.querySelector('#profilePill').innerText.includes('172 cm') && document.querySelector('#profilePill').innerText.includes('57.0 kg')`), 'profile pill shows 172 cm / 57.0 kg', await evalJs(`document.querySelector('#profilePill').innerText`));
  assert(await evalJs(`document.querySelector('#syncText').innerText.length > 0`), 'sync pill has text', await evalJs(`document.querySelector('#syncText').innerText`));
  await screenshot('01-overview-1440.png', false);
  await screenshot('01-overview-1440-full.png', true);

  console.log('== 2. plan view ==');
  await evalJs(`document.querySelector('#tab-plan').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelectorAll('#planContent .plan-card').length === 3`), 'plan has 3 day cards');
  assert(await evalJs(`document.querySelectorAll('#planContent .plan-item').length === 18`), 'plan has 18 exercise slots (6 per day)', String(await evalJs(`document.querySelectorAll('#planContent .plan-item').length`)));
  assert(await evalJs(`document.querySelector('#planContent').innerText.includes('四匹马静态深蹲') && document.querySelector('#planContent').innerText.includes('捏握力器')`), 'plan includes key exercises');
  await screenshot('02-plan-1440.png', true);

  console.log('== 3. log view ==');
  await evalJs(`document.querySelector('#tab-log').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelectorAll('#logContent .log-card').length === 3`), 'demo week has 3 log cards');
  assert(await evalJs(`document.querySelectorAll('#logContent tr.pr-breakthrough').length > 0`), 'log rows have PR breakthrough highlight', String(await evalJs(`document.querySelectorAll('#logContent tr.pr-breakthrough').length`)));
  assert(await evalJs(`document.querySelector('#logContent .log-summary').innerText.includes('2,613')`), 'log summary shows 2,613 kg volume');
  assert(await evalJs(`document.querySelectorAll('#logContent [data-edit-log]').length === 3 && document.querySelectorAll('#logContent [data-del-log]').length === 3`), 'log edit/delete buttons present');
  await screenshot('03-log-1440.png', true);

  console.log('== 4. body view ==');
  await evalJs(`document.querySelector('#tab-body').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelectorAll('#bodyContent .kpi').length === 5`), 'body has 5 KPI cards');
  assert(await evalJs(`!!document.querySelector('#bodyContent svg.body-chart')`), 'body chart renders SVG');
  assert(await evalJs(`document.querySelectorAll('#bodyContent .data-table tbody tr').length === 3`), 'body table has 3 rows');
  assert(await evalJs(`document.querySelectorAll('#bodyContent .circ-card').length === 6`), 'body has 6 girth cards');
  await evalJs(`document.querySelector('[data-body-metric="waist"]').click()`);
  await sleep(100);
  assert(await evalJs(`!!document.querySelector('#bodyContent svg.body-chart')`), 'body chart switches to waist');
  await evalJs(`document.querySelector('[data-body-metric="thigh"]').click()`);
  await sleep(100);
  assert(await evalJs(`!!document.querySelector('#bodyContent svg.body-chart') && document.querySelector('#bodyContent .chart-note').innerText.includes('个数据点') && document.querySelector('#bodyContent h3').innerText.includes('大腿围')`), 'body chart switches to thigh with data');
  await evalJs(`document.querySelector('[data-body-metric="weightKg"]').click()`);
  await sleep(100);
  await screenshot('04-body-1440.png', true);

  console.log('== 5. PR view ==');
  await evalJs(`document.querySelector('#tab-pr').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelectorAll('#prContent .pr-table tbody tr').length === 8`), 'PR table 8 exercises');
  assert(await evalJs(`document.querySelectorAll('#prContent .pr-event').length === 21`), 'PR timeline 21 events', String(await evalJs(`document.querySelectorAll('#prContent .pr-event').length`)));
  assert(await evalJs(`document.querySelectorAll('#prContent .pr-highlight').length > 0`), 'PR highlight rows exist');
  assert(await evalJs(`document.querySelector('#prContent').innerText.includes('18.7')`), 'PR board shows squat 18.7 kg');
  await screenshot('05-pr-1440.png', true);

  console.log('== 6. BMI view ==');
  await evalJs(`document.querySelector('#tab-bmi').click()`);
  await sleep(150);
  const bmiVals = await evalJs(`({h:document.querySelector('#bm-input-h').value,w:document.querySelector('#bm-input-w').value,b:document.querySelector('#bm-input-b').value})`);
  assert(parseFloat(bmiVals.h) === 172 && parseFloat(bmiVals.w) === 57 && bmiVals.b === '19.27', 'BMI tool initialized 172 / 57 / 19.27', JSON.stringify(bmiVals));
  await screenshot('06-bmi-1440.png', true);

  console.log('== 7. log dialog: new log, add set, preview, save ==');
  await evalJs(`document.querySelector('#newLogTopBtn').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelector('#logDialog').open`), 'log dialog opens');
  const dialogCards = await evalJs(`Array.from(document.querySelectorAll('#logExerciseEditor .log-ex-card')).map(c => c.dataset.ex)`);
  console.log('   default log draft exercises:', JSON.stringify(dialogCards));
  assert(dialogCards.length >= 3, 'log dialog prefilled plan exercises');
  assert(await evalJs(`document.querySelectorAll('#logExerciseEditor .log-set-row').length >= 9`), 'log dialog prefilled sets');
  await screenshot('07-log-dialog.png', false);
  // set first set value & weight to trigger PR preview
  await evalJs(`(() => { const card = document.querySelector('#logExerciseEditor .log-ex-card'); const w = card.querySelector('.set-weight'); const v = card.querySelector('.set-value'); w.value = '20'; w.dispatchEvent(new Event('input',{bubbles:true})); v.value = '10'; v.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(100);
  const firstSetVol = await evalJs(`document.querySelector('#logExerciseEditor .log-set-row .set-vol').innerText`);
  const totalsTxt = await evalJs(`document.querySelector('#logDraftTotals').innerText`);
  console.log('   first set vol:', firstSetVol, ' | draft totals:', totalsTxt);
  assert(firstSetVol === '200 kg', 'draft volume preview computes 20x10=200 kg', firstSetVol);
  assert(totalsTxt.includes('组 ·') && totalsTxt.includes('kg'), 'draft totals summary present', totalsTxt);
  // add an exercise via selector
  assert(await evalJs(`!document.querySelector('#logAddExercise').disabled`), 'add-exercise select available');
  await evalJs(`(() => { const sel = document.querySelector('#logAddExercise'); sel.value = 'situp'; sel.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('#logAddExerciseBtn').click(); })()`);
  await sleep(80);
  assert(await evalJs(`!!document.querySelector('#logExerciseEditor .log-ex-card[data-ex="situp"]')`), 'added situp card');
  // add a set to situp then remove it
  await evalJs(`document.querySelector('#logExerciseEditor .log-ex-card[data-ex="situp"] .add-set-btn').click()`);
  await sleep(50);
  const situpSetsBefore = await evalJs(`document.querySelectorAll('#logExerciseEditor .log-ex-card[data-ex="situp"] .log-set-row').length`);
  await evalJs(`document.querySelector('#logExerciseEditor .log-ex-card[data-ex="situp"] .remove-set-btn').click()`);
  await sleep(50);
  const situpSetsAfter = await evalJs(`document.querySelectorAll('#logExerciseEditor .log-ex-card[data-ex="situp"] .log-set-row').length`);
  assert(situpSetsAfter === situpSetsBefore - 1, 'add-set / remove-set works', `${situpSetsBefore} -> ${situpSetsAfter}`);
  // use last button
  await evalJs(`document.querySelector('#logUseLastBtn').click()`);
  await sleep(80);
  assert(await evalJs(`!document.querySelector('#logError').textContent`), 'use-last does not throw');
  // save log
  await evalJs(`document.querySelector('#logSaveBtn').click()`);
  await sleep(300);
  assert(await evalJs(`!document.querySelector('#logDialog').open`), 'log dialog closes after save');
  assert(await evalJs(`!!document.querySelector('#view-log.active')`), 'switches to log view after save');
  assert(await evalJs(`document.querySelector('#demoBanner').hidden`), 'saving a real log clears demo banner');
  const logCardsAfter = await evalJs(`document.querySelectorAll('#logContent .log-card').length`);
  assert(logCardsAfter >= 1, 'real log card saved', String(logCardsAfter));
  assert(await evalJs(`document.querySelector('#logContent').innerText.includes('20')`), 'saved log shows 20 kg set');
  const baselineCount = await evalJs(`document.querySelectorAll('#logContent .pr-badge.base').length`);
  assert(baselineCount > 0, 'first real log marks baseline PR badges', String(baselineCount));
  await screenshot('08-log-after-save.png', true);

  console.log('== 8. body measurement dialog: add, edit, delete ==');
  await evalJs(`document.querySelector('#tab-body').click()`);
  await sleep(100);
  await evalJs(`document.querySelector('#bodyContent [data-new-measure]').click()`);
  await sleep(120);
  assert(await evalJs(`document.querySelector('#measureDialog').open`), 'measure dialog opens');
  await evalJs(`(() => { const set = (id,v) => { const el = document.querySelector('#'+id); el.value = v; el.dispatchEvent(new Event('input',{bubbles:true})); }; set('mWeight','58.2'); set('mBodyFat','15.8'); set('mArm','29.5'); set('mThigh','54.0'); set('mWaist','74.5'); set('mNote','E2E 测试记录'); })()`);
  await screenshot('09-measure-dialog.png', false);
  await evalJs(`document.querySelector('#measureSaveBtn').click()`);
  await sleep(250);
  assert(await evalJs(`!document.querySelector('#measureDialog').open`), 'measure dialog closes after save');
  const bodyRows = await evalJs(`Array.from(document.querySelectorAll('#bodyContent .data-table tbody tr')).map(tr => tr.innerText.replace(/\\s+/g,' '))`);
  console.log('   body rows:', JSON.stringify(bodyRows));
  assert(bodyRows.some(t => t.includes('2026-12-20') && t.includes('58.2') && t.includes('29.5')), 'new measurement row saved');
  assert(bodyRows.filter(t => t.includes('2026-12-20')).length === 2 && bodyRows.some(t => t.includes('2026-12-20') && t.includes('57.0')), 'different same-day weight is saved separately and keeps the baseline');
  assert(await evalJs(`document.querySelector('#profilePill').innerText.includes('58.2 kg')`), 'profile pill updates weight to 58.2 kg', await evalJs(`document.querySelector('#profilePill').innerText`));
  assert(await evalJs(`document.querySelector('#bodyContent svg.body-chart') !== null`), 'weight chart still renders');
  // edit new measurement
  const editId = await evalJs(`(() => { const tr = Array.from(document.querySelectorAll('#bodyContent .data-table tbody tr')).find(t => t.innerText.includes('2026-12-20')); return tr.querySelector('[data-edit-measure]').dataset.editMeasure; })()`);
  await evalJs(`document.querySelector('[data-edit-measure="${editId}"]').click()`);
  await sleep(120);
  assert(await evalJs(`document.querySelector('#mWeight').value === '58.2' && document.querySelector('#mNote').value === 'E2E 测试记录'`), 'measure edit dialog prefills values');
  await evalJs(`document.querySelector('#mWeight').value = '58.5'; document.querySelector('#measureSaveBtn').click()`);
  await sleep(200);
  assert(await evalJs(`document.querySelector('#profilePill').innerText.includes('58.5 kg')`), 'edited measurement updates weight to 58.5 kg');
  // empty validation
  await evalJs(`document.querySelector('#bodyContent [data-new-measure]').click()`);
  await sleep(80);
  await evalJs(`document.querySelector('#mDate').value = '2026-12-21'; document.querySelector('#mWeight').value=''; document.querySelector('#measureSaveBtn').click()`);
  await sleep(80);
  assert(await evalJs(`!document.querySelector('#measureError').hidden && document.querySelector('#measureError').textContent.includes('至少填写')`), 'measure dialog rejects empty measurement');
  await evalJs(`document.querySelector('#measureDialog [data-close-dialog]').click()`);
  await sleep(80);
  // delete measurement (confirm)
  await evalJs(`document.querySelector('[data-del-measure="${editId}"]').click()`);
  await sleep(100);
  assert(await evalJs(`document.querySelector('#confirmDialog').open`), 'delete confirm dialog opens');
  await evalJs(`document.querySelector('#confirmOkBtn').click()`);
  await sleep(200);
  assert(await evalJs(`!document.querySelector('#confirmDialog').open`), 'confirm dialog closes');
  const remainingBody = await evalJs(`({rows: document.querySelectorAll('#bodyContent .data-table tbody tr').length, text: document.querySelector('#bodyContent .data-table tbody').innerText})`);
  assert(remainingBody.rows === 1 && remainingBody.text.includes('57.0') && !remainingBody.text.includes('58.5'), 'deleting one same-day measurement keeps the other', JSON.stringify(remainingBody));

  // delete the remaining baseline measurement to keep checking the empty state
  await evalJs(`document.querySelector('#bodyContent [data-del-measure]').click()`);
  await sleep(100);
  await evalJs(`document.querySelector('#confirmOkBtn').click()`);
  await sleep(200);
  const bodyAfterDel = await evalJs(`({rows: document.querySelectorAll('#bodyContent .data-table tbody tr').length, text: document.querySelector('#bodyContent .data-table tbody').innerText})`);
  assert(bodyAfterDel.text.includes('还没有身体数据'), 'measurement deleted; table shows empty state', JSON.stringify(bodyAfterDel));
  assert(await evalJs(`document.querySelector('#profilePill').innerText.includes('57.0 kg')`), 'profile falls back to baseline 57.0 kg after delete');

  console.log('== 9. BMI write weight back ==');
  await evalJs(`document.querySelector('#tab-bmi').click()`);
  await sleep(100);
  await evalJs(`document.querySelector('#bm-writeWeightBtn').click()`);
  await sleep(250);
  const toastTxt = await evalJs(`document.querySelector('#toast').textContent`);
  assert(toastTxt.includes('已把 57.0 kg 记入今日身体数据'), 'BMI write weight toast', toastTxt);
  await evalJs(`document.querySelector('#tab-body').click()`);
  await sleep(100);
  const rowAfterBmi = await evalJs(`Array.from(document.querySelectorAll('#bodyContent .data-table tbody tr')).map(tr => tr.innerText.replace(/\\s+/g,' '))`);
  assert(rowAfterBmi.length === 1 && rowAfterBmi[0].includes('57.0') && rowAfterBmi[0].includes('来自 BMI 工具'), 'BMI weight written to today body measurement', JSON.stringify(rowAfterBmi));

  console.log('== 10. BMI controls still work ==');
  await evalJs(`document.querySelector('#tab-bmi').click()`);
  await sleep(80);
  await evalJs(`(() => { const el = document.querySelector('#bm-input-w'); el.value = '60'; el.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await sleep(100);
  const bmiAfter = await evalJs(`({h:document.querySelector('#bm-input-h').value,w:document.querySelector('#bm-input-w').value,b:document.querySelector('#bm-input-b').value})`);
  assert(bmiAfter.b === '20.28', 'BMI recalculates 60kg -> 20.28', JSON.stringify(bmiAfter));
  // lock weight mode then change height
  await evalJs(`document.querySelector('#bm-modeTabs [data-mode="lockW"]').click()`);
  await sleep(60);
  await evalJs(`(() => { const el = document.querySelector('#bm-input-h'); el.value = '170'; el.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await sleep(100);
  const bmiLock = await evalJs(`({h:document.querySelector('#bm-input-h').value,w:document.querySelector('#bm-input-w').value,b:document.querySelector('#bm-input-b').value})`);
  assert(parseFloat(bmiLock.w) === 60 && parseFloat(bmiLock.h) === 170 && bmiLock.b === '20.76', 'BMI lock-weight mode: change height updates BMI with weight fixed', JSON.stringify(bmiLock));
  await evalJs(`document.querySelector('#bm-modeTabs [data-mode="free"]').click()`);

  console.log('== 10b. BMI merges or adds same-day body measurements ==');
  const storedMeasures = () => evalJs(`JSON.parse(localStorage.getItem(window.FitnessCore.STORAGE_KEYS.records)).measurements`);
  await evalJs(`document.querySelector('#tab-body').click()`);
  await sleep(80);
  await evalJs(`(() => {
    document.querySelector('#bodyContent [data-edit-measure]').click();
    document.querySelector('#mWeight').value = '';
    document.querySelector('#mBodyFat').value = '';
    document.querySelector('#mWaist').value = '80';
    document.querySelector('#mNote').value = 'E2E 仅围度';
    document.querySelector('#measureSaveBtn').click();
  })()`);
  await sleep(150);
  const beforeBmiMerge = await storedMeasures();
  assert(beforeBmiMerge.length === 1 && beforeBmiMerge[0].weightKg === null && beforeBmiMerge[0].waist === 80, 'prepared today measurement without weight', JSON.stringify(beforeBmiMerge));
  const writeBmi = async (weight) => {
    await evalJs(`(() => {
      document.querySelector('#tab-bmi').click();
      const el = document.querySelector('#bm-input-w');
      el.value = '${weight}';
      el.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#bm-writeWeightBtn').click();
    })()`);
    await sleep(150);
  };
  await writeBmi(70);
  const afterBmiMerge = await storedMeasures();
  assert(JSON.stringify(afterBmiMerge) === JSON.stringify([{ ...beforeBmiMerge[0], weightKg: 70 }]), 'BMI fills missing weight and keeps existing body fields and note', JSON.stringify(afterBmiMerge));
  await writeBmi(70);
  assert(JSON.stringify(await storedMeasures()) === JSON.stringify(afterBmiMerge), 'BMI rewriting the same weight does not change the measurement');
  await writeBmi(71);
  const afterBmiSeparate = await storedMeasures();
  const separateBmi = afterBmiSeparate.find(m => m.id !== beforeBmiMerge[0].id);
  assert(afterBmiSeparate.length === 2 &&
    JSON.stringify(afterBmiSeparate.find(m => m.id === beforeBmiMerge[0].id)) === JSON.stringify(afterBmiMerge[0]) &&
    separateBmi && separateBmi.weightKg === 71 && separateBmi.date === E2E_TODAY,
    'BMI writes a different weight as a separate same-day measurement', JSON.stringify(afterBmiSeparate));
  await evalJs(`document.querySelector('#tab-body').click()`);
  await sleep(80);
  assert(await evalJs(`document.querySelector('#profilePill').innerText.includes('71.0 kg') && document.querySelectorAll('#bodyContent .data-table tbody tr').length === 2`), 'body view shows both same-day measurements and latest BMI weight');

  console.log('== 11. sync dialog ==');
  await evalJs(`document.querySelector('#openSyncBtn').click()`);
  await sleep(150);
  assert(await evalJs(`document.querySelector('#syncDialog').open`), 'sync dialog opens');
  assert(await evalJs(`document.querySelector('#syncRepo').value === 'zhoujinq/fitness-coach' && document.querySelector('#syncBranch').value === 'main' && document.querySelector('#syncPath').value === 'data/records.json'`), 'sync dialog defaults filled');
  await screenshot('10-sync-dialog.png', false);
  // invalid repo validation
  await evalJs(`document.querySelector('#syncRepo').value = 'not-a-repo'; document.querySelector('#syncSaveBtn').click()`);
  await sleep(120);
  assert(await evalJs(`!document.querySelector('#syncAlert').hidden && document.querySelector('#syncAlert').textContent.includes('owner/repo')`), 'sync repo validation works');
  // restore repo and pull from cloud (will fail/404 offline, should surface error or info)
  await evalJs(`document.querySelector('#syncRepo').value = 'zhoujinq/fitness-coach'; document.querySelector('#syncPullBtn').click()`);
  await sleep(1200);
  const syncAlert = await evalJs(`({hidden:document.querySelector('#syncAlert').hidden, text:document.querySelector('#syncAlert').textContent})`);
  console.log('   pull result alert:', JSON.stringify(syncAlert));
  assert(await evalJs(`document.querySelector('#syncStatusBox').innerText.includes('zhoujinq/fitness-coach')`), 'sync status box shows repo');
  await evalJs(`document.querySelector('#syncDialog [data-close-dialog]').click()`);
  await sleep(80);

  console.log('== 12. export / import JSON ==');
  // Invoke export in a way that does not break; check a blob URL link click occurs without error (override anchor click)
  const exportOk = await evalJs(`(() => { const orig = HTMLAnchorElement.prototype.click; let captured = null; HTMLAnchorElement.prototype.click = function(){ captured = { download: this.download, href: this.href }; }; try { document.querySelector('#openSyncBtn').click(); document.querySelector('#syncExportBtn').click(); } finally { HTMLAnchorElement.prototype.click = orig; } document.querySelector('#syncDialog [data-close-dialog]').click(); return captured; })()`);
  assert(exportOk && exportOk.download && /^fitness-records-\d{4}-\d{2}-\d{2}\.json$/.test(exportOk.download) && exportOk.href.startsWith('blob:'), 'export JSON creates blob download link', JSON.stringify(exportOk));

  // import validation with a temp file is covered in separate CDP step below if possible
  console.log('== 13. console / network errors ==');
  const realErrors = errors.filter(e => !e.includes('ERR_INTERNET_DISCONNECTED') && !e.includes('Failed to load resource') && !e.includes('net::ERR'));
  console.log('   errors:', JSON.stringify(errors));
  console.log('   netFailures:', JSON.stringify(netFailures));
  assert(realErrors.length === 0, 'no uncaught JS exceptions / console errors', realErrors.join(' | '));

  console.log('== 14. mobile 390px overflow check ==');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
  await sleep(250);
  for (const v of ['overview', 'plan', 'log', 'body', 'pr', 'bmi']) {
    await evalJs(`window.FitnessApp && document.querySelector('#tab-${v}').click()`);
    await sleep(160);
    const m = await evalJs(`({sw:document.documentElement.scrollWidth, iw:window.innerWidth, bodySw:document.body.scrollWidth})`);
    assert(m.sw <= 391, 'mobile no horizontal overflow: ' + v, JSON.stringify(m));
  }
  await evalJs(`document.querySelector('#tab-overview').click()`);
  await sleep(150);
  await screenshot('11-mobile-overview.png', true);
  await evalJs(`document.querySelector('#tab-log').click()`);
  await sleep(150);
  await screenshot('12-mobile-log.png', true);
  await evalJs(`document.querySelector('#tab-bmi').click()`);
  await sleep(150);
  await screenshot('13-mobile-bmi.png', true);

  console.log('\n==== RESULT ====');
  console.log('passed:', passed, 'failed:', failed);
  if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
  try { await send('Browser.close'); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
  process.exit(failed ? 1 : 0);
}

main().catch(async e => {
  console.error('E2E fatal:', e);
  console.error('collected errors:', errors);
  try { if (ws) await send('Browser.close'); } catch (_) {}
  try { chrome.kill(); } catch (_) {}
  process.exit(2);
});
