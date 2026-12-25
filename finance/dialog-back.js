// A history entry for each modal, never for a panel or an ordinary page visit.
// Native dialogs still handle Escape and retain their usual focus restoration.
(() => {
  const key = 'financeDialogDepth';
  const depthOf = state => Number.isSafeInteger(state?.[key]) && state[key] > 0 ? state[key] : 0;
  let depth = depthOf(history.state);
  let returningTo = null;
  let modals = [];

  function alignHistory() {
    if (returningTo !== null) return;
    if (depth > modals.length) {
      returningTo = modals.length;
      history.go(returningTo - depth);
      return;
    }
    while (depth < modals.length) {
      try {
        history.pushState({...history.state, [key]: depth + 1}, '');
        depth++;
      } catch {
        // If the browser disallows history changes, native dialog controls still work.
        break;
      }
    }
  }

  function update(records) {
    for (const {target, oldValue} of records) {
      if (oldValue !== null || !target.matches('dialog:modal')) continue;
      modals = modals.filter(dialog => dialog !== target);
      modals.push(target);
    }
    modals = modals.filter(dialog => dialog.matches('dialog:modal') && dialog.isConnected);
  }

  const observer = new MutationObserver(records => {
    update(records);
    alignHistory();
  });
  observer.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true});

  addEventListener('popstate', event => {
    update(observer.takeRecords());
    const expected = returningTo;
    returningTo = null;
    depth = depthOf(event.state);
    if (expected === null || depth < expected) {
      // A user Back closes the topmost layer. A programmatic Back from ×,
      // Escape or Save must not close an extra dialog.
      while (modals.length > depth) modals.pop().close();
    }
    // Forward into an old modal entry must never recreate a form or a draft.
    alignHistory();
  });

  // A reload while a modal was open recreates the page but not the modal.
  alignHistory();
})();
