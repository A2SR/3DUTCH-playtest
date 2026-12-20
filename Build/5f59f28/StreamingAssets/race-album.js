// Browser-only keepsakes. Only the game canvas is captured, never the screen or microphone.
window.installRaceAlbum = function (game, url, bridge) {
  'use strict';
  const colors = ['#36daff', '#ff995e', '#b9f570', '#d59bff'];
  const history = [];
  let selected, view, capture, cardFile, generation = 0;
  const root = document.createElement('div');
  root.id = 'race-album';
  root.hidden = true;
  game.parentElement.appendChild(root);
  const ui = root.attachShadow({mode:'open'});
  ui.innerHTML = `
    <button id="launch" aria-haspopup="dialog">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>
        <path d="M10 9l5 3-5 3Z" fill="currentColor" stroke-linejoin="round"/>
      </svg>Highlights
    </button>
    <dialog aria-labelledby="heading">
      <header>
        <button id="older" aria-label="Older round">‹</button>
        <h2 id="heading" aria-live="polite"></h2>
        <button id="newer" aria-label="Newer round">›</button>
        <button id="exit" autofocus>Close</button>
      </header>
      <main>
        <section>
          <canvas width="1600" height="900" aria-label="Scorecard preview"></canvas>
          <img hidden alt="Replay photo">
          <video playsinline muted loop controls hidden aria-label="Silent replay clip"></video>
        </section>
        <aside>
          <div id="tabs">
            <button id="card">Card</button>
            <button id="photo">Photo</button>
            <button id="clip">Clip</button>
          </div>
          <label><input id="names" type="checkbox"> Racer names</label>
          <p role="status"></p>
          <button id="share">Share</button>
          <button id="save">Save</button>
          <button id="clear">Clear history</button>
        </aside>
      </main>
    </dialog>`;
  const $ = selector => ui.querySelector(selector);
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('race-album.css', url).href;
  style.onload = () => { root.hidden = false; };
  ui.appendChild(style);
  const dialog = $('dialog'), card = $('canvas'), video = $('video');
  const status = $('p'), launch = $('#launch');
  const fileName = item => '3dutch-' + item.course.toLowerCase().replace(/[^a-z0-9]+/g,'-') +
    (item.encore ? '-encore' : '-round-' + item.round);

  // The race winner and the points leader can differ. Sort by cumulative score
  // and give tied players the same rank, retaining their original seat colors.
  function drawCard(item) {
    const ctx = card.getContext('2d');
    const rows = item.scores.map((score, i) => ({
      score, seat:i, color:colors[i], time:item.times?.[i] || '—', gain:item.earned?.[i],
      name:($('#names').checked && item.names?.[i]) || 'Player ' + (i+1)
    })).sort((a,b) => b.score-a.score || a.seat-b.seat);
    const leader = rows[0], tied = rows[1]?.score === leader.score;
    const lime = '#daff68', paper = '#f3f8ff', muted = '#adbed7';
    function box(x,y,w,h,fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x,y,w,h);
    }
    function label(value,x,y,size,color,align='left',max=1500,weight=800) {
      ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(value, x, y, max);
    }
    function polygon(fill,...points) {
      ctx.beginPath();
      for (let i=0;i<points.length;i+=2) ctx.lineTo(points[i], points[i+1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function helmet(color,x,y,s,angle) {
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(s,s);
      ctx.rotate(angle);
      polygon(color,0,15,62,-12,227,0,227,129,166,163,0,143);
      polygon('#ffffff60',0,15,62,-12,227,0,166,30);
      polygon('#00132655',166,30,227,0,227,129,166,163);
      polygon('#10253a',0,55,152,70,152,132,0,115);
      polygon('#1b344c',0,55,89,64,38,119,0,115);
      ctx.transform(1,.1,0,1,0,0);
      for (const eye of [31,89]) {
        ctx.strokeStyle = paper;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(eye,94); ctx.lineTo(eye+12,80); ctx.lineTo(eye+24,94);
        ctx.stroke();
      }
      ctx.restore();
    }
    const gradient = ctx.createLinearGradient(0,0,1510,830);
    gradient.addColorStop(0,'#182e49');
    gradient.addColorStop(1,'#07121f');
    box(0,0,1600,900,gradient);
    const accent = tied ? lime : leader.color;
    polygon(accent,1160,0,1600,0,1600,300,988,300);
    polygon('#07172b66',1160,0,1600,0,1600,300,988,300);
    for (let c=0;c<19;c++) for (let r=0;r<10;r++) {
      if ((r+c)%2) continue;
      const x=1135+c*32-r*18;
      polygon('#101d3420',x,r*32,x+32,r*32,x+14,r*32+32,x-18,r*32+32);
    }
    helmet(rows[1]?.color || lime,1364,74,.83,.11);
    helmet(leader.color,1100,73,1.27,-.14);
    ctx.save();
    ctx.transform(1,0,-.18,1,0,0);
    label('3',89,94,59,lime,'left',100,1000);
    label('DUTCH',128,94,59,paper,'left',250,1000);
    ctx.restore();
    label(item.encore ? 'ENCORE' : item.final ? 'FINAL STANDINGS' : 'ROUND 0' + item.round,382,91,32,lime);
    label(tied ? item.final ? 'Shared victory' : 'Tied for the lead' :
      leader.name + (item.final ? ' wins!' : ' leads'),66,220,100,paper,'left',906,900);
    box(0,300,1600,601,'#0d1a2b');
    for (const [title,x,align] of [['RANK',75,'left'],['RACER',265,'left'],['FINISH',965,'right'],
      ['ROUND',1240,'right'],['POINTS',1515,'right']]) label(title,x,363,27,muted,align);
    const height=403/rows.length;
    let place = 1;
    rows.forEach((row,index) => {
      const y = 392+height*index;
      if (index && row.score !== rows[index-1].score) place=index+1;
      box(64,y,1472,height-9,place===1 ? '#223754' : '#14263c');
      box(64,y,10,height-9,row.color);
      const baseline = y+height/2+12;
      label(String(place).padStart(2,'0'),116,baseline,43,place===1 ? lime : muted);
      label(row.name,265,baseline,48,row.color,'left',470);
      label(row.time,965,baseline,44,paper,'right');
      label(row.gain == null ? '—' : '+'+row.gain,1240,baseline,44,muted,'right');
      label(row.score,1515,baseline,57,paper,'right');
    });
    label(item.course,73,862,36,paper);
    label('3DUTCH   /   HIGHLIGHTS',1522,860,26,muted,'right');
    card.setAttribute('aria-label', item.course + ' · ' + rows.map(r => r.name + ' ' + r.score + ' points').join(', '));
  }

  function stopCapture(discard=false) {
    if (!capture) return;
    const job = capture;
    capture = null;
    clearTimeout(job.timer);
    job.discard = discard || performance.now()-job.start < 900;
    if (job.recorder.state !== 'inactive') job.recorder.stop();
    job.stream.getTracks().forEach(track => track.stop());
  }

  function startCapture(item) {
    if (!window.MediaRecorder || !game.captureStream || document.hidden) return;
    let stream;
    try {
      const mimeType = ['video/webm;codecs=vp8','video/mp4','video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      if (!mimeType) return;
      stream = game.captureStream(24);
      const recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond:3200000});
      const chunks = [];
      const job = {stream, recorder, start:performance.now(), discard:false};
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => {
        job.discard = true;
        if (capture === job) stopCapture(true);
      };
      recorder.onstop = () => {
        if (capture === job) stopCapture(true);
        if (job.discard || !chunks.length || !history.includes(item)) return;
        const type = mimeType.split(';')[0];
        const file = new File(chunks, fileName(item) + '.' + type.slice(6), {type});
        if (file.size > 8*1024*1024 || file.size < 1024) return;
        item.clip = file;
        if (selected === item && dialog.open) {
          $('#clip').disabled = false;
          if (view === 'card') status.textContent = 'Silent replay ready.';
        }
      };
      recorder.start();
      capture = job;
      job.timer = setTimeout(stopCapture, 6500);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
    }
  }

  function releaseMedia() {
    if ($('img').hasAttribute('src')) {
      URL.revokeObjectURL($('img').src);
      $('img').removeAttribute('src');
    }
    if (!video.hasAttribute('src')) return;
    video.pause();
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
  }

  function activeFile() {
    return view === 'card' ? cardFile : selected?.[view];
  }

  function actions() {
    const file = activeFile();
    $('#save').disabled = !file;
    let canShare = false;
    try { canShare = file && navigator.share && navigator.canShare?.({files:[file]}); }
    catch { /* File sharing can be blocked by browser permissions. */ }
    $('#share').hidden = !canShare;
    $('#save').textContent = 'Save ' + view;
  }

  function display(mode) {
    const revision = ++generation;
    view = mode;
    const isCard = mode === 'card';
    releaseMedia();
    card.hidden = !isCard;
    video.hidden = mode !== 'clip';
    $('img').hidden = mode !== 'photo';
    $('label').hidden = !isCard;
    $('#clip').disabled = !selected.clip;
    $('#photo').disabled = !selected.photo;
    for (const button of ui.querySelectorAll('#tabs button'))
      button.setAttribute('aria-pressed', button.id === mode);
    $('#clear').textContent = 'Clear history';
    if (isCard) {
      status.textContent = selected.clip || selected.photo ? 'Up to 4 rounds in this tab' : 'Scorecard only · No replay saved';
      cardFile = null;
      drawCard(selected);
      card.toBlob(blob => {
        if (revision !== generation) return;
        if (!blob) { status.textContent = 'Could not save the card.'; return; }
        cardFile = new File([blob], fileName(selected)+'.png', {type:'image/png'});
        actions();
      });
    } else if (mode === 'photo') {
      status.textContent = 'Replay photo · Includes racer names';
      $('img').src = URL.createObjectURL(selected.photo);
    } else {
      status.textContent = 'Silent replay · Includes racer names';
      video.src = URL.createObjectURL(selected.clip);
      video.play().catch(() => {});
    }
    actions();
  }

  function choose(index) {
    selected = history[index];
    $('#heading').textContent = selected.course + ' · ' + (selected.encore ? 'Encore' : 'Round ' + selected.round);
    $('#older').disabled = index === history.length-1;
    $('#newer').disabled = index === 0;
    display('card');
  }

  $('#older').onclick = () => choose(history.indexOf(selected)+1);
  $('#newer').onclick = () => choose(history.indexOf(selected)-1);
  $('#names').onchange = $('#card').onclick = () => display('card');
  $('#clip').onclick = () => display('clip');
  $('#photo').onclick = () => display('photo');
  $('#save').onclick = () => {
    const file = activeFile();
    if (!file) return;
    const link = document.createElement('a');
    link.download = file.name;
    link.href = URL.createObjectURL(file);
    ui.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  $('#share').onclick = async () => {
    const revision = generation;
    try {
      await navigator.share({files:[activeFile()]});
    } catch (e) {
      if (revision === generation && e.name !== 'AbortError')
        status.textContent = 'Sharing unavailable. Save a copy instead.';
    }
  };
  $('#clear').onclick = () => {
    if ($('#clear').textContent !== 'Clear all?') {
      $('#clear').textContent = 'Clear all?';
      status.textContent = 'Remove all cards and clips from this tab?';
      return;
    }
    history.length = 0;
    launch.hidden = true;
    close();
  };
  function close() {
    if (!dialog.open) return;
    ++generation;
    releaseMedia();
    cardFile = selected = null;
    $('#names').checked = false;
    card.getContext('2d').clearRect(0,0,card.width,card.height);
    dialog.close();
    launch.style.visibility = '';
    bridge.open = false;
    game.focus({preventScroll:true});
  }
  launch.onclick = () => {
    bridge.open = true;
    choose(0);
    launch.style.visibility = 'hidden';
    dialog.showModal();
  };
  $('#exit').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  // The Unity canvas also listens for keyboard shortcuts at document level.
  for (const type of ['keydown','keyup']) dialog.addEventListener(type, e => e.stopPropagation());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    stopCapture(true);
    video.pause();
  });
  window.addEventListener('pagehide', () => stopCapture(true));
  game.addEventListener('webglcontextlost', () => { stopCapture(true); close(); });

  bridge.photo = () => {
    const item = history[0];
    if (!item || document.hidden || root.dataset.state !== 'record' || !game.captureStream) return;
    // WebGL can discard its drawing buffer before toBlob reads it. Copy the next
    // presented video frame instead. No permanent preserveDrawingBuffer cost.
    const still = document.createElement('video');
    still.muted = still.playsInline = true;
    let ownStream;
    function release() {
      clearTimeout(deadline);
      still.onloadeddata = null;
      still.srcObject = null;
      ownStream?.getTracks().forEach(track => track.stop());
    }
    const deadline = setTimeout(release, 750);
    still.onloadeddata = () => {
      try {
        if (document.hidden || history[0] !== item || root.dataset.state !== 'record') return;
        const image = document.createElement('canvas');
        const scale = Math.min(1, 1920 / Math.max(still.videoWidth, still.videoHeight));
        image.width = Math.round(scale * still.videoWidth);
        image.height = Math.round(scale * still.videoHeight);
        image.getContext('2d').drawImage(still, 0, 0, image.width, image.height);
        image.toBlob(blob => {
          if (!blob || !history.includes(item)) return;
          item.photo = new File([blob], fileName(item)+'-photo.jpg', {type:blob.type});
          if (selected === item && dialog.open) $('#photo').disabled = false;
        }, 'image/jpeg', .94);
      } finally { release(); }
    };
    try {
      if (!capture) ownStream = game.captureStream(15);
      still.srcObject = ownStream || capture.stream;
      still.play().catch(release);
    } catch { release(); }
  };

  bridge.update = (state, result) => {
    if (state !== 'record' || result) stopCapture(state === 'hidden');
    if (result) {
      history.unshift(result);
      history.length = Math.min(4, history.length);
    }
    if (state === 'record' && history.length && !capture && !history[0].clip) startCapture(history[0]);
    if (state !== root.dataset.state || result) close();
    root.dataset.state = state;
    root.toggleAttribute('data-desktop', !document.getElementById('three-dutch-controls'));
    launch.hidden = !history.length || (state !== 'results' && state !== 'menu');
  };
};
