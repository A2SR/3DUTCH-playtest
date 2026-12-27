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
          <div id="rivals" hidden><span id="opponent"></span><button id="show-standings">Standings</button></div>
          <div id="recent"></div>
        </div>
        <div id="standings" hidden>
          <div id="board-nav">
            <button id="back-list">‹ Back</button>
            <button id="race-leaders" hidden>Race the leaders</button>
          </div>
          <div id="leaders"></div>
          <div id="edit-friend" hidden>
            <label for="friend-name">Name on this device</label>
            <input id="friend-name" type="text" maxlength="18" placeholder="Friend name" autocomplete="off">
            <div><button id="delete-friend">Remove cup</button><button class="primary" id="save-friend">Save name</button></div>
          </div>
        </div>
        <div id="actions">
          <button id="back-cup" hidden>Starter Cup</button>
          <button id="copy">Copy link</button>
          <button id="share" class="primary">Share</button>
          <button id="remix" hidden>Remix</button>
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
  let visiting = null, rivalSelected = false, racingLeaders = false;
  const historyKey = '3dutch.challenges.v1';
  const legacyKey = '3dutch.lastChallenge.v1';
  const validCode = code => typeof code === 'string' && /^[a-zA-Z0-9_-]{1,1800}$/.test(code);
  const validTime = time => typeof time === 'string' && /^[0-2]:[0-5]\d\.\d\d$/.test(time) && time <= '2:00.00';
  const limit = 8;
  let historyState, memoryOnly = false, showingCup = false;
  const maxFriends = 8;
  const sameCup = (a,b) => !!a && !!b && a.every((r,i)=>r.code===b[i].code);
  const cleanName = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ').slice(0,18) : '';
  function readFriends(saved) {
    const friends = [];
    // Version one kept only the last accepted cup. It becomes the first entry.
    const entries = [{races:saved?.rival,name:saved?.rivalName}];
    if (Array.isArray(saved?.others)) entries.push(...saved.others.slice(0,maxFriends-1));
    for (const entry of entries) {
      const races = entry?.races;
      if (!Array.isArray(races) || races.length!==3 ||
          !races.every(r=>validCode(r?.code) && validTime(r.time)) ||
          friends.some(f=>sameCup(f.races,races))) continue;
      friends.push({name:cleanName(entry.name) || 'Friend '+(friends.length+1),
        races:races.map((r,i)=>({...starters[i],code:r.code,time:r.time}))});
    }
    return friends;
  }
  function compact(races) {
    return races?.map(({code,time})=>({code,time})) || null;
  }
  function selectedFriend() {
    return historyState.friends.find(f=>sameCup(f.races,visiting));
  }
  function chooseFriend(races) {
    const friends = historyState.friends;
    const index = friends.findIndex(f=>sameCup(f.races,races));
    if (index>=0) friends.unshift(friends.splice(index,1)[0]);
    else {
      if (friends.length>=maxFriends) return false;
      let n = 1;
      while (friends.some(f=>f.name==='Friend '+n)) n++;
      friends.unshift({name:'Friend '+n,races});
    }
    return true;
  }
  function readHistory() {
    if (memoryOnly && historyState) return historyState;
    const model = {recent:[],cup:{},replies:[],friends:[]};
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
      model.friends = readFriends(saved);
      for (let i=0;i<3;i++) {
        const reply = saved?.replies?.[i];
        if (validCode(reply?.code) && validTime(reply.time)) model.replies[i]={code:reply.code,time:reply.time};
      }
      for (const race of [...starters,...model.friends.flatMap(f=>f.races)]) {
        const time = saved?.cup?.[race.code];
        if (validTime(time)) model.cup[race.code] = time;
      }
    } catch { /* Private or damaged storage must not prevent racing. */ }
    return model;
  }
  function saveHistory() {
    try {
      const {friends,recent,replies,cup} = historyState;
      const [last,...rest] = friends;
      const others = rest.map(f=>({name:f.name,races:compact(f.races)}));
      localStorage.setItem(historyKey, JSON.stringify({recent,replies,cup,
        rival:compact(last?.races),rivalName:last?.name,others}));
      localStorage.removeItem(legacyKey);
    } catch { memoryOnly = true; }
  }
  function remember({course,time,code}) {
    historyState = readHistory();
    if (rivalSelected && visiting?.some(r=>r.code===code) && !chooseFriend(visiting)) {
      $('#note').textContent = 'Eight cups saved. Go back to Standings and remove one first.';
      return false;
    }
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
    return true;
  }
  function finish({opponent,time,code}) {
    historyState = readHistory();
    const races = cupFor(opponent);
    const index = races.findIndex(r=>r.code===opponent);
    // A finish counts against exactly the recordings that raced alongside you.
    const field = races[index]?.field || [{code:opponent}];
    for (const rival of field) {
      const row = historyState.recent.find(item=>item.code===rival.code);
      if (row && (!row.best || time < row.best)) row.best = time;
      const cup = historyState.cup;
      if (index>=0 && (!cup[rival.code] || time < cup[rival.code])) cup[rival.code]=time;
    }
    if (index>=0) {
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
  function rivalCup() {
    const friends = historyState.friends;
    if (!racingLeaders || friends.length<2) return visiting || friends[0]?.races;
    // Keep the original track and time together. Equal times use the same
    // opponent even when accepting a rematch changes the order of the list.
    return events.map((_,index)=>{
      const sorted = friends.map(f=>({...f.races[index],owner:f.name}));
      sorted.sort((a,b)=>a.time.localeCompare(b.time) || a.code.localeCompare(b.code) || a.owner.localeCompare(b.owner));
      const field = sorted.filter((r,i)=>sorted.findIndex(other=>other.code===r.code)===i).slice(0,3);
      return {...field[0],field};
    });
  }
  function pickerCode(code) {
    if (!code || !racingLeaders || !rivalSelected) return code;
    const race = rivalCup()?.find(r=>r.code===code);
    return race?.field?.map(r=>r.code).join('.') || code;
  }
  function cupFor(code) {
    const rival = rivalCup();
    if (rival?.some(r=>r.code===code) && (rivalSelected || !starters.some(r=>r.code===code))) return rival;
    if (!starters.some(r=>r.code===code)) {
      const match = historyState.friends.find(f=>f.races.some(r=>r.code===code));
      if (match) { visiting=match.races; return visiting; }
    }
    return starters;
  }
  const cleared = race => historyState.cup[race.code] < race.time;
  function cupAction(code) {
    bridge.preview = pickerCode(code);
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
  function openStandings() {
    $('#library').hidden = $('form').hidden = $('#send-cup').hidden = true;
    $('#event').textContent = 'Cup standings';
    const board = $('#standings');
    board.hidden = false;
    const list = $('#leaders');
    list.replaceChildren();
    const friends = historyState.friends;
    $('#race-leaders').hidden = friends.length<2;
    const entries = friends.map(friend=>({friend,name:friend.name,times:friend.races.map(r=>r.time)}));
    if (starters.every((_,i)=>historyState.replies[i]))
      entries.push({name:'You',times:historyState.replies.map(r=>r.time)});
    for (const entry of entries) entry.time=total(entry.times);
    const records = events.map((_,index)=>entries.map(e=>e.times[index]).sort()[0]);
    entries.sort((a,b)=>a.time.localeCompare(b.time));
    let rank = 0;
    entries.forEach(({name,time,friend,times},i)=>{
      if (!i || time!==entries[i-1].time) rank=i+1;
      const row = element('div','','race-row');
      const button = element(friend?'button':'div','','race-link');
      const label = element('span',name,'race-name');
      if (rank===1) row.classList.add('first-place');
      const splits = element('small','','splits');
      times.forEach((t,index)=>{
        const split = element('span',t.startsWith('0:')?t.slice(2):t,t===records[index]?'record':'');
        split.setAttribute('aria-label',events[index].name+' '+t+(t===records[index]?' best time':''));
        splits.append(split);
      });
      label.append(splits);
      button.append(element('span',String(rank),'badge'),label,element('span',time,'target-time'));
      row.append(button);
      if (friend) {
        button.onclick = () => {
          racingLeaders=false;
          visiting=friend.races;
          showingCup=rivalSelected=true;
          renderLibrary();
        };
        const edit = element('button','Edit','edit');
        edit.setAttribute('aria-label','Edit '+name);
        edit.onclick = () => editFriend(friend);
        row.append(edit);
      } else row.classList.add('personal');
      list.append(row);
    });
    $('#note').textContent = entries.length ? 'Sprint  /  Rings  /  Builder   ·   Gold marks the fastest times.' :
      'Accept a friend’s race to add their cup here.';
    dialog.scrollTop = 0;
    $('#back-list').focus({preventScroll:true});
  }
  function editFriend(friend) {
    const input = $('#friend-name');
    $('#leaders').hidden = $('#race-leaders').hidden = true;
    $('#edit-friend').hidden = false;
    input.value = friend.name;
    $('#delete-friend').textContent = 'Remove cup';
    $('#note').textContent = 'Only you see this name. It won’t appear in shared links.';
    const done = () => {
      $('#edit-friend').hidden = true;
      $('#leaders').hidden = false;
      openStandings();
    };
    $('#save-friend').onclick = () => {
      const name = cleanName(input.value);
      if (!name || name.toLowerCase()==='you' || historyState.friends.some(f=>f!==friend && f.name.toLowerCase()===name.toLowerCase())) {
        $('#note').textContent = 'Choose a different name for this friend.';
        return;
      }
      friend.name=name;
      saveHistory();
      done();
    };
    input.onkeydown = event => {
      if (event.key==='Enter' && !event.isComposing) { event.preventDefault(); $('#save-friend').click(); }
    };
    $('#delete-friend').onclick = () => {
      $('#delete-friend').textContent = 'Confirm removal';
      $('#note').textContent = 'Remove this cup? Your own best runs and Recent stay saved.';
      $('#delete-friend').onclick = () => {
        historyState.friends=historyState.friends.filter(f=>f!==friend);
        racingLeaders=false;
        if (sameCup(visiting,friend.races)) visiting=null;
        rivalSelected=!!(visiting || historyState.friends.length);
        saveHistory();
        done();
      };
    };
    input.focus();
    input.select();
  }
  $('#race-leaders').onclick = () => {
    visiting=null;
    racingLeaders=showingCup=rivalSelected=true;
    renderLibrary();
  };
  $('#show-standings').onclick = openStandings;
  $('#back-list').onclick = () => {
    if (!$('#edit-friend').hidden) {
      $('#edit-friend').hidden=true;
      $('#leaders').hidden=false;
      openStandings();
    } else renderLibrary();
  };
  function renderLibrary() {
    $('#event').textContent='Challenges';
    $('#leaders').replaceChildren();
    $('#standings').hidden=true;
    $('#library').hidden=$('form').hidden=false;
    dialog.scrollTop=0;
    const list = $('#recent'), rows = historyState.recent;
    const rival = rivalCup();
    const races = rivalSelected && rival ? rival : starters;
    const selected = visiting ? selectedFriend() : historyState.friends[0];
    $('#rivals').hidden = !(rival && showingCup && rivalSelected);
    $('#opponent').textContent = (racingLeaders ? 'Fastest ghosts' : selected?.name || 'New cup')+' · '+total(races.map(r=>r.time));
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
      const detail = race.owner ? race.owner+(best ? '  ·  '+result : '') : result;
      label.append(element('small',detail,won?'won':'detail'));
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
      racingLeaders && rivalSelected ? 'Beat the fastest saved ghost on each track.' :
      visiting && rivalSelected && !selected ? (historyState.friends.length===maxFriends ?
        'Eight saved cups. Remove one in Standings before racing.' : 'Pick a race to save this friend cup.') :
      showingCup ? cupStatus(races,wins) :
      'Last eight races on this device. Star up to three to keep them.';
  }
  $('#cup-tab').onclick = () => { rivalSelected=false; showingCup=true; renderLibrary(); };
  $('#rival-tab').onclick = () => { rivalSelected=true; showingCup=true; renderLibrary(); };
  $('#recent-tab').onclick = () => { rivalSelected=racingLeaders=showingCup=false; renderLibrary(); };
  function preview(code) {
    // Never navigate to pasted text. Only pass a bounded track to the game.
    if (!validCode(code)) {
      $('#note').textContent = 'Paste the full link, including #ghost= or #cup= and the runs.';
      return;
    }
    bridge.preview = pickerCode(code);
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
  function close(accepted = false, remix = false) {
    if (!dialog.open) return;
    if (accepted && !remember(bridge.state)) return;
    if (!accepted && bridge.state.mode !== 'share') racingLeaders=false;
    visiting = null;
    dialog.close();
    bridge.action = remix ? 7 : accepted ? 2 : 3;
    if (bridge.state.mode !== 'share') {
      root.hidden = true;
      // A later refresh should not reopen a dismissed invitation.
      if (location.hash === '#starter' || location.hash === '#cups' || /^#(ghost|cup)=/.test(location.hash)) {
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
    const links = mode === 'collection' || mode === 'links' || mode === 'cup' || mode === 'rival';
    if (mode==='rival' || mode==='links' || mode==='collection') racingLeaders=false;
    if (mode==='rival') {
      const times=time.split('|');
      visiting=code.split('.').map((value,i)=>({...starters[i],code:value,time:times[i]}));
      rivalSelected=true;
    } else if (mode==='links') rivalSelected=false;
    historyState=readHistory();
    if (mode==='collection') {
      visiting=null;
      rivalSelected=historyState.friends.length>0;
    }
    const starter = mode === 'invite' && cupFor(code).find(r=>r.code===code);
    if (starter) {
      const selected = cupFor(code);
      rivalSelected = selected!==starters;
      if (rivalSelected && !racingLeaders) visiting=selected;
    }
    $('#back-cup').textContent = rivalSelected ? (racingLeaders ? 'Leaders' : 'Friend cup') : 'Starter Cup';
    $('#back-cup').hidden = !starter;
    bridge.action = 1;
    $('form').hidden = !links;
    $('#import').value = '';
    $('#standings').hidden=true;
    $('#edit-friend').hidden=true;
    $('#leaders').hidden=false;
    $('#library').hidden = !links;
    $('#send-cup').hidden = true;
    dialog.classList.toggle('library',links);
    dialog.setAttribute('aria-labelledby',links ? 'event' : 'headline');
    $('#event').textContent = starter ? starter.name : links ? 'Challenges' : pieces ? 'Build & Race' : sending ? 'Challenge a friend' : 'Ghost Challenge';
    $('#headline').textContent = links ? 'Race a friend’s run' : mode==='invalidCup' ? 'Can’t open this cup' : invalid ? 'Can’t open this ghost' : course;
    if (starter) $('#headline').textContent = starter.owner ? 'Beat '+starter.owner : starter.course;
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
    const canCopy = mode === 'invite' && pieces && !starter;
    const slot = bridge.state.remixSlot;
    $('#remix').hidden = !(canCopy && Number.isInteger(slot) && slot >= 0 && slot < 3);
    if (!$('#remix').hidden) {
      $('#remix').textContent = 'Remix in '+ 'ABC'[slot];
      $('#note').textContent = 'Remix saves an editable copy. Race ghost leaves your drafts alone.';
    } else if (canCopy && slot === -1) {
      $('#note').textContent = 'All drafts on this course are full. Undo every piece in one draft to free it for a remix.';
    }
    if (links) {
      showingCup = mode === 'collection' || mode === 'rival' || mode === 'cup' || !historyState.recent.length;
      renderLibrary();
    } else if (!sending && !invalid && !pieces) $('#note').textContent = 'Solo race  ·  2 minute limit';
    if (starter) $('#note').textContent = 'Beat the orange ghost  ·  2 minute limit';
    if (starter?.field?.length>1) {
      $('#note').textContent = 'Also racing: '+starter.field.slice(1).map(r=>r.owner).join(' and ');
      $('#accept').textContent = 'Race '+starter.field.length+' ghosts';
    }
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
  $('#remix').onclick = () => close(false,true);
  $('#accept').onclick = () => close(bridge.state.mode === 'invite');
  $('#dismiss').onclick = () => close();
  dialog.oncancel = event => {event.preventDefault();close();};
  // Keep typing inside the dialog, but release keys already held by Unity.
  // In particular, G opens this panel before the browser sends its keyup.
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  bridge.update = ({mode}) => {
    if (mode === 'share') resultActions(bridge.state);
    root.hidden = mode === 'hidden';
    $('#finish-actions').hidden = mode !== 'share';
    if (['invite','invalid','invalidCup','links','cup','rival','collection'].includes(mode)) open();
    else if (mode === 'hidden') {
      if (dialog.open) dialog.close();
      bridge.action = 0;
      link = field.value = '';
    }
  };
};
