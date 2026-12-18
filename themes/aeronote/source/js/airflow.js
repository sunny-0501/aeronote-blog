const root = document.documentElement;
const $ = selector => document.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const active = () => root.dataset.motion !== 'off' && !reduced.matches;
const hero = $('.horizon');

if (hero) {
  const scenes = [...hero.querySelectorAll('.vista')];
  const names = ['暮色跑道', '云海之上', '机坪蓝调'];
  const dock = $('.scene-dock');
  dock.hidden = false;
  let index = 0, start, frame;
  function advance(step) {
    index = (index + step + scenes.length) % scenes.length;
    hero.dataset.scene = index;
    dock.style.setProperty('--scene', index);
    scenes.forEach((scene, i) => scene.classList.toggle('current', i === index));
    $('.scene-index b').textContent = String(index + 1).padStart(2, '0');
    $('.scene-caption').textContent = names[index];
  }
  dock.querySelectorAll('button').forEach(button => button.onclick = () => advance(Number(button.dataset.sceneStep)));
  hero.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') advance(e.key === 'ArrowRight' ? 1 : -1);
  });
  hero.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' && e.isPrimary) start = [e.clientX, e.clientY];
  });
  hero.addEventListener('pointercancel', () => start = null);
  hero.addEventListener('pointerup', e => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start[0];
    if (Math.abs(dx) > Math.max(45, Math.abs(e.clientY - start[1]) * 1.8)) advance(dx < 0 ? 1 : -1);
    start = null;
  });
  const jet = $('.glide');
  function steer(x = 0, y = 0) {
    jet.style.setProperty('--dx', x + 'px');
    jet.style.setProperty('--dy', y + 'px');
  }
  hero.addEventListener('pointermove', e => {
    if (!active() || e.pointerType !== 'mouse' || index) return;
    const bounds = hero.getBoundingClientRect();
    steer((e.clientX / bounds.width - .5) * 30, ((e.clientY - bounds.top) / bounds.height - .5) * 28);
  });
  hero.addEventListener('pointerleave', () => steer());
  function climb() {
    frame = 0;
    jet.style.setProperty('--climb', (active() ? Math.min(100, scrollY * .18) : 0) + 'px');
  }
  addEventListener('scroll', () => {
    if (!frame && active() && scrollY <= hero.offsetHeight + 100) frame = requestAnimationFrame(climb);
  }, {passive:true});
  const sim = $('.sim'), launch = $('[data-launch]');
  function sync() {
    launch.hidden = !active();
    if (!active()) { steer(); climb(); sim.close(); }
  }
  new MutationObserver(sync).observe(root, {attributes:true, attributeFilter:['data-motion']});
  sync();
  let session = 0;
  sim.addEventListener('close', () => { session++; });
  launch.addEventListener('click', async () => {
    const current = ++session;
    sim.dataset.mode = 'loading';
    sim.querySelector('[role=status]').textContent = '正在加载三维场景…';
    sim.showModal();
    try {
      const { startSimulation } = await import('./simulator.js');
      if (sim.open && current === session) startSimulation(sim);
    } catch {
      if (!sim.open || current !== session) return;
      sim.dataset.mode = 'unavailable';
      sim.querySelector('[role=status]').textContent = '三维场景暂时无法加载，请检查网络并刷新页面。';
    }
  });
  $('[data-end]').onclick = () => sim.close();
  addEventListener('pagehide', () => sim.close());
}

// Reveal grouped entries in the order they enter the viewport.
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(items => {
    let order = 0;
    items.forEach(item => {
      if (!item.isIntersecting) return;
      observer.unobserve(item.target);
      if (!active()) return;
      item.target.style.setProperty('--lag', (order++ % 4) * 70 + 'ms');
      item.target.classList.add('in-view');
      const done = () => {
        item.target.classList.remove('in-view');
        item.target.removeEventListener('animationend', done);
        item.target.removeEventListener('animationcancel', done);
      };
      item.target.addEventListener('animationend', done);
      item.target.addEventListener('animationcancel', done);
    });
  });
  document.querySelectorAll('.home-logbook-entry,.destinations a,.journal-entry,.tower-note,.aircraft-entry,.archive-row,.prose h2').forEach(element => observer.observe(element));
}
