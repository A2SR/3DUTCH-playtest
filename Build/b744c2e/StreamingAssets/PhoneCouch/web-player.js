// Same-origin companion to Unity's WebGL canvas. No credentials, socket or video stream.
window.createTouchPlayer = function (render, neutral, ui, body, stopPulses) {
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
    if (command === 'create' || command === 'join') extra.nickname = $('racer-name').value;
    pending = {command, ...extra};
    $('racer-name').blur();
    $('room-code').blur();
  }
  function creating(on) {
    $('web-create').hidden = !on;
    if (on) $('use-build').checked = false;
    $('web-entry').hidden = on;
  }
  // Keep the native picker stable while Unity repaints the lobby.
  const course = $('course-select');
  let catalogKey = '';
  function draftLabel(count) {
    if (count < 0) return 'Unavailable';
    if (!count) return 'Empty';
    return count === 1 ? '1 piece' : count+' pieces';
  }
  function syncCatalog(courses,drafts,slotCounts,activeSlots) {
    const key = JSON.stringify([courses,drafts,slotCounts,activeSlots]);
    if (catalogKey === key) return;
    catalogKey = key;
    const selected = course.value;
    course.replaceChildren(...courses.map(item => {
      const option = new Option(item.name, String(item.id));
      option.dataset.detail = item.detail;
      option.activeSlot = activeSlots?.[item.id] || 0;
      option.drafts = slotCounts?.slice(item.id*3,item.id*3+3) || [];
      option.dataset.together = String(item.together);
      return option;
    }));
    if (courses.some(item => String(item.id) === selected)) course.value = selected;
    course.onchange();
  }
  course.onchange = () => {
    const option = course.selectedOptions[0];
    const picker = $('host-draft');
    picker.replaceChildren();
    option?.drafts.forEach((count,index)=>{
      if (count <= 0) return;
      picker.add(new Option('Draft '+'ABC'[index]+' · '+draftLabel(count),String(index+1),false,index===option.activeSlot));
    });
    const build = picker.options.length > 0;
    $('use-build').checked = false;
    $('use-build-row').hidden = !build;
    $('course-detail').hidden = Boolean(build);
    picker.onchange = () => { $('use-build').checked = true; };
    const shared = option?.dataset.together === 'true';
    $('course-detail').textContent = option?.dataset.detail || 'No courses available';
    $('shared-rule').hidden = !shared;
    $('shared').disabled = !shared;
  };
  let building = false, pickingDraft = false;
  $('drafts').onclick = () => {
    pickingDraft = !pickingDraft;
    updateTrials(state);
  };
  function trials(open, build = false) {
    const previous = building;
    building = open && build;
    pickingDraft = false;
    $('drafts').hidden = !building;
    $('trial-title').textContent = building ? 'Build & Race' : 'Time Trial';
    $('trial-help').textContent = building ? 'Place traps, finish, then share your course.' : 'Solo · Race your best ghost on a fixed course.';
    if (open && state?.phase === 'webmenu') updateTrials(state);
    $('web-entry').hidden = open;
    $('trial-list').hidden = !open;
    $('room-note').hidden = open;
    $('web-lobby').scrollTop = 0;
    (open ? $('back-trials') : $(previous ? 'show-builder' : 'show-trials')).focus({preventScroll:true});
  }
  $('daily-dash').onclick = () => lobbyCommand('daily');
  $('show-builder').onclick = () => trials(true,true);
  $('show-trials').onclick = () => trials(true);
  $('show-cups').onclick = () => lobbyCommand('cups');
  $('ghost-links').onclick = () => lobbyCommand('ghosts');
  $('back-trials').onclick = () => trials(false);
  let trialKey, trialGhost = 0;
  for (const button of $('trial-ghost').querySelectorAll('button')) {
    button.onclick = () => {
      trialGhost = Number(button.dataset.ghost);
      updateTrials(state);
    };
  }
  function updateTrials(next) {
    const labels = building ? next.drafts : next.trialBests;
    const targets = building ? null : trialGhost === 2 ? next.twoTimes : trialGhost === 3 ? next.threeTimes : null;
    $('trial-ghost').hidden = building || !next.twoTimes?.length;
    for (const button of $('trial-ghost').querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(trialGhost === Number(button.dataset.ghost)));
      button.disabled = next.busy;
    }
    if (building) {
      $('drafts').setAttribute('aria-pressed',String(pickingDraft));
      $('trial-help').textContent = pickingDraft ? 'Choose a draft to edit. The outlined one is active.' : 'Open your latest build or tap Drafts to switch.';
    }
    if (!building && next.trialStars?.length) {
      const count = next.trialStars.reduce((sum,n) => sum+n,0);
      const total = next.trialStars.length*3;
      $('trial-help').textContent = count+'/'+total+' stars';
    }
    const key = JSON.stringify([next.slotCounts,next.activeSlots,pickingDraft,next.trialStars,trialGhost]) + catalogKey + '/' + building + '/' + (labels || []).join(',') + '/' + next.busy;
    if (trialKey === key) return;
    trialKey = key;
    $('show-cups').disabled = $('ghost-links').disabled = next.busy;
    $('trial-courses').replaceChildren(...(next.courses || []).map((item,index) => {
      const current = next.activeSlots?.[item.id] || 0;
      if (building && pickingDraft) {
        const group = document.createElement('div');
        group.className = 'draft-row';
        group.dataset.course = item.id;
        const name = document.createElement('b');
        name.textContent = item.name;
        group.append(name);
        for (const [i,letter] of ['A','B','C'].entries()) {
          const button = document.createElement('button');
          const label = draftLabel(next.slotCounts?.[item.id*3+i]);
          button.disabled = next.busy;
          button.setAttribute('aria-label',item.name+' · Draft '+letter+' · '+label);
          button.setAttribute('aria-current',String(current===i));
          const detail = document.createElement('small');
          detail.textContent = label;
          button.append(letter,detail);
          button.onclick = () => lobbyCommand('buildRace',{courseId:item.id,draftSlot:i+1});
          group.append(button);
        }
        return group;
      }
      const row = document.createElement('button');
      row.dataset.course = item.id;
      row.disabled = next.busy;
      const number = document.createElement('span');
      number.textContent = building ? 'ABC'[current] : String(index+1).padStart(2,'0');
      const best = document.createElement('strong');
      const label = labels?.[item.id];
      const target = targets?.[item.id];
      best.textContent = target || label || (building ? 'Build' : 'Start');
      row.classList.toggle('timed',Boolean(target));
      row.classList.toggle('recorded',Boolean(label));
      row.append(number, item.name, best);
      if (!building && next.trialStars?.length) {
        const count = next.trialStars[item.id] || 0;
        const stars = document.createElement('span');
        stars.className = 'trial-stars';
        stars.setAttribute('aria-hidden','true');
        stars.textContent = '★'.repeat(count)+'☆'.repeat(3-count);
        row.setAttribute('aria-label',item.name+', '+(target ? 'goal '+target : label ? 'best '+label : 'start')+', '+count+' of 3 stars');
        row.append(stars);
      }
      row.onclick = () => lobbyCommand(building ? 'buildRace' : 'trial',building ? {courseId:item.id} : {courseId:item.id,trialGhost});
      return row;
    }));
  }

  let weekKey = '';
  function week(open) {
    $('web-entry').hidden = open;
    $('dash-week').hidden = !open;
    $('room-note').hidden = open;
    $('web-lobby').scrollTop = 0;
    (open ? $('back-week') : $('show-week')).focus({preventScroll:true});
  }
  $('show-week').onclick = () => week(true);
  $('back-week').onclick = () => week(false);

  function renderWeek(next) {
    const days = next.week || [];
    $('show-week').hidden = days.length !== 7;
    const key = JSON.stringify(days);
    if (key === weekKey) return;
    weekKey = key;
    const finishes = days.filter(d => d.time).length;
    const rings = days.reduce((n,d) => n + d.rings,0);
    $('show-week').textContent = 'Last 7 days   ·   ' + finishes + '/7 routes   ·   ' + rings + '/21 rings   ›';
    $('week-goal').textContent = rings === 21 ? 'Perfect week!   ·   21 rings' :
      finishes + '/7 routes   ·   ' + rings + '/21 rings';
    $('week-routes').replaceChildren(...days.map((day,i) => {
      const row = document.createElement('button');
      row.dataset.day = day.day;
      if (!i) row.setAttribute('aria-current','date');
      if (day.rings === 3) row.className = 'sweep';
      const date = document.createElement('b');
      date.textContent = i ? day.date : 'Today';
      const route = document.createElement('small');
      route.textContent = day.route;
      const time = document.createElement('strong');
      time.textContent = day.time || 'Race ›';
      const score = document.createElement('span');
      score.setAttribute('aria-label',day.rings + ' of 3 rings');
      for (let j=0;j<3;j++) {
        const ring = document.createElement('i');
        if (j < day.rings) ring.className = 'earned';
        score.append(ring);
      }
      row.append(date,time,route,score);
      row.onclick = () => lobbyCommand('daily',{dashDay:day.day});
      return row;
    }));
  }

  function medals(open) {
    $('web-entry').hidden = open;
    $('medal-list').hidden = !open;
    $('room-note').hidden = open;
    (open ? $('back-medals') : $('show-medals')).focus({preventScroll:true});
    $('web-lobby').scrollTop = 0;
  }
  $('show-medals').onclick = () => medals(true);
  $('back-medals').onclick = () => medals(false);
  let medalKey = '', fromMedals = false;
  function updateMedals(next) {
    const key = next.medals + '/' + catalogKey + '/' + (next.bests || []).join(',');
    if (key === medalKey) return;
    medalKey = key;
    const count = [0,1,2,3,4].filter(id => next.medals & (1 << id)).length;
    $('medal-courses').replaceChildren(...(next.courses || []).map(course => {
      const earned = Boolean(next.medals & (1 << course.id));
      const row = document.createElement('li');
      row.classList.toggle('earned',earned);
      const button = document.createElement('button');
      button.textContent = course.name;
      const status = document.createElement('span');
      status.textContent = next.bests?.[course.id] || (earned ? 'Earned' : 'To finish');
      button.append(status);
      button.setAttribute('aria-label','Host '+course.name+', '+status.textContent);
      button.onclick = () => setupMedalRace(course.id);
      row.append(button);
      return row;
    }));
    $('show-medals').textContent = 'Medals ' + count + '/5';
    const target = count < 1 ? 1 : count < 3 ? 3 : 5;
    for (const tile of ui.querySelectorAll('[data-goal]')) {
      const goal = Number(tile.dataset.goal);
      tile.classList.toggle('earned',count >= goal);
      tile.classList.toggle('next',count < goal && target === goal);
      tile.querySelector('small').textContent = count >= goal ? 'Earned' : goal === 1 ? '1 medal' : goal+' medals';
    }
    const missing = target - count;
    $('medal-goal').textContent = !missing ? 'All five medals · Gold crown earned'
      : missing+' more '+(missing === 1 ? 'course' : 'courses')+' for '+(target === 1 ? 'a rookie stripe' : target === 3 ? 'twin stripes' : 'a gold crown');
  }

  function setupMedalRace(id) {
    if (state?.busy || state?.code || pending.command) return;
    if (!Array.from(course.options).some(option => option.value === String(id))) return;
    fromMedals = true;
    medals(false);
    creating(true);
    course.value = String(id);
    // A custom starting layout would disable medals. Keep it available but unchecked.
    course.onchange();
    $('web-lobby').scrollTop = 0;
    course.focus({preventScroll:true});
  }
  $('new-room').onclick = () => creating(true);
  $('join-instead').onclick = () => {
    creating(false);
    if (fromMedals) {
      fromMedals = false;
      medals(true);
    }
  };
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
    lobbyCommand('create', {seats,courseId:Number(course.value),useBuild:$('use-build').checked,draftSlot:Number($('host-draft').value),
      together:!$('shared-rule').hidden && $('shared').checked,replay:$('replays').checked});
  };
  $('leave-room').onclick = () => lobbyCommand('leave');
  $('quick-practice').onclick = () => lobbyCommand('quickPractice');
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
    if (next.code) { fromMedals = false; $('dash-week').hidden = true; }
    else renderWeek(next);
    if (next.dailyDetail && $('daily-detail').textContent !== next.dailyDetail)
      $('daily-detail').textContent = next.dailyDetail;
    const inRoom = Boolean(next.code);
    if (!inviteFilled) {
      $('room-code').value = next.invite || '';
      inviteFilled = true;
    }
    $('racer-name').hidden = inRoom;
    $('racer-name').disabled = next.busy;
    $('web-room').hidden = !inRoom;
    $('start-room').hidden = !inRoom || !next.host;
    $('start-room').disabled = !inRoom || !next.host || !next.canStart || next.busy;
    if (inRoom) {
      $('web-entry').hidden = $('web-create').hidden = true;
      $('room-name').textContent = next.course + (next.startingPieces ? ' · Custom' : '');
      $('share-code').textContent = next.code;
      $('share-room').textContent = performance.now() < copiedUntil ? 'Copied!' : 'Copy invite';
      $('room-role').textContent = next.host ? 'Host' : 'Guest';
      $('leave-room').disabled = !next.canLeave;
      $('practice-room').disabled = next.busy;
      const line = next.count + ' of ' + next.capacity + ' players' +
        (next.shared ? '   ·   Build together' : '') + (next.replay ? '   ·   Replay race' : '');
      $('lineup').textContent = line;
      const lineup = next.lineup || [];
      const racers = $('room-racers');
      const key = JSON.stringify(lineup);
      if (racers.dataset.key !== key) {
        racers.dataset.key = key;
        racers.hidden = !lineup.some(Boolean);
        racers.replaceChildren(...lineup.map((name,i) => {
          const badge = document.createElement('span');
          badge.textContent = 'P' + (i+1) + (name ? '  ' + name : '');
          return badge;
        }));
      }
    } else {
      syncCatalog(next.courses || [],next.drafts,next.slotCounts,next.activeSlots);
      updateMedals(next);
      for (const button of ui.querySelectorAll('#medal-courses button')) button.disabled = next.busy;
      updateTrials(next);
      // An explicit editor shortcut prepares the form. Only Create room goes online.
      if (next.prefillBuild > 0) {
        trials(false);
        creating(true);
        course.value = String(next.prefillBuild - 1);
        course.onchange();
        $('use-build').checked = !$('use-build-row').hidden;
      }
      if ($('dash-week').hidden && $('trial-list').hidden && $('medal-list').hidden && $('web-entry').hidden && $('web-create').hidden) creating(false);
      for (const field of ui.querySelectorAll('#web-entry button,#web-create button,#web-entry input,#web-create input'))
        field.disabled = next.busy;
      course.disabled = next.busy;
      $('shared').disabled = next.busy || $('shared-rule').hidden;
      $('quick-practice').disabled = next.busy;
      $('create-room').disabled = next.busy || !course.selectedOptions.length;
    }
    $('room-note').classList.toggle('default-note',!next.status && !inRoom);
    $('room-note').textContent = next.status || (inRoom
      ? next.startingPieces ? next.startingPieces + (next.host ? ' · Starting traps score no points.' : ' · Waiting for the host to start.')
        : next.host ? next.canStart ? 'Start when everyone is here.' : 'Share the invite with a friend.' : 'Waiting for the host to start.'
      : $('web-create').hidden ? 'One player per phone. No app needed.' : $('use-build').checked ? 'Custom · No medals or course records.' : 'Friends can join by code or invite link.');
    body.classList.toggle('busy',Boolean(next.busy));
  }

  function show(next) {
    const menu = next.phase === 'webmenu';
    if (!state || state.revision !== next.revision || state.phase !== next.phase) {
      neutral(false);
      clear();
    }
    if (menu && state?.trial && !next.code) {
      if (state.daily && !$('dash-week').hidden) week(true);
      else trials(!state.daily, state.buildRace);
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
    status.classList.toggle('daily', Boolean(next.daily));
    status.hidden = true;
    if (modal || next.paused || next.picker || next.signal || next.showReplayScore) return;
    if (next.trial && next.phase !== 'placement') {
      status.hidden = next.phase === 'results';
      status.textContent = next.trialBest;
      return;
    }
    const total = next.scores.length;
    if (next.practice) {
      const pace = next.trialBest === 'Practice' ? '' : next.trialBest;
      status.hidden = !next.connected && !pace;
      status.textContent = [next.connected ? next.connected + ' in room' : '',pace].filter(Boolean).join(' · ');
      return;
    }
    if (next.phase === 'ready') {
      $('title').textContent = next.course;
      $('hint').textContent = next.readyCount + ' of ' + total + ' ready';
    }
    if (next.phase === 'placement' && next.turn && !next.finishedBuilding && !axes.camera) {
      $('title').textContent = next.title + '   ·   ' + next.placed + '/' + next.limit;
    }
    if (next.phase === 'race' && !next.watching) {
      status.hidden = false;
      status.textContent = next.finishCount ? next.finishCount + ' / ' + total + ' finished' : next.scores[next.player-1] + ' pts';
    }
  }

  // An interrupted touch must never move a racer after returning from another tab.
  addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  addEventListener('orientationchange', clear);
  function reset() {
    stopPulses();
    neutral(false);
    clear();
    // Keep the typed code and course, but dismiss a keyboard left behind on lock.
    if (ui.activeElement?.matches('#room-code,#racer-name')) ui.activeElement.blur();
  }
  return {read,show,input,updateHud,reset};
};
