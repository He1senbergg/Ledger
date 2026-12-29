// Installed before the site's own code in the main document. The handle is not a credential.
((site, revision, automatic) => {
  'use strict';
  const key = {finance:'financeledger-token', life:'lifeledger-token', time:'wl-token',
    learn:'learnledger-token', weekly:'weeklyledger-token', atlas:'annual.readonly.token.v1'}[site];
  if (!key || (site === 'learn' && new URLSearchParams(location.search).get('readonly') === '1')) return;
  const proto = Storage.prototype;
  const {getItem:get, setItem:set, removeItem:remove} = proto;
  const paused = 'ledger.app.disconnect.v1';
  const handle = 'ledger-app-' + revision;
  const legacy = get.call(localStorage,key) || (site !== 'learn' && get.call(sessionStorage,key));
  const state = get.call(localStorage,paused);
  const manual = state === 'manual:' + revision;
  const disconnected = manual || state === revision;
  // Explicit native choices shadow both WebView stores. Never erase a saved credential on a mode switch.
  let active = revision !== 'unavailable' && !disconnected && !(automatic && legacy);
  let shadow = !automatic && !manual || active;
  let saving = false;
  if (active) {
    const nativeFetch = window.fetch.bind(window);
    const pending = new Map();
    let port, next = 0;
    function transmit(call) {
      if (port && pending.has(call.data.id)) port.postMessage(JSON.stringify(call.data));
    }
    window.addEventListener('message', event => {
      if (port || event.data !== 'ledger-github:' + revision || !event.ports[0]) return;
      port = event.ports[0];
      port.onmessage = ({data}) => {
        const result = JSON.parse(data);
        pending.get(result.id)?.finish(result);
      };
      for (const call of pending.values()) transmit(call);
    });
    window.fetch = async (input, init = {}) => {
      const headers = new Headers(init.headers);
      const auth = headers.get('authorization') || '';
      if (!auth.startsWith('Bearer ledger-app-')) return nativeFetch(input, init);
      if (!active || auth !== 'Bearer ' + handle || typeof input !== 'string')
        throw new TypeError('请重新连接账本');
      const {signal} = init;
      if (signal?.aborted) throw signal.reason;
      return new Promise((resolve,reject) => {
        const id = ++next;
        const data = {id, url:input, method:init.method || 'GET', body:init.body || '',
          raw:headers.get('accept') === 'application/vnd.github.raw+json',
          version:headers.get('x-github-api-version') || ''};
        const abort = () => {
          port?.postMessage(JSON.stringify({id,cancel:true}));
          finish({});
        };
        const timeout = setTimeout(abort, 50000);
        function finish(result) {
          if (!pending.delete(id)) return;
          clearTimeout(timeout);
          signal?.removeEventListener('abort',abort);
          if (!result.status) return reject(signal?.reason || new TypeError('GitHub 请求未完成，请检查连接和仓库'));
          const headers = result.remaining ? {'x-ratelimit-remaining':result.remaining} : {};
          resolve(new Response([204,205].includes(result.status) ? null : result.text || '', {status:result.status,headers}));
        }
        const call = {data,finish};
        pending.set(id, call);
        signal?.addEventListener('abort',abort,{once:true});
        transmit(call);
      });
    };
  }
  proto.getItem = function(name) {
    if (name === key && shadow) return active && this === localStorage ? handle : null;
    return get.call(this,name);
  };
  proto.removeItem = function(name) {
    if (name === key) {
      if (saving) return shadow ? undefined : remove.call(this,name);
      set.call(localStorage,paused,revision);
      active = false;
      if (shadow) return;
    }
    return remove.call(this,name);
  };
  proto.setItem = function(name,value) {
    if (name !== key) return set.call(this,name,value);
    saving = true;
    queueMicrotask(() => { saving = false; });
    if (value === handle) {
      // Saving the prefilled settings form must not persist the handle or disconnect the port.
      remove.call(localStorage,paused);
      active = shadow = true;
      return;
    }
    set.call(this,name,value);
    if (shadow) remove.call(this === localStorage ? sessionStorage : localStorage,name);
    set.call(localStorage,paused,'manual:' + revision);
    active = shadow = false;
  };
})(@@SITE@@, @@REVISION@@, @@AUTO@@);
