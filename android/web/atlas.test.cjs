// Load the signed APK's Atlas entry and exercise both local and simulated private storage.
module.exports = async function checkAtlas(browser, dir) {
  const assert = require('node:assert/strict'), fs = require('node:fs');
  const base = 'https://atlas.fixture.appassets.androidplatform.net';
  const assets = dir + '/assets';
  const p = await browser.newPage({viewport:{width:360,height:800}, isMobile:true,
    hasTouch:true, serviceWorkers:'block'});
  const errors = [], loaded = new Set();
  p.on('pageerror', e => errors.push(e.message));
  p.setDefaultTimeout(12000);
  let connected = false;
  const dataModules = new Set();
  await p.route('**/*', route => {
    const u = new URL(route.request().url()), file = assets + u.pathname;
    if (u.origin !== base || !fs.existsSync(file)) {
      errors.push(u.pathname);
      return route.abort();
    }
    loaded.add(u.pathname);
    if (u.pathname === '/atlas/data.mjs') dataModules.add(u.href);
    if (u.pathname === '/atlas/index.html') {
      let html = fs.readFileSync(file, 'utf8');
      if (connected) {
        const script = fs.readFileSync(assets + '/mobile/credentials.js','utf8')
          .replace('@@SITE@@',"'atlas'").replace('@@REVISION@@',"'test'").replace('@@AUTO@@','true');
        html = html.replace('<head>', () => '<head><script>' + script + '</script>');
      }
      html = html.replace('</head>',"<link rel='stylesheet' href='/mobile/header.css'><script defer src='/mobile/header.js'></script></head>");
      return route.fulfill({contentType:'text/html; charset=UTF-8',body:html,
        headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; worker-src 'self'; connect-src 'self' https://tiles.maps.eox.at https://a.tiles.maps.eox.at https://b.tiles.maps.eox.at https://c.tiles.maps.eox.at https://d.tiles.maps.eox.at https://elevation-tiles-prod.s3.amazonaws.com; img-src 'self' data:; media-src blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
    }
    return route.fulfill({path:file,contentType:/\.m?js$/.test(file)?'text/javascript':undefined});
  });
  const point = {name:'Test point',lat:32,lon:118,date:'2025'};
  const save = (visit = point) => {
    // The query string is part of the module identity and its storage connection.
    assert.equal(dataModules.size, 1, 'Expected one active Atlas data module');
    return p.evaluate(async ([url, v]) => (await import(url)).saveVisit(v), [[...dataModules][0], visit]);
  };
  const ready = () => p.waitForSelector('#storage:enabled',{state:'attached'});
  const connectHeader = () => p.evaluate(() => {
    const ch = new MessageChannel();
    ch.port1.onmessage = e => window.layout = e.data;
    window.postMessage('ledger-header', location.origin, [ch.port2]);
  });
  try {
    await p.goto(base + '/atlas/index.html');
    await ready();
    assert.equal(await p.textContent('#storage'),'仅本机');
    assert.match(await save(),/^local:/);
    // Each pause resumes the same timeline. Keep it longer than six pairs of
    // real taps, even when software rendering delays the next animation frame.
    for (let i = 1; i <= 12; i++) {
      const stop = {...point, name:'Test stop ' + i, lat:32+i/3, lon:118+i/2,
        date:'2025-01-' + String(i).padStart(2, '0')};
      assert.match(await save(stop), /^local:/);
    }
    await p.reload();
    await ready();
    await connectHeader();
    await p.waitForFunction(() => window.layout && window.layout !== 'hide');
    for (const width of [320,360,393,430,800,1280]) {
      await p.setViewportSize({width,height:width===800?360:800});
      await p.waitForFunction(() => parseInt(window.layout) === innerWidth);
      const [brand,slot,buttons] = await Promise.all(['.brand','.ledger-slot','header .actions'].map(s=>p.locator(s).first().boundingBox()));
      assert.ok(brand.x+brand.width <= slot.x+1 && slot.width===44 &&
        slot.x+44<=buttons.x+1 && buttons.x+buttons.width<=width+1, 'Atlas header width '+width);
    }
    await p.setViewportSize({width:360,height:800});
    await p.click('#library');
    await p.waitForFunction(() => window.layout === 'hide');
    assert.match(await p.innerText('#detailBody'),/Test point/);
    await p.goBack();
    await p.waitForFunction(() => window.layout !== 'hide' && !document.querySelector('dialog[open]'));
    await p.click('#fullscreen');
    await p.waitForFunction(() => window.layout === 'atlas-fullscreen');
    const play = p.locator('#screenPlay');
    const appearance = () => play.evaluate(b => [getComputedStyle(b).opacity, getComputedStyle(b).filter.includes('blur(')]);
    const toggle = async (label, style) => {
      await play.tap();
      await p.waitForFunction(expected => document.querySelector('#screenPlay').getAttribute('aria-label') === expected,
        label, {timeout:3000});
      assert.equal(await play.getAttribute('aria-label'), label);
      assert.deepEqual(await appearance(), style);
    };
    assert.deepEqual(await appearance(), ['1',false]);
    for (const [width,height] of [[360,800],[800,360],[1280,800],[768,1024],[320,640],[393,852]]) {
      await p.setViewportSize({width,height});
      // Wait for the viewport and the previous tap's :active scale to settle.
      await p.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h &&
        document.querySelector('#screenPlay:not(:active)'), [width,height]);
      assert.equal(await p.evaluate(() => window.layout), 'atlas-fullscreen');
      const box = await play.boundingBox();
      assert.ok(box && box.width === 46 && box.height === 46);
      if (height > width) {
        assert.equal(box.x + box.width/2, width/2);
        for (const gap of [0,24,48,0]) {
          await play.evaluate((b,px) => document.documentElement.style.setProperty('--ledger-bottom-gap', px + 'px'), gap);
          const rect = await play.boundingBox();
          assert.equal(height - rect.y - rect.height + gap, 2 * rect.height);
        }
      } else {
        assert.equal(box.y + box.height/2, height/2);
        assert.ok(Math.abs(width - box.x - box.width - (height <= 590 ? 14 : width * .03)) < 1);
      }
      await toggle('暂停足迹', ['0.18',true]);
      await toggle('播放足迹', ['1',false]);
    }
    await p.goBack();
    await p.waitForFunction(() => parseInt(window.layout) === innerWidth);
    assert.equal(await play.isVisible(), false);
    assert.equal(await p.isVisible('#globePlay'), true);
    for (const path of ['annual/land.js','annual/terrain-hires/index.js','atlas/terrain/index.js',
      'atlas/boundary-worker.mjs','atlas/countries.bin','atlas/districts.bin','atlas/places-us.bin'])
      assert.ok(loaded.has('/'+path),path);
    connected = true;
    await p.reload();
    await p.evaluate(() => {
      const pair = new MessageChannel();
      window.calls = [];
      pair.port1.onmessage = e => {
        const msg = JSON.parse(e.data);
        window.calls.push(msg);
        const repo = 'example/AnnualReview-Data';
        const path = msg.url.slice(('https://api.github.com/repos/'+repo).length);
        const status = path === '/contents/atlas/visits.json' && msg.method === 'GET' ? 404 : 200;
        const body = path === '' ? {private:true,full_name:repo,default_branch:'main'} : [];
        pair.port1.postMessage(JSON.stringify({id:msg.id,status,text:JSON.stringify(body)}));
      };
      window.postMessage('ledger-github:test',location.origin,[pair.port2]);
    });
    await ready();
    assert.equal(await p.textContent('#storage'),'部分记录待核');
    assert.ok(await p.isVisible('#storage.warn'));
    assert.match(await save(),/^cloud:/);
    const calls = await p.evaluate(() => window.calls);
    assert.ok(calls.every(c => c.url.startsWith('https://api.github.com/repos/example/AnnualReview-Data') && !JSON.stringify(c).includes('ledger-app-test')));
    const tracks = calls.filter(c => c.url.includes('/contents/atlas/music/'));
    assert.equal(tracks.length,3);
    assert.ok(tracks.every(c => c.method==='GET' && c.raw));
    const writes = calls.filter(c => c.method !== 'GET');
    assert.equal(writes.length,1);
    assert.equal(writes[0].method,'PUT');
    assert.equal(writes[0].url,'https://api.github.com/repos/example/AnnualReview-Data/contents/atlas/visits.json');
    assert.equal(JSON.parse(Buffer.from(JSON.parse(writes[0].body).content,'base64')).visits.length,1);
    assert.deepEqual(errors,[]);
    console.log('Atlas APK offline map, local storage, navigation, responsive header and isolated sync passed');
  } finally { await p.close(); }
};
