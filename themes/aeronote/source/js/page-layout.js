// Journal controls enhance a complete, server-rendered article list.
const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motion = () => root.dataset.motion === 'on' && !reduced.matches;
const readPreference = key => { try { return localStorage.getItem(key); } catch { return null; } };
const savePreference = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const journal = document.querySelector('.journal-browser');
const entries = journal?.querySelector('[data-journal-list]');
const filterSelect = journal?.querySelector('[data-journal-filter]');
if (journal && entries && filterSelect) {
  const cards = [...entries.querySelectorAll('.journal-entry')];
  const viewButtons = [...journal.querySelectorAll('[data-journal-view]')];
  const count = journal.querySelector('.filter-status');
  const viewStatus = journal.querySelector('.journal-live-status');
  let feedback;
  function animateChange() {
    feedback?.cancel();
    if (motion() && typeof entries.animate === 'function') {
      feedback = entries.animate([{ opacity: .8, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    }
  }
  function setFilter(filter, persist = false) {
    if (![...filterSelect.options].some(option => option.value === filter)) filter = 'all';
    filterSelect.value = filter;
    let visible = 0;
    cards.forEach(card => {
      card.hidden = filter !== 'all' && card.dataset.category !== filter;
      if (!card.hidden) visible++;
    });
    if (count) count.textContent = `${filter === 'all' ? '全部' : filter} · ${visible} 篇`;
    if (persist) {
      savePreference('aeronote-journal-filter', filter);
      animateChange();
      dispatchEvent(new Event('scroll'));
    }
  }
  function setView(view, persist = false) {
    if (!['list', 'grid'].includes(view)) view = 'list';
    entries.dataset.view = view;
    viewButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.journalView === view)));
    if (persist) {
      savePreference('aeronote-entry-view', view);
      if (viewStatus) viewStatus.textContent = `已切换为${view === 'grid' ? '网格' : '列表'}视图。`;
      animateChange();
      dispatchEvent(new Event('scroll'));
    }
  }
  setFilter(readPreference('aeronote-journal-filter') || 'all');
  setView(readPreference('aeronote-entry-view') || 'list');
  const filterBar = journal.querySelector('.journal-filter-bar');
  const viewSwitch = journal.querySelector('.journal-view-switch');
  if (filterBar) filterBar.hidden = false;
  if (viewSwitch) viewSwitch.hidden = false;
  filterSelect.addEventListener('change', () => setFilter(filterSelect.value, true));
  viewButtons.forEach(button => button.addEventListener('click', () => {
    if (entries.dataset.view !== button.dataset.journalView) setView(button.dataset.journalView, true);
  }));
  const stopFeedback = () => { if (!motion()) feedback?.cancel(); };
  new MutationObserver(stopFeedback).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
  reduced.addEventListener('change', stopFeedback);
  addEventListener('pagehide', () => feedback?.cancel());
}

// Relate the two plan views to the corresponding collection entries.
const models = { '787-9': 'b787', 'A350-900': 'a350' };
document.querySelectorAll('.aircraft-entry').forEach(entry => {
  entry.addEventListener('toggle', () => {
    const model = models[entry.dataset.airframe];
    if (entry.open && model) document.querySelector(`[data-model="${model}"]:not([aria-pressed="true"])`)?.click();
  });
});
document.querySelectorAll('[data-model]').forEach(button => button.addEventListener('click', () => {
  const model = Object.keys(models).find(key => models[key] === button.dataset.model);
  document.querySelectorAll('.aircraft-entry[data-airframe]').forEach(entry => { entry.open = entry.dataset.airframe === model; });
}));
