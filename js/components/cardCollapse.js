import { icon } from './icons.js';

/**
 * Global disclosure behaviour for dashboard cards.
 * Expanded state is remembered by a stable card key so Firebase-driven DOM
 * replacements do not unexpectedly collapse a card the admin is using.
 */
const expandedCards = new Map();
const STORAGE_KEY = 'apkat.cardExpandedState.v1';
function readExpandedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const [key, value] of Object.entries(saved)) expandedCards.set(key, value === true);
  } catch { /* Storage may be unavailable; in-memory state still works. */ }
}
function persistExpandedState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(expandedCards))); }
  catch { /* Private browsing or storage quota: keep current-page state. */ }
}
readExpandedState();
const cardSelector = '.card, .perm-card, .table-card';

function cardTitle(card, header) {
  return card.dataset.collapseKey ||
    header.querySelector('h2, h3, [data-card-title]')?.textContent?.trim() ||
    card.getAttribute('aria-label') ||
    card.querySelector('caption')?.textContent?.trim() ||
    'card';
}

function stableCardKey(card, header) {
  const title = cardTitle(card, header);
  const parent = card.parentElement;
  const siblings = parent ? Array.from(parent.children).filter((node) =>
    node.matches?.(cardSelector) &&
    (node.dataset.collapseKey || node.querySelector('.card-header h2, .card-header h3, .perm-head h3, .table-toolbar h2, .table-toolbar h3')?.textContent?.trim() || node.getAttribute('aria-label')) === title
  ) : [];
  const ordinal = Math.max(0, siblings.indexOf(card));
  return [location.hash || 'dashboard', parent?.className || '', card.className || '', title, ordinal].join('|');
}

export function enableGlobalCardCollapse(root) {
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

      const title = cardTitle(card, header);
      const key = stableCardKey(card, header);
      const panelId = `card-panel-${Math.random().toString(36).slice(2, 10)}`;
      const panel = document.createElement('div');
      panel.id = panelId;
      panel.className = 'card-collapse-content';
      content.forEach((node) => panel.appendChild(node));
      card.appendChild(panel);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'card-collapse-toggle icon-btn';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', panelId);
      toggle.setAttribute('title', 'Expand');
      toggle.setAttribute('aria-label', `Expand ${title}`);
      header.appendChild(toggle);

      const setExpanded = (expanded) => {
        expandedCards.set(key, expanded);
        persistExpandedState();
        panel.hidden = !expanded;
        toggle.replaceChildren(icon(expanded ? 'chevron-up' : 'chevron-down', { size: 18 }));
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('title', expanded ? 'Collapse' : 'Expand');
        toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${title}`);
        card.classList.toggle('is-card-collapsed', !expanded);
      };

      toggle.addEventListener('click', () => {
        setExpanded(toggle.getAttribute('aria-expanded') !== 'true');
      });
      setExpanded(expandedCards.get(key) === true);
      card.dataset.collapseKeyResolved = key;
      card.dataset.collapseReady = 'true';
    }
  };

  initialize(root);
  const Observer = root?.ownerDocument?.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (!Observer) return () => {};
  const observer = new Observer((records) => {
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
