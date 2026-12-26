// The APK reserves space for native controls. The page never handles their taps.
(() => {
  const key = location.pathname.split('/')[1];
  const host = document.querySelector({
    finance: '#sidebar', life: 'header.top', time: '.time-header-content',
    learn: 'main > header .topbar', weekly: 'header.top'
  }[key]);
  if (!host) return;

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
  const pinned = key === 'learn' || key === 'finance';
  function report() {
    if (!port) return;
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
  window.addEventListener('resize', report);
})();
