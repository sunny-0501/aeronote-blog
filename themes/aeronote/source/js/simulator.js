import {createFlightScene, TAKEOFF_DURATION, TAKEOFF_PHASES} from './flight-scene.js';

export function startSimulation(dialog) {
  const stage = dialog.querySelector('.sim-stage');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', '飞机模型，可拖动或用方向键调整视角，按 Home 复位');
  canvas.setAttribute('role', 'application');
  canvas.addEventListener('keydown', event => {
    if (mode !== 'ready' && mode !== 'done') return;
    const direction = {ArrowLeft:[-.04,0], ArrowRight:[.04,0], ArrowUp:[0,-.025], ArrowDown:[0,.025]}[event.key];
    if (!direction && event.key !== 'Home') return;
    event.preventDefault();
    if (direction) api.rotateView(...direction);
    else api.resetView();
  });
  stage.replaceChildren(canvas);
  const message = dialog.querySelector('[role=status]');
  const models = [...dialog.querySelectorAll('[data-type]')];
  const fly = dialog.querySelector('[data-fly]');
  let mode = 'loading', ready = false, timer, api;
  function status(next, text) {
    mode = dialog.dataset.mode = next;
    message.textContent = text;
    canvas.tabIndex = next === 'ready' || next === 'done' ? 0 : -1;
    fly.disabled = next === 'loading';
    fly.textContent = {loading:'准备中', ready:'开始滑跑', flying:'结束模拟', done:'再次起飞', error:'重新加载'}[next];
    models.forEach(button => button.disabled = next === 'flying' || next === 'error');
    clearTimeout(timer);
    if (next === 'loading') timer = setTimeout(fail, 22000);
  }
  function clean() {
    clearTimeout(timer);
    api?.destroy();
    api = null;
    canvas.remove();
    dialog.removeEventListener('close', clean);
    fly.onclick = null;
    models.forEach(button => button.onclick = null);
  }
  function fail() {
    if (!dialog.open) return;
    if (mode === 'error') return;
    status('error','无法载入三维场景，请检查网络或浏览器的图形加速设置。');
    queueMicrotask(() => api?.destroy());
  }
  function prepare() {
    if (mode === 'error' || !ready || !dialog.open) return;
    if (!api.canPlayTakeoff()) return fail();
    api.setObservation(true);
    status('ready','已就位 · 拖动或用方向键调整视角。');
  }
  function flight(time) {
    dialog.style.setProperty('--elapsed', time / TAKEOFF_DURATION);
    const phase = time < TAKEOFF_PHASES.rotation ? '跑道滑跑' : time < TAKEOFF_PHASES.liftoff ? '抬轮' : time < TAKEOFF_PHASES.gearUp ? '离地' : '收起起落架 · 初始爬升';
    if (message.textContent !== phase) message.textContent = phase;
  }
  function complete() {
    api.setObservation(true);
    status('done','起飞完成 · 可以换一架飞机再试一次。');
  }
  status('loading','正在准备飞机和跑道…');
  dialog.style.setProperty('--elapsed', 0);
  models.forEach(button => button.setAttribute('aria-pressed', String(button === models[0])));
  dialog.addEventListener('close',clean);
  api = createFlightScene({
    canvas, theme:'day',
    onReady() { ready = true; prepare(); },
    onModelState({state}) {
      if (state === 'loading') status('loading','正在准备飞机和跑道…');
      if (state === 'ready') prepare();
      if (state === 'fallback') fail();
    },
    onError:fail
  });
  models.forEach(button => button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    models.forEach(item => item.setAttribute('aria-pressed',String(item === button)));
    dialog.style.setProperty('--elapsed', 0);
    api.setModel(button.dataset.type);
  });
  fly.onclick = () => {
    if (mode === 'error') { clean(); startSimulation(dialog); return; }
    if (mode === 'flying') { api.skipTakeoff(); dialog.style.setProperty('--elapsed',0); prepare(); return; }
    api.setObservation(false);
    if (!api.playTakeoff(complete, flight)) return fail();
    status('flying','跑道滑跑');
  };
}
