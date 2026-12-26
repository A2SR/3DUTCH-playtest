// A browser-native share action needs to run inside the original click.
// Unity validates the course and motion data. The dialog receives display labels and an opaque code.
window.installGhostChallenge = function (game, url, bridge) {
  'use strict';
  const root = document.createElement('div');
  root.id = 'ghost-challenge';
  root.hidden = true;
  game.parentElement.appendChild(root);
  const ui = root.attachShadow({mode:'open'});
  ui.innerHTML = `
    <div id="finish-actions">
    <button id="offer" aria-haspopup="dialog">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M9 11L16 6M9 13L16 18"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/>
      </svg>Challenge a friend
    </button>
    <button id="continue-cup" hidden></button>
    </div>
    <dialog aria-labelledby="headline" aria-describedby="explainer">
      <header><span id="event">Ghost Challenge</span><button id="send-cup" hidden>Share my cup</button><button id="dismiss" aria-label="Close challenge">×</button></header>
      <section>
        <div id="target">
          <div><h2 id="headline"></h2><strong id="time"></strong></div>
          <svg viewBox="0 0 152 100" width="152" height="100" aria-hidden="true">
            <g transform="skewX(-10)">
              <path d="M8 77H83M22 64H91M46 27H84" stroke="#377492" stroke-width="4" stroke-linecap="round"/>
              <g transform="translate(89 9)">
                <rect width="60" height="60" rx="13" fill="#ff9b65"/>
                <rect x="5" y="6" width="50" height="45" rx="9" fill="#ffcb96"/>
                <rect x="13" y="17" width="40" height="21" rx="6" fill="#142338"/>
                <path d="M26 24v7m15-7v7" stroke="#fff4df" stroke-width="4"/>
              </g>
              <g transform="translate(46 39)">
                <rect width="59" height="54" rx="12" fill="#1588b8"/>
                <rect x="4" y="1" width="54" height="45" rx="10" fill="#3cdbff"/>
                <rect x="13" y="12" width="40" height="22" rx="6" fill="#122336"/>
                <path d="M23 25l4-5 4 5m6 0 4-5 4 5" fill="none" stroke="#d6faff" stroke-width="3"/>
              </g>
            </g>
          </svg>
        </div>
        <div id="piece-list" aria-label="Added pieces" hidden></div>
        <p id="explainer"></p>
        <input aria-label="Challenge link" readonly hidden>
        <form hidden>
          <input type="text" id="import" aria-label="Paste a ghost link" placeholder="Paste a ghost or cup link"
            maxlength="6200" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go">
          <button class="primary" type="submit">Preview</button>
        </form>
        <div id="library" hidden>
          <div id="tabs"><button id="cup-tab"></button><button id="rival-tab" hidden></button><button id="recent-tab"></button></div>
          <div id="recent"></div>
        </div>
        <div id="actions">
          <button id="back-cup" hidden>Starter Cup</button>
          <button id="copy">Copy link</button>
          <button id="share" class="primary">Share</button>
          <button id="accept" class="primary">Race ghost</button>
        </div>
        <div id="note" role="status"></div>
      </section>
    </dialog>`;
  const $ = selector => ui.querySelector(selector);
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('ghost-challenge.css',url).href;
  ui.prepend(style);
  const dialog = $('dialog'), field = $('input');
  let link = '';
  // These are real finishes. Preview them through Unity like any pasted link.
  const events = [
    {name:'First sprint',course:'Course Draft',time:'0:14.34',
      tip:'Hold forward from the start. Look for the orange marker to see who’s ahead.'},
    {name:'Ring rush',course:'Daily Dash',time:'0:14.34',
      tip:'Steer right for the first gold ring. Each ring gives you a burst of speed.'},
    {name:'Beat the builder',course:'Build & Race',time:'0:12.32',
      tip:'Watch for the Popper and Bank Wall. Keep a clear line to the checkpoint.'}
  ];
  const starters = bridge.starters.split('.').map((code,i)=>({...events[i],code}));
  let visiting = null, rivalSelected = false;
  const historyKey = '3dutch.challenges.v1';
  const legacyKey = '3dutch.lastChallenge.v1';
  const validCode = code => typeof code === 'string' && /^[a-zA-Z0-9_-]{1,1800}$/.test(code);
  const validTime = time => typeof time === 'string' && /^[0-2]:[0-5]\d\.\d\d$/.test(time) && time <= '2:00.00';
  const limit = 8;
  let historyState, memoryOnly = false, showingCup = false;
  function readHistory() {
    if (memoryOnly && historyState) return historyState;
    const model = {recent:[],cup:{},replies:[],rival:null};
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey));
      const rows = saved?.recent || [JSON.parse(localStorage.getItem(legacyKey))];
      if (Array.isArray(rows)) for (const row of rows) {
        if (!validCode(row?.code) || !validTime(row.time) || typeof row.course !== 'string' ||
            !row.course.length || row.course.length > 90 || model.recent.some(r=>r.code===row.code)) continue;
        model.recent.push({course:row.course, time:row.time, code:row.code,
          best:validTime(row.best) ? row.best : '', pinned:row.pinned === true && model.recent.filter(r=>r.pinned).length < 3});
        if (model.recent.length === limit) break;
      }
      if (Array.isArray(saved?.rival) && saved.rival.length===3 &&
          saved.rival.every(r=>validCode(r?.code) && validTime(r.time))) {
        model.rival = saved.rival.map((r,i)=>({...starters[i],code:r.code,time:r.time}));
      }
      for (let i=0;i<3;i++) {
        const reply = saved?.replies?.[i];
        if (validCode(reply?.code) && validTime(reply.time)) model.replies[i]={code:reply.code,time:reply.time};
      }
      for (const race of [...starters,...(model.rival || [])]) {
        const time = saved?.cup?.[race.code];
        if (validTime(time)) model.cup[race.code] = time;
      }
    } catch { /* Private or damaged storage must not prevent racing. */ }
    return model;
  }
  function saveHistory() {
    try {
      localStorage.setItem(historyKey, JSON.stringify(historyState));
      localStorage.removeItem(legacyKey);
    } catch { memoryOnly = true; }
  }
  function remember({course,time,code}) {
    historyState = readHistory();
    if (rivalSelected && visiting?.some(r=>r.code===code)) historyState.rival = visiting;
    visiting = null;
    const rows = historyState.recent;
    const index = rows.findIndex(r=>r.code===code);
    const row = index < 0 ? {code,course,time,best:''} : rows.splice(index,1)[0];
    rows.unshift(row);
    if (rows.length > limit) {
      let last = rows.length-1;
      while (rows[last].pinned) last--;
      rows.splice(last,1);
    }
    saveHistory();
  }
  function finish({opponent,time,code}) {
    historyState = readHistory();
    const row = historyState.recent.find(item=>item.code === opponent);
    if (row && (!row.best || time < row.best)) row.best = time;
    const cup = historyState.cup;
    const races = cupFor(opponent);
    const index = races.findIndex(r=>r.code===opponent);
    if (index>=0) {
      if (!cup[opponent] || time < cup[opponent]) cup[opponent]=time;
      const best = historyState.replies[index];
      if (validCode(code) && (!best || time < best.time)) historyState.replies[index]={code,time};
    }
    saveHistory();
  }
  function element(tag,text,style) {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = style;
    return node;
  }
  function cupFor(code) {
    const rival = visiting || historyState.rival;
    if (rival?.some(r=>r.code===code) && (rivalSelected || !starters.some(r=>r.code===code))) return rival;
    return starters;
  }
  const cleared = race => historyState.cup[race.code] < race.time;
  function cupAction(code) {
    bridge.preview = code;
    bridge.action = 5;
  }
  $('#back-cup').onclick = () => cupAction('');
  function resultActions(state) {
    const button = $('#continue-cup');
    button.hidden = true;
    if (!validCode(state.opponent) || !validTime(state.time)) return;
    finish(state);
    const races = cupFor(state.opponent);
    rivalSelected = races !== starters;
    const current = races.find(r=>r.code===state.opponent);
    button.hidden = !current;
    if (!current) return;
    const wins = races.filter(cleared).length;
    const next = cleared(current) && races.find(r=>!cleared(r));
    button.textContent = wins===3 ? 'Cup complete ✓' : (next ? 'Next race' : 'Cup')+' · '+wins+'/3';
    button.onclick = () => cupAction(next ? next.code : '');
  }
  // Clocks have one minute digit and two decimal places. Sum in hundredths.
  function total(times) {
    const ticks = times.reduce((sum,t)=>sum+Number(t[0])*6000+Number(t.slice(2,4))*100+Number(t.slice(5)),0);
    return Math.floor(ticks/6000)+':'+(ticks%6000/100).toFixed(2).padStart(5,'0');
  }
  function cupStatus(races,wins) {
    const times = races.map(r=>historyState.cup[r.code]);
    if (!times.every(Boolean)) return 'Beat all three ghosts to complete the cup.';
    const target = total(races.map(r=>r.time));
    return (wins===3?'Cup complete!':'Keep going!')+'  ·  You '+total(times)+'  /  Ghost '+target;
  }
  function renderLibrary() {
    const list = $('#recent'), rows = historyState.recent;
    const rival = visiting || historyState.rival;
    const races = rivalSelected && rival ? rival : starters;
    const wins = races.filter(cleared).length;
    $('#cup-tab').textContent = (rival?'Starter':'Starter Cup')+' · '+starters.filter(cleared).length+'/3';
    $('#rival-tab').hidden = !rival;
    if (rival) $('#rival-tab').textContent = 'Friend · '+rival.filter(cleared).length+'/3';
    $('#recent-tab').textContent = 'Recent · '+rows.length;
    $('#cup-tab').setAttribute('aria-pressed',String(showingCup && !rivalSelected));
    $('#rival-tab').setAttribute('aria-pressed',String(showingCup && rivalSelected));
    $('#recent-tab').setAttribute('aria-pressed',String(!showingCup));
    $('#send-cup').hidden = !showingCup || !starters.every((_,i)=>historyState.replies[i]);
    list.replaceChildren();
    const entries = showingCup ? races : [...rows].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
    if (!entries.length) list.append(element('p','Accept a race to keep it here.','empty'));
    entries.forEach((race,i)=>{
      const item = element('div','','race-row');
      const best = showingCup ? historyState.cup[race.code] : race.best;
      const won = best && best < race.time;
      const button = element('button','','race-link');
      if (!showingCup && !i) button.id = 'again';
      button.onclick = () => preview(race.code);
      const label = element('span',race.name || race.course,'race-name');
      const result = best ? (won ? 'Won' : best === race.time ? 'Tied' : 'Best')+' · '+best :
        showingCup ? race.course : 'No finish yet';
      label.append(element('small',result,won?'won':'detail'));
      button.append(label,element('span',race.time,'target-time'));
      if (showingCup) button.prepend(element('span',won?'✓':String(i+1),won?'badge cleared':'badge'));
      item.append(button);
      if (!showingCup) {
        const pin = element('button',race.pinned?'★':'☆','pin');
        const remove = element('button','×','forget');
        if (!i) remove.id = 'forget';
        pin.setAttribute('aria-label',(race.pinned?'Unpin ':'Pin ')+race.course);
        pin.setAttribute('aria-pressed',String(!!race.pinned));
        remove.setAttribute('aria-label','Forget '+race.course+' '+race.time);
        pin.onclick = () => {
          if (!race.pinned && rows.filter(r=>r.pinned).length >= 3) {
            $('#note').textContent = 'Unpin another race first. You can keep three pinned.';
            return;
          }
          race.pinned = !race.pinned;
          saveHistory();
          renderLibrary();
        };
        remove.onclick = () => {
          historyState.recent = rows.filter(r=>r!==race);
          saveHistory();
          renderLibrary();
          $('#note').textContent = 'Removed from Recent. Course records are unchanged.';
        };
        item.append(pin,remove);
      }
      list.append(item);
    });
    $('#note').textContent = memoryOnly ? 'Storage unavailable. Progress lasts for this session.' :
      visiting && rivalSelected ? (historyState.rival?'Racing replaces your saved friend cup.':'Pick a race to save this friend cup.') :
      showingCup ? cupStatus(races,wins) :
      'Last eight races on this device. Star up to three to keep them.';
  }
  $('#cup-tab').onclick = () => { rivalSelected=false; showingCup=true; renderLibrary(); };
  $('#rival-tab').onclick = () => { rivalSelected=true; showingCup=true; renderLibrary(); };
  $('#recent-tab').onclick = () => { rivalSelected=false; showingCup=false; renderLibrary(); };
  function preview(code) {
    // Never navigate to pasted text. Only pass a bounded track to the game.
    if (!validCode(code)) {
      $('#note').textContent = 'Paste the full link, including #ghost= or #cup= and the runs.';
      return;
    }
    bridge.preview = code;
    bridge.action = 4;
    $('#import').blur();
  }
  $('form').onsubmit = e => {
    e.preventDefault();
    const cup = $('#import').value.match(/#cup=([a-zA-Z0-9_.-]{1,5402})\s*$/);
    if (cup) {
      bridge.preview = cup[1];
      bridge.action = 6;
      $('#import').blur();
      return;
    }
    const match = $('#import').value.match(/#ghost=([a-zA-Z0-9_-]+)\s*$/);
    preview(match ? match[1] : '');
  };
  function close(accepted = false) {
    if (!dialog.open) return;
    if (accepted) remember(bridge.state);
    visiting = null;
    dialog.close();
    bridge.action = accepted ? 2 : 3;
    if (bridge.state.mode !== 'share') {
      root.hidden = true;
      // A later refresh should not reopen a dismissed invitation.
      if (location.hash === '#starter' || /^#(ghost|cup)=/.test(location.hash)) {
        try { history.replaceState(history.state,'',location.pathname + location.search); }
        catch { /* A restricted web view can still race. */ }
      }
    }
    game.focus({preventScroll:true});
  }
  function showPieces(pieces) {
    const list = $('#piece-list');
    list.hidden = !pieces;
    list.replaceChildren();
    if (!pieces) return;
    const totals = new Map();
    for (const name of pieces.split('|')) totals.set(name, (totals.get(name) || 0) + 1);
    const labels = Array.from(totals, ([name,n])=>n > 1 ? name+' ×'+n : name);
    if (labels.length > 3) labels.splice(2,labels.length-2,'+'+(labels.length-2)+' more');
    for (const text of labels) {
      const chip = document.createElement('span');
      chip.textContent = text;
      list.append(chip);
    }
  }
  function open() {
    const {mode,course,time,code,pieces} = bridge.state;
    showPieces(pieces);
    const sending = mode === 'share', invalid = mode === 'invalid' || mode === 'invalidCup';
    const links = mode === 'links' || mode === 'cup' || mode === 'rival';
    if (mode==='rival') {
      const times=time.split('|');
      visiting=code.split('.').map((value,i)=>({...starters[i],code:value,time:times[i]}));
      rivalSelected=true;
    } else if (mode==='links') rivalSelected=false;
    historyState=readHistory();
    const starter = mode === 'invite' && cupFor(code).find(r=>r.code===code);
    if (starter) rivalSelected = cupFor(code)!==starters;
    $('#back-cup').textContent = rivalSelected ? 'Friend cup' : 'Starter Cup';
    $('#back-cup').hidden = !starter;
    bridge.action = 1;
    $('form').hidden = !links;
    $('#import').value = '';
    $('#library').hidden = !links;
    $('#send-cup').hidden = true;
    dialog.classList.toggle('library',links);
    dialog.setAttribute('aria-labelledby',links ? 'event' : 'headline');
    $('#event').textContent = starter ? starter.name : links ? 'Challenges' : pieces ? 'Build & Race' : sending ? 'Challenge a friend' : 'Ghost Challenge';
    $('#headline').textContent = links ? 'Race a friend’s run' : mode==='invalidCup' ? 'Can’t open this cup' : invalid ? 'Can’t open this ghost' : course;
    if (starter) $('#headline').textContent = starter.course;
    $('#time').textContent = time;
    $('#explainer').textContent = links ? '' : starter ? starter.tip :
      invalid ? 'The link is incomplete or belongs to a different version. Ask for a fresh link or start your own run.' :
      pieces ? (sending ? 'Share this layout and your finish time.' : 'Beat the orange ghost on your friend’s course.') :
      sending ? 'Send this run to a friend. They can race your ghost whenever they like.' :
      'Beat the orange ghost. Your own best stays on this device. No room needed.';
    $('#target svg').toggleAttribute('hidden',invalid || links);
    $('#copy').hidden = !sending;
    $('#share').hidden = !sending || !navigator.share;
    $('#copy').classList.toggle('primary',$('#share').hidden);
    $('#accept').hidden = sending || links;
    $('#accept').textContent = invalid ? 'Close' : 'Race ghost';
    $('#note').textContent = pieces ? (sending ? 'Includes your pieces and ghost. No player names.' : 'Your own build stays saved. No room needed.') :
      sending ? 'Only the course, time and route are shared.' :
      '';
    if (links) {
      showingCup = mode === 'rival' || mode === 'cup' || !historyState.recent.length;
      renderLibrary();
    } else if (!sending && !invalid && !pieces) $('#note').textContent = 'Solo race  ·  2 minute limit';
    if (starter) $('#note').textContent = 'Beat the orange ghost  ·  2 minute limit';
    field.hidden = true;
    field.value = '';
    link = sending ? location.origin + location.pathname + '#ghost=' + code : '';
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    (links ? $('#dismiss') : sending ? $('#copy') : $('#accept')).focus({preventScroll:true});
  }
  function manualCopy() {
    field.hidden = false;
    field.value = link;
    field.focus();
    field.select();
    $('#note').textContent = 'Select and copy the link above.';
  }
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      $('#note').textContent = 'Link copied. Send it to a friend.';
    } catch { manualCopy(); }
  };
  $('#share').onclick = async () => {
    const {course,time} = bridge.state;
    try {
      await navigator.share({title:'3DUTCH', text:'Can you beat ' + time + ' on ' + course + '?',url:link});
      $('#note').textContent = 'Challenge shared.';
    } catch (error) {
      if (error.name !== 'AbortError') manualCopy();
    }
  };
  $('#send-cup').onclick = async () => {
    const url = location.origin + location.pathname + '#cup=' + historyState.replies.map(r=>r.code).join('.');
    const text = 'Can you beat my three runs in 3DUTCH? My combined time is '+total(historyState.replies.map(r=>r.time))+'.';
    if (navigator.share) {
      try { await navigator.share({title:'3DUTCH',text,url}); return; }
      catch (e) { if (e.name==='AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      $('#note').textContent = 'Cup link copied. Includes your three fastest cup runs.';
    } catch {
      link = url;
      manualCopy();
    }
  };
  $('#offer').onclick = open;
  $('#accept').onclick = () => close(bridge.state.mode === 'invite');
  $('#dismiss').onclick = () => close();
  dialog.oncancel = event => {event.preventDefault();close();};
  for (const type of ['keydown','keyup']) dialog.addEventListener(type,e=>e.stopPropagation());
  bridge.update = ({mode}) => {
    if (mode === 'share') resultActions(bridge.state);
    root.hidden = mode === 'hidden';
    $('#finish-actions').hidden = mode !== 'share';
    if (['invite','invalid','invalidCup','links','cup','rival'].includes(mode)) open();
    else if (mode === 'hidden') {
      if (dialog.open) dialog.close();
      bridge.action = 0;
      link = field.value = '';
    }
  };
};
