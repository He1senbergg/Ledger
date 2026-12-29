const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(process.env.LEDGER_TEST_ROOT || path.join(__dirname, '..'));
const origin = 'https://learn-dark.test';
const api = 'https://api.github.com/repos/He1senbergg/LearnLedger-Data';
const records = [
  { id: 'main', title: '03.01 + P01｜测试双线课程', quadrant: 'now', notes: '学习目标：仅使用合成任务。', completed: false },
  { id: 'done', title: '02.01｜已完成课程', quadrant: 'now', notes: '合成历史。', completed: true, completedAt: '2026-12-24T05:30:00Z' },
  { id: 'plan', title: '03.02｜下一门课程', quadrant: 'plan', notes: '下一步合成实验。', completed: false },
  { id: 'quick', title: '快速复习测试', quadrant: 'quick', notes: '合成日常事项。', completed: false },
  { id: 'later', title: 'X.03｜未来课程测试', quadrant: 'later', notes: '合成未来事项。', completed: false },
];
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const mode = process.env.BASELINE ? 'baseline' : 'candidate';

async function fixture(browser, width, dark, reader = false, conflict = false) {
  const mobile = width < 761;
  const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
  const requests = [], errors = [], unknown = [];
  const state = { status: 200, delay: 0, remote: structuredClone(records) };
  if (conflict) state.remote[0].title += '（云端更新）';
  await context.addInitScript(({ records, conflict }) => {
    const local = structuredClone(records); if (conflict) local[0].title += '（本机更新）';
    localStorage.setItem('learnledger.board.v1', JSON.stringify({ tasks: local, baseline: records }));
    localStorage.setItem('learnledger.entries.v1', JSON.stringify([{ topic: '历史学习（合成）', date: '2026-12-01', minutes: 45, outcome: '合成复盘', next: '下一步测试' }]));
    localStorage.setItem('learnledger-token', 'EDITOR_TEST');
    localStorage.setItem('learnledger.reader.token.v1', 'READER_TEST');
    const D = Date; window.Date = class extends D { constructor(...args) { super(...(args.length ? args : ['2026-12-29T01:00:00Z'])); } };
    // Exercise the real readonly copy fallback rather than inserting a mock dialog.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('Copy unavailable'); } } });
  }, { records, conflict });
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin) {
      let name = url.pathname; if (name.endsWith('/')) name += 'index.html';
      try { return await route.fulfill({ contentType: types[path.extname(name)] || 'application/octet-stream', body: await fs.readFile(path.join(root, name)) }); }
      catch { return route.fulfill({ status: 404 }); }
    }
    if (!req.url().startsWith(api)) { unknown.push(url.origin); return route.abort(); }
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,accept,content-type', 'access-control-allow-methods': 'GET,PUT,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    requests.push({ method: req.method(), token: req.headers().authorization });
    if (state.delay) await new Promise(resolve => setTimeout(resolve, state.delay));
    const data = url.pathname.endsWith('/contents/tasks.json') ? { sha: 'a'.repeat(40), encoding: 'base64', content: Buffer.from(JSON.stringify(state.remote)).toString('base64') } : { private: true };
    return route.fulfill({ status: state.status, headers: cors, json: state.status === 200 ? data : {} });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + '/learn/' + (reader ? '?readonly=1' : ''));
  const label = value => page.waitForFunction(value => document.querySelector('#sync-state').textContent === value, value);
  await label(conflict ? '待处理冲突' : reader ? '已读取' : '已同步');
  return { context, page, state, requests, errors, unknown, label };
}

// Computed RGB layers over their parents. For gradients use every declared colour stop,
// including the worst contrast; for a transparent focus outline measure the outer surface.
async function sample(page, selector, pseudo = '', kind = 'text') {
  return page.locator(selector).first().evaluate((element, { pseudo, kind }) => {
    const parse = color => [...color.matchAll(/[\d.]+/g)].map(x => +x[0]);
    const rgba = color => { const p = parse(color); return [p[0], p[1], p[2], p[3] ?? 1]; };
    const mix = (top, lower) => top.slice(0, 3).map((v, i) => v * top[3] + lower[i] * (1 - top[3]));
    const lum = rgb => rgb.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
    const hex = rgb => '#' + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
    let ancestors = []; for (let e = element; e; e = e.parentElement) ancestors.unshift(e);
    let surfaces = [[255, 255, 255]];
    for (let e of ancestors) {
      if (e === element && ['outline','boundary','background','shadow'].includes(kind)) break;
      const s = getComputedStyle(e), bg = rgba(s.backgroundColor);
      if (bg[3]) surfaces = surfaces.map(v => mix(bg, v));
      if (s.backgroundImage.startsWith('linear-gradient')) {
        const stops = s.backgroundImage.match(/rgba?\([^)]+\)/g)?.map(rgba) || [];
        if (stops.length) surfaces = surfaces.flatMap(v => stops.map(stop => mix(stop, v)));
      }
    }
    const style = getComputedStyle(element, pseudo || null), own = getComputedStyle(element);
    const fg = rgba(kind === 'outline' ? style.outlineColor : kind === 'boundary' ? style.borderTopColor : kind === 'background' ? style.backgroundColor : kind === 'shadow' ? style.boxShadow.match(/rgba?\([^)]+\)/)?.[0] || 'rgba(0, 0, 0, 0)' : style.color);
    let opacity = ancestors.reduce((v, e) => v * Number(getComputedStyle(e).opacity), 1);
    if (pseudo) opacity *= Number(style.opacity);
    const variants = surfaces.map(bg => { const visible = mix([fg[0], fg[1], fg[2], fg[3] * opacity], bg); return { foreground: hex(visible), background: hex(bg), ratio: +ratio(visible, bg).toFixed(2) }; });
    variants.sort((a,b) => a.ratio-b.ratio);
    return { ...variants[0], computed: kind === 'outline' ? style.outlineColor : kind === 'boundary' ? style.borderTopColor : style.color, fill: own.backgroundColor, fontSize: style.fontSize, weight: style.fontWeight, opacity, outlineStyle: style.outlineStyle };
  }, { pseudo, kind });
}

async function run(browser, width, dark, reader = false) {
  const f = await fixture(browser, width, dark, reader); const { context, page, state, requests, errors, unknown, label } = f;
  const results = {};
  const take = async (label, selector, pseudo = '', kind = 'text') => { results[label] = await sample(page, selector, pseudo, kind); };
  const tab = name => page.locator(`#study nav [aria-controls=${name}]`).click();
  try {
    await take('body', 'main .brand h1'); await take('banner heading', '.hero h2'); await take('day-info', '.day-info time');
    await take('hero copy', '.hero .copy-day');
    if (dark) await take('hero copy boundary', '.hero .copy-day', '', 'shadow');
    if (width > 760) {
      await page.locator('.copy-day').hover(); await take('hero copy hover', '.hero .copy-day');
      await page.mouse.down(); await take('hero copy pressed', '.hero .copy-day'); await page.mouse.move(0, 0); await page.mouse.up();
    }
    await take('selected nav', '#study nav [aria-current]');
    await take('inactive nav', '#study nav button:not([aria-current])'); await take('sync ready', '#sync-state');
    await take('sync ready dot', '.sync-dot', '', 'background'); await take('sync trigger boundary', '#open-sync', '', 'boundary');
    await take('theory title', '.theory .focus-lesson h3'); await take('theory number', '.theory .focus-meta .number');
    await take('practice title', '.practice .focus-lesson h3'); await take('practice number', '.practice .focus-meta .number');
    await take('theory copy', '.theory .focus-actions .copy'); await take('practice copy', '.practice .focus-actions .copy');
    await take('review copy', '.review .copy'); await take('review prompt', '.review p');
    await page.locator('#today .toggle-notes').first().click(); await take('expanded notes', '.theory .handout');
    if (width > 760) { await page.locator('.theory .focus-actions .copy').hover(); await take('theory copy hover', '.theory .focus-actions .copy'); await page.mouse.move(0,0); }
    // Open readonly fallback, assert contents and dialog contrast.
    await page.locator('.copy-day').click(); await page.locator('#manual-copy[open]').waitFor();
    assert.ok((await page.locator('#manual-copy textarea').inputValue()).length);
    await take('readonly textarea', '#manual-copy textarea'); await take('readonly boundary', '#manual-copy textarea', '', 'boundary');
    await take('manual dialog description', '#manual-copy p'); await take('manual close', '#manual-copy button'); await page.locator('#manual-copy button').click();
    await tab('catalog'); await take('catalog course name', '#catalog .lesson-name'); await take('catalog number', '#catalog .number');
    await page.locator('#catalog .lesson summary').first().click(); await take('catalog lesson', '#catalog .handout');
    await tab('history'); await take('history course', '#finished .lesson-name');
    if (!reader) { await page.locator('#archive summary').click(); await take('history archive', '#archive li p'); }
    await tab('quadrants');
    for (const id of ['now','plan','quick','later']) {
      await take(`quadrant ${id}`, `.quadrant[data-id=${id}] h2`); await take(`quadrant ${id} axes`, `.quadrant[data-id=${id}] .axes`);
      await take(`quadrant ${id} task`, `.quadrant[data-id=${id}] .task h3`); await take(`quadrant ${id} note`, `.quadrant[data-id=${id}] .task p`);
      if (!reader) await take(`quadrant ${id} add`, `.quadrant[data-id=${id}] .add`);
    }
    await page.locator('.quadrant[data-id=now] .completed summary').click();
    await take('completed name', '.completed-list .task h3'); await take('completed date', '.completed-list .task time');
    if (!reader) {
      await page.locator('.quadrant[data-id=now] .add').click();
      await take('editor placeholder', '#editor textarea', '::placeholder'); await take('editor title input boundary', '#editor input', '', 'boundary');
      await take('editor select', '#editor select'); await take('editor select boundary', '#editor select', '', 'boundary'); await take('editor notes boundary', '#editor textarea', '', 'boundary');
      await take('cancel button', '#cancel'); await take('cancel boundary', '#cancel', '', 'boundary'); await take('save button','#editor .primary');
      await page.locator('#editor input').fill('   '); await page.locator('#editor .primary').click();
      await page.locator('#editor-error:not(:empty)').waitFor(); await take('editor validation', '#editor-error');
      await page.locator('#editor input').fill('未保存学习事项'); await page.locator('#editor textarea').fill('未保存的备注');
      await page.locator('#editor select').selectOption('plan');
      // Keyboard-navigation focus outline in actual :focus-visible state.
      await page.locator('#editor input').focus(); await page.keyboard.press('Tab'); await take('keyboard focus outline', '#editor select', '', 'outline');
      assert.equal(results['keyboard focus outline'].outlineStyle, 'solid');
      const fills=[];
      for (const scheme of ['light','dark','light']) {
        await page.emulateMedia({ colorScheme: scheme });
        assert.equal(await page.locator('#editor input').inputValue(),'未保存学习事项');
        assert.equal(await page.locator('#editor textarea').inputValue(),'未保存的备注');
        assert.equal(await page.locator('#editor select').inputValue(),'plan');
        assert.ok(await page.locator('#editor[open]').isVisible());
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), scheme);
        fills.push(await page.locator('#editor textarea').evaluate(el=>getComputedStyle(el).backgroundColor));
      }
      assert.deepEqual(fills, ['rgb(255, 255, 255)','rgb(34, 45, 59)','rgb(255, 255, 255)']);
      await page.emulateMedia({colorScheme: dark ? 'dark' : 'light'});
      await page.locator('#cancel').click(); await page.locator('.quadrant[data-id=now] .pending .edit').first().click(); await take('edit delete', '#remove'); await page.locator('#cancel').click();
    } else assert.equal(await page.locator('#editor').count(),0);
    await page.locator('#open-sync').click(); await take('sync modal heading','#sync-title'); await take('sync mode link','#switch-mode'); await take('sync message','#sync-message'); await take('sync details','#sync-details'); await take('sync close','#close-sync');
    if (reader) { state.status=503; await page.locator('#sync-now').click(); await label('读取失败'); } else {
      state.delay=700; await page.locator('#sync-now').click(); await page.locator('#sync-now:disabled').waitFor(); await take('sync disabled primary','#sync-now'); await take('sync loading chip','#sync-state'); state.status=401; await label('同步失败'); state.delay=0;
    }
    await take('sync error chip','#sync-state'); await take('sync warning dot','.sync-dot','','background'); await take('sync error message','#sync-message'); await take('sync token input','#connect input[name=token]'); await take('sync token boundary','#connect input[name=token]','','boundary'); await take('sync help','#sync-help');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1),false);
    assert.deepEqual(errors,[]); assert.deepEqual(unknown,[]); assert.ok(requests.every(x=>x.method==='GET' && x.token===`Bearer ${reader?'READER_TEST':'EDITOR_TEST'}`));
    console.log(JSON.stringify({mode,width,dark,reader,requests:requests.length,results}));
    if (mode === 'candidate' && dark) {
      for (const [label, result] of Object.entries(results)) {
        const required = /(?:boundary|outline| dot)$/.test(label) ? 3 : label === 'banner heading' ? 3 : label === 'sync disabled primary' ? 3 : 4.5;
        assert.ok(result.ratio>=required, `${label} ${result.ratio}:1 < ${required}:1 at ${width}px`);
      }
      assert.ok(results['hero copy'].fill !== 'rgb(239, 245, 255)');
    }
  } finally { await context.close(); }
}
async function conflict(browser) {
  const f = await fixture(browser,1440,true,false,true);
  try {
    await f.page.locator('#open-sync').click();
    const results={}; for(const [name,selector] of [['conflict legend','#sync-conflicts legend'],['conflict option','#sync-conflicts label span'],['disabled apply','#sync-apply']]) results[name]=await sample(f.page,selector);
    assert.ok(await f.page.locator('#sync-apply').isDisabled());
    console.log(JSON.stringify({mode,state:'conflict',results}));
    if(mode==='candidate') for(const [name,r] of Object.entries(results)) assert.ok(r.ratio>=(name==='disabled apply'?3:4.5), `${name} ratio ${r.ratio}`);
  } finally { await f.context.close(); }
}
(async () => {
  const p = process.env.CHROMIUM || (await require('@sparticuz/chromium').default.executablePath());
  const args = process.env.CHROMIUM ? ['--no-sandbox','--disable-dev-shm-usage'] : require('@sparticuz/chromium').default.args;
  const browser = await chromium.launch({executablePath:p,args});
  try { for(const [w,d,r] of [[320,true,false],[390,true,false],[1440,true,false],[390,true,true],[1440,false,false]]) if(!process.env.LEARN_DARK_WIDTH || Number(process.env.LEARN_DARK_WIDTH)===w) await run(browser,w,d,r); await conflict(browser); }
  finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
