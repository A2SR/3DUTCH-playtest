(() => {
  'use strict';
  const inline = document.getElementById('three-dutch-controls')?.shadowRoot;
  const ui = inline || document;
  const body = ui.querySelector('.touch-body');
  const root = ui.querySelector('.touch-root');
  const $ = id => ui.getElementById(id);
  const embedded = !!inline || window !== parent && new URLSearchParams(location.search).get('player') === '1';
  const room = location.hash.slice(1);
  const storageKey = '3dutch.phone.' + room;
  const nickname = $(embedded ? 'racer-name' : 'lan-name');
  const nameKey = '3dutch.racing-name';
  try { nickname.value = localStorage.getItem(nameKey) || ''; } catch (_) {}
  nickname.oninput = () => {
    if (nickname.value.match(/[^a-zA-Z0-9À-ÖØ-öø-ÿ _'-]/))
      nickname.value = nickname.value.replace(/[^a-zA-Z0-9À-ÖØ-öø-ÿ _'-]/g,'');
    try { localStorage.setItem(nameKey,nickname.value); } catch (_) {}
  };
  nickname.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); nickname.blur(); }
  };
  let session, control, video, state, sequence = 0, stopped = false, joining = false, reconnectTimer;
  let held = 0, move = {x:0,y:0}, look = {x:0,y:0}, height = 0, camera = false, stickPointer = null, viewPointer = null;
  let lastPoint, lastVideo = 0, selectedGroup = '', choiceKey = '', categoryKey = '', wakeLock;
  const buttonPointers = new Map();
  const captures = new Map();
  const settings = {mirror:false, large:false, fixed:false, buzz:true};
  const preferenceKey = '3dutch.touch.v1';
  let directionPointer = null, heightPointer = null, origin, lastMode = '';
  const modalOpen = () => !$('preferences').hidden || !$('pass-dialog').hidden || !$('route-controls').hidden;
  const playing = () => state?.turn && !state.paused && !state.signal && !away() && !modalOpen();
  const building = () => state?.phase === 'placement' && !state.picker && !state.finishedBuilding;
  const hasVibration = typeof navigator.vibrate === 'function';
  let suppressNextPulse = true, pulseUntil = 0;
  function stopPulses() {
    suppressNextPulse = true;
    if (pulseUntil > performance.now()) {
      try { navigator.vibrate(0); } catch (_) { /* Browser policy may block vibration. */ }
    }
    pulseUntil = 0;
  }
  function vibrate(pattern = 9) {
    if (!hasVibration || !settings.buzz || away() || stopped) return;
    // A finger tapping Jump must not cut short an impact or checkpoint cue.
    if (pattern === 9 && performance.now() < pulseUntil) return;
    try {
      if (navigator.vibrate(pattern) && Array.isArray(pattern))
        pulseUntil = performance.now() + pattern.reduce((a,b)=>a+b,0);
    } catch (_) { /* Touch input still works when vibration is blocked. */ }
  }
  function raceFeedback(next) {
    if (!next.haptics || next.phase !== 'race' || !next.turn || next.watching ||
        next.paused || next.signal || away() || stopped || modalOpen()) {
      stopPulses();
      return;
    }
    // The first frame after a reconnect establishes the current counters.
    if (!suppressNextPulse && state?.phase === 'race' && next.round === state.round && next.player === state.player) {
      if (next.impacts > state.impacts) vibrate([65, 24, 32]);
      else if (next.checkpointSaved && !state.checkpointSaved) vibrate([18, 48, 18]);
      else if (next.daily && state.daily && next.rings > state.rings) vibrate([12, 22, 26]);
    }
    suppressNextPulse = false;
  }
  const actions = {Confirm:1, PickPiece:2, Pass:4, Dive:8, Rotate:16, Undo:32, SnapHeight:64, Back:128};
  const portrait = () => innerHeight > innerWidth;
  const away = () => document.hidden || portrait();
  function send(extra = {}) {
    if (embedded) {
      window.threeDutchPlayer?.input({held, x:move.x, y:move.y, lookX:look.x, lookY:look.y, height, camera, away:away(), ...extra});
      look = {x:0,y:0};
      return;
    }
    if (!control || control.readyState !== WebSocket.OPEN) return;
    if (control.bufferedAmount > 4096) { control.close(); neutral(false); return; }
    const message = {sequence:++sequence, revision:state?.revision ?? 0, held, x:move.x,y:move.y,
      lookX:look.x,lookY:look.y,height,camera,away:away(), ...extra};
    control.send(JSON.stringify(message));
    look = {x:0,y:0};
  }
  function neutral(transmit = true) {
    held = 0; move = {x:0,y:0}; look = {x:0,y:0}; height = 0; camera = false;
    stickPointer = viewPointer = directionPointer = heightPointer = null;
    buttonPointers.clear();
    // An app switch may discard pointerup and pointercancel together.
    for (const [id, target] of captures) {
      try { if (target.hasPointerCapture(id)) target.releasePointerCapture(id); }
      catch (_) { /* The OS has already retired the touch. */ }
    }
    captures.clear();
    resetStick();
    $('primary').classList.remove('pressed'); $('secondary').classList.remove('pressed');
    if (transmit) send();
  }
  async function fullscreen() {
    if (inline) return keepAwake();
    const target = embedded ? window.frameElement.parentElement : document.documentElement;
    try { await target.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch (_) { }
    await keepAwake();
  }
  async function keepAwake() {
    if (wakeLock && !wakeLock.released) return;
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (_) { }
  }
  async function join() {
    if (joining) return;
    if (!/^[a-f0-9]{32}$/.test(room)) { $('join-error').textContent = 'Scan the QR code on the game screen.'; return; }
    stopped = false; joining = true; $('join-button').disabled = true; $('join-error').textContent = 'Connecting…';
    try {
      if (!session) { try { session = JSON.parse(localStorage.getItem(storageKey)); } catch (_) {} }
      const response = await fetch('/join', {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({room,nickname:nickname.value,resume:session?.id ?? '',key:session?.key ?? ''})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not join. Try again.');
      session = result;
      try { localStorage.setItem(storageKey, JSON.stringify(session)); } catch (_) {}
      $('join').hidden = true; $('controller').hidden = false; body.dataset.connected = 'true';
      connectControl();
    } catch (error) { $('join-error').textContent = error.message; }
    finally { joining = false; $('join-button').disabled = false; }
  }
  function socketPath(path) {
    const url = new URL(path, location.href); url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.hash = ''; url.search = new URLSearchParams({id:session.id,key:session.key}); return url;
  }
  function connectControl() {
    if (stopped) return;
    const socket = new WebSocket(socketPath('/control')); control = socket;
    socket.onopen = () => { if (control !== socket) return; neutral(); $('connection').textContent = ''; connectVideo(); };
    socket.onmessage = event => { if (control !== socket) return; try { render(JSON.parse(event.data)); } catch (_) {} };
    socket.onclose = () => {
      if (control !== socket) return;
      stopPulses(); neutral(false); $('connection').textContent = 'Reconnecting…';
      if (!stopped) reconnectTimer = setTimeout(connectControl, 600);
    };
    socket.onerror = () => socket.close();
  }
  function connectVideo() {
    if (embedded || stopped || away() || !control || control.readyState !== WebSocket.OPEN || (video && video.readyState < 2)) return;
    const socket = new WebSocket(socketPath('/view')); video = socket; socket.binaryType = 'arraybuffer';
    socket.onmessage = async event => {
      const data = event.data;
      if (!(data instanceof ArrayBuffer) || data.byteLength < 12) return;
      const frame = new DataView(data).getInt32(0, true);
      try {
        const blob = new Blob([data.slice(8)], {type:'image/jpeg'});
        let image, objectUrl;
        if (typeof createImageBitmap === 'function') image = await createImageBitmap(blob);
        else {
          objectUrl = URL.createObjectURL(blob); image = new Image();
          await new Promise((resolve,reject) => { image.onload = resolve; image.onerror = reject; image.src = objectUrl; });
        }
        const canvas = $('view');
        if (canvas.width !== image.width || canvas.height !== image.height) { canvas.width = image.width; canvas.height = image.height; }
        canvas.getContext('2d', {alpha:false}).drawImage(image,0,0);
        image.close?.(); if (objectUrl) URL.revokeObjectURL(objectUrl);
        lastVideo = performance.now();
        // Acknowledge only after decoding/drawing. The host keeps just the latest unsent frame.
      } catch (_) { $('video-status').textContent = 'Video is catching up…'; }
      if (socket.readyState === WebSocket.OPEN) socket.send(String(frame));
    };
    socket.onclose = () => { if (video === socket) video = null; if (!stopped && !away()) setTimeout(connectVideo,500); };
    socket.onerror = () => socket.close();
  }
  function showAction(id, label, icon, visible) {
    const button = $(id);
    button.hidden = !visible;
    button.disabled = !visible;
    button.querySelector('span').textContent = label;
    if (icon) button.querySelector('use').setAttribute('href', '#' + icon);
    button.classList.toggle('pressed', Boolean(held & (id === 'primary' ? 1 : 2)));
  }

  let lastScores = '';
  function renderFeedback(race, tools, seconds) {
    const visible = !state.paused && !modalOpen();
    body.classList.toggle('blocked', tools && !camera && state.blocked);
    $('clock').classList.toggle('urgent', !state.practice && seconds <= 10 && (race || state.shared && tools));
    $('distance').hidden = !visible || !race || !state.turn;
    if (!$('distance').hidden) {
      const percent = Math.round(100 * state.progress);
      $('distance').setAttribute('aria-valuenow',percent);
      $('distance-fill').style.width = percent + '%';
      $('checkpoint').style.left = (100 * state.checkpoint) + '%';
      $('checkpoint').hidden = !!state.practice;
      $('trial-marker').hidden = !(state.trial || state.practice) || !(state.ghostProgress >= 0);
      if (!$('trial-marker').hidden) $('trial-marker').style.left = (100 * state.ghostProgress) + '%';
      $('checkpoint').classList.toggle('saved',state.checkpointSaved);
    }

    const soloResult = visible && state.phase === 'results' && state.trial;
    $('trial-result').hidden = !soloResult;
    if (soloResult) {
      $('trial-time').textContent = state.trialTime;
      $('trial-best').textContent = state.trialBest;
    }
    const results = visible && state.phase === 'results' && !state.highlight && !state.trial;
    $('results-board').hidden = !results;
    $('medal-award').hidden = !results || !state.medal;
    if (results && state.medal) $('medal-award').textContent = state.medal;
    if (!results) {
      if (state.phase !== 'results') lastScores = '';
      return;
    }
    const detailed = state.earned?.length === state.scores.length && state.breakdown?.length === state.scores.length;
    const key = JSON.stringify([state.player,state.round,state.scores,state.earned,state.breakdown,state.finishTimes,state.recap,state.trapDetails,state.names]);
    if (key === lastScores) return;
    lastScores = key;
    const recap = text => {
      $('recap').textContent = text || '';
      $('recap').hidden = !text;
    };
    recap(state.recap);
    const racerLabel = player => player === state.player ? 'You' : state.names?.[player-1] || 'P' + player;
    const standings = state.scores.map((points,i)=>({points,player:i+1})).sort((a,b)=>b.points-a.points);
    let inspecting = 0;
    const select = (player, tapped = false) => {
      for (const tile of $('scores').children)
        tile.setAttribute('aria-pressed',String(Number(tile.dataset.player) === player));
      const name = racerLabel(player);
      $('breakdown').textContent = name + '  ·  ' + state.breakdown[player-1];
      inspecting = tapped && inspecting !== player ? player : 0;
      const detail = state.trapDetails?.[inspecting-1];
      const owner = player === state.player ? 'Your traps' : name + '’s traps';
      recap(detail ? owner + '  ·  ' + detail : state.recap);
    };
    $('breakdown').hidden = !detailed || !(state.earned.some(points => points > 0) || state.trapDetails?.some(Boolean));
    $('scores').replaceChildren(...standings.map(({points,player})=>{
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.dataset.player = player;
      tile.classList.toggle('mine',player === state.player);
      const label = document.createElement('span');
      label.textContent = racerLabel(player);
      if (state.names?.[player-1]) {
        tile.title = 'P' + player + ' · ' + state.names[player-1];
        label.className = 'racer-label';
      }
      const total = document.createElement('strong');
      total.textContent = points;
      tile.append(label,total);
      tile.disabled = $('breakdown').hidden;
      if (detailed) {
        const earned = document.createElement('small');
        earned.textContent = 'Round +' + state.earned[player-1];
        tile.setAttribute('aria-label',label.textContent + ', ' + points + ' total, ' + state.earned[player-1] + ' this round');
        tile.append(earned);
        if (state.finishTimes?.some(Boolean)) {
          const time = document.createElement('span');
          time.className = 'finish-time';
          time.textContent = state.finishTimes[player-1] || '—';
          if (state.finishTimes[player-1])
            tile.setAttribute('aria-label',tile.getAttribute('aria-label') + ', finished in ' + time.textContent);
          tile.append(time);
        }
        const traps = state.trapDetails?.[player-1];
        if (traps) tile.setAttribute('aria-label',tile.getAttribute('aria-label') + ', traps: ' + traps);
        tile.onclick = () => select(player,true);
      }
      return tile;
    }));
    if (!$('breakdown').hidden) select(state.player);
  }

  function render(next) {
    if (typeof next.phase !== 'string') return;
    raceFeedback(next);
    // Never carry a held stick into a new turn, a list, or the next race.
    const mode = [next.revision, next.turn, next.paused, next.picker, next.finishedBuilding, next.highlight, next.signal].join('/');
    state = next;
    if (mode !== lastMode) {
      lastMode = mode;
      neutral();
      selectedGroup = choiceKey = '';
      // An empty group list still needs to clear tabs from the previous picker.
      categoryKey = null;
      $('pass-dialog').hidden = true;
      $('route-controls').hidden = true;
      $('choices').scrollTop = 0;
    }
    const race = state.phase === 'race';
    const choose = state.picker || state.phase === 'draft' || state.phase === 'coursevote';
    const active = playing();
    const tools = building() && active;
    ui.querySelector('header').inert = modalOpen();
    body.dataset.phase = state.phase;
    body.dataset.paused = String(state.paused);
    root.style.setProperty('--player', state.color || '#d7f969');
    $('retry-practice').hidden = !state.practice;
    ui.querySelector('.identity').hidden = !!state.practice;
    $('player').textContent = state.buildRace ? (state.draftName || 'Build & Race') : state.daily ? 'Daily Dash' : state.challenge ? 'Ghost Challenge' : state.trial ? 'Time Trial' : state.practice ? 'Practice' : 'P' + state.player;
    $('menu-button').textContent = state.practice ? (state.connected ? 'Back to room' : 'Main menu') : 'Menu';
    $('signal').hidden = !state.signal || state.paused || modalOpen();
    if (state.signal && $('signal-title').textContent !== state.signal) {
      $('signal-icon').textContent = state.resumeCount || '';
      $('signal-title').textContent = state.signal;
      $('signal-note').textContent = state.resumeCount ? 'Get ready to move' :
        race ? 'Race paused. Your place is saved.' : 'Match paused. Stay in the room.';
    }
    $('round').textContent = state.round > 0 ? 'Round ' + state.round : '';
    const seconds = Math.ceil(state.seconds);
    $('clock').textContent = (state.trial || state.practice) && race ? state.trialTime || '' : state.phase === 'results' && state.finalRound && !state.highlight && state.primary === 'Vote now'
      ? 'Vote in ' + Math.max(1,seconds) + 's'
      : state.phase === 'countdown' ? Math.max(1, seconds)
      : seconds > 0 && (race || ['draft','coursevote','buildreveal'].includes(state.phase) || (state.shared && state.phase === 'placement')) ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') : '';
    $('title').textContent = camera ? 'Free camera' : state.title || '';
    $('hint').textContent = camera ? 'Drag to look. Tap Focus to return.' : state.hint || '';
    ui.querySelector('.caption').hidden = modalOpen() || state.paused || !!state.signal || state.highlight || (choose && active) ||
      (!state.title && !state.hint && !camera);
    ui.querySelector('.actions').classList.toggle('single', !race && !tools);
    showAction('primary',state.primary,race ? 'jump' : 'place',active && !choose && !camera);
    showAction('secondary',state.secondary,race ? 'dive' : 'pieces',active && state.secondaryEnabled && !choose && !camera);
    $('move-zone').hidden = !active || !(race || camera);
    $('arrows').hidden = !tools || camera;
    $('build-tools').hidden = !tools;
    $('finish').hidden = camera;
    const designing = state.buildRace && state.phase === 'placement';
    $('finish').textContent = designing ? 'Race' : 'End turn';
    $('finish').classList.toggle('race-board', Boolean(designing));
    $('finish').disabled = Boolean(designing && !state.placed);
    ui.querySelector('[data-action="Rotate"]').hidden = !state.canRotate || camera;
    ui.querySelector('[data-action="Undo"]').hidden = !state.canUndo || camera;
    ui.querySelector('[data-action="SnapHeight"]').hidden = camera || state.pickup;
    $('altitude').hidden = !camera && !!state.pickup;
    $('height').textContent = camera ? 'Fly' : Number(state.height || 0).toFixed(2) + ' m';
    $('camera').classList.toggle('on',camera);
    $('camera').textContent = camera ? 'Stop flying' : 'Fly';
    $('menu-button').disabled = state.phase === 'lobby' || state.paused;
    $('react').hidden = !race || state.trial || state.practice || state.paused || !!state.signal || modalOpen();
    renderFeedback(race, tools, seconds);
    // Replay points are already part of the total. Keep this player's counts
    // on screen even when their camera follows someone else.
    const showReplays = race && state.showReplayScore && !state.paused && !state.signal && !modalOpen();
    $('replay-score').hidden = !showReplays;
    if (showReplays) {
      $('live-points').textContent = state.scores[state.player-1] + ' pts';
      $('replay-earned').textContent = '+' + state.scoredReplays + ' earned';
      $('replay-possible').textContent = state.runningReplays + ' possible';
    }
    $('next-racer').hidden = !state.canCycle || state.paused || !!state.signal || modalOpen();
    $('past-runs').hidden = !state.hasRoutes || !tools || camera;
    $('route-label').textContent = state.route || 'Past runs';
    ui.querySelector('[data-route="trail"]').textContent = state.routesHidden ? 'Show trail' : 'Hide trail';
    ui.querySelector('[data-route="watch"]').disabled = !state.hasTrail;
    ui.querySelector('[data-route="visit"]').disabled = !state.hasTrail;
    renderChoices();
    if (embedded) window.threeDutchPlayer.updateHud(state, modalOpen());
  }

  function choice(target,value) { send({choiceTarget:target,choiceValue:value}); }
  function renderChoices() {
    const sheet = $('choices'), options = $('options'), categories = $('categories');
    const visible = !modalOpen() && (state.paused || (!state.signal && state.turn && (state.picker || state.phase === 'draft' || state.phase === 'coursevote')));
    sheet.hidden = !visible;
    if (!visible) return;
    const items = state.paused ? (state.menu || []).map((label,id) => ({id,label})) : (state.options || []);
    const ghostMenu = state.paused && state.trial && !state.daily && !state.buildRace && !state.challenge &&
      items.some(item => item.label.startsWith('Ghost: '));
    sheet.classList.toggle('trial-pause',Boolean(ghostMenu));
    const reading = state.paused && state.performance;
    $('frame-rate').hidden = !reading;
    $('frame-rate').textContent = reading || '';
    $('choices-title').textContent = reading ? 'Presentation' : state.paused ? state.buildRace ? (state.draftName || 'Build & Race') : state.daily ? 'Daily Dash' : state.challenge ? 'Ghost Challenge' : state.trial ? 'Time Trial' : 'Match menu' : state.picker ? 'Choose a piece' : state.phase === 'coursevote' ? state.title : 'Choose a section';
    $('back').hidden = state.paused || !state.picker;
    $('recent').hidden = state.paused || !state.picker || !state.recent;
    $('recent').textContent = state.recent ? 'Last · ' + state.recent : '';
    $('favorite').hidden = state.paused || !state.picker || !state.favorite;
    $('favorite').textContent = state.favorite ? 'Most used · ' + state.favorite : '';
    $('choices-title').hidden = !$('favorite').hidden;
    const groups = state.picker && !state.paused ? [...new Set(items.map(item => item.group))] : [];
    if (!groups.includes(selectedGroup)) selectedGroup = items.find(item=>item.selected)?.group || groups[0] || '';
    const groupSignature = groups.join('|') + selectedGroup;
    if (groupSignature !== categoryKey) {
      categoryKey = groupSignature; categories.replaceChildren();
      for (const group of groups) {
        const button = document.createElement('button'); button.textContent = group;
        button.classList.toggle('selected',group === selectedGroup);
        button.onclick = () => { sheet.scrollTop = 0; selectedGroup = group; choiceKey = ''; choice(1, items.find(item=>item.group===group).id); renderChoices(); };
        categories.append(button);
      }
    }
    const filtered = groups.length ? items.filter(item=>item.group===selectedGroup) : items;
    const signature = (state.paused ? 'menu' : state.phase) + selectedGroup + JSON.stringify(filtered.map(item=>[item.id,item.label,item.disabled]));
    if (signature !== choiceKey) {
      choiceKey = signature; options.replaceChildren();
      for (const item of filtered) {
        const button = document.createElement('button'); button.textContent = item.label; button.dataset.id = item.id; button.disabled = Boolean(item.disabled);
        if (ghostMenu && item.label.startsWith('Ghost: ')) {
          button.className = 'change-ghost';
          button.setAttribute('aria-label',item.label+'. Tap to change ghost');
        }
        button.onclick = () => state.paused ? send({command:'menu',menuIndex:item.id}) : choice(state.picker ? 2 : state.phase === 'coursevote' ? 4 : 3,item.id);
        options.append(button);
      }
    }
    for (const button of options.children) button.classList.toggle('selected',Boolean(filtered.find(item=>String(item.id)===button.dataset.id)?.selected));
  }
  // The action buttons also work as one continuous Jump → Dive gesture.
  function setAction(pointer, bit) {
    if (bit) buttonPointers.set(pointer, bit);
    else buttonPointers.delete(pointer);
    held = 0;
    for (const value of buttonPointers.values()) held |= value;
    $('primary').classList.toggle('pressed', Boolean(held & 1));
    $('secondary').classList.toggle('pressed', Boolean(held & 2));
    send();
    if (bit) vibrate();
  }
  function capture(element, id) {
    try {
      element.setPointerCapture(id);
      captures.set(id, element);
    } catch (_) {
      // WebKit can retire a touch ID before delivering the event.
      neutral();
      return false;
    }
    return true;
  }
  function onRelease(element, release) {
    element.onpointerup = element.onpointercancel = element.onlostpointercapture = event => {
      if (captures.get(event.pointerId) !== element) return;
      captures.delete(event.pointerId);
      release(event);
    };
  }
  function bindAction(id,bit) {
    const button = $(id);
    button.onpointerdown = event => {
      if (button.disabled || !playing()) return;
      event.preventDefault();
      if (!capture(button, event.pointerId)) return;
      setAction(event.pointerId, bit);
    };
    button.onpointermove = event => {
      if (state.phase !== 'race' || buttonPointers.get(event.pointerId) !== 1) return;
      const target = $('secondary').getBoundingClientRect();
      if (Math.hypot(event.clientX - target.x - target.width/2, event.clientY - target.y - target.height/2) < target.width * .56)
        setAction(event.pointerId, 2);
    };
    onRelease(button, event => {
      if (buttonPointers.has(event.pointerId)) setAction(event.pointerId, 0);
    });
  }
  bindAction('primary',1);
  bindAction('secondary',2);

  function resetStick() {
    $('stick').style.transform = '';
    $('thumb').style.transform = '';
  }
  const zone = $('move-zone');
  zone.onpointerdown = event => {
    if (stickPointer !== null || !playing()) return;
    event.preventDefault();
    stickPointer = event.pointerId;
    if (!capture(zone, stickPointer)) return;
    const rect = $('stick').getBoundingClientRect();
    const x = rect.x + rect.width/2, y = rect.y + rect.height/2;
    // A floating start is neutral even if the player misses the painted ring.
    origin = {x:settings.fixed ? x : event.clientX, y:settings.fixed ? y : event.clientY, radius:rect.width * .32};
    $('stick').style.transform = 'translate(' + (origin.x-x) + 'px,' + (origin.y-y) + 'px)';
    moveStick(event);
    send();
  };
  function moveStick(event) {
    if (event.pointerId !== stickPointer) return;
    const dx = event.clientX - origin.x, dy = event.clientY - origin.y;
    const distance = Math.hypot(dx,dy);
    const dead = origin.radius * .13;
    const scale = Math.min(1,Math.max(0,(distance-dead)/(origin.radius-dead))) / Math.max(1,distance);
    move = {x:dx * scale,y:-dy * scale};
    if (embedded) send();
    $('thumb').style.transform = 'translate(' + move.x*origin.radius + 'px,' + -move.y*origin.radius + 'px)';
  }
  zone.onpointermove = moveStick;
  onRelease(zone, event => {
    if (stickPointer !== event.pointerId) return;
    stickPointer = null;
    move = {x:0,y:0};
    resetStick();
    send();
  });

  for (const button of ui.querySelectorAll('[data-move]')) {
    const [x,y] = button.dataset.move.split(',').map(Number);
    button.onpointerdown = event => {
      if (!playing() || directionPointer !== null) return;
      event.preventDefault();
      directionPointer = event.pointerId;
      if (!capture(button, directionPointer)) return;
      move = {x,y};
      send();
      vibrate();
    };
    onRelease(button, event => {
      if (directionPointer !== event.pointerId) return;
      directionPointer = null;
      move = {x:0,y:0};
      send();
    });
  }
  for (const [id,value] of [['up',1],['down',-1]]) {
    const button = $(id);
    button.onpointerdown = event => {
      if (!playing() || heightPointer !== null) return;
      event.preventDefault();
      heightPointer = event.pointerId;
      if (!capture(button, heightPointer)) return;
      height = value;
      send();
      vibrate();
    };
    onRelease(button, event => {
      if (heightPointer !== event.pointerId) return;
      heightPointer = null;
      height = 0;
      send();
    });
  }

  $('view').onpointerdown = event => {
    if (!playing() || viewPointer !== null || !(building() || state.phase === 'race')) return;
    viewPointer = event.pointerId;
    lastPoint = {x:event.clientX,y:event.clientY};
    if (!capture($('view'), viewPointer)) return;
  };
  $('view').onpointermove = event => {
    if (viewPointer !== event.pointerId) return;
    const x = look.x + (event.clientX-lastPoint.x)*.035, y = look.y + (event.clientY-lastPoint.y)*.035;
    const length = Math.max(1, Math.hypot(x,y));
    look = {x:x/length,y:y/length};
    lastPoint = {x:event.clientX,y:event.clientY};
    if (embedded) send();
  };
  onRelease($('view'), event => {
    if (viewPointer !== event.pointerId) return;
    viewPointer = null;
    send();
  });

  function applySettings() {
    for (const button of ui.querySelectorAll('[data-setting]')) {
      const key = button.dataset.setting;
      if (key === 'buzz') button.hidden = !hasVibration;
      button.setAttribute('aria-pressed',String(settings[key]));
      body.classList.toggle(key,settings[key]);
    }
  }
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    for (const key of Object.keys(settings)) if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
  } catch (_) {}
  applySettings();
  for (const button of ui.querySelectorAll('[data-setting]')) {
    button.onclick = () => {
      const key = button.dataset.setting;
      settings[key] = !settings[key];
      if (key === 'buzz' && !settings.buzz) stopPulses();
      applySettings();
      try { localStorage.setItem(preferenceKey, JSON.stringify(settings)); } catch (_) {}
      vibrate();
    };
  }
  function panel(id) {
    neutral();
    $('route-controls').hidden = id !== 'route-controls';
    $('preferences').hidden = id !== 'preferences';
    $('pass-dialog').hidden = id !== 'pass-dialog';
    if (state) render(state);
  }
  $('past-runs').onclick = () => panel('route-controls');
  $('route-close').onclick = () => panel(null);
  $('next-racer').onclick = () => send({actions:actions.Pass});
  $('retry-practice').onclick = () => { neutral(false); send({command:'retryPractice'}); };
  $('react').onclick = () => send({actions:actions.Rotate});
  for (const button of ui.querySelectorAll('[data-route]')) button.onclick = () => {
    send({command:button.dataset.route});
    if (['watch','trail'].includes(button.dataset.route)) panel(null);
  };
  $('layout').onclick = () => panel('preferences');
  $('close-layout').onclick = $('cancel-pass').onclick = () => panel(null);
  $('finish').onclick = () => {
    if (state.buildRace) send({actions:actions.Pass});
    else panel('pass-dialog');
  };
  $('back').onclick = () => send({actions:actions.Back});
  $('recent').onclick = () => send({actions:actions.Rotate});
  $('favorite').onclick = () => send({actions:actions.Undo});
  for (const button of ui.querySelectorAll('[data-action]')) button.onclick = () => {
    const action = button.dataset.action;
    if (action === 'Pass') {
      if ($('pass-dialog').hidden) return;
      button.disabled = true;
      send({actions:actions.Pass});
      setTimeout(() => { button.disabled = false; },500);
    } else if (playing() && !camera) send({actions:actions[action]});
  };
  $('camera').onclick = () => {
    const fly = !camera;
    neutral(false);
    camera = fly;
    send();
    render(state);
  };
  $('focus').onclick = () => { neutral(false); send({command:'focus'}); render(state); };
  $('menu-button').onclick = () => { neutral(false); send({command:'pause'}); };
  $('join-button').onclick=()=>{fullscreen();join();}; $('fullscreen').onclick=fullscreen;
  if (inline) {
    // The Home Screen app is already full screen.
    $('fullscreen').hidden = true;
    keepAwake();
  }
  document.addEventListener('visibilitychange',()=>{
    stopPulses();
    neutral();
    if (document.hidden) { video?.close(); wakeLock?.release?.(); }
    else { connectVideo(); if (embedded || session) keepAwake(); }
  });
  addEventListener('resize',()=>{neutral();if(!portrait())connectVideo();if(state && !$('controller').hidden)render(state);});
  addEventListener('blur',()=>{stopPulses();neutral();});
  addEventListener('pagehide',()=>{stopped=true;stopPulses();neutral();clearTimeout(reconnectTimer);control?.close();video?.close();});
  addEventListener('pageshow', () => {
    if (!stopped) return;
    stopped = false;
    neutral(false);
    if (!embedded && session) connectControl();
  });
  if (!embedded) addEventListener('hashchange',()=>location.reload());
  if (embedded) {
    root.classList.add('embedded');
    $('join').hidden = true;
    const initialize = () => { window.threeDutchPlayer = window.createTouchPlayer(render, neutral, ui, body, stopPulses); };
    if (inline) initialize();
    else {
      const script = document.createElement('script');
      script.src = 'web-player.js';
      script.onload = initialize;
      document.head.append(script);
    }
  } else setInterval(()=>{
    send();
    $('video-status').textContent = state && !['lobby','menu'].includes(state.phase) && performance.now()-lastVideo>1800 ? 'Waiting for your video…' : '';
  },33);
})();
