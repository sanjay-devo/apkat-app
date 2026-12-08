/**
 * Global disclosure behaviour for dashboard cards.
 * Every supported card starts collapsed, including cards rendered later by
 * live Firebase updates, route changes, tables, and permission lists.
 */
export function enableGlobalCardCollapse(root) {
  const cardSelector = '.card, .perm-card, .table-card';

  const initialize = (scope = root) => {
    const cards = [];
    if (scope.nodeType === Node.ELEMENT_NODE && scope.matches(cardSelector)) cards.push(scope);
    if (scope.querySelectorAll) cards.push(...scope.querySelectorAll(cardSelector));

    for (const card of cards) {
      if (card.dataset.collapseReady === 'true') continue;

      const header = Array.from(card.children).find((child) =>
        child.matches('.card-header, .perm-head, .table-toolbar, h2, h3'));
      if (!header) continue;

      const content = Array.from(card.children).filter((child) => child !== header);
      if (!content.length) continue;

      const panelId = `card-panel-${Math.random().toString(36).slice(2, 10)}`;
      const panel = document.createElement('div');
      panel.id = panelId;
      panel.className = 'card-collapse-content';

      // Keep the card's original content and event handlers intact; only move
      // its existing child nodes into a disclosure panel.
      content.forEach((node) => panel.appendChild(node));
      card.appendChild(panel);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'card-collapse-toggle';
      toggle.textContent = 'Expand';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', panelId);
      toggle.setAttribute('aria-label', `Expand ${header.querySelector('h2, h3')?.textContent?.trim() || 'card'}`);
      header.appendChild(toggle);

      const setExpanded = (expanded) => {
        panel.hidden = !expanded;
        toggle.textContent = expanded ? 'Collapse' : 'Expand';
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${header.querySelector('h2, h3')?.textContent?.trim() || 'card'}`);
        card.classList.toggle('is-card-collapsed', !expanded);
      };

      toggle.addEventListener('click', () => {
        setExpanded(toggle.getAttribute('aria-expanded') !== 'true');
      });
      setExpanded(false);
      card.dataset.collapseReady = 'true';
    }
  };

  initialize(root);
  // Resolve the observer from the root document first so browser-like test
  // environments (for example jsdom) work without copying it to globalThis.
  const Observer = root?.ownerDocument?.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (!Observer) return () => {};

  const observer = new Observer((records) => {
    // Scan the root as well as added elements. This also catches cards whose
    // content is populated in a later DOM update after their wrapper appears.
    initialize(root);
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) initialize(node);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
