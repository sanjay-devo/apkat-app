/**
 * Global card disclosure behaviour.
 * Cards start collapsed on every dashboard route; newly-rendered cards are
 * picked up automatically when views update or navigate.
 */
export function enableGlobalCardCollapse(root) {
  const cardSelector = '.card, .perm-card, .table-card';
  const initialize = (scope) => {
    const cards = [];
    if (scope.matches?.(cardSelector)) cards.push(scope);
    cards.push(...(scope.querySelectorAll?.(cardSelector) || []));
    for (const card of cards) {
      if (card.dataset.collapseReady === 'true') continue;
      const header = card.querySelector(':scope > .card-header, :scope > .perm-head, :scope > .table-toolbar')
        || card.querySelector(':scope > h2, :scope > h3');
      if (!header) continue;
      const content = [...card.children].filter((child) => child !== header);
      if (!content.length) continue;

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'card-collapse-toggle';
      toggle.textContent = 'Expand';
      toggle.setAttribute('aria-expanded', 'false');
      header.appendChild(toggle);

      const setExpanded = (expanded) => {
        content.forEach((node) => { node.hidden = !expanded; });
        toggle.textContent = expanded ? 'Collapse' : 'Expand';
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${header.querySelector('h2, h3')?.textContent?.trim() || 'card'}`);
        card.classList.toggle('is-card-collapsed', !expanded);
      };
      toggle.addEventListener('click', () => setExpanded(toggle.getAttribute('aria-expanded') !== 'true'));
      setExpanded(false);
      card.dataset.collapseReady = 'true';
    }
  };

  initialize(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) initialize(node);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
