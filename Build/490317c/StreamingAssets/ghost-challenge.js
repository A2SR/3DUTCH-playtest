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
    <button id="offer" aria-haspopup="dialog">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M9 11L16 6M9 13L16 18"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/>
      </svg>Challenge a friend
    </button>
    <dialog aria-labelledby="headline" aria-describedby="explainer">
      <header><span id="event">Ghost Challenge</span><button id="dismiss" aria-label="Close challenge">×</button></header>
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
          <input type="text" id="import" aria-label="Paste a ghost link" placeholder="Paste a ghost link"
            maxlength="2600" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go">
          <button class="primary" type="submit">Preview</button>
        </form>
        <div id="recent" hidden><button id="again"></button><button id="forget">Forget</button></div>
        <div id="actions">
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
  const key = '3dutch.lastChallenge.v1';
  let recent;
  function loadRecent() {
    recent = null;
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && typeof saved.code === 'string' && /^[a-zA-Z0-9_-]{1,1800}$/.test(saved.code) &&
          typeof saved.course === 'string' && typeof saved.time === 'string')
        recent = saved;
    } catch { /* The paste field still works without storage. */ }
    $('#recent').hidden = !recent;
    if (recent) $('#again').textContent = recent.course + ' · ' + recent.time;
  }
  function preview(code) {
    // Never navigate to pasted text. Only pass a bounded track to the game.
    if (!/^[a-zA-Z0-9_-]{1,1800}$/.test(code)) {
      $('#note').textContent = 'Paste the full link, including #ghost= and the run.';
      return;
    }
    bridge.preview = code;
    bridge.action = 4;
    $('#import').blur();
  }
  $('form').onsubmit = e => {
    e.preventDefault();
    const match = $('#import').value.match(/#ghost=([a-zA-Z0-9_-]+)\s*$/);
    preview(match ? match[1] : '');
  };
  $('#again').onclick = () => preview(recent.code);
  $('#forget').onclick = () => {
    try { localStorage.removeItem(key); }
    catch { $('#note').textContent = 'Browser storage is unavailable.'; return; }
    loadRecent();
    $('#note').textContent = 'Removed the link. Your best times are unchanged.';
  };
  function close(accepted = false) {
    if (!dialog.open) return;
    if (accepted) {
      const {course,time,code} = bridge.state;
      try { localStorage.setItem(key,JSON.stringify({course,time,code})); }
      catch { /* Racing a link never requires persistent storage. */ }
    }
    dialog.close();
    bridge.action = accepted ? 2 : 3;
    if (bridge.state.mode !== 'share') {
      root.hidden = true;
      // A later refresh should not reopen a dismissed invitation.
      if (location.hash.startsWith('#ghost=')) {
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
    const sending = mode === 'share', invalid = mode === 'invalid', links = mode === 'links';
    bridge.action = 1;
    $('form').hidden = !links;
    $('#import').value = '';
    $('#recent').hidden = true;
    if (links) loadRecent();
    $('#event').textContent = pieces ? 'Build & Race' : sending ? 'Challenge a friend' : 'Ghost Challenge';
    $('#headline').textContent = links ? 'Race a friend’s run' : invalid ? 'Can’t open this ghost' : course;
    $('#time').textContent = time;
    $('#explainer').textContent = links ? (recent ? 'Paste a new link or try your last challenge again.' : 'Paste the link your friend sent to preview the course and time.') :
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
      links ? (recent ? 'Last challenge on this device' : 'Your last accepted challenge will appear here.') :
      invalid ? '' : 'Solo race  ·  2 minute limit';
    field.hidden = true;
    field.value = '';
    link = sending ? location.origin + location.pathname + '#ghost=' + code : '';
    if (!dialog.open) dialog.showModal();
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
  $('#offer').onclick = open;
  $('#accept').onclick = () => close(bridge.state.mode === 'invite');
  $('#dismiss').onclick = () => close();
  dialog.oncancel = event => {event.preventDefault();close();};
  for (const type of ['keydown','keyup']) dialog.addEventListener(type,e=>e.stopPropagation());
  bridge.update = ({mode}) => {
    root.hidden = mode === 'hidden';
    $('#offer').hidden = mode !== 'share';
    if (mode === 'invite' || mode === 'invalid' || mode === 'links') open();
    else if (mode === 'hidden') {
      if (dialog.open) dialog.close();
      bridge.action = 0;
      link = field.value = '';
    }
  };
};
