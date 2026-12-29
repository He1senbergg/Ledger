// The APK reserves space for native controls. The page never handles their taps.
(() => {
  const key = location.pathname.split('/')[1];
  const host = document.querySelector({
    finance: '#sidebar', life: 'header.top', time: '.time-header-content',
    learn: 'main > header .topbar', weekly: 'header.top', atlas: '.globe-map-panel > header'
  }[key]);
  if (!host) return;

  if (key === 'learn') {
    const readOnly = new URLSearchParams(location.search).get('readonly') === '1';
    const label = document.getElementById('sync-label');
    if (label) label.dataset.compact = readOnly ? '只读' : '同步';
    // The website returns to ./, but the WebView only permits the exact entry file.
    // Normalize the link on activation, preserving the page's confirmation handler.
    if (readOnly) document.getElementById('switch-mode')?.addEventListener('click', event => {
      const link = event.currentTarget;
      if (link.getAttribute('href') === './') link.href = location.pathname;
    });
  }

  // Older downloaded pages may predate the pinned learning header.
  if (key === 'learn' && getComputedStyle(host.parentElement).position !== 'sticky') {
    host.closest('main').classList.add('ledger-old-study');
    new ResizeObserver(() => document.documentElement.style.setProperty('--study-heading',
      host.parentElement.offsetHeight + 'px')).observe(host.parentElement);
  }
  const slot = () => {
    const node = document.createElement('span');
    node.className = 'ledger-slot';
    node.setAttribute('aria-hidden','true');
    return node;
  };
  const refresh = slot();
  const first = host.firstElementChild;
  host.classList.add('ledger-' + key);
  if (key === 'finance') {
    const row = document.createElement('div');
    row.className = 'ledger-heading';
    first.before(row);
    row.append(first, refresh);
  } else first.after(refresh);

  let port;
  const pinned = key === 'atlas' || key === 'learn' || key === 'finance';
  function report() {
    if (!port) return;
    if (key === 'atlas' && host.parentElement.classList.contains('immersive')) {
      port.postMessage('atlas-fullscreen');
      return;
    }
    if (document.querySelector('dialog[open]') || !refresh.offsetWidth) {
      port.postMessage('hide');
      return;
    }
    const rect = refresh.getBoundingClientRect();
    const y = rect.top + (pinned ? 0 : scrollY);
    port.postMessage([document.documentElement.clientWidth, rect.left, y]
      .map(Math.round).join(','));
  }
  window.addEventListener('message', event => {
    if (event.data !== 'ledger-header' || !event.ports.length) return;
    port?.close();
    port = event.ports[0];
    report();
  });
  const sizes = new ResizeObserver(report);
  for (const node of [host, ...host.children, refresh, first]) sizes.observe(node);
  new MutationObserver(report).observe(document.body, {
    attributes:true, attributeFilter:['open'], subtree:true
  });
  if (key === 'atlas') {
    new MutationObserver(report).observe(host.parentElement, {attributes:true, attributeFilter:['class']});
  }
  window.addEventListener('resize', report);
})();
