import { supabase, callFunction } from './supabaseClient.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const CLICHES = [
  'stop scrolling', 'game changer', 'gamechanger', 'personne ne te le dit', 'le secret que', 'incroyable mais vrai',
  'tu ne vas pas le croire', 'arrête de scroller', 'nobody talks about', "you won't believe", 'this one trick',
  'nicht weiterscrollen', 'niemand sagt dir', 'no sigas deslizando', 'nadie te cuenta', 'ninguém te conta',
];
const PLAN_NAMES = { free: 'Compte gratuit', essentiel: 'Offre Essentiel', createur: 'Offre Créateur', pro: 'Offre Pro', lifetime: 'Licence à vie active' };
const LANGS = { en: '🇺🇸 Anglais', fr: '🇫🇷 Français', de: '🇩🇪 Allemand', ja: '🇯🇵 Japonais', ko: '🇰🇷 Coréen', es: '🇲🇽 Espagnol', pt: '🇧🇷 Portugais' };
const MARKET_LANG = { FR: 'fr', US: 'en', UK: 'en', DE: 'de', JP: 'ja', KR: 'ko', MX: 'es', BR: 'pt' };
const KEYS = { key_gemini: 'keyGemini', key_pexels: 'keyPexels', key_eleven: 'keyEleven', key_dubbing: 'keyDubbing' };
const DUB_MAX_SECONDS = 300;
const DUB_MAX_BYTES = 50 * 1024 * 1024;

let user = null;
let profile = { license_tier: 'free', credits: 0, free_generations_used: 0 };
let projects = [];
let calendar = [];
let period = '30';
let current = { raw: '', hooks: [], cta: '', cliches: 0 };
let hookIndex = 0;
let dubSeconds = 0;
let dubTimer = null;

const isPaid = () => profile.license_tier !== 'free';
const getKey = (name) => localStorage.getItem(`mb_${user.id}_${name}`) || '';
const fmt = (n) => Number(n).toLocaleString('fr-FR');

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.add('hidden'), 4000);
}
function say(id, text, kind = '') {
  $(id).textContent = text;
  $(id).className = `text-xs ${{ error: 'text-red-400', ok: 'text-emerald-400' }[kind] || 'text-zinc-400'}`;
}
/** Explique quoi faire quand le solde ne suffit pas. */
function creditHelp(cost, keyName) {
  if (profile.license_tier === 'lifetime') return `Avec la licence à vie, ajoute ta clé ${keyName} dans « Clés API » pour utiliser cette fonction.`;
  if (!isPaid()) return 'Ton compte gratuit n’a pas de crédits. Clique sur « Voir les offres » pour en recevoir chaque mois.';
  return `Il faut ${fmt(cost)} crédits et il t’en reste ${fmt(profile.credits)}. Ton solde remonte au prochain paiement de ton offre.`;
}
/** Bloque le bouton pendant une action, pour éviter les doubles clics. */
async function busy(button, label, action) {
  const text = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try { await action(); } finally { button.disabled = false; button.textContent = text; }
}
/** Dans l'application iPhone, les téléchargements classiques ne marchent pas bien : on passe par « Partager ». */
function shareFile(name, blob) {
  if (!navigator.standalone) return false;
  const file = new File([blob], name, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return false;
  navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') toast('Le partage a échoué. Réessaie.'); });
  return true;
}
function download(name, content) {
  const blob = new Blob([content], { type: 'text/plain' });
  if (shareFile(name, blob)) return;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function requirePaid(what) {
  if (isPaid()) return true;
  toast(`${what} : réservé aux offres payantes. Clique sur « Voir les offres ».`);
  return false;
}

// Navigation -----------------------------------------------------------------
function switchTab(tab) {
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
  document.querySelectorAll('.nav-btn').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.className = `nav-btn w-full text-left px-3 py-2.5 rounded-lg ${on ? 'bg-violet-600/20 text-violet-300 font-medium' : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'}`;
  });
  if (window.innerWidth < 768) $('sidebar').classList.add('hidden');
  if (tab === 'dubbing') refreshDubbing(); else clearTimeout(dubTimer);
}
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
$('mobileMenuBtn').addEventListener('click', () => $('sidebar').classList.toggle('hidden'));

function renderAccount() {
  const credits = `${fmt(profile.credits)} crédit${profile.credits > 1 ? 's' : ''}`;
  $('creditsBadge').textContent = credits;
  $('dubbingBalanceText').textContent = `Solde : ${credits}`;
  $('licenseBadge').textContent = PLAN_NAMES[profile.license_tier] || profile.license_tier;
  $('licenseBadge').className = `inline-block px-2.5 py-0.5 rounded-full text-xs ${isPaid() ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-300'}`;
  $('upgradeBtn').classList.toggle('hidden', profile.license_tier === 'lifetime');
  $('portalBtn').classList.toggle('hidden', !profile.stripe_subscription_id);
  const left = Math.max(0, 3 - profile.free_generations_used);
  $('trialsText').textContent = isPaid() ? '' : `${left} essai${left > 1 ? 's' : ''} gratuit${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}`;
}
async function loadProfile() {
  const { data, error } = await supabase.from('profiles')
    .select('license_tier, credits, free_generations_used, voice_samples, calendar_items, stripe_subscription_id')
    .eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (data) profile = data;
  renderAccount();
}
$('upgradeBtn').addEventListener('click', () => { location.href = 'index.html#pricing'; });
$('portalBtn').addEventListener('click', () => busy($('portalBtn'), 'Ouverture...', async () => {
  try { location.href = (await callFunction('create-checkout-session', { action: 'portal' })).url; }
  catch (e) { toast(e.message); }
}));

// Tableau de bord --------------------------------------------------------------
function renderDashboard() {
  const DAY = 86400000;
  const now = Date.now();
  const times = projects.map((p) => new Date(p.created_at).getTime());
  const days = period === 'all' ? Math.max(7, Math.ceil((now - Math.min(now, ...times)) / DAY)) : Number(period);
  const start = now - days * DAY;
  const items = projects.filter((p) => new Date(p.created_at).getTime() >= start);
  const rated = items.filter((p) => p.retention != null);
  $('kpiScripts').textContent = items.length;
  $('kpiCliches').textContent = items.reduce((a, p) => a + Number(p.cliches_removed || 0), 0);
  $('kpiHours').textContent = `${(items.length * 0.5).toLocaleString('fr-FR')} h`;
  $('kpiRetention').textContent = rated.length ? `${Math.round(rated.reduce((a, p) => a + Number(p.retention), 0) / rated.length)} %` : '—';
  $('dashPeriodLabel').textContent = period === 'all' ? 'Tout l’historique' : `${days} derniers jours`;

  const count = Math.min(days, 8);
  const buckets = Array(count).fill(0);
  items.forEach((p) => { buckets[Math.min(count - 1, Math.floor((new Date(p.created_at).getTime() - start) / (days * DAY) * count))]++; });
  const max = Math.max(1, ...buckets);
  const slot = 560 / count;
  $('activityChart').innerHTML = buckets.map((v, i) => {
    const h = (v / max) * 115;
    const x = 20 + i * slot;
    const date = new Date(start + (i + 1) * (days * DAY) / count).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    return `<rect x="${x + slot * 0.2}" y="${145 - h}" width="${slot * 0.6}" height="${h}" rx="4" fill="#8b5cf6" />
      ${v ? `<text x="${x + slot / 2}" y="${138 - h}" fill="#f4f4f5" font-size="12" text-anchor="middle">${v}</text>` : ''}
      <text x="${x + slot / 2}" y="166" fill="#a1a1aa" font-size="11" text-anchor="middle">${date}</text>`;
  }).join('') + '<line x1="20" x2="580" y1="145.5" y2="145.5" stroke="#3f3f46" />';
}
document.querySelectorAll('.period-btn').forEach((btn) => btn.addEventListener('click', () => {
  period = btn.dataset.period;
  document.querySelectorAll('.period-btn').forEach((b) => {
    b.className = `period-btn px-3 py-1.5 rounded-lg ${b === btn ? 'bg-violet-600 text-white font-medium' : 'text-zinc-400'}`;
  });
  renderDashboard();
}));

// Studio -----------------------------------------------------------------------
function detectCliches(text) {
  const pattern = CLICHES.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]").replace(/ /g, '[\\s-]+')).join('|');
  const re = new RegExp(pattern, 'gi');
  let html = '', last = 0, count = 0;
  for (const m of text.matchAll(re)) {
    html += `${esc(text.slice(last, m.index))}<mark class="bg-red-500/35 text-red-200 px-1 rounded">${esc(m[0])}</mark>`;
    last = m.index + m[0].length;
    count++;
  }
  return { count, html: html + esc(text.slice(last)) };
}
function renderHooks() {
  $('hooksList').innerHTML = current.hooks.map((h, i) => `<button data-hook="${i}" aria-pressed="${i === hookIndex}"
    class="block w-full text-left p-3 rounded-xl border ${i === hookIndex ? 'border-violet-500 bg-violet-600/20 text-white' : 'border-zinc-800 bg-zinc-950 text-zinc-300'}">${esc(h)}</button>`).join('')
    || 'Tes 3 accroches apparaîtront ici.';
  updateVideoCard();
}
$('hooksList').addEventListener('click', (e) => {
  const button = e.target.closest('[data-hook]');
  if (button) { hookIndex = Number(button.dataset.hook); renderHooks(); }
});
/** Ce qui est dit dans la vidéo : accroche, script, appel à l'action. */
const spokenLines = () => [current.hooks[hookIndex], ...$('outputScript').value.split('\n')].map((l) => (l || '').trim()).filter(Boolean);
function needScript() {
  if (spokenLines().length) return true;
  toast('Génère d’abord un script.');
  return false;
}
function resetStudio(raw) {
  current = { raw, hooks: [], cta: '', cliches: 0 };
  hookIndex = 0;
  $('rawIdea').value = raw;
  $('outputScript').value = '';
  $('highlightBox').classList.add('hidden');
  $('shotlistOutput').textContent = 'Tes plans apparaîtront ici.';
  renderHooks();
}
$('generateBtn').addEventListener('click', () => busy($('generateBtn'), 'Écriture en cours...', async () => {
  const raw = $('rawIdea').value.trim();
  if (!raw) return say('studioMsg', 'Écris d’abord ton idée.', 'error');
  const found = detectCliches(raw);
  $('highlightBox').classList.toggle('hidden', !found.count);
  $('highlightCount').textContent = `${found.count} cliché${found.count > 1 ? 's' : ''} repéré${found.count > 1 ? 's' : ''}`;
  $('highlightedText').innerHTML = found.html;
  say('studioMsg', '');
  try {
    const r = await callFunction('generate', { kind: 'script', idea: raw, niche: $('niche').value, market: $('market').value, geminiKey: getKey('key_gemini') });
    current = { raw, hooks: (r.hooks || []).slice(0, 3), cta: r.cta || '', cliches: found.count };
    hookIndex = 0;
    $('outputScript').value = [r.script, r.cta].filter(Boolean).join('\n');
    renderHooks();
    $('shotlistOutput').innerHTML = (r.shotlist || []).map((s) => `<div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
      <div class="flex justify-between gap-2"><strong class="text-violet-300">${esc(s.time)}</strong>
      <button data-broll="${esc(s.broll)}" class="text-cyan-300 underline">${esc(s.broll)}</button></div>
      <p class="mt-1 text-zinc-300">${esc(s.shot)}</p></div>`).join('');
    say('studioMsg', 'Script prêt.', 'ok');
  } catch (e) {
    say('studioMsg', e.message, 'error');
  }
  await loadProfile().catch(console.error);
}));
$('copyBtn').addEventListener('click', async () => {
  if (!needScript()) return;
  try { await navigator.clipboard.writeText(spokenLines().join('\n')); toast('Copié.'); }
  catch { toast('Copie refusée par le navigateur.'); }
});
$('exportTxtBtn').addEventListener('click', () => { if (needScript()) download('mb-hook-script.txt', spokenLines().join('\n')); });

const srtTime = (sec) => {
  const ms = Math.round(sec * 1000);
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
$('exportSrtBtn').addEventListener('click', () => {
  if (!needScript() || !requirePaid('Export .srt')) return;
  let t = 0;
  // Le japonais et le coréen disent plus de choses avec moins de caractères.
  const rate = ['JP', 'KR'].includes($('market').value) ? 0.15 : 0.06;
  download('mb-hook-sous-titres.srt', spokenLines().map((line, i) => {
    const end = t + Math.max(1.2, line.length * rate);
    const block = `${i + 1}\n${srtTime(t)} --> ${srtTime(end)}\n${line}\n`;
    t = end;
    return block;
  }).join('\n'));
});
$('saveProjectBtn').addEventListener('click', () => busy($('saveProjectBtn'), 'Sauvegarde...', async () => {
  if (!needScript()) return;
  const { error } = await supabase.from('projects').insert({
    user_id: user.id,
    title: (current.raw || spokenLines()[0]).slice(0, 60),
    niche: $('niche').value, target_market: $('market').value,
    raw_idea: current.raw, script_after: spokenLines().join('\n'), cliches_removed: current.cliches,
  });
  if (error) { console.error(error); return toast('La sauvegarde a échoué. Réessaie.'); }
  toast('Projet sauvegardé.');
  await loadProjects();
}));

// B-rolls
async function searchPexels(query) {
  if (!requirePaid('B-rolls')) return;
  const key = getKey('key_pexels');
  const box = $('pexelsResults');
  if (!key) { box.textContent = ''; toast('Ajoute ta clé Pexels (gratuite) dans « Clés API ».'); return; }
  if (!query) return;
  try {
    const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=8&orientation=portrait`, { headers: { Authorization: key } });
    if (!res.ok) throw new Error(res.status === 401 ? 'Clé Pexels refusée.' : 'Pexels ne répond pas.');
    const { videos = [] } = await res.json();
    box.innerHTML = videos.map((v) => `<a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" class="block rounded overflow-hidden bg-zinc-950 border border-zinc-800">
      <img src="${esc(v.image)}" alt="Aperçu" loading="lazy" class="w-full h-24 object-cover" /><span class="block p-1">${Number(v.duration)} s ↗</span></a>`).join('') || 'Aucun résultat.';
  } catch (e) { box.textContent = e.message; }
}
$('searchPexelsBtn').addEventListener('click', () => searchPexels($('pexelsQuery').value.trim()));
$('shotlistOutput').addEventListener('click', (e) => {
  const button = e.target.closest('[data-broll]');
  if (button) { $('pexelsQuery').value = button.dataset.broll; searchPexels(button.dataset.broll); }
});

// Voix-off
async function loadVoices() {
  const select = $('voiceSelect');
  const none = (text) => { select.innerHTML = `<option value="">${esc(text)}</option>`; };
  if (!isPaid()) return none('Réservé aux offres payantes');
  try {
    const { voices } = await callFunction('tts-generate', { action: 'voices', elevenKey: getKey('key_eleven') });
    if (!voices.length) return none('Aucune voix dans le compte ElevenLabs');
    select.innerHTML = voices.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
    if (!getKey('key_eleven')) say('ttsMsg', '50 crédits par voix-off.');
  } catch (e) { none('Voix indisponibles'); say('ttsMsg', e.message, 'error'); }
}
let voiceBlob = null;
$('ttsDownload').addEventListener('click', (e) => {
  if (voiceBlob && shareFile('mb-hook-voix-off.mp3', voiceBlob)) e.preventDefault();
});
$('ttsBtn').addEventListener('click', () => busy($('ttsBtn'), 'Création...', async () => {
  if (!needScript() || !requirePaid('Voix-off')) return;
  try {
    const blob = await callFunction('tts-generate', { text: spokenLines().join('\n'), voice_id: $('voiceSelect').value, elevenKey: getKey('key_eleven') });
    voiceBlob = new Blob([blob], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(voiceBlob);
    if ($('ttsPlayer').src) URL.revokeObjectURL($('ttsPlayer').src);
    $('ttsPlayer').src = url;
    $('ttsDownload').href = url;
    $('ttsPlayer').classList.remove('hidden');
    $('ttsDownload').classList.remove('hidden');
    say('ttsMsg', 'Voix-off prête.', 'ok');
    voicePaid = voiceId();
    updateVideoCard();
  } catch (e) { say('ttsMsg', e.message.startsWith('Crédits insuffisants') ? creditHelp(50, 'ElevenLabs') : e.message, 'error'); }
  await loadProfile().catch(console.error);
}));

// Vidéo animée ---------------------------------------------------------------------
const VIDEO_COST = 50;
const VOICE_COST = 50;
let videoUrl = '';
let videoBlob = null;
let voicePaid = ''; // dernière voix-off payée : la refaire ne coûte rien
const videoText = () => spokenLines().join('\n');
const videoLang = () => MARKET_LANG[$('market').value] || 'fr';
const voiceId = () => `${$('voiceSelect').value}:${videoText()}`;
/** Les derniers dessins sont gardés dans ce navigateur, pour refaire le montage sans repayer. */
function savedScenes() {
  try {
    const saved = JSON.parse(localStorage.getItem(`mb_${user.id}_video`) || 'null');
    return saved?.text === videoText() ? saved.plan : null;
  } catch { return null; }
}
function videoPrice(redraw) {
  const scenes = (savedScenes() && !redraw) || getKey('key_gemini') ? 0 : VIDEO_COST;
  const voice = $('videoSound').value === 'none' || getKey('key_eleven') || voicePaid === voiceId() ? 0 : VOICE_COST;
  return scenes + voice;
}
function updateVideoCard() {
  const ready = Boolean(user && spokenLines().length);
  const price = ready ? videoPrice(false) : 0;
  $('videoCost').textContent = !ready ? '' : price ? `${fmt(price)} crédits maximum` : '0 crédit';
  $('videoRedrawBtn').classList.toggle('hidden', !ready || !savedScenes());
  $('videoRedrawBtn').textContent = user && getKey('key_gemini') ? 'Changer les dessins' : `Changer les dessins (${VIDEO_COST} crédits)`;
}
function videoProgress(ratio) {
  $('videoBar').classList.toggle('hidden', ratio === null);
  $('videoBar').firstElementChild.style.width = `${Math.round((ratio || 0) * 100)}%`;
}
async function makeVideo(redraw) {
  if (!needScript() || !requirePaid('Vidéo animée')) return;
  const text = videoText();
  const lines = spokenLines();
  const withVoice = $('videoSound').value === 'voice';
  if (text.length > 1500) return say('videoMsg', 'Ton script est trop long : 1 500 caractères maximum.', 'error');
  if (withVoice && !$('voiceSelect').value) return say('videoMsg', 'Choisis une voix, ou sélectionne « Sans voix ».', 'error');
  const price = videoPrice(redraw);
  if (price > profile.credits) return say('videoMsg', creditHelp(price, [!getKey('key_gemini') && 'Gemini', withVoice && !getKey('key_eleven') && 'ElevenLabs'].filter(Boolean).join(' et ta clé ')), 'error');
  // Un script modifié pendant le travail ne doit pas se mélanger à cette vidéo.
  const lang = videoLang();
  const id = voiceId();
  const captions = $('videoCaptions').checked;
  try {
    let voice = null;
    if (withVoice) {
      say('videoMsg', 'Étape 1 sur 3 : préparation de la voix-off...');
      const r = await callFunction('tts-generate', { text, voice_id: $('voiceSelect').value, elevenKey: getKey('key_eleven'), timed: true });
      if (!r?.audio) throw new Error('La voix-off n’est pas encore prête pour la vidéo : la fonction tts-generate doit être mise à jour.');
      voice = { audio: Uint8Array.from(atob(r.audio), (c) => c.charCodeAt(0)).buffer, timing: r.timing };
      voicePaid = id;
    }
    let plan = redraw ? null : savedScenes();
    if (!plan) {
      say('videoMsg', 'Étape 2 sur 3 : dessin des scènes. Cela peut prendre 2 minutes, garde cette page ouverte.');
      plan = await callFunction('video-create', { lines, geminiKey: getKey('key_gemini') });
      try { localStorage.setItem(`mb_${user.id}_video`, JSON.stringify({ text, plan })); } catch (e) { console.error(e); }
    }
    say('videoMsg', 'Étape 3 sur 3 : montage de la vidéo. Garde cette page au premier plan.');
    videoProgress(0);
    const { renderVideo } = await import('./video.js');
    videoBlob = await renderVideo({ plan, lines, lang, voice, captions, onProgress: videoProgress });
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(videoBlob);
    $('videoPlayer').src = videoUrl;
    $('videoDownload').href = videoUrl;
    $('videoPlayer').classList.remove('hidden');
    $('videoDownload').classList.remove('hidden');
    say('videoMsg', `Vidéo prête. Télécharge-la avant de quitter la page.${withVoice ? ' La voix est générée par IA : indique-le quand tu publies.' : ''}`, 'ok');
  } catch (e) {
    console.error(e);
    say('videoMsg', e.message, 'error');
  }
  videoProgress(null);
  await loadProfile().catch(console.error);
}
for (const [id, redraw] of [['videoBtn', false], ['videoRedrawBtn', true]]) {
  $(id).addEventListener('click', () => {
    const other = $(redraw ? 'videoBtn' : 'videoRedrawBtn');
    other.disabled = true;
    return busy($(id), 'Création en cours...', () => makeVideo(redraw)).finally(() => { other.disabled = false; updateVideoCard(); });
  });
}
$('videoDownload').addEventListener('click', (e) => {
  if (videoBlob && shareFile('mb-hook-video.mp4', videoBlob)) e.preventDefault();
});
for (const id of ['outputScript', 'videoSound', 'voiceSelect']) $(id).addEventListener('input', updateVideoCard);

// Doublage -----------------------------------------------------------------------
$('dubLangs').innerHTML = Object.entries(LANGS).map(([code, name]) => `<label class="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs flex items-center gap-2">
  <input type="checkbox" value="${code}" class="accent-violet-500" />${name}</label>`).join('');
const chosenLangs = () => [...document.querySelectorAll('#dubLangs input:checked')].map((i) => i.value);
const usesOwnDubbing = () => profile.license_tier === 'lifetime' && Boolean(getKey('key_dubbing'));
const dubMinutes = () => Math.max(1, Math.ceil(Math.min(dubSeconds, DUB_MAX_SECONDS) / 60));
function updateDubCost() {
  const n = chosenLangs().length;
  $('dubCost').textContent = !dubSeconds || !n ? '—' : usesOwnDubbing() ? 'Payé avec ta clé' : `${fmt(dubMinutes() * 300 * n)} crédits`;
}
$('dubLangs').addEventListener('change', updateDubCost);
$('dubFile').addEventListener('change', () => {
  dubSeconds = 0;
  updateDubCost();
  say('dubStatus', '');
  const file = $('dubFile').files[0];
  if (!file) return;
  if (file.size > DUB_MAX_BYTES) return say('dubStatus', 'Le fichier dépasse 50 Mo. Exporte-le en 1080p ou en 720p.', 'error');
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.preload = 'metadata';
  video.onloadedmetadata = () => {
    URL.revokeObjectURL(url);
    if ($('dubFile').files[0] !== file) return;
    if (video.duration > DUB_MAX_SECONDS + 1) return say('dubStatus', 'La vidéo dépasse 5 minutes.', 'error');
    dubSeconds = video.duration;
    updateDubCost();
  };
  video.onerror = () => { URL.revokeObjectURL(url); say('dubStatus', 'Vidéo illisible. Exporte-la en MP4.', 'error'); };
  video.src = url;
});
$('dubBtn').addEventListener('click', () => busy($('dubBtn'), 'Envoi de la vidéo...', async () => {
  const file = $('dubFile').files[0];
  const languages = chosenLangs();
  if (!file || !dubSeconds) return say('dubStatus', 'Choisis une vidéo valide.', 'error');
  if (!languages.length) return say('dubStatus', 'Choisis au moins une langue.', 'error');
  if (!$('dubRights').checked) return say('dubStatus', 'Confirme que tu as le droit d’utiliser cette vidéo.', 'error');
  if (!usesOwnDubbing() && dubMinutes() * 300 * languages.length > profile.credits) return say('dubStatus', creditHelp(dubMinutes() * 300 * languages.length, 'UnmarkAI'), 'error');
  try {
    const mov = /\.mov$/i.test(file.name);
    const path = `${user.id}/${crypto.randomUUID()}.${mov ? 'mov' : 'mp4'}`;
    const { error } = await supabase.storage.from('dub-sources').upload(path, file, { contentType: mov ? 'video/quicktime' : 'video/mp4' });
    if (error) { console.error(error); throw new Error('L’envoi a échoué. Vérifie ta connexion puis réessaie.'); }
    const r = await callFunction('dubbing-start', {
      path, languages, title: file.name.replace(/\.[^.]+$/, ''), eraseZone: $('dubErase').value,
      dubbingKey: usesOwnDubbing() ? getKey('key_dubbing') : '',
    });
    say('dubStatus', r.cost ? `C’est parti. ${fmt(r.cost)} crédits débités.` : 'C’est parti.', 'ok');
    $('dubFile').value = '';
    dubSeconds = 0;
    updateDubCost();
  } catch (e) { say('dubStatus', e.message, 'error'); }
  await refreshDubbing();
}));

const STAGES = { new: 'Préparation', importing: 'Préparation', erasing: 'Effacement des sous-titres', reimporting: 'Préparation du doublage', translating: 'Doublage' };
async function refreshDubbing() {
  clearTimeout(dubTimer);
  let active = false;
  try {
    const { batches, credits } = await callFunction('dubbing-status', { dubbingKey: getKey('key_dubbing') });
    profile.credits = credits;
    renderAccount();
    active = batches.some((b) => b.stage !== 'done');
    $('dubList').innerHTML = batches.map((b) => `<div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
      <div class="flex justify-between gap-2"><strong class="text-white truncate">${esc(b.title)}</strong><span class="text-xs shrink-0">${b.minutes} min</span></div>
      ${b.dubbing_jobs.map((j) => `<div class="flex flex-wrap justify-between gap-2 text-xs"><span>${LANGS[j.language] || esc(j.language)}</span>
        ${j.status === 'succeeded' ? `<span class="space-x-3"><button data-dl="${j.id}" data-kind="video" class="text-violet-300 underline">Vidéo</button><button data-dl="${j.id}" data-kind="subtitles" class="text-violet-300 underline">Sous-titres</button></span>`
          : j.status === 'failed' ? `<span class="text-red-400">${esc(j.error)}</span>` : `<span class="text-cyan-300">${STAGES[b.stage] || 'En cours'}...</span>`}</div>`).join('')}
    </div>`).join('') || 'Aucune vidéo pour le moment.';
  } catch (e) { console.error(e); active = true; }
  if (active && !$('tab-dubbing').classList.contains('hidden')) dubTimer = setTimeout(refreshDubbing, 10000);
}
$('dubList').addEventListener('click', async (e) => {
  const button = e.target.closest('[data-dl]');
  if (!button) return;
  // Dans l'application installée, une page vide resterait bloquée : on prépare un vrai lien.
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const tab = standalone ? null : window.open('', '_blank'); // ouvert tout de suite, sinon le navigateur le bloque
  try {
    const url = (await callFunction('dubbing-status', { action: 'download', job: button.dataset.dl, dubbingKey: getKey('key_dubbing') }))[button.dataset.kind];
    if (!url) throw new Error('Ce fichier n’existe pas pour cette vidéo.');
    if (tab) { tab.opener = null; tab.location.href = url; } else if (standalone) {
      clearTimeout(dubTimer); // garder le lien affiché
      const link = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: 'Ouvrir le fichier' });
      link.className = 'text-emerald-400 underline';
      button.replaceWith(link);
    } else location.href = url;
  } catch (err) { tab?.close(); toast(err.message); }
});

// Idées ---------------------------------------------------------------------------
function renderCalendar() {
  $('calendarList').innerHTML = calendar.map((i, n) => `<div class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center gap-3">
    <span class="text-violet-400 text-xs shrink-0">${esc(i.date)}</span><span class="flex-1 text-zinc-200">${esc(i.title)}</span>
    <button data-open-idea="${n}" class="px-3 py-1.5 rounded-lg bg-violet-600/20 text-violet-300 text-xs">Ouvrir</button></div>`).join('') || 'Aucune idée pour le moment.';
}
$('generateBatchBtn').addEventListener('click', () => busy($('generateBatchBtn'), 'Recherche...', async () => {
  if (!requirePaid('10 idées')) return;
  const niche = $('batchNiche').value.trim();
  if (!niche) return say('ideasMsg', 'Écris d’abord ton thème.', 'error');
  try {
    const { ideas } = await callFunction('generate', { kind: 'ideas', niche, market: $('market').value, geminiKey: getKey('key_gemini') });
    const start = Date.parse(`${$('batchStartDate').value}T00:00:00Z`);
    calendar = ideas.slice(0, 10).map((title, i) => ({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), title }));
    renderCalendar();
    const { error } = await supabase.from('profiles').update({ calendar_items: calendar }).eq('id', user.id);
    if (error) throw new Error('Les idées n’ont pas pu être enregistrées.');
    say('ideasMsg', '');
  } catch (e) { say('ideasMsg', e.message, 'error'); }
}));
$('calendarList').addEventListener('click', (e) => {
  const button = e.target.closest('[data-open-idea]');
  if (!button) return;
  resetStudio(calendar[Number(button.dataset.openIdea)].title);
  switchTab('studio');
});

// Projets ---------------------------------------------------------------------------
async function loadProjects() {
  const { data, error } = await supabase.from('projects').select('*').order('created_at', { ascending: false });
  if (error) { console.error(error); return toast('Tes projets n’ont pas pu être chargés.'); }
  projects = data;
  renderDashboard();
  $('projectsList').innerHTML = projects.map((p) => `<div class="p-4 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3">
    <div class="flex justify-between gap-3"><strong class="text-white">${esc(p.title)}</strong><span class="text-xs shrink-0">${esc(p.niche)} • ${esc(p.target_market)}</span></div>
    <div class="flex flex-wrap gap-2 text-xs">
      <button data-open="${p.id}" class="px-3 py-1 rounded bg-zinc-800">Ouvrir</button>
      <input data-ret="${p.id}" type="number" min="0" max="100" aria-label="Rétention en %" placeholder="Rétention %" value="${esc(p.retention)}" class="w-28 px-2 py-1 rounded bg-zinc-950 border border-zinc-800" />
      <button data-save-ret="${p.id}" class="px-3 py-1 rounded bg-violet-600">Enregistrer</button>
      <button data-delete="${p.id}" class="px-3 py-1 rounded text-red-400 ml-auto">Supprimer</button>
    </div></div>`).join('') || 'Aucun projet pour le moment.';
}
$('projectsList').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.open) {
    const p = projects.find((x) => x.id === b.dataset.open);
    resetStudio(p.raw_idea || '');
    current.cliches = p.cliches_removed || 0;
    $('outputScript').value = p.script_after || '';
    updateVideoCard();
    $('niche').value = p.niche || '';
    if (MARKET_LANG[p.target_market]) $('market').value = p.target_market;
    return switchTab('studio');
  }
  let result;
  if (b.dataset.saveRet) {
    const raw = document.querySelector(`[data-ret="${b.dataset.saveRet}"]`).value;
    const value = raw === '' ? null : Number(raw);
    if (value !== null && !(value >= 0 && value <= 100)) return toast('Entre un nombre entre 0 et 100.');
    result = await supabase.from('projects').update({ retention: value }).eq('id', b.dataset.saveRet);
  } else if (b.dataset.delete) {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer la suppression'; return; }
    result = await supabase.from('projects').delete().eq('id', b.dataset.delete);
  } else return;
  if (result.error) { console.error(result.error); return toast('L’enregistrement a échoué. Réessaie.'); }
  toast(b.dataset.delete ? 'Projet supprimé.' : 'Rétention enregistrée.');
  await loadProjects();
});

// Réglages -----------------------------------------------------------------------------
$('saveVoiceBtn').addEventListener('click', async () => {
  const { error } = await supabase.from('profiles').update({ voice_samples: $('voiceSamples').value }).eq('id', user.id);
  toast(error ? 'L’enregistrement a échoué. Réessaie.' : 'Profil de voix enregistré.');
});
$('saveKeysBtn').addEventListener('click', () => {
  for (const [name, id] of Object.entries(KEYS)) localStorage.setItem(`mb_${user.id}_${name}`, $(id).value.trim());
  toast('Clés enregistrées dans ce navigateur.');
  updateDubCost();
  updateVideoCard();
  loadVoices();
});
$('logoutBtn').addEventListener('click', async () => {
  for (const name of Object.keys(KEYS)) localStorage.removeItem(`mb_${user.id}_${name}`);
  localStorage.removeItem(`mb_${user.id}_video`);
  await supabase.auth.signOut();
  location.href = 'index.html';
});
$('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await supabase.auth.updateUser({ password: $('newPassword').value });
  if (error) return toast('Mot de passe refusé. Essaie-en un autre.');
  $('passwordModal').classList.add('hidden');
  toast('Mot de passe changé.');
});

// Démarrage --------------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') $('passwordModal').classList.remove('hidden');
});
if (params.get('reset')) $('passwordModal').classList.remove('hidden');

const { data: { session } } = await supabase.auth.getSession();
if (!session) {
  // Ne jamais renvoyer à l'accueil sans dire pourquoi la connexion a échoué.
  const back = new URLSearchParams(window.mbLoginReturn.replace(/[#?]/g, '&'));
  const { error } = await supabase.auth.initialize();
  const reason = back.get('error_description') || back.get('error') || error?.message
    || (back.has('access_token') || back.has('code') ? 'session non enregistrée' : '');
  location.replace(`index.html?${reason ? `echec=${encodeURIComponent(reason)}` : 'connexion=1'}`);
}
else {
  user = session.user;
  $('userEmail').textContent = user.email;
  $('userDisplayName').textContent = user.email.split('@')[0];
  for (const [name, id] of Object.entries(KEYS)) $(id).value = getKey(name);
  $('batchStartDate').value = new Date().toISOString().slice(0, 10);

  await supabase.rpc('claim_pending_license');
  try { await loadProfile(); } catch (e) { console.error(e); toast('Ton compte n’a pas pu être chargé. Recharge la page.'); }
  $('voiceSamples').value = profile.voice_samples || '';
  calendar = Array.isArray(profile.calendar_items) ? profile.calendar_items : [];
  renderCalendar();
  await loadProjects();
  switchTab(projects.length ? 'dashboard' : 'studio');
  loadVoices();

  // Offre choisie avant l'inscription : on reprend le paiement.
  const plan = localStorage.getItem('mb_pending_plan');
  localStorage.removeItem('mb_pending_plan');
  if (params.get('checkout') === 'success') {
    history.replaceState(null, '', 'app.html');
    toast('Merci ! Ton offre s’active dans quelques secondes.');
    for (const wait of [2000, 4000, 8000]) { await new Promise((r) => setTimeout(r, wait)); await loadProfile().catch(console.error); }
    loadVoices();
  } else if (plan) {
    try { location.href = (await callFunction('create-checkout-session', { plan })).url; } catch (e) { toast(e.message); }
  }
}
