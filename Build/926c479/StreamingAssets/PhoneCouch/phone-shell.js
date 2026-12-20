// The game canvas and an installed app's controls must wake in the same document.
// Browser tabs retain their iframe so the host page can use independent styles/input.
window.installThreeDutchTouch = async function (canvas, url, bridge) {
  'use strict';
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const layer = document.createElement(installed ? 'div' : 'iframe');
  layer.id = 'three-dutch-controls';
  layer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;z-index:4;visibility:hidden';
  const player = () => (installed ? window : layer.contentWindow)?.threeDutchPlayer;
  const asset = name => new URL(name, url).href;

  // Reuse the LAN controller markup without importing its document-level scripts.
  async function mountInPage() {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Touch layout unavailable');
    const layout = new DOMParser().parseFromString(await response.text(), 'text/html');
    const ui = layer.attachShadow({mode:'open'});
    const root = document.createElement('div');
    root.className = 'touch-root embedded';
    const body = document.createElement('div');
    body.className = 'touch-body';
    body.dataset.connected = 'false';
    body.append(...layout.body.childNodes);
    root.append(body);
    ui.append(root);
    // On iOS the keyboard can change just the visual viewport. Keep Join
    // reachable and restore the whole touch surface even after a screen lock.
    const fields = [ui.getElementById('room-code'),ui.getElementById('racer-name')];
    const viewport = window.visualViewport;
    function fitKeyboard() {
      const typing = fields.includes(ui.activeElement) && viewport?.scale === 1 && innerHeight - viewport.height > 80;
      layer.style.maxHeight = typing ? Math.floor(viewport.height) + 'px' : '';
      root.classList.toggle('typing', typing);
    }
    for (const field of fields) {
      field.addEventListener('focus', fitKeyboard);
      field.addEventListener('blur', fitKeyboard);
    }
    viewport?.addEventListener('resize', fitKeyboard);
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = asset('controller.css');
    await load(ui, style);
    for (const name of ['web-player.js', 'controller.js']) {
      const script = document.createElement('script');
      script.src = asset(name);
      await load(document.head, script);
    }
    if (!player()) throw new Error('Touch controls unavailable');
  }

  function load(parent, element) {
    return new Promise((resolve, reject) => {
      element.onload = resolve;
      element.onerror = reject;
      parent.append(element);
    });
  }

  // A reload loses the current seat. Only offer it if recovery fails, and
  // never replace a running game just because the phone was locked.
  const recovery = document.createElement('div');
  recovery.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:6;width:min(78%,320px);padding:20px;border-radius:18px;background:#101b2b;color:white;text-align:left;box-shadow:0 8px 42px #0006;font:500 16px/1.45 system-ui';
  const reasonText = document.createElement('strong');
  reasonText.setAttribute('role','alert');
  const note = document.createElement('p');
  note.textContent = 'You may need to rejoin your room after reloading.';
  note.style.cssText = 'margin:6px 0 16px;color:#d6e3ec;font-size:14px';
  const reload = document.createElement('button');
  reload.textContent = 'Reload game';
  reload.style.cssText = 'border:0;background:#d7f969;color:#101b2b;font:700 16px system-ui;border-radius:12px;min-height:46px;width:100%';
  reload.onclick = () => location.reload();
  recovery.append(reasonText, note, reload);
  function offerReload(reason) {
    if (reasonText.textContent !== reason) reasonText.textContent = reason;
    if (!recovery.isConnected) canvas.parentElement.append(recovery);
  }

  let asleep = document.hidden;
  let lastFrame = 0, lastTick = Date.now(), checkingSince = 0, restarted = false;
  // Unity's background timer can still send one HUD update a second after
  // losing the animation loop. Wait for two nearby foreground updates.
  const liveFrameGap = 500;
  let firstWakeFrame = 0;
  function watchFrames(now) {
    if (checkingSince) return;
    checkingSince = now;
    firstWakeFrame = 0;
    restarted = false;
  }
  let lastSample = 0;
  let graphicsLost = false;
  // A backgrounded PWA can still run its one-second timer and send packets.
  // Tell the simulation when the controls are unavailable on a healthy link.
  bridge.isAway = () => asleep || document.hidden || graphicsLost;
  // A suspended web view can skip every visibility event. Detect the gap
  // before Unity consumes stale input, even if its first frame beats our timer.
  // Do the same before a new finger lands so its first action survives.
  function checkInputGap() {
    const now = Date.now();
    if (lastSample && now - lastSample > 1200) wake();
    lastSample = now;
  }
  bridge.read = () => {
    if (asleep || document.hidden || graphicsLost) return null;
    checkInputGap();
    return player()?.read();
  };
  bridge.show = state => {
    const controls = player();
    if (!controls) return false;
    if (asleep || document.hidden || graphicsLost) return true;
    const now = Date.now();
    // A missing visibility event can leave only the background timer running.
    if (lastFrame && now - lastFrame > liveFrameGap) watchFrames(now);
    lastFrame = now;
    controls.show(state);
    if (layer.style.visibility !== 'visible') layer.style.visibility = 'visible';
    if (checkingSince && (!firstWakeFrame || now - firstWakeFrame > liveFrameGap)) {
      firstWakeFrame = now;
    } else {
      checkingSince = 0;
      recovery.remove();
    }
    return true;
  };

  function suspend() {
    asleep = true;
    checkingSince = 0;
    player()?.reset();
  }
  function wake() {
    if (document.hidden) return;
    asleep = false;
    lastSample = lastTick = Date.now();
    player()?.reset();
    if (lastFrame) watchFrames(lastTick);
    bridge.resumeAudio();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : wake());
  document.addEventListener('freeze', suspend);
  document.addEventListener('resume', wake);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', () => { if (asleep) wake(); });
  window.addEventListener('pointerdown', () => {
    if (asleep) wake();
    else checkInputGap();
    bridge.resumeAudio();
  }, true);
  canvas.addEventListener('webglcontextlost', () => {
    graphicsLost = true;
    player()?.reset();
    offerReload('The display was interrupted.');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    graphicsLost = false;
    wake();
  });

  // WebKit can resume timers without delivering a matching visibility event.
  // Check elapsed wall time independently of Unity's animation clock.
  setInterval(() => {
    const now = Date.now();
    if (document.hidden) return;
    if (asleep || (now - lastTick > 3000 && now - lastFrame > 2000)) wake();
    lastTick = now;
    if (asleep || graphicsLost || !checkingSince) return;
    const elapsed = now - checkingSince;
    if (elapsed > 5000) offerReload('The game has stopped responding.');
    else if (elapsed > 1800 && !restarted) {
      restarted = true;
      firstWakeFrame = 0;
      bridge.restartFrames();
    }
  }, 500);

  if (!installed) {
    layer.title = '3DUTCH touch controls';
    layer.allow = 'fullscreen';
    layer.src = url.href;
  }
  canvas.parentElement.append(layer);
  setTimeout(() => {
    if (!player()) offerReload('Touch controls could not load.');
  }, 15000);
  if (installed) {
    try { await mountInPage(); }
    catch (_) { offerReload('Touch controls could not load.'); }
  }
};
