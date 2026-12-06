const root = document.documentElement;
const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let scene;
let sceneReady = false;
let flying = false;
let currentModel = 'b787';
let flybyTimer;
let toastTimer;
let dossierTimer;
let takeoffPlaying = false;
let returnTimer;
let departureReturnRect = null;
let takeoffDuration = 8250;
const departureVisual = $('.flight-visual');
const departureHud = $('[data-departure-hud]');
const departureStatus = $('[data-departure-status]');
const departureProgress = $('[data-departure-progress]');
const departureFill = $('[data-departure-fill]');
const takeoffSkip = $('[data-takeoff-skip]');
const takeoffReplay = $('[data-takeoff-replay]');
const hasMotion = () => root.dataset.motion === 'on';
const toast = (message) => {
  const element = $('.toast');
  element.textContent = message;
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3200);
};

function updatePreferences() {
  const night = root.dataset.theme === 'night';
  const themeButton = $('.theme-toggle');
  themeButton.setAttribute('aria-label', night ? '切换到晴空' : '切换到夜航');
  themeButton.title = themeButton.getAttribute('aria-label');
  const motionButton = $('.motion-toggle');
  motionButton.setAttribute('aria-pressed', String(!hasMotion()));
  motionButton.setAttribute('aria-label', hasMotion() ? '暂停动效' : '开启动效');
  motionButton.title = motionButton.getAttribute('aria-label');
  $('meta[name="theme-color"]').content = night ? '#102331' : '#f3f7f9';
  const flyby = $('[data-flyby]');
  if (flyby) {
    flyby.disabled = !sceneReady || !hasMotion() || flying || takeoffPlaying || Boolean(returnTimer);
    flyby.title = !hasMotion() ? '开启动效后可播放飞掠' : '让飞机从眼前飞过';
  }
  if (takeoffReplay) {
    takeoffReplay.disabled = !sceneReady || !hasMotion() || takeoffPlaying || Boolean(returnTimer);
    takeoffReplay.title = hasMotion() ? '重播从跑道到云端的首屏动画' : '开启页面动效后可重播';
  }
}
function resetFlyby() {
  clearTimeout(flybyTimer);
  flying = false;
  if ($('[data-flyby] span')) $('[data-flyby] span').textContent = '飞掠一下';
}
function clearDepartureStyles() {
  if (!departureVisual) return;
  departureVisual.classList.remove('is-taking-off', 'is-returning');
  for (const property of ['left', 'right', 'top', 'bottom', 'width', 'height', '--departure-time']) departureVisual.style.removeProperty(property);
}
function finishTakeoff() {
  if (!takeoffPlaying) return;
  takeoffPlaying = false;
  document.body.classList.remove('departure-active');
  if (departureHud) departureHud.hidden = true;
  if (takeoffReplay) takeoffReplay.hidden = false;
  if (!departureVisual || !departureReturnRect) { updatePreferences(); return; }
  departureVisual.classList.remove('is-taking-off');
  departureVisual.classList.add('is-returning');
  Object.assign(departureVisual.style, {
    left: `${departureReturnRect.left}px`, top: `${departureReturnRect.top}px`,
    width: `${departureReturnRect.width}px`, height: `${departureReturnRect.height}px`,
    right: 'auto', bottom: 'auto'
  });
  clearTimeout(returnTimer);
  returnTimer = setTimeout(() => {
    returnTimer = undefined;
    clearDepartureStyles();
    departureReturnRect = null;
    updatePreferences();
  }, 1050);
  updatePreferences();
}
const takeoffStages = [[0, '推力建立，进入跑道加速'], [3200, '抬轮，机头抬起'], [3900, '主轮离地，开始爬升'], [4720, '起落架收起中'], [5900, '穿云上升，朝你飞来'], [7150, '穿过云隙，接入博客首页']];
function updateTakeoffProgress(seconds) {
  if (!takeoffPlaying) return;
  const elapsed = seconds * 1000;
  const stage = takeoffStages.reduce((current, item) => elapsed >= item[0] ? item : current, takeoffStages[0]);
  if (departureStatus && departureStatus.textContent !== stage[1]) departureStatus.textContent = stage[1];
  const progress = Math.floor(Math.min(1, elapsed / takeoffDuration) * 100);
  if (departureProgress) {
    departureProgress.setAttribute('aria-valuenow', String(progress));
    departureProgress.setAttribute('aria-valuetext', stage[1]);
  }
  if (departureFill) departureFill.style.transform = `scaleX(${Math.min(1, elapsed / takeoffDuration)})`;
  departureVisual?.style.setProperty('--departure-time', seconds.toFixed(4));
}
function startTakeoff() {
  if (!sceneReady || !hasMotion() || takeoffPlaying || returnTimer || !departureVisual) return false;
  resetFlyby();
  clearDepartureStyles();
  departureReturnRect = departureVisual.getBoundingClientRect();
  departureVisual.classList.add('is-taking-off');
  document.body.classList.add('departure-active');
  if (departureHud) departureHud.hidden = false;
  if (takeoffReplay) takeoffReplay.hidden = true;
  takeoffPlaying = true;
  updateTakeoffProgress(0);
  const started = scene?.playTakeoff(finishTakeoff, updateTakeoffProgress);
  if (!started) {
    takeoffPlaying = false;
    document.body.classList.remove('departure-active');
    if (departureHud) departureHud.hidden = true;
    if (takeoffReplay) takeoffReplay.hidden = false;
    departureReturnRect = null;
    clearDepartureStyles();
    updatePreferences();
    return false;
  }
  try { sessionStorage.setItem('aeronote-takeoff', 'seen'); } catch {}
  updatePreferences();
  return true;
}
function skipTakeoff() {
  if (!takeoffPlaying && !returnTimer) return;
  scene?.skipTakeoff();
  takeoffPlaying = false;
  clearTimeout(returnTimer);
  returnTimer = undefined;
  departureReturnRect = null;
  document.body.classList.remove('departure-active');
  clearDepartureStyles();
  if (departureHud) departureHud.hidden = true;
  if (takeoffReplay) { takeoffReplay.hidden = false; takeoffReplay.focus(); }
  updatePreferences();
}
takeoffSkip?.addEventListener('click', skipTakeoff);
takeoffReplay?.addEventListener('click', startTakeoff);
$('.theme-toggle').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night';
  save('aeronote-theme', root.dataset.theme);
  scene?.setTheme(root.dataset.theme);
  updatePreferences();
});
$('.motion-toggle').addEventListener('click', () => {
  root.dataset.motion = hasMotion() ? 'off' : 'on';
  save('aeronote-motion', root.dataset.motion);
  scene?.setMotion(hasMotion());
  if (!hasMotion() && takeoffPlaying) skipTakeoff();
  resetFlyby();
  updatePreferences();
  toast(hasMotion() ? '动效已开启，继续巡航。' : '动效已暂停，安心阅读。');
});
reduced.addEventListener('change', (event) => {
  let preference;
  try { preference = localStorage.getItem('aeronote-motion'); } catch {}
  if (preference === null || preference === undefined) {
    root.dataset.motion = event.matches ? 'off' : 'on';
    scene?.setMotion(hasMotion());
    if (!hasMotion() && takeoffPlaying) skipTakeoff();
    resetFlyby();
    updatePreferences();
  }
});
updatePreferences();

// Navigation stays usable on touch, with focus returned when dismissed by Escape.
const menu = $('.menu-toggle');
const navigation = $('.site-nav');
function closeMenu(returnFocus = false) {
  navigation.classList.remove('is-open');
  menu.setAttribute('aria-expanded', 'false');
  menu.setAttribute('aria-label', '打开导航');
  if (returnFocus) menu.focus();
}
menu.addEventListener('click', () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  navigation.classList.toggle('is-open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
});
navigation.addEventListener('click', (event) => { if (event.target.closest('a')) closeMenu(); });
document.addEventListener('click', (event) => {
  if (!event.target.closest('.site-header')) closeMenu();
});

// Static content and fallback artwork appear before the optional WebGL import.
const canvas = $('#flight-canvas');
if (canvas) {
  import('./flight-scene.js').then(({ createFlightScene, TAKEOFF_DURATION }) => {
    takeoffDuration = TAKEOFF_DURATION * 1000;
    scene = createFlightScene({
      canvas,
      theme: root.dataset.theme,
      model: currentModel,
      motion: hasMotion(),
      onReady: () => {
        sceneReady = true;
        $('.flight-visual').classList.add('is-ready');
        const home = document.body.classList.contains('home-page');
        let seen = false;
        try { seen = sessionStorage.getItem('aeronote-takeoff') === 'seen'; } catch {}
        if (home && hasMotion() && !seen) startTakeoff();
        else if (home && hasMotion() && takeoffReplay) takeoffReplay.hidden = false;
        updatePreferences();
      },
      onError: () => {
        sceneReady = false;
        resetFlyby();
        skipTakeoff();
        $('.flight-visual').classList.remove('is-ready');
        updatePreferences();
      }
    });
  }).catch(() => {
    sceneReady = false;
    updatePreferences();
  });
}
const modelData = {
  b787: { label: 'Boeing 787-9', caption: '为远方而生', maker: 'Boeing', name: '787-9', span: '翼展 60.1 m', length: '机长 62.8 m', note: '柔韧的机翼，锯齿形发动机后缘。\n把长途飞行，变得轻盈一些。', wing: 'm292 192-213 89-40 36 17 4 232-63m24-66 213 89 40 36-17 4-232-63' },
  a350: { label: 'Airbus A350-900', caption: '天际的优雅弧线', maker: 'Airbus', name: 'A350-900', span: '翼展 64.8 m', length: '机长 66.8 m', note: '标志性的驾驶舱风挡与上翘翼尖。\n在每一道弧线里，寻找效率。', wing: 'm292 187-215 104-42 17 11 24 35-18 207-55m24-72 215 104 42 17-11 24-35-18-207-55' }
};
function selectModel(model) {
  if (!modelData[model] || currentModel === model) return;
  currentModel = model;
  const data = modelData[model];
  $$('[data-model]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.model === model)));
  const label = $('[data-plane-label]');
  if (label) {
    const caption = document.createElement('small');
    caption.textContent = data.caption;
    label.replaceChildren(document.createTextNode(data.label), caption);
  }
  for (const [selector, value] of Object.entries({ '[data-dossier-maker]': data.maker, '[data-dossier-name]': data.name, '[data-dossier-note]': data.note, '[data-span]': data.span, '[data-length]': data.length })) {
    if ($(selector)) $(selector).textContent = value;
  }
  const dossier = $('.aircraft-dossier');
  if (dossier) {
    dossier.dataset.aircraft = model;
    $('.plan-wing').setAttribute('d', data.wing);
    dossier.classList.remove('is-changing');
    if (hasMotion()) {
      void dossier.offsetWidth;
      dossier.classList.add('is-changing');
      clearTimeout(dossierTimer);
      dossierTimer = setTimeout(() => dossier.classList.remove('is-changing'), 600);
    }
  }
  scene?.setModel(model);
  resetFlyby();
  updatePreferences();
}
$$('[data-model]').forEach(button => button.addEventListener('click', () => selectModel(button.dataset.model)));
$('[data-flyby]')?.addEventListener('click', () => {
  if (!sceneReady || !hasMotion() || flying) return;
  const button = $('[data-flyby]');
  if (scene.playFlyby() === false) return;
  flying = true;
  updatePreferences();
  $('span', button).textContent = '飞掠中…';
  clearTimeout(flybyTimer);
  flybyTimer = setTimeout(() => {
    resetFlyby();
    updatePreferences();
  }, 3900);
});
$('[data-preview-plane]')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: hasMotion() ? 'smooth' : 'instant' }));

// A real category filter; all posts remain accessible without JavaScript.
const grid = $('#aviation-articles');
$$('[data-filter]').forEach(button => button.addEventListener('click', () => {
  const filter = button.dataset.filter;
  $$('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  grid.classList.toggle('is-filtered', filter !== 'all');
  let count = 0;
  $$('.article-card', grid).forEach(card => {
    card.hidden = filter !== 'all' && card.dataset.category !== filter;
    if (!card.hidden) count++;
  });
  $('.filter-status').textContent = `已显示${filter === 'all' ? '全部航文' : filter}，共 ${count} 篇。`;
  scheduleScroll();
}));

// Local XML index. Render via textContent; article markup never enters result HTML.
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
  status.textContent = query ? (matches.length ? `找到 ${matches.length} 篇文章。` : `没有找到「${input.value.trim()}」，换个关键词再试试。`) : `共 ${entries.length} 篇文章，也可以输入关键词。`;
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
        const sourceUrl = entry.querySelector('url')?.textContent || '';
        // Hexo's canonical index may use the production origin. Keep internal results local.
        let url;
        try {
          const parsed = new URL(sourceUrl, location.origin);
          if (!['http:', 'https:'].includes(parsed.protocol)) return [];
          url = parsed.pathname + parsed.search + parsed.hash;
        } catch { return []; }
        const content = new DOMParser().parseFromString(entry.querySelector('content')?.textContent || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
        return [{ title, url, content, search: `${title} ${content}`.toLocaleLowerCase() }];
      });
      renderResults();
    } catch {
      status.textContent = '文章索引暂时没有展开，请重试，或从航空日志直接浏览。';
      retry.hidden = false;
    } finally { loading = null; }
  })();
  return loading;
}
function openSearch(opener) {
  if (dialog.open) return;
  closeMenu();
  searchOpener = opener || document.activeElement;
  dialog.showModal();
  input.focus();
  loadIndex();
}
$$('[data-search-open]').forEach(button => button.addEventListener('click', () => openSearch(button)));
$('[data-search-close]').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog && (event.clientX < dialog.getBoundingClientRect().left || event.clientX > dialog.getBoundingClientRect().right || event.clientY < dialog.getBoundingClientRect().top || event.clientY > dialog.getBoundingClientRect().bottom)) dialog.close(); });
dialog.addEventListener('close', () => searchOpener?.focus());
input.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderResults, 100); });
retry.addEventListener('click', loadIndex);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && takeoffPlaying) {
    event.preventDefault();
    skipTakeoff();
    return;
  }
  if (event.key === 'Escape' && dialog.open) {
    event.preventDefault();
    dialog.close();
    return;
  }
  const editing = event.target.matches('input,textarea,[contenteditable="true"]');
  if ((event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !editing)) {
    event.preventDefault();
    openSearch(document.activeElement);
  }
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') closeMenu(true);
});

// One scroll read per animation frame. No continuous loop for the reading interface.
const header = $('#site-header');
const backTop = $('.back-top');
const journey = $('#journey-line');
const journeyPlane = $('#journey-plane');
const journeyLength = journey?.getTotalLength() || 0;
let scrollFrame = 0;
if (journey) journey.style.strokeDasharray = String(journeyLength);
function updateScroll() {
  scrollFrame = 0;
  const y = window.scrollY;
  const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  root.style.setProperty('--read', String(Math.min(1, y / max)));
  header.classList.toggle('is-scrolled', y > 15);
  backTop.classList.toggle('is-visible', y > 500);
  if (journey && innerWidth > 700) {
    const parent = $('.journey-container');
    const amount = Math.max(0, Math.min(1, (y + innerHeight * .55 - parent.offsetTop) / parent.offsetHeight));
    journey.style.strokeDashoffset = String(journeyLength * (1 - amount));
    const point = journey.getPointAtLength(journeyLength * amount);
    const next = journey.getPointAtLength(Math.min(journeyLength, journeyLength * amount + 2));
    const angle = Math.atan2(next.y - point.y, next.x - point.x) * 180 / Math.PI + 90;
    journeyPlane.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`);
  }
}
function scheduleScroll() { if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll); }
addEventListener('scroll', scheduleScroll, { passive: true });
addEventListener('resize', scheduleScroll, { passive: true });
backTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: hasMotion() ? 'smooth' : 'instant' }));
updateScroll();
if (document.body.classList.contains('home-page')) {
  const sectionObserver = new IntersectionObserver((observations) => {
    observations.forEach(observation => {
      if (!observation.isIntersecting) return;
      $$('.site-nav a').forEach(link => {
        const homePath = new URL($$('.site-nav a')[0].href).pathname;
        link.classList.toggle('is-current', observation.target.classList.contains('flight-hero') ? new URL(link.href).pathname === homePath : link.dataset.navSection === observation.target.id);
      });
    });
  }, { rootMargin: '-15% 0px -65% 0px' });
  $$('.flight-hero,#journal,#hangar').forEach(section => sectionObserver.observe(section));
}
const headings = $$('.prose h2[id],.prose h3[id]');
if (headings.length && $('.post-aside')) {
  const tocObserver = new IntersectionObserver(items => {
    items.filter(item => item.isIntersecting).forEach(item => {
      $$('.post-aside .toc-link').forEach(link => link.classList.toggle('is-active', decodeURIComponent(link.hash.slice(1)) === item.target.id));
    });
  }, { rootMargin: '-12% 0px -65% 0px' });
  headings.forEach(heading => tocObserver.observe(heading));
}
$('[data-copy-feed]')?.addEventListener('click', async () => {
  const url = $('[data-feed-url]').textContent.trim();
  try { await navigator.clipboard.writeText(url); toast('订阅地址已复制。'); }
  catch { toast('请选中上方订阅地址，复制到你的阅读器。'); }
});
addEventListener('pagehide', event => {
  resetFlyby();
  skipTakeoff();
  clearTimeout(returnTimer);
  returnTimer = undefined;
  departureReturnRect = null;
  clearDepartureStyles();
  if (event.persisted) scene?.setMotion(hasMotion());
  else scene?.destroy();
  clearTimeout(toastTimer);
  clearTimeout(searchTimer);
  clearTimeout(dossierTimer);
  updatePreferences();
});
