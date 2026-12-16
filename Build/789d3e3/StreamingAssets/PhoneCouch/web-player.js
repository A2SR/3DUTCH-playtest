// Same-origin companion to Unity's WebGL canvas. No credentials, socket or video stream.
window.createTouchPlayer = function (render, neutral, ui, body) {
  'use strict';
  const $ = id => ui.getElementById(id);
  let state, seats = 2, inviteFilled = false, copiedUntil = 0;
  let axes = {}, pending = {}, lastHeld = 0, nextDive = 0, lastJump = -1000;
  let heightUntil = 0, moveUntil = 0, tapHeight = 0, tapX = 0, tapY = 0;
  const flags = {confirm:1, pieces:2, pass:4, dive:8, undo:32, back:128};

  function clear() {
    axes = {};
    pending = {};
    lastHeld = nextDive = moveUntil = heightUntil = 0;
    lastJump = -1000;
  }

  // Keep button edges until Unity reads them. A tap must also span the 30 Hz
  // Relay sample interval, even when Unity is drawing at a higher frame rate.
  function input(sample) {
    if (!state || state.phase === 'webmenu') return;
    if (sample.away) { clear(); return; }
    const now = performance.now();
    const pressed = sample.held & ~lastHeld;
    lastHeld = sample.held;
    let actions = sample.actions || 0;
    if (pressed & 1) {
      actions |= flags.confirm;
      if (state.phase === 'race') lastJump = now;
    }
    if (pressed & 2) {
      if (state.phase === 'placement') actions |= state.finishedBuilding ? flags.undo : flags.pieces;
      else if (state.phase === 'results') actions |= flags.pass;
      else if (state.phase === 'race') nextDive = Math.max(now, lastJump + 85);
    }
    if (state.phase === 'placement' && !sample.camera && !state.picker) {
      if ((sample.x || sample.y) && !axes.x && !axes.y) {
        moveUntil = now + 65;
        tapX = sample.x;
        tapY = sample.y;
      }
      if (sample.height && !axes.height) {
        heightUntil = now + 65;
        tapHeight = sample.height;
      }
    } else moveUntil = heightUntil = 0;
    axes = {x:sample.x, y:sample.y, camera:sample.camera, height:sample.height};
    if (sample.lookX || sample.lookY) {
      const x = (pending.lookX || 0) + sample.lookX, y = (pending.lookY || 0) + sample.lookY;
      const length = Math.max(1, Math.hypot(x,y));
      pending.lookX = x/length;
      pending.lookY = y/length;
    }
    pending.actions = (pending.actions || 0) | actions;
    if (sample.command) Object.assign(pending, {command:sample.command, menuIndex:sample.menuIndex});
    if (sample.choiceTarget) Object.assign(pending, {choiceTarget:sample.choiceTarget, choiceValue:sample.choiceValue});
  }

  function read() {
    if (!state || document.hidden) return null;
    if (state.phase === 'webmenu' && !pending.command) return null;
    if (state.phase !== 'webmenu' && innerHeight > innerWidth) return null;
    const now = performance.now();
    const value = {...axes, ...pending, held:lastHeld, revision:state.revision};
    pending = {};
    if (nextDive && now >= nextDive) { value.actions = (value.actions || 0) | flags.dive; nextDive = 0; }
    if (now < moveUntil && !value.x && !value.y) { value.x = tapX; value.y = tapY; }
    if (now < heightUntil && !value.height) value.height = tapHeight;
    return JSON.stringify(value);
  }

  function lobbyCommand(command, extra = {}) {
    if (!state || state.busy || pending.command) return;
    pending = {command, ...extra};
    $('room-code').blur();
  }
  function creating(on) {
    $('web-create').hidden = !on;
    $('web-entry').hidden = on;
  }
  // Keep the native picker stable while Unity repaints the lobby.
  const course = $('course-select');
  let catalogKey = '';
  function syncCatalog(courses) {
    const key = JSON.stringify(courses);
    if (catalogKey === key) return;
    catalogKey = key;
    const selected = course.value;
    course.replaceChildren(...courses.map(item => {
      const option = new Option(item.name, String(item.id));
      option.dataset.detail = item.detail;
      option.dataset.together = String(item.together);
      return option;
    }));
    if (courses.some(item => String(item.id) === selected)) course.value = selected;
    course.onchange();
  }
  course.onchange = () => {
    const option = course.selectedOptions[0];
    const shared = option?.dataset.together === 'true';
    $('course-detail').textContent = option?.dataset.detail || 'No courses available';
    $('shared-rule').hidden = !shared;
    $('shared').disabled = !shared;
  };
  $('new-room').onclick = () => creating(true);
  $('join-instead').onclick = () => creating(false);
  $('join-room').onsubmit = event => {
    event.preventDefault();
    const code = $('room-code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,16}$/.test(code)) {
      $('room-code').setCustomValidity('Enter the code from your host.');
      $('room-code').reportValidity();
      return;
    }
    lobbyCommand('join',{roomCode:code});
  };
  $('room-code').oninput = () => $('room-code').setCustomValidity('');
  for (const button of ui.querySelectorAll('[data-seats]')) button.onclick = () => {
    seats = Number(button.dataset.seats);
    for (const other of ui.querySelectorAll('[data-seats]')) other.setAttribute('aria-pressed',String(other === button));
  };
  $('create-room').onclick = () => {
    if (!course.selectedOptions.length) return;
    lobbyCommand('create', {seats,courseId:Number(course.value),
      together:!$('shared-rule').hidden && $('shared').checked,replay:$('replays').checked});
  };
  $('leave-room').onclick = () => lobbyCommand('leave');
  $('practice-room').onclick = () => lobbyCommand('practice');
  $('start-room').onclick = () => {
    if (state?.host && state.canStart && state.code) lobbyCommand('start',{roomCode:state.code});
  };
  $('share-room').onclick = async () => {
    const invite = new URL(parent.location.href);
    invite.hash = 'room=' + state.code;
    invite.searchParams.delete('touch');
    try {
      await navigator.clipboard.writeText(invite.href);
      copiedUntil = performance.now() + 2200;
    } catch (_) { window.prompt('Copy your invite link',invite.href); }
  };

  function lobby(next) {
    const inRoom = Boolean(next.code);
    if (!inviteFilled) {
      $('room-code').value = next.invite || '';
      inviteFilled = true;
    }
    $('web-room').hidden = !inRoom;
    $('start-room').hidden = !inRoom || !next.host;
    $('start-room').disabled = !inRoom || !next.host || !next.canStart || next.busy;
    if (inRoom) {
      $('web-entry').hidden = $('web-create').hidden = true;
      $('room-name').textContent = next.course;
      $('share-code').textContent = next.code;
      $('share-room').textContent = performance.now() < copiedUntil ? 'Copied!' : 'Copy invite';
      $('room-role').textContent = next.host ? 'Host' : 'Guest';
      $('leave-room').disabled = !next.canLeave;
      $('practice-room').disabled = next.busy;
      const line = next.count + ' of ' + next.capacity + ' players' +
        (next.shared ? '   ·   Build together' : '') + (next.replay ? '   ·   Replay race' : '');
      $('lineup').textContent = line;
    } else {
      syncCatalog(next.courses || []);
      if ($('web-entry').hidden && $('web-create').hidden) creating(false);
      for (const field of ui.querySelectorAll('#web-entry button,#web-create button,#web-entry input,#web-create input'))
        field.disabled = next.busy;
      course.disabled = next.busy;
      $('shared').disabled = next.busy || $('shared-rule').hidden;
      $('create-room').disabled = next.busy || !course.selectedOptions.length;
    }
    $('room-note').textContent = next.status || (inRoom
      ? next.host ? next.canStart ? 'Start when everyone is here.' : 'Share the invite with a friend.' : 'Waiting for the host to start.'
      : $('web-create').hidden ? 'One player per phone. No app needed.' : 'Friends can join by code or invite link.');
    body.classList.toggle('busy',Boolean(next.busy));
  }

  function show(next) {
    const menu = next.phase === 'webmenu';
    if (!state || state.revision !== next.revision || state.phase !== next.phase) {
      neutral(false);
      clear();
    }
    state = next;
    $('controller').hidden = menu;
    $('web-lobby').hidden = !menu;
    body.dataset.connected = String(!menu);
    if (menu) lobby(next);
    else render(next);
  }

  function updateHud(next, modal) {
    const status = $('web-status');
    status.hidden = true;
    if (modal || next.paused || next.picker) return;
    const total = next.scores.length;
    if (next.practice) {
      status.hidden = false;
      status.textContent = next.connected + ' in room' + (next.scores[0] ? ' · Laps ' + next.scores[0] : '');
      return;
    }
    if (next.phase === 'ready') {
      $('title').textContent = next.course;
      $('hint').textContent = next.readyCount + ' of ' + total + ' ready';
    }
    if (next.phase === 'placement' && next.turn && !next.finishedBuilding && !axes.camera) {
      $('title').textContent = next.title + '   ·   ' + next.placed + '/' + next.limit;
    }
    if (next.phase === 'race' && (!next.watching || next.runningReplays)) {
      status.hidden = false;
      status.textContent = next.runningReplays
        ? next.scores[next.player-1] + ' pts · ' + next.runningReplays + (next.runningReplays === 1 ? ' replay' : ' replays')
        : next.finishCount ? next.finishCount + ' / ' + total + ' finished' : next.scores[next.player-1] + ' pts';
    }
  }

  // An interrupted touch must never move a racer after returning from another tab.
  addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  addEventListener('orientationchange', clear);
  function reset() {
    neutral(false);
    clear();
    // Keep the typed code and course, but dismiss a keyboard left behind on lock.
    if (ui.activeElement === $('room-code')) $('room-code').blur();
  }
  return {read,show,input,updateHud,reset};
};
