import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../finance/dialog-back.js', import.meta.url), 'utf8');
function fixture({gutter = true} = {}) {
  const values = new Set(), listeners = {}, calls = [];
  let mutation;
  const root = {clientWidth: gutter ? 985 : 1000, classList: {
    toggle(name, force) { if (force) values.add(name); else values.delete(name); },
    add(...names) { names.forEach(name => values.add(name)); },
    remove(...names) { names.forEach(name => values.delete(name)); }
  }};
  const scope = {
    document: {documentElement: root, body: {}}, innerWidth: 1000, scrollX: 0, scrollY: 450,
    history: {state: {}, pushState(state) { this.state = state; }, go(n) { calls.push(['go', n]); }},
    scrollTo(options) { calls.push(['scroll', options.left, options.top]); },
    addEventListener(name, callback) { listeners[name] = callback; },
    MutationObserver: class {
      constructor(callback) { mutation = callback; }
      observe() {}
      takeRecords() { return []; }
    }
  };
  runInNewContext(source, scope);
  function dialog() {
    return {open: false, isConnected: true, matches() { return this.open; },
      close() {this.open = false;}};
  }
  function show(d) {
    d.open = true; mutation([{target:d, oldValue:null}]);
  }
  function close(d) {
    d.close(); mutation([{target:d, oldValue:''}]);
  }
  return {scope, values, calls, dialog, show, close, listeners};
}

test('nested modal maintains background lock until final close and restores scroll', () => {
  const f = fixture(), first = f.dialog(), second = f.dialog();
  f.show(first);
  assert.ok(f.values.has('finance-modal-locked'));
  assert.ok(f.values.has('finance-modal-gutter'));
  f.show(second);
  f.close(second);
  assert.ok(f.values.has('finance-modal-locked'));
  f.scope.scrollY = 480;
  f.close(first);
  assert.equal(f.values.size, 0);
  assert.deepEqual(f.calls.filter(c=>c[0]==='scroll'), [['scroll',0,450]]);
});
test('Back closes one nested layer, then unlocks original page', () => {
  const f = fixture({gutter:false}), first = f.dialog(), second = f.dialog();
  f.show(first); f.show(second);
  assert.ok(!f.values.has('finance-modal-gutter'));
  f.listeners.popstate({state:{financeDialogDepth:1}});
  assert.equal(second.open,false);
  assert.equal(first.open,true);
  assert.ok(f.values.has('finance-modal-locked'));
  f.listeners.popstate({state:{}});
  assert.equal(first.open,false);
  assert.equal(f.values.size,0);
  assert.ok(!f.calls.some(c=>c[0]==='scroll'));
});
