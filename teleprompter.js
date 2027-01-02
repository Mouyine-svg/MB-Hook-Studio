// Téléprompteur : le script défile pendant que l'on se filme.
// Tout se passe dans l'appareil : rien n'est envoyé au serveur.
import { t } from './i18n.js';

const MAX_SECONDS = 600; // au-delà, un téléphone peut manquer de mémoire
const SPEEDS = { min: 80, max: 260, step: 10 };
const SIZES = { min: 20, max: 60, step: 4 };
const MP4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'];
const WEBM = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

const CSS = `
.tp{position:fixed;inset:0;z-index:60;background:#000;color:#fff;overflow:hidden;touch-action:manipulation}
.tp [hidden]{display:none!important}
.tp-cam{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transform:scaleX(-1)}
.tp-text{position:absolute;top:0;left:0;right:0;height:52%;padding-top:env(safe-area-inset-top);overflow-y:scroll;scrollbar-width:none;background:linear-gradient(rgba(0,0,0,.72) 70%,rgba(0,0,0,0))}
.tp-text::-webkit-scrollbar{display:none}
.tp.tp-only .tp-text{height:calc(100% - 150px - env(safe-area-inset-bottom));background:none}
.tp-lines{max-width:760px;margin:0 auto;padding:0 28px;font-weight:700;line-height:1.35;text-align:center;text-shadow:0 2px 6px #000;overflow-wrap:break-word}
.tp-lines p{margin:0 0 .5em}
.tp-mark{position:absolute;left:6px;color:#a78bfa;font-size:18px;line-height:1;pointer-events:none}
.tp-bar{position:absolute;left:0;right:0;bottom:0;padding:12px 12px calc(14px + env(safe-area-inset-bottom));background:rgba(0,0,0,.6);display:flex;flex-direction:column;gap:10px;align-items:center}
.tp-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-items:center;font-size:13px}
.tp button,.tp a.tp-btn{min-height:44px;min-width:44px;padding:8px 14px;border-radius:12px;background:#27272a;color:#fff;font-size:14px;font-weight:600;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
.tp button.tp-main,.tp a.tp-main{background:#7c3aed}
.tp button.tp-rec{background:#dc2626}
.tp button:disabled{opacity:.5}
.tp-val{min-width:78px;text-align:center}
.tp-count{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:140px;font-weight:800;text-shadow:0 4px 24px #000;pointer-events:none}
.tp-panel{position:absolute;inset:0;overflow-y:auto;background:#09090b;padding:calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:16px;text-align:center}
.tp-panel>*{max-width:420px;flex-shrink:0}
.tp-panel:before,.tp-panel:after{content:'';margin:auto}
.tp-panel h2{font-size:22px;font-weight:800}
.tp-panel p{font-size:14px;color:#a1a1aa;line-height:1.5}
.tp-panel video{max-height:58vh;max-width:100%;border-radius:14px;background:#000}
.tp-error{color:#f87171!important}`;

const HTML = `
<video class="tp-cam" data-el="cam" autoplay muted playsinline hidden></video>
<div class="tp-text" data-el="text"><div class="tp-lines" data-el="lines"></div></div>
<div class="tp-mark" data-el="mark" aria-hidden="true">▶</div>
<div class="tp-count" data-el="count" role="status" hidden></div>
<div class="tp-bar">
  <div class="tp-row" data-el="settings">
    <button data-do="slower" aria-label="${t('Moins vite')}">−</button><span class="tp-val" data-el="speed"></span><button data-do="faster" aria-label="${t('Plus vite')}">+</button>
    <button data-do="smaller" aria-label="${t('Texte plus petit')}">A−</button><button data-do="bigger" aria-label="${t('Texte plus grand')}">A+</button>
  </div>
  <div class="tp-row">
    <button class="tp-main" data-el="start" data-do="start"></button>
    <button data-el="pause" data-do="pause" hidden></button>
    <button data-el="restart" data-do="restart">${t('Revenir au début')}</button>
    <button data-do="close">${t('Fermer')}</button>
  </div>
  <span data-el="clock" style="font-size:13px"></span>
</div>
<div class="tp-panel" data-el="choice">
  <h2>${t('Téléprompteur')}</h2>
  <p>${t('Ton script défile en haut de l\'écran, près de l\'objectif. Regarde le texte, tu sembleras regarder la caméra.')}</p>
  <button class="tp-main" data-do="camera">${t('Me filmer avec cet appareil')}</button>
  <button data-do="only">${t('Texte seul, je filme avec un autre appareil')}</button>
  <p>${t('Sur un téléphone, tiens-le à la verticale. La vidéo reste dans ton appareil : elle n\'est pas envoyée au studio.')}</p>
  <p class="tp-error" data-el="error" role="alert"></p>
  <button data-do="close">${t('Fermer')}</button>
</div>
<div class="tp-panel" data-el="review" hidden>
  <h2>${t('Ta prise est prête')}</h2>
  <video data-el="player" controls playsinline></video>
  <p data-el="note" role="status"></p>
  <button class="tp-main" data-el="share" data-do="share" hidden>${t('Enregistrer ou partager')}</button>
  <a class="tp-btn tp-main" data-el="download">${t('Télécharger la vidéo')}</a>
  <div class="tp-row"><button data-do="retake">${t('Refaire une prise')}</button><button data-el="leave" data-do="close">${t('Fermer')}</button></div>
</div>`;

/** Nombre de mots à dire. Le japonais, le chinois et le coréen se comptent en caractères. */
export function wordCount(text) {
  const asian = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
  const signs = (text.match(asian) || []).length;
  return Math.max(1, signs / 2.3 + text.replace(asian, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length);
}

function cameraError(e) {
  if (['NotAllowedError', 'SecurityError'].includes(e.name)) return t('L’accès à la caméra ou au micro est refusé. Autorise-les pour ce site dans les réglages du navigateur, puis réessaie.');
  if (['NotFoundError', 'OverconstrainedError'].includes(e.name)) return t('Aucune caméra ou aucun micro trouvé sur cet appareil. Tu peux utiliser « Texte seul ».');
  if (['NotReadableError', 'AbortError'].includes(e.name)) return t('La caméra est déjà utilisée par une autre application. Ferme-la, puis réessaie.');
  console.error(e);
  return t('La caméra ne peut pas démarrer ici. Ouvre le site dans Chrome ou Safari, ou utilise « Texte seul ».');
}

export function openTeleprompter(lines) {
  if (document.querySelector('.tp')) return;
  const before = document.activeElement;
  const root = document.createElement('div');
  root.className = 'tp';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Téléprompteur'));
  root.innerHTML = `<style>${CSS}</style>${HTML}`;
  const el = {};
  root.querySelectorAll('[data-el]').forEach((n) => { el[n.dataset.el] = n; });
  for (const line of lines) el.lines.append(Object.assign(document.createElement('p'), { textContent: line }));

  const words = wordCount(lines.join(' '));
  let wpm = 150, size = 32;
  try {
    const saved = JSON.parse(localStorage.getItem('mb_prompter') || '{}');
    if (saved.wpm >= SPEEDS.min && saved.wpm <= SPEEDS.max) wpm = saved.wpm;
    if (saved.size >= SIZES.min && saved.size <= SIZES.max) size = saved.size;
  } catch { /* réglages illisibles : valeurs par défaut */ }

  let withCamera = false, opening = false, closed = false;
  let stream = null, recorder = null, blob = null, url = '', fileName = '';
  let state = 'idle'; // idle, count, run
  let scrolling = false, position = 0, last = 0, frame = 0, startedAt = 0;
  let countTimer = 0, wakeLock = null, interrupted = '';

  const textLength = () => Math.max(1, el.lines.offsetHeight - parseFloat(el.lines.style.paddingTop || 0) - parseFloat(el.lines.style.paddingBottom || 0));
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  /** La première et la dernière ligne doivent pouvoir passer devant le repère de lecture. */
  function layout() {
    const ratio = position / textLength();
    const line = el.text.clientHeight * 0.3;
    el.lines.style.fontSize = `${size}px`;
    el.lines.style.paddingTop = `${line}px`;
    el.lines.style.paddingBottom = `${el.text.clientHeight - line}px`;
    el.mark.style.top = `${line + size * 0.35}px`;
    position = ratio * textLength();
    el.text.scrollTop = position;
    el.speed.textContent = t('{0} mots/min', wpm);
    if (state === 'idle') el.clock.textContent = t('Durée estimée : {0}', clock(words / wpm * 60));
  }
  function change(key, delta) {
    if (key === 'wpm') wpm = Math.min(SPEEDS.max, Math.max(SPEEDS.min, wpm + delta));
    else size = Math.min(SIZES.max, Math.max(SIZES.min, size + delta));
    try { localStorage.setItem('mb_prompter', JSON.stringify({ wpm, size })); } catch { /* stockage plein ou bloqué */ }
    layout();
  }
  function buttons() {
    const running = state === 'run';
    el.start.textContent = state === 'count' ? t('Annuler') : running ? (withCamera ? t('Terminer la prise') : t('Arrêter')) : (withCamera ? t('Filmer') : t('Démarrer'));
    el.start.classList.toggle('tp-rec', withCamera && state !== 'count');
    el.pause.hidden = !running;
    el.pause.textContent = scrolling ? t('Pause du texte') : t('Reprendre le texte');
    el.restart.hidden = state !== 'idle';
  }
  function tick(now) {
    if (state !== 'run') return;
    frame = requestAnimationFrame(tick);
    const seconds = Math.min(0.1, (now - last) / 1000); // pas de saut après un ralentissement
    last = now;
    // L'utilisateur a fait glisser le texte avec le doigt : on repart de là.
    if (Math.abs(el.text.scrollTop - position) > 3) position = el.text.scrollTop;
    if (scrolling) {
      const length = textLength();
      position = Math.min(length, position + length * seconds / (words / wpm * 60));
      el.text.scrollTop = position;
    }
    const elapsed = (now - startedAt) / 1000;
    el.clock.textContent = `${withCamera ? '● ' : ''}${clock(elapsed)}`;
    if (withCamera && elapsed >= MAX_SECONDS) { interrupted = t('La prise s’est arrêtée à 10 minutes, la durée maximale.'); stop(); }
  }
  async function keepAwake() {
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (closed) lock?.release(); else wakeLock = lock;
    } catch { /* l'écran pourra s'éteindre */ }
  }
  function toStart() { position = 0; el.text.scrollTop = 0; }

  async function openCamera() {
    if (opening) return;
    opening = true;
    el.error.textContent = '';
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Caméra non prise en charge');
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: true,
      });
      if (closed) return opened.getTracks().forEach((t) => t.stop());
      stream = opened;
      el.cam.srcObject = stream;
      el.cam.play().catch(() => {});
      for (const track of stream.getTracks()) {
        track.addEventListener('ended', () => {
          if (stream !== opened) return;
          if (state === 'run') { interrupted = t('La caméra ou le micro s’est coupé. La prise s’arrête là.'); stop(); return; }
          closeCamera();
          reset();
          el.error.textContent = t('La caméra ou le micro s’est coupé. Réessaie.');
          el.choice.hidden = false;
        });
      }
      show(true);
    } catch (e) {
      el.error.textContent = cameraError(e);
      el.choice.hidden = false;
    } finally { opening = false; }
  }
  function closeCamera() {
    const old = stream;
    stream = null;
    old?.getTracks().forEach((t) => t.stop());
    el.cam.srcObject = null;
  }
  function reset() {
    clearTimeout(countTimer);
    cancelAnimationFrame(frame);
    el.count.hidden = true;
    state = 'idle';
    scrolling = false;
    buttons();
    layout();
  }
  function show(camera) {
    withCamera = camera;
    root.classList.toggle('tp-only', !camera);
    el.cam.hidden = !camera;
    el.choice.hidden = true;
    el.review.hidden = true;
    toStart();
    reset();
    keepAwake();
    el.start.focus();
  }
  function countdown(n) {
    if (!n) { el.count.hidden = true; return run(); }
    el.count.hidden = false;
    el.count.textContent = n;
    countTimer = setTimeout(() => countdown(n - 1), 1000);
  }
  function run() {
    if (withCamera) {
      try { record(); } catch (e) {
        console.error(e);
        closeCamera();
        reset();
        el.error.textContent = t('L’enregistrement ne peut pas démarrer dans ce navigateur. Essaie Chrome ou Safari, ou utilise « Texte seul ».');
        el.choice.hidden = false;
        return;
      }
    }
    state = 'run';
    scrolling = true;
    startedAt = last = performance.now();
    buttons();
    frame = requestAnimationFrame(tick);
  }
  function record() {
    const type = [...MP4, ...WEBM].find((t) => MediaRecorder.isTypeSupported(t));
    const parts = [];
    interrupted = '';
    const current = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 128_000 });
    current.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    current.onerror = (e) => { console.error(e); interrupted = t('L’enregistrement s’est interrompu. Vérifie la fin de la prise.'); stop(); };
    current.onstop = () => {
      if (closed) return;
      if (state === 'run') reset(); // arrêté par le navigateur
      review(new Blob(parts, { type: (current.mimeType || type || 'video/mp4').split(';')[0] }));
    };
    current.start(1000);
    recorder = current;
  }
  function stop() {
    if (state !== 'run') return;
    const wasCamera = withCamera;
    reset();
    if (wasCamera) { if (recorder.state !== 'inactive') recorder.stop(); } else toStart();
  }
  function review(result) {
    closeCamera();
    if (!result.size) {
      el.error.textContent = t('Rien n’a été enregistré. Réessaie.');
      el.choice.hidden = false;
      return;
    }
    blob = result;
    const mp4 = blob.type === 'video/mp4';
    fileName = `mb-hook-prise.${mp4 ? 'mp4' : 'webm'}`;
    url = URL.createObjectURL(blob);
    el.player.src = url;
    el.download.href = url;
    el.download.download = fileName;
    const phone = matchMedia('(pointer: coarse)').matches;
    const canShare = phone && navigator.canShare?.({ files: [new File([blob], fileName, { type: blob.type })] });
    el.share.hidden = !canShare;
    el.download.hidden = Boolean(canShare && navigator.standalone); // le téléchargement classique y marche mal
    el.note.textContent = [interrupted, mp4 ? t('Enregistre-la avant de fermer.') : t('Enregistre-la avant de fermer. Ce navigateur crée un fichier WebM, que certaines applications refusent : utilise Chrome ou Safari à jour pour obtenir un MP4.')].filter(Boolean).join(' ');
    el.leave.textContent = t('Fermer');
    el.review.hidden = false;
  }
  function dropTake() {
    el.player.pause();
    el.player.removeAttribute('src');
    el.player.load();
    if (url) URL.revokeObjectURL(url);
    blob = null;
    url = '';
  }
  function saved() { if (blob) blob.saved = true; el.leave.textContent = t('Fermer'); }
  function close() {
    // Une prise non enregistrée serait perdue : on demande une deuxième fois.
    if (blob && !blob.saved && el.leave.dataset.sure !== '1') {
      el.leave.dataset.sure = '1';
      el.leave.textContent = t('Fermer sans enregistrer');
      el.note.textContent = t('Ta prise n’est pas encore enregistrée. Appuie encore sur « Fermer » pour la perdre.');
      return;
    }
    // Pendant une prise, « Fermer » termine d'abord la prise au lieu de la perdre.
    if (state === 'run' && withCamera) return stop();
    closed = true;
    reset();
    closeCamera();
    dropTake();
    wakeLock?.release().catch(() => {});
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', layout);
    window.removeEventListener('beforeunload', onLeave);
    document.body.style.overflow = '';
    root.remove();
    before?.focus?.();
  }

  const actions = {
    camera: openCamera,
    only: () => show(false),
    start: () => {
      if (state === 'count') return reset();
      if (state === 'run') return stop();
      state = 'count';
      buttons();
      countdown(3);
    },
    pause: () => { scrolling = !scrolling; buttons(); },
    restart: toStart,
    slower: () => change('wpm', -SPEEDS.step), faster: () => change('wpm', SPEEDS.step),
    smaller: () => change('size', -SIZES.step), bigger: () => change('size', SIZES.step),
    share: () => navigator.share({ files: [new File([blob], fileName, { type: blob.type })] }).then(saved)
      .catch((e) => { if (e.name !== 'AbortError') { el.note.textContent = t('Le partage a échoué. Utilise « Télécharger la vidéo ».'); el.download.hidden = false; } }),
    retake: () => {
      if (!blob.saved && el.review.dataset.sure !== '1') {
        el.review.dataset.sure = '1';
        el.note.textContent = t('Cette prise n’est pas enregistrée. Appuie encore sur « Refaire une prise » pour la remplacer.');
        return;
      }
      delete el.review.dataset.sure;
      delete el.leave.dataset.sure;
      dropTake();
      return openCamera();
    },
    close,
  };
  root.addEventListener('click', (e) => { actions[e.target.closest('[data-do]')?.dataset.do]?.(); });
  el.download.addEventListener('click', saved);
  el.text.addEventListener('scroll', () => { if (state !== 'run') position = el.text.scrollTop; });
  function onVisibility() {
    if (document.hidden) {
      if (state === 'count') reset();
      else if (state === 'run' && withCamera) { interrupted = t('Tu as quitté la page : la prise s’est arrêtée à ce moment.'); stop(); }
    } else if (!closed && el.choice.hidden) keepAwake();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    // Garde le clavier dans le téléprompteur.
    const panel = [el.choice, el.review].find((p) => !p.hidden) || root.querySelector('.tp-bar');
    const items = [...panel.querySelectorAll('button, a[href], video[controls]')].filter((n) => n.offsetParent);
    const first = items[0], end = items[items.length - 1];
    if (!panel.contains(document.activeElement) || (!e.shiftKey && document.activeElement === end)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); }
  }
  function onLeave(e) { if ((blob && !blob.saved) || (state === 'run' && withCamera)) e.preventDefault(); }
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', layout);
  window.addEventListener('beforeunload', onLeave);

  document.body.style.overflow = 'hidden';
  document.body.append(root);
  buttons();
  layout();
  el.choice.querySelector('button').focus();
}
