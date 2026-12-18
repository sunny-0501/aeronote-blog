const links = [...document.querySelectorAll('[data-return-list]')];
const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motion = () => root.dataset.motion !== 'off' && !reduced.matches;
const listing = document.querySelector('.article-grid,.archive-list,[data-journal-list],.home-logbook-list');
if (listing) {
  document.addEventListener('click', event => {
    const link = event.target.closest('.article-card a,.archive-row a,[data-journal-entry],.home-logbook-entry>a');
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    try {
      sessionStorage.setItem('aeronote-list-origin', JSON.stringify({
        path:location.pathname, y:scrollY,
        filter:document.querySelector('[data-journal-filter]')?.value || document.querySelector('[data-filter][aria-pressed="true"]')?.dataset.filter,
        view:document.querySelector('[data-journal-list]')?.dataset.view,
        model:document.querySelector('[data-model][aria-pressed="true"]')?.dataset.model
      }));
    } catch {}
  });
}
try {
  const saved = JSON.parse(sessionStorage.getItem('aeronote-list-origin'));
  if (saved?.path?.startsWith(new URL(document.querySelector('.brand').href).pathname)) {
    links.forEach(link => {
      link.href = saved.path;
      link.addEventListener('click', event => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        sessionStorage.setItem('aeronote-restore-list', saved.path);
      });
    });
  }
} catch {}
addEventListener('pageshow', event => {
  try {
    const pending = sessionStorage.getItem('aeronote-restore-list');
    const saved = JSON.parse(sessionStorage.getItem('aeronote-list-origin'));
    const back = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
    if (!event.persisted && saved?.path === location.pathname && (pending === location.pathname || back)) {
      const filter = document.querySelector('[data-journal-filter]');
      if (filter) {
        filter.value = [...filter.options].some(option => option.value === saved.filter) ? saved.filter : 'all';
        filter.dispatchEvent(new Event('change', { bubbles: true }));
      } else document.querySelector(`[data-filter="${CSS.escape(saved.filter || 'all')}"]`)?.click();
      document.querySelector(`[data-journal-view="${CSS.escape(saved.view || 'list')}"]`)?.click();
      document.querySelector(`[data-model="${CSS.escape(saved.model || 'b787')}"]`)?.click();
      requestAnimationFrame(() => scrollTo({top:saved.y,behavior:'instant'}));
    }
    if (pending === location.pathname) sessionStorage.removeItem('aeronote-restore-list');
  } catch {}
  if (document.body.classList.contains('post-page') && !event.persisted && !location.hash && performance.getEntriesByType('navigation')[0]?.type !== 'back_forward') document.querySelector('.post-header h1')?.focus({ preventScroll: true });
});


// One current-section calculation updates desktop and mobile directories.
const headings = [...document.querySelectorAll('.prose h2[id], .prose h3[id]')];
const tocLinks = [...document.querySelectorAll('[data-reading-toc] .toc-link')];
const mobileToc = document.querySelector('.mobile-toc');
let tocFrame = 0;
let currentHeading;
function updateToc() {
  tocFrame = 0;
  const headerHeight = document.querySelector('.site-header')?.getBoundingClientRect().height || 88;
  const readingLine = Math.max(headerHeight + 48, Math.min(innerHeight * .28, 240));
  let active = headings[0];
  for (const heading of headings) {
    if (heading.getBoundingClientRect().top <= readingLine) active = heading;
    else break;
  }
  if (!active || active === currentHeading) return;
  currentHeading = active;
  tocLinks.forEach(link => {
    let matches = false;
    try { matches = decodeURIComponent(link.hash.slice(1)) === active.id; } catch {}
    link.classList.toggle('is-active', matches);
    if (matches) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  const label = mobileToc?.querySelector('[data-current-section]');
  if (label) label.textContent = active.textContent;
}
function scheduleToc() { if (!tocFrame) tocFrame = requestAnimationFrame(updateToc); }
if (headings.length) {
  headings.forEach(heading => { heading.tabIndex = -1; });
  document.querySelectorAll('.prose .headerlink').forEach(link => { link.setAttribute('aria-hidden', 'true'); link.tabIndex = -1; });
  addEventListener('scroll', scheduleToc, { passive: true });
  addEventListener('resize', scheduleToc, { passive: true });
  addEventListener('pageshow', scheduleToc);
  tocLinks.forEach(link => link.addEventListener('click', () => {
    if (mobileToc?.contains(link)) mobileToc.open = false;
    try {
      const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      requestAnimationFrame(() => { heading?.focus({ preventScroll: true }); scheduleToc(); });
    } catch {}
  }));
  mobileToc?.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mobileToc.open) {
      mobileToc.open = false;
      mobileToc.querySelector('summary').focus();
    }
  });
  updateToc();
}

// Tables are keyboard-scrollable without widening the page.
document.querySelectorAll('.prose table').forEach(table => {
  if (table.closest('.table-scroll')) return;
  const region = document.createElement('div');
  region.className = 'table-scroll';
  region.tabIndex = 0;
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', '文章表格，可横向滚动');
  table.before(region);
  region.append(table);
});

const sourceByName = {
  'wing-clouds.jpg': 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05',
  'cloud-window.jpg': 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05',
  'wing-sunset.jpg': 'https://images.unsplash.com/photo-1474302770737-173ee21bab63',
  'aircraft-runway.jpg': 'https://images.unsplash.com/photo-1569154941061-e231b4725ef1'
};
document.querySelectorAll('.prose figure img, .post-cover').forEach(image => {
  if (image.closest('[data-gallery], [data-photo], a')) return;
  const link = document.createElement('a');
  link.href = image.src;
  link.className = 'image-open';
  link.dataset.gallery = '';
  link.setAttribute('aria-label', `查看大图：${image.alt || '航空摄影'}`);
  image.before(link);
  link.append(image);
});
const gallery = [...document.querySelectorAll('[data-gallery], [data-photo]')].filter(trigger => trigger.querySelector('img'));
if (gallery.length && typeof HTMLDialogElement !== 'undefined') {
  const viewer = document.createElement('dialog');
  viewer.className = 'image-viewer';
  viewer.setAttribute('aria-labelledby', 'image-viewer-title');
  viewer.innerHTML = '<div class="image-viewer__top"><h2 id="image-viewer-title">航空摄影</h2><button type="button" data-image-close aria-label="关闭大图">关闭 ×</button></div><div class="image-viewer__stage" tabindex="0" role="region" aria-label="图片区域，放大后可滚动查看"><img alt="" /></div><p class="image-viewer__status" role="status" aria-live="polite"></p><p class="image-viewer__caption"></p><div class="image-viewer__sources"><a data-image-file target="_blank" rel="noopener noreferrer">打开图片文件 ↗</a><a data-image-source target="_blank" rel="noopener noreferrer">查看素材来源 ↗</a></div><div class="image-viewer__controls"><button type="button" data-image-prev aria-label="上一张图片">← 上一张</button><button type="button" data-image-zoom aria-pressed="false">放大图片</button><button type="button" data-image-retry hidden>重新加载图片</button><button type="button" data-image-next aria-label="下一张图片">下一张 →</button></div>';
  document.body.append(viewer);
  const image = viewer.querySelector('img');
  const stage = viewer.querySelector('.image-viewer__stage');
  const status = viewer.querySelector('.image-viewer__status');
  const zoom = viewer.querySelector('[data-image-zoom]');
  const retry = viewer.querySelector('[data-image-retry]');
  let position = 0;
  let opener;
  let imageUrl;
  let previousOverflow;
  function resetZoom() {
    stage.classList.remove('is-zoomed');
    zoom.setAttribute('aria-pressed', 'false');
    zoom.textContent = '放大图片';
    stage.scrollTo(0, 0);
  }
  function showImage(next) {
    position = (next + gallery.length) % gallery.length;
    const trigger = gallery[position];
    const original = trigger.querySelector('img');
    const figure = trigger.closest('figure');
    imageUrl = original.currentSrc || original.src;
    image.alt = original.alt;
    resetZoom();
    retry.hidden = true;
    zoom.disabled = true;
    status.textContent = '正在加载图片…';
    viewer.querySelector('h2').textContent = `航空摄影 · ${position + 1} / ${gallery.length}`;
    viewer.querySelector('.image-viewer__caption').textContent = trigger.dataset.caption || figure?.querySelector('figcaption')?.textContent || original.alt || '航空主题配图';
    const source = trigger.dataset.source || original.dataset.source || sourceByName[new URL(imageUrl).pathname.split('/').pop()];
    const sourceLink = viewer.querySelector('[data-image-source]');
    sourceLink.hidden = !source;
    if (source) sourceLink.href = source;
    viewer.querySelector('[data-image-file]').href = imageUrl;
    viewer.querySelector('[data-image-prev]').disabled = gallery.length < 2;
    viewer.querySelector('[data-image-next]').disabled = gallery.length < 2;
    image.onload = () => { status.textContent = gallery.length > 1 ? `${position + 1} / ${gallery.length} · 左右滑动或按方向键切换。` : '图片已加载，可放大查看细节。'; zoom.disabled = false; };
    image.onerror = () => { status.textContent = '图片暂时未能加载，请重试或打开图片文件。'; retry.hidden = false; };
    image.src = imageUrl;
  }
  let swipeStart = null;
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary || stage.classList.contains('is-zoomed')) { swipeStart = null; return; }
    swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
  }, { passive: true });
  stage.addEventListener('pointerup', event => {
    if (!swipeStart || event.pointerId !== swipeStart.id || stage.classList.contains('is-zoomed')) { swipeStart = null; return; }
    const deltaX = event.clientX - swipeStart.x;
    const deltaY = event.clientY - swipeStart.y;
    swipeStart = null;
    if (gallery.length > 1 && Math.abs(deltaX) > 56 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) showImage(position + (deltaX < 0 ? 1 : -1));
  }, { passive: true });
  stage.addEventListener('pointercancel', () => { swipeStart = null; }, { passive: true });
  gallery.forEach((trigger, index) => trigger.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
    event.preventDefault();
    opener = trigger;
    showImage(index);
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    viewer.showModal();
    viewer.querySelector('[data-image-close]').focus();
  }));
  viewer.querySelector('[data-image-close]').addEventListener('click', () => viewer.close());
  viewer.querySelector('[data-image-prev]').addEventListener('click', () => showImage(position - 1));
  viewer.querySelector('[data-image-next]').addEventListener('click', () => showImage(position + 1));
  zoom.addEventListener('click', () => {
    const enlarged = stage.classList.toggle('is-zoomed');
    zoom.setAttribute('aria-pressed', String(enlarged));
    zoom.textContent = enlarged ? '适应窗口' : '放大图片';
    stage.scrollTo(0, 0);
  });
  retry.addEventListener('click', () => {
    const retryUrl = new URL(imageUrl);
    retryUrl.searchParams.set('retry', String(Date.now()));
    retry.hidden = true;
    status.textContent = '正在重新加载图片…';
    image.src = retryUrl.href;
  });
  viewer.addEventListener('keydown', event => {
    if (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (document.activeElement === stage && stage.classList.contains('is-zoomed')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showImage(position + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return;
    const rect = viewer.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) viewer.close();
  });
  viewer.addEventListener('close', () => {
    swipeStart = null;
    document.body.style.overflow = previousOverflow || '';
    resetZoom();
    opener?.focus({ preventScroll: true });
  });
}
