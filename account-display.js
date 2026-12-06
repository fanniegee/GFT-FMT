(() => {
  'use strict';
  if (window.gftAccountDisplayReady) return;
  window.gftAccountDisplayReady = true;
  const style = document.createElement('style');
  style.textContent = '.gft-password-toggle{display:inline-flex!important;align-items:center;justify-content:center;width:auto!important;min-height:32px;margin:6px 0 10px!important;padding:6px 12px!important;border:1px solid currentColor!important;border-radius:8px!important;background:transparent!important;color:inherit!important;font:600 12px Montserrat,Arial,sans-serif!important;letter-spacing:normal!important;cursor:pointer}.gft-password-toggle:focus-visible{outline:3px solid #35a2cf;outline-offset:3px}.gft-system-id,input[id*="ystemId"],input[name*="ystemId"],input[id*="ystem_id"],input[name*="ystem_id"]{font-weight:800!important}';
  document.head.append(style);
  const idPattern = /\bGFT-GEN\d+-[A-Za-z0-9]+\b/g;
  const protectedFields = new Set();
  let count = 0;
  function password(input) {
    if (input.type !== 'password' || input.dataset.gftVisibility) return;
    input.dataset.gftVisibility = 'ready';
    if (!input.id) input.id = 'gft-password-' + (++count);
    const pin = input.inputMode === 'numeric';
    const word = pin ? 'PIN' : 'password';
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'gft-password-toggle';
    button.setAttribute('aria-controls', input.id);
    function reset() { input.type = 'password'; button.textContent = 'Show ' + word; button.setAttribute('aria-pressed','false'); }
    reset();
    button.addEventListener('click', event => {
      event.preventDefault();
      const show = input.type === 'password'; input.type = show ? 'text' : 'password';
      button.textContent = (show ? 'Hide ' : 'Show ') + word;
      button.setAttribute('aria-pressed', String(show));
    });
    input.insertAdjacentElement('afterend', button);
    input.form?.addEventListener('submit', reset);
    input.form?.addEventListener('reset', reset);
    protectedFields.add(reset);
  }
  function text(node) {
    if (!node.nodeValue || !node.nodeValue.includes('GFT-GEN')) return;
    if (node.parentElement?.closest('script,style,textarea,input,select,option,pre,code,svg,canvas,[contenteditable],.gft-system-id')) return;
    const value = node.nodeValue;
    idPattern.lastIndex = 0;
    const matches = [...value.matchAll(idPattern)];
    if (!matches.length) return;
    const fragment = document.createDocumentFragment(); let last = 0;
    for (const match of matches) {
      fragment.append(document.createTextNode(value.slice(last, match.index)));
      const bold = document.createElement('strong'); bold.className = 'gft-system-id'; bold.textContent = match[0];
      fragment.append(bold); last = match.index + match[0].length;
    }
    fragment.append(document.createTextNode(value.slice(last))); node.replaceWith(fragment);
  }
  function scan(root) {
    if (root.nodeType === Node.TEXT_NODE) { text(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches('script,style,textarea,svg,canvas,[contenteditable],.gft-system-id')) return;
    if (root.matches('input')) password(root);
    root.querySelectorAll('input[type="password"]').forEach(password);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(text);
  }
  function start() {
    scan(document.body);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'characterData') text(record.target);
        else record.addedNodes.forEach(scan);
      }
    }).observe(document.body, { childList:true, subtree:true, characterData:true });
  }
  window.addEventListener('pagehide', () => protectedFields.forEach(reset => reset()));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
