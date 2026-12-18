const root = document.documentElement;
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motion = () => root.dataset.motion === 'on' && !reduced.matches;
const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
let toastTimer;
function toast(message) {
  const element = $('.toast');
  if (!element) return;
  element.textContent = message;
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3200);
}

function preferences() {
  const night = root.dataset.theme === 'night';
  const theme = $('.theme-toggle');
  theme?.setAttribute('aria-label', night ? '切换到日间阅读' : '切换到夜航阅读');
  if (theme) theme.title = theme.getAttribute('aria-label');
  if ($('[data-theme-state]')) $('[data-theme-state]').textContent = night ? '夜航' : '日间';
  const button = $('.motion-toggle');
  if (button) {
    button.setAttribute('aria-pressed', String(!motion()));
    button.setAttribute('aria-label', reduced.matches ? '系统已开启减少动态效果' : motion() ? '暂停动效' : '开启动效');
    $('[data-motion-state]').textContent = reduced.matches ? '跟随系统' : motion() ? '开启' : '关闭';
    $('[data-motion-note]').textContent = reduced.matches ? '系统已减少动态效果，页面保持静态。' : '设置会在下次访问时保留。';
  }
  $('meta[name="theme-color"]').content = night ? '#0a101b' : '#f6f7f9';
}
$('.theme-toggle')?.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night';
  store('aeronote-theme', root.dataset.theme);
  preferences();
});
$('.motion-toggle')?.addEventListener('click', () => {
  if (reduced.matches) return toast('系统已开启减少动态效果，页面保持静态。');
  root.dataset.motion = motion() ? 'off' : 'on';
  store('aeronote-motion', root.dataset.motion);
  preferences();
});
reduced.addEventListener('change', () => {
  let saved;
  try { saved = localStorage.getItem('aeronote-motion'); } catch {}
  root.dataset.motion = reduced.matches || saved === 'off' ? 'off' : 'on';
  preferences();
});
preferences();
$$('[data-search-open],.reading-settings,.menu-toggle,.theme-toggle').forEach(control => { control.hidden = false; });
$$('[data-search-shortcut]').forEach(label => { label.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'; });

const menu = $('.menu-toggle');
const nav = $('.site-nav');
const settings = $('.reading-settings');
const compactHeader = matchMedia('(max-width: 1120px)');
function closeMenu(focus = false) {
  nav?.classList.remove('is-open');
  menu?.setAttribute('aria-expanded', 'false');
  menu?.setAttribute('aria-label', '打开导航');
  if (focus) menu?.focus();
}
function closeSettings(focus = false) {
  if (!settings?.open) return;
  settings.open = false;
  if (focus) $('summary', settings).focus();
}
menu?.addEventListener('click', () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  closeSettings();
  nav.classList.toggle('is-open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
  if (open) $('a', nav)?.focus();
});
settings?.addEventListener('toggle', () => { if (settings.open) closeMenu(); });
nav?.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
document.addEventListener('click', event => {
  if (!event.target.closest('.site-header')) closeMenu();
  if (!event.target.closest('.reading-settings')) closeSettings();
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.site-header')) closeMenu();
  if (!event.target.closest('.reading-settings')) closeSettings();
});
compactHeader.addEventListener('change', () => {
  const wasInNav = nav?.contains(document.activeElement);
  closeMenu();
  closeSettings();
  if (compactHeader.matches && wasInNav) menu?.focus();
});
addEventListener('pagehide', () => { closeMenu(); closeSettings(); });
addEventListener('pageshow', () => { closeMenu(); closeSettings(); });

const models = {
  b787: { maker: 'Boeing', name: '787-9', span: '翼展 60.1 m', length: '机长 62.8 m', note: '柔韧的机翼与发动机后缘锯齿。\n为长途飞行留下独特轮廓。', source: 'https://www.boeing.com/commercial/787/', wing: 'm292 192-213 89-40 36 17 4 232-63m24-66 213 89 40 36-17 4-232-63' },
  a350: { maker: 'Airbus', name: 'A350-900', span: '翼展 64.8 m', length: '机长 66.8 m', note: '标志性的驾驶舱风挡与上翘翼尖。\n在每一道弧线里，寻找效率。', source: 'https://www.aircraft.airbus.com/en/aircraft/a350/a350-900', wing: 'm292 187-215 104-42 17 11 24 35-18 207-55m24-72 215 104 42 17-11 24-35-18-207-55' }
};
$$('[data-model]').forEach(button => button.addEventListener('click', () => {
  const data = models[button.dataset.model];
  if (!data || button.getAttribute('aria-pressed') === 'true') return;
  $$('[data-model]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  const dossier = $('.aircraft-dossier');
  if (dossier) dossier.dataset.aircraft = button.dataset.model;
  for (const [selector, value] of Object.entries({ '[data-dossier-maker]': data.maker, '[data-dossier-name]': data.name, '[data-dossier-note]': data.note, '[data-span]': data.span, '[data-length]': data.length })) {
    if ($(selector)) $(selector).textContent = value;
  }
  $('.plan-wing')?.setAttribute('d', data.wing);
  $('.aircraft-plan')?.setAttribute('aria-label', data.maker + ' ' + data.name + ' 俯视轮廓示意图');
  $$('[data-model-source]').forEach(link => {
    link.href = data.source;
    link.textContent = `${data.maker} ${data.name} 官方产品资料 ↗`;
  });
}));

// The top-view markers have native disclosure equivalents below the drawing.
const drawing = $('.aircraft-drawing');
if (drawing) {
  for (const [part, label, number] of [['cockpit', '驾驶舱风挡', '01'], ['wing', '机翼与翼尖', '02'], ['engine', '涡扇发动机', '03']]) {
    const detail = $(`#part-${part}`);
    if (!detail) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `part-hotspot part-hotspot--${part}`;
    button.textContent = number;
    button.setAttribute('aria-label', `了解${label}`);
    button.setAttribute('aria-controls', detail.id);
    button.setAttribute('aria-expanded', String(detail.open));
    detail.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(detail.open)));
    button.addEventListener('click', () => {
      $$('.part-notes details').forEach(item => { item.open = item === detail; });
      detail.scrollIntoView({ block: 'center', behavior: motion() ? 'smooth' : 'instant' });
      $('summary', detail).focus({ preventScroll: true });
    });
    drawing.append(button);
  }
}

const grid = $('#aviation-articles:not([data-journal-list])');
$$('[data-filter]').forEach(button => button.addEventListener('click', () => {
  if (!grid) return;
  const filter = button.dataset.filter;
  $$('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  grid.classList.toggle('is-filtered', filter !== 'all');
  let count = 0;
  $$('.article-card', grid).forEach(card => {
    card.hidden = filter !== 'all' && card.dataset.category !== filter;
    if (!card.hidden) count++;
  });
  const filterStatus = $('.filter-status');
  if (filterStatus) filterStatus.textContent = `已显示${filter === 'all' ? '全部文章' : filter}，共 ${count} 篇。`;
  scheduleScroll();
}));
const galleryStrip = $('.photo-grid');
const galleryPosition = $('[data-gallery-position]');
const galleryProgress = $('[data-gallery-progress]');
let galleryFrame = 0;
let activePhoto = -1;
function galleryButtons() {
  if (!galleryStrip) return;
  $$('[data-gallery-step]').forEach(button => {
    const overflowing = galleryStrip.scrollWidth > galleryStrip.clientWidth + 2;
    button.hidden = !overflowing;
    button.disabled = Number(button.dataset.galleryStep) < 0 ? galleryStrip.scrollLeft <= 2 : galleryStrip.scrollLeft + galleryStrip.clientWidth >= galleryStrip.scrollWidth - 2;
  });
}
function updateGalleryState() {
  galleryFrame = 0;
  if (!galleryStrip) return;
  const figures = $$('figure', galleryStrip);
  if (!figures.length) return;
  const edge = galleryStrip.getBoundingClientRect().left + galleryStrip.clientLeft;
  const maxScroll = Math.max(0, galleryStrip.scrollWidth - galleryStrip.clientWidth);
  let nearest = 0;
  let distance = Infinity;
  figures.forEach((figure, index) => {
    const nextDistance = Math.abs(figure.getBoundingClientRect().left - edge);
    if (nextDistance < distance) { nearest = index; distance = nextDistance; }
  });
  if (maxScroll > 0 && galleryStrip.scrollLeft >= maxScroll - 2) nearest = figures.length - 1;
  const overflowing = maxScroll > 2;
  galleryStrip.tabIndex = overflowing ? 0 : -1;
  galleryStrip.setAttribute('aria-label', overflowing ? '云端相册，可横向滚动浏览' : '云端相册，三张摄影作品');
  figures.forEach((figure, index) => figure.classList.toggle('is-current', overflowing && index === nearest));
  if (galleryPosition && activePhoto !== nearest) {
    activePhoto = nearest;
    galleryPosition.textContent = `${String(nearest + 1).padStart(2, '0')} / ${String(figures.length).padStart(2, '0')}`;
    galleryPosition.setAttribute('aria-label', `相册位置：第 ${nearest + 1} 张，共 ${figures.length} 张`);
    galleryPosition.hidden = !overflowing;
  }
  galleryProgress?.style.setProperty('--gallery-progress', String(maxScroll > 0 ? Math.max(0, Math.min(1, galleryStrip.scrollLeft / maxScroll)) : 1));
  galleryButtons();
}
function scheduleGalleryState() { if (!galleryFrame) galleryFrame = requestAnimationFrame(updateGalleryState); }
function stepGallery(direction) {
  if (!galleryStrip) return;
  updateGalleryState();
  const figures = $$('figure', galleryStrip);
  const target = figures[Math.max(0, Math.min(figures.length - 1, activePhoto + direction))];
  if (!target) return;
  const left = galleryStrip.scrollLeft + target.getBoundingClientRect().left - galleryStrip.getBoundingClientRect().left;
  galleryStrip.scrollTo({ left, behavior: motion() ? 'smooth' : 'instant' });
}
$$('[data-gallery-step]').forEach(button => button.addEventListener('click', () => stepGallery(Number(button.dataset.galleryStep))));
galleryStrip?.addEventListener('scroll', scheduleGalleryState, { passive: true });
galleryStrip?.addEventListener('keydown', event => {
  if (event.target !== galleryStrip || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  stepGallery(event.key === 'ArrowRight' ? 1 : -1);
});
addEventListener('resize', scheduleGalleryState, { passive: true });
addEventListener('pageshow', scheduleGalleryState);
scheduleGalleryState();

// Airport codes are an editorial index, with no implied personal itinerary.
const airportLinks = $$('[data-airport]');
const airportPanels = $$('[data-airport-panel]');
function selectAirport(code) {
  if (!airportPanels.some(panel => panel.dataset.airportPanel === code)) return;
  airportPanels.forEach(panel => { panel.hidden = panel.dataset.airportPanel !== code; });
  airportLinks.forEach(link => {
    const selected = link.dataset.airport === code;
    link.classList.toggle('is-selected', selected);
    if (selected) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  // Use the longest incoming line so the icon has room between labels.
  const arcs = $$('.route-arc');
  arcs.forEach(arc => arc.classList.toggle('is-active', arc.dataset.airports.split(' ').includes(code)));
  const route = arcs.filter(arc => arc.classList.contains('is-active'))
    .sort((a, b) => b.getTotalLength() - a.getTotalLength())[0];
  const jet = $('.route-jet');
  if (route && jet) {
    const reverse = route.dataset.airports.startsWith(code);
    jet.style.offsetPath = 'path("' + route.getAttribute('d') + '")';
    jet.style.offsetRotate = reverse ? 'reverse' : 'auto';
    jet.style.animationDirection = reverse ? 'reverse' : 'normal';
    jet.getAnimations?.().forEach(animation => { animation.currentTime = 0; });
  }
  const status = $('[data-route-status]');
  if (status) status.textContent = `已选择 ${code}，显示对应主题文章与素材。`;
}
airportLinks.forEach(link => link.addEventListener('click', event => {
  if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  selectAirport(link.dataset.airport);
  history.replaceState(history.state, '', link.hash);
}));
function readDestination() {
  const code = location.hash.slice('#airport-'.length);
  selectAirport(airportPanels.some(panel => panel.dataset.airportPanel === code) ? code : 'PEK');
}
if (airportPanels.length) {
  readDestination();
  addEventListener('hashchange',readDestination);
}


const dialog = $('#search-dialog');
const input = $('#search-input');
const status = $('.search-status');
const results = $('.search-results');
const retry = $('.search-retry');
let entries;
let loading;
let searchTimer;
let searchOpener;
function renderResults() {
  if (!entries) return;
  const query = input.value.trim().toLocaleLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const matches = words.length ? entries.filter(entry => words.every(word => entry.search.includes(word))) : entries;
  results.replaceChildren();
  status.textContent = query ? matches.length ? `找到 ${matches.length} 篇文章。` : `没有找到「${input.value.trim()}」，换个关键词再试试。` : `共 ${entries.length} 篇文章，也可以输入关键词。`;
  matches.slice(0, 16).forEach(entry => {
    const link = document.createElement('a');
    link.className = 'search-result';
    link.href = entry.url;
    const title = document.createElement('strong');
    title.textContent = entry.title;
    const description = document.createElement('span');
    const start = query ? Math.max(0, entry.content.toLocaleLowerCase().indexOf(words[0]) - 25) : 0;
    description.textContent = entry.content.slice(start, start + 110);
    link.append(title, description);
    results.append(link);
  });
}
async function loadIndex() {
  if (entries) return renderResults();
  if (loading) return loading;
  status.textContent = '正在展开飞行日志…';
  retry.hidden = true;
  loading = (async () => {
    try {
      const response = await fetch(dialog.dataset.source, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Index unavailable');
      const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
      if (xml.querySelector('parsererror')) throw new Error('Invalid index');
      entries = [...xml.querySelectorAll('entry')].flatMap(entry => {
        const title = entry.querySelector('title')?.textContent || '';
        const source = entry.querySelector('url')?.textContent || '';
        let url;
        try {
          const parsed = new URL(source, location.origin);
          if (!['http:', 'https:'].includes(parsed.protocol)) return [];
          url = parsed.pathname + parsed.search + parsed.hash;
        } catch { return []; }
        const content = new DOMParser().parseFromString(entry.querySelector('content')?.textContent || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
        return [{ title, url, content, search: `${title} ${content}`.toLocaleLowerCase() }];
      });
      renderResults();
    } catch {
      status.textContent = '文章索引暂时没有展开，请重试，或从航班日志直接浏览。';
      retry.hidden = false;
    } finally { loading = null; }
  })();
  return loading;
}
function openSearch(opener) {
  if (!dialog || dialog.open || $('dialog[open]')) return;
  closeMenu();
  closeSettings();
  searchOpener = opener || document.activeElement;
  dialog.showModal();
  input.focus();
  loadIndex();
}
$$('[data-search-open]').forEach(button => button.addEventListener('click', () => openSearch(button)));
$('[data-search-close]')?.addEventListener('click', () => dialog.close());
dialog?.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
dialog?.addEventListener('close', () => searchOpener?.focus());
input?.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderResults, 100); });
retry?.addEventListener('click', loadIndex);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu?.getAttribute('aria-expanded') === 'true') closeMenu(true);
  if (event.key === 'Escape' && settings?.open) closeSettings(true);
  if (event.key === 'Escape' && dialog?.open) { event.preventDefault(); dialog.close(); }
  const editing = event.target.matches('input,textarea,[contenteditable="true"]');
  if ((event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !editing)) {
    event.preventDefault();
    openSearch(document.activeElement);
  }
});

const journey = $('#journey-line');
const plane = $('#journey-plane');
const journeyLength = journey?.getTotalLength() || 0;
if (journey) journey.style.strokeDasharray = String(journeyLength);
let scrollFrame = 0;
function updateScroll() {
  scrollFrame = 0;
  const y = scrollY;
  const amount = Math.min(1, y / Math.max(1, root.scrollHeight - innerHeight));
  root.style.setProperty('--read', String(amount));
  const prose = $('.post-page .prose');
  const reading = prose ? Math.max(0, Math.min(1, (y - (prose.getBoundingClientRect().top + y) + 110) / Math.max(1, prose.offsetHeight - innerHeight * .4))) : amount;
  root.style.setProperty('--article-read', String(reading));
  $('#site-header')?.classList.toggle('is-scrolled', y > 15);
  $('.back-top')?.classList.toggle('is-visible', y > 500);
  if ($('[data-altitude]')) $('[data-altitude]').textContent = Math.round(amount * 10000).toLocaleString('en-US');
  if (journey && plane) {
    const parent = $('.journey-container');
    const progress = Math.max(0, Math.min(1, (y + innerHeight * .55 - (parent.getBoundingClientRect().top + y)) / parent.offsetHeight));
    journey.style.strokeDashoffset = String(journeyLength * (1 - progress));
    const point = journey.getPointAtLength(journeyLength * progress);
    const near = journey.getPointAtLength(Math.min(journeyLength, journeyLength * progress + 2));
    const angle = Math.atan2(near.y - point.y, near.x - point.x) * 180 / Math.PI + 90;
    plane.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`);
  }
}
function scheduleScroll() { if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll); }
addEventListener('scroll', scheduleScroll, { passive: true });
addEventListener('resize', scheduleScroll, { passive: true });
addEventListener('pageshow', scheduleScroll);
$('.back-top')?.addEventListener('click', () => scrollTo({ top: 0, behavior: motion() ? 'smooth' : 'instant' }));
updateScroll();
$('[data-copy-feed]')?.addEventListener('click', async () => {
  const url = $('[data-feed-url]')?.textContent.trim();
  if (!url) return;
  try { await navigator.clipboard.writeText(url); toast('订阅地址已复制。'); }
  catch { toast('请选中订阅地址，复制到你的阅读器。'); }
});
addEventListener('pagehide', () => {
  clearTimeout(toastTimer);
  clearTimeout(searchTimer);
  if (scrollFrame) cancelAnimationFrame(scrollFrame);
  if (galleryFrame) cancelAnimationFrame(galleryFrame);
  scrollFrame = 0;
  galleryFrame = 0;
});
