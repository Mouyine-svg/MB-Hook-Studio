import { t, count as plural, pick, onSwitch, LANG, LOCALE } from './i18n.js';
import { supabase, callFunction } from './supabaseClient.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const CLICHES = [
  'stop scrolling', 'game changer', 'gamechanger', 'personne ne te le dit', 'le secret que', 'incroyable mais vrai',
  'tu ne vas pas le croire', 'arrête de scroller', 'nobody talks about', "you won't believe", 'this one trick',
  'nicht weiterscrollen', 'niemand sagt dir', 'no sigas deslizando', 'nadie te cuenta', 'ninguém te conta',
  'pare de rolar', 'スクロールを止めて', 'ゲームチェンジャー', '誰も教えてくれない', '스크롤을 멈', '게임 체인저', '아무도 알려주지 않',
];
const PLAN_NAMES = { free: t('Compte gratuit'), essentiel: t('Offre Essentiel'), createur: t('Offre Créateur'), pro: t('Offre Pro'), lifetime: t('Licence à vie active') };
const LANGS = { en: t('🇺🇸 Anglais'), fr: t('🇫🇷 Français'), de: t('🇩🇪 Allemand'), ja: t('🇯🇵 Japonais'), ko: t('🇰🇷 Coréen'), es: t('🇲🇽 Espagnol'), pt: t('🇧🇷 Portugais') };
const MARKET_LANG = { FR: 'fr', US: 'en', UK: 'en', DE: 'de', JP: 'ja', KR: 'ko', MX: 'es', BR: 'pt' };
const KEYS = { key_gemini: 'keyGemini', key_pexels: 'keyPexels', key_eleven: 'keyEleven', key_dubbing: 'keyDubbing' };
const DUB_MAX_SECONDS = 300;
const DUB_MAX_BYTES = 50 * 1024 * 1024;

let user = null;
let profile = { license_tier: 'free', credits: 0, free_generations_used: 0 };
let projects = [];
let calendar = [];
let period = '30';
let activity = []; // scripts générés, accroches notées et vidéos animées
let dubs = []; // vidéos doublées, avec le nombre de langues
let weeklyGoal = 5;
let statsMissing = false;
let current = { raw: '', hooks: [], reviews: [], cta: '', cliches: 0 };
let hookIndex = 0;
let dubSeconds = 0;
let dubTimer = null;
let coach = null; // questionnaire et analyse, chargés au démarrage
let brand = null; // style de marque, chargé au démarrage

const isPaid = () => profile.license_tier !== 'free';
const getKey = (name) => localStorage.getItem(`mb_${user.id}_${name}`) || '';
const fmt = (n) => Number(n).toLocaleString(LOCALE);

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
  if (profile.license_tier === 'lifetime') return t('Avec la licence à vie, ajoute ta clé {0} dans « Clés API » pour utiliser cette fonction.', keyName);
  if (!isPaid()) return t('Ton compte gratuit n’a pas de crédits. Clique sur « Voir les offres » pour en recevoir chaque mois.');
  return t('Il faut {0} crédits et il t’en reste {1}. Ton solde remonte au prochain paiement de ton offre.', fmt(cost), fmt(profile.credits));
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
  navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') toast(t('Le partage a échoué. Réessaie.')); });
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
  toast(t('{0} : réservé aux offres payantes. Clique sur « Voir les offres ».', what));
  return false;
}

// Langue : le marché proposé suit celle du client. Un brouillon est gardé quand la page se recharge.
if (LANG !== 'fr') {
  $('niche').value = t('Psychologie');
  $('market').value = LANG === 'en' ? (navigator.language === 'en-GB' ? 'UK' : 'US') : { de: 'DE', es: 'MX', pt: 'BR', ja: 'JP', ko: 'KR' }[LANG];
}
onSwitch(() => {
  if (!user) return true;
  if (['generateBtn', 'scoreBtn', 'videoBtn', 'videoRedrawBtn', 'ttsBtn', 'dubBtn', 'generateBatchBtn', 'saveProjectBtn'].some((id) => $(id).disabled)) {
    toast(t('Une création est en cours. Change de langue quand elle est finie.'));
    return false;
  }
  try {
    sessionStorage.setItem('mb_draft', JSON.stringify({ user: user.id, current, hookIndex, raw: $('rawIdea').value, script: $('outputScript').value, niche: $('niche').value, market: $('market').value }));
  } catch (e) { console.error(e); }
  return true;
});
function restoreDraft() {
  const draft = JSON.parse(sessionStorage.getItem('mb_draft') || 'null');
  sessionStorage.removeItem('mb_draft');
  if (draft?.user !== user.id || !(draft.raw || draft.script || draft.current.hooks.length)) return false;
  current = draft.current;
  hookIndex = draft.hookIndex;
  $('rawIdea').value = draft.raw;
  $('outputScript').value = draft.script;
  $('niche').value = draft.niche;
  $('market').value = draft.market;
  renderHooks();
  return true;
}

// Navigation -----------------------------------------------------------------
function switchTab(tab) {
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
  document.querySelectorAll('.nav-btn').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.className = `nav-btn w-full text-left px-3 py-2.5 rounded-lg ${on ? 'bg-violet-600/20 text-violet-300 font-medium' : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'}`;
  });
  if (window.innerWidth < 768) $('sidebar').classList.add('hidden');
  if (tab === 'dashboard') loadStats();
  if (tab === 'coach') coach?.open();
  if (tab === 'brand') brand?.open();
  if (tab === 'dubbing') refreshDubbing(); else clearTimeout(dubTimer);
}
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
$('mobileMenuBtn').addEventListener('click', () => $('sidebar').classList.toggle('hidden'));

function renderAccount() {
  const credits = plural(profile.credits, 'crédit');
  $('creditsBadge').textContent = credits;
  $('dubbingBalanceText').textContent = t('Solde : {0}', credits);
  $('licenseBadge').textContent = PLAN_NAMES[profile.license_tier] || profile.license_tier;
  $('licenseBadge').className = `inline-block px-2.5 py-0.5 rounded-full text-xs ${isPaid() ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-300'}`;
  $('upgradeBtn').classList.toggle('hidden', profile.license_tier === 'lifetime');
  $('portalBtn').classList.toggle('hidden', !profile.stripe_subscription_id);
  const left = Math.max(0, 3 - profile.free_generations_used);
  $('ownHook').placeholder = isPaid() ? t('Écris une accroche...') : t('Utilise 1 essai gratuit');
  $('trialsText').textContent = isPaid() ? '' : pick(left, '{0} essai gratuit restant', '{0} essais gratuits restants');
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
$('portalBtn').addEventListener('click', () => busy($('portalBtn'), t('Ouverture...'), async () => {
  try { location.href = (await callFunction('create-checkout-session', { action: 'portal' })).url; }
  catch (e) { toast(e.message); }
}));

// Tableau de bord --------------------------------------------------------------
const DAY = 86400000;
const timeOf = (x) => new Date(x.created_at).getTime();
const mean = (values) => (values.length ? values.reduce((a, b) => a + Number(b), 0) / values.length : null);
/** L'accroche d'un projet. Les anciens projets n'ont que le script : elle en est la première ligne. */
const hookOf = (p) => (p.hook_text || (p.script_after || '').split('\n')[0] || p.title || '').trim();

/** Note une création pour le tableau de bord. Un échec ne doit jamais gêner le client. */
async function logActivity(kind, hook, score) {
  const { error } = await supabase.from('mb_activity').insert({
    user_id: user.id, kind, hook: (hook || '').slice(0, 300), score: score ?? null,
  });
  if (error) console.error(error);
}
/** Lit toutes les lignes : Supabase en renvoie 1 000 au maximum à la fois. */
async function readAll(query) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().order('created_at', { ascending: false }).order('id').range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
async function loadStats() {
  const [acts, batches, goal] = await Promise.allSettled([
    readAll(() => supabase.from('mb_activity').select('id, kind, score, created_at')),
    readAll(() => supabase.from('dubbing_batches').select('id, created_at, dubbing_jobs(status)')),
    supabase.from('profiles').select('weekly_goal').eq('id', user.id).maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return data; }),
  ]);
  for (const r of [acts, batches, goal]) if (r.status === 'rejected') console.error(r.reason);
  statsMissing = [acts, batches, goal].some((r) => r.status === 'rejected');
  if (acts.status === 'fulfilled') activity = acts.value;
  if (batches.status === 'fulfilled') {
    dubs = batches.value.map((b) => ({ created_at: b.created_at, langs: b.dubbing_jobs.filter((j) => j.status === 'succeeded').length })).filter((b) => b.langs);
  }
  if (goal.status === 'fulfilled' && goal.value?.weekly_goal) weeklyGoal = goal.value.weekly_goal;
  renderDashboard();
}

/** Jours d'affilée avec une création. Aujourd'hui ne casse pas la série : la journée n'est pas finie. */
function streakDays(items) {
  const days = new Set(items.map((x) => new Date(x.created_at).toDateString()));
  const day = new Date();
  day.setHours(12, 0, 0, 0);
  if (!days.has(day.toDateString())) day.setDate(day.getDate() - 1);
  let n = 0;
  while (days.has(day.toDateString())) { n++; day.setDate(day.getDate() - 1); }
  return n;
}
function renderGoal(videos) {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const done = [...projects, ...videos, ...dubs].filter((x) => timeOf(x) >= monday.getTime()).length;
  const left = weeklyGoal - done;
  $('goalText').textContent = t('{0} sur {1}', fmt(done), plural(weeklyGoal, 'création'));
  $('goalBar').style.width = `${Math.min(100, (done / weeklyGoal) * 100)}%`;
  $('goalHint').textContent = left > 0 ? t('Encore {0} d’ici dimanche.', plural(left, 'création')) : t('Objectif atteint, bravo !');
  if (document.activeElement !== $('goalInput')) $('goalInput').value = weeklyGoal;

  const made = [...projects, ...dubs, ...activity.filter((a) => a.kind !== 'score')];
  const streak = streakDays(made);
  const today = made.some((x) => new Date(x.created_at).toDateString() === new Date().toDateString());
  $('streakText').textContent = plural(streak, 'jour');
  $('streakHint').textContent = !streak ? t('Crée un script aujourd’hui pour lancer ta série.')
    : today ? t('C’est fait pour aujourd’hui. Reviens demain !') : t('Crée quelque chose aujourd’hui pour garder ta série.');
}

const SERIES = [[t('Scripts'), '#8b5cf6'], [t('Vidéos animées'), '#0891b2'], [t('Doublages'), '#d97706']];
const axisLabel = (x, text) => `<text x="${x}" y="166" fill="#a1a1aa" font-size="11" text-anchor="middle">${text}</text>`;
const hoverZone = (x, width, text) => `<rect x="${x}" y="0" width="${width}" height="180" fill="transparent" data-tip="${esc(text)}" />`;

function renderCadence(groups, labels, width) {
  const slot = width / labels.length;
  const bar = Math.min(40, slot * 0.5);
  const counts = labels.map((_, i) => groups.map((g) => g[i].length));
  const totals = counts.map((c) => c.reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  $('activityChart').innerHTML = counts.map((parts, i) => {
    const x = i * slot;
    let y = 145;
    const bars = parts.map((v, s) => {
      if (!v) return '';
      const h = (v / max) * 115;
      y -= h;
      return `<rect x="${x + (slot - bar) / 2}" y="${y}" width="${bar}" height="${Math.max(1, h - 2)}" rx="2" fill="${SERIES[s][1]}" />`;
    }).join('');
    const tip = `${t('Jusqu’au {0} : {1}', labels[i], SERIES.map(([name], s) => `${name} ${parts[s]}`).join(', '))}`;
    return `${bars}${totals[i] ? `<text x="${x + slot / 2}" y="${y - 7}" fill="#f4f4f5" font-size="12" text-anchor="middle">${totals[i]}</text>` : ''}
      ${axisLabel(x + slot / 2, labels[i])}${hoverZone(x, slot, tip)}`;
  }).join('') + '<line x1="0" x2="' + width + '" y1="145.5" y2="145.5" stroke="#3f3f46" />';
}
/** Note moyenne par période. Une période sans accroche notée n'a pas de point. */
function renderScores(groups, labels, width) {
  const left = 28, slot = (width - left) / labels.length;
  const at = (score) => 145 - score * 1.15;
  const points = groups.map((g, i) => ({ i, n: g.length, avg: mean(g.map((a) => a.score)), x: left + (i + 0.5) * slot })).filter((p) => p.n);
  const grid = [0, 50, 100].map((v) => `<line x1="${left}" x2="${width}" y1="${at(v)}" y2="${at(v)}" stroke="${v ? '#27272a' : '#3f3f46'}" />
    <text x="22" y="${at(v) + 4}" fill="#a1a1aa" font-size="11" text-anchor="end">${v}</text>`).join('');
  const line = `<polyline points="${points.map((p) => `${p.x},${at(p.avg)}`).join(' ')}" fill="none" stroke="#8b5cf6" stroke-width="2" stroke-linejoin="round" />`;
  const dots = points.map((p) => `<circle cx="${p.x}" cy="${at(p.avg)}" r="5" fill="#8b5cf6" stroke="#09090b" stroke-width="2" />
    <text x="${p.x}" y="${at(p.avg) - 10}" fill="#f4f4f5" font-size="12" text-anchor="middle">${Math.round(p.avg)}</text>`).join('');
  $('scoreChart').innerHTML = grid + line + dots + labels.map((l, i) => axisLabel(left + (i + 0.5) * slot, l)).join('')
    + points.map((p) => hoverZone(p.x - slot / 2, slot, t('Jusqu’au {0} : {1}/100 en moyenne, {2}', labels[p.i], Math.round(p.avg), pick(p.n, '{0} accroche notée', '{0} accroches notées')))).join('');
}

function renderDashboard() {
  const now = Date.now();
  const videos = activity.filter((a) => a.kind === 'video');
  const scored = activity.filter((a) => a.score != null);
  const all = [...projects, ...activity, ...dubs].map(timeOf);
  const days = period === 'all' ? Math.max(7, Math.ceil((now - all.reduce((a, b) => Math.min(a, b), now)) / DAY)) : Number(period);
  const start = now - days * DAY;
  const recent = (list) => list.filter((x) => timeOf(x) >= start);
  const items = recent(projects), newVideos = recent(videos), newDubs = recent(dubs), notes = recent(scored);
  const rated = items.filter((p) => p.retention != null);

  $('kpiScripts').textContent = fmt(items.length);
  $('kpiVideos').textContent = fmt(newVideos.length);
  $('kpiDubs').textContent = fmt(newDubs.length);
  $('kpiDubLangs').textContent = newDubs.length ? plural(newDubs.reduce((a, d) => a + d.langs, 0), 'version') : t('vidéos doublées');
  const avg = mean(notes.map((a) => a.score));
  $('kpiScore').textContent = avg === null ? '—' : `${Math.round(avg)}/100`;
  // Évolution : la même durée, juste avant. Sans objet sur tout l'historique.
  const before = period === 'all' ? null : mean(scored.filter((a) => timeOf(a) < start && timeOf(a) >= start - days * DAY).map((a) => a.score));
  const diff = avg === null || before === null ? null : Math.round(avg) - Math.round(before);
  $('kpiScoreTrend').textContent = diff === null ? t('note des accroches') : diff === 0 ? t('= stable sur {0} jours', days) : t('{0}{1} par rapport aux {2} jours d’avant', diff > 0 ? '▲ +' : '▼ −', Math.abs(diff), days);
  $('kpiRetention').textContent = rated.length ? `${Math.round(mean(rated.map((p) => p.retention)))} %` : '—';
  $('kpiCliches').textContent = fmt(items.reduce((a, p) => a + Number(p.cliches_removed || 0), 0));
  $('kpiHours').textContent = t('{0} h', (items.length * 0.5).toLocaleString(LOCALE));
  $('dashPeriodLabel').textContent = period === 'all' ? t('Tout l’historique') : t('{0} derniers jours', days);
  $('statsNotice').classList.toggle('hidden', !statsMissing);
  renderGoal(videos);
  coach?.refresh();

  // Une unité du graphique = un pixel : les textes restent lisibles sur téléphone.
  $('scoreChart').classList.toggle('hidden', !notes.length);
  $('scoreEmpty').classList.toggle('hidden', notes.length > 0);
  const sizes = ['activityChart', 'scoreChart'].map((id) => Math.max(260, ($(id).clientWidth || 600) - 16));
  ['activityChart', 'scoreChart'].forEach((id, i) => $(id).setAttribute('viewBox', `0 0 ${sizes[i]} 180`));
  const count = days === 7 ? 7 : Math.min(...sizes) < 340 ? 5 : Math.min(days, 8);
  const split = (list) => {
    const out = Array.from({ length: count }, () => []);
    list.forEach((x) => out[Math.min(count - 1, Math.floor((timeOf(x) - start) / (days * DAY) * count))].push(x));
    return out;
  };
  const labels = Array.from({ length: count }, (_, i) => new Date(start + (i + 1) * (days * DAY) / count).toLocaleDateString(LOCALE, { day: 'numeric', month: ['pt', 'ja', 'ko'].includes(LANG) ? 'numeric' : 'short' }));
  renderCadence([items, newVideos, newDubs].map(split), labels, sizes[0]);
  renderScores(split(notes), labels, sizes[1]);

  const best = [...rated].sort((a, b) => b.retention - a.retention || timeOf(b) - timeOf(a)).slice(0, 5);
  $('bestHooks').innerHTML = best.map((p, i) => `<button data-best="${esc(p.id)}" class="w-full text-left p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center gap-3">
    <span class="text-xs text-zinc-500 shrink-0">${i + 1}</span>
    <span class="flex-1 min-w-0 break-words text-zinc-200">${esc(hookOf(p))}</span>
    <span class="shrink-0 text-xs text-zinc-400" style="text-align:right"><strong class="block text-sm text-white">${Math.round(p.retention)} %</strong>${p.hook_score == null ? '' : t('note {0}/100', Number(p.hook_score))}</span></button>`).join('')
    || `<p class="text-xs text-zinc-400">${t('Note la rétention de tes vidéos publiées dans « Mes Projets & Stats » : tes meilleures accroches s’afficheront ici.')}</p>`;
}
$('chartLegend').innerHTML = SERIES.map(([name, color]) => `<span class="flex items-center gap-1.5"><span class="rounded" style="width:10px;height:10px;background:${color}"></span>${name}</span>`).join('');
$('bestHooks').addEventListener('click', (e) => {
  const button = e.target.closest('[data-best]');
  if (button) openProject(button.dataset.best);
});
// Détail d'une barre ou d'un point, au survol ou au toucher.
for (const [chart, tip] of [['activityChart', 'activityTip'], ['scoreChart', 'scoreTip']]) {
  const initial = $(tip).textContent;
  for (const event of ['pointerover', 'click']) $(chart).addEventListener(event, (e) => { $(tip).textContent = e.target.dataset.tip || initial; });
  $(chart).addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') $(tip).textContent = initial; });
}
window.addEventListener('resize', () => { if (user && !$('tab-dashboard').classList.contains('hidden')) renderDashboard(); });
$('goalForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = Number($('goalInput').value);
  if (!Number.isInteger(value) || value < 1 || value > 100) return toast(t('Entre un nombre entre 1 et 100.'));
  const { error } = await supabase.from('profiles').update({ weekly_goal: value }).eq('id', user.id);
  if (error) { console.error(error); return toast(t('L’enregistrement a échoué. Réessaie.')); }
  weeklyGoal = value;
  $('goalInput').blur();
  renderDashboard();
  toast(t('Objectif enregistré.'));
});
document.querySelectorAll('.period-btn').forEach((btn) => btn.addEventListener('click', () => {
  period = btn.dataset.period;
  document.querySelectorAll('.period-btn').forEach((b) => {
    b.className = `period-btn px-3 py-1.5 rounded-lg ${b === btn ? 'bg-violet-600 text-white font-medium' : 'text-zinc-400'}`;
  });
  renderDashboard();
}));

// Studio -----------------------------------------------------------------------
const adaptOn = () => localStorage.getItem(`mb_${user.id}_adapt`) !== 'off';
/** Les consignes tirées du questionnaire. Sans réponses ou si le client les a coupées, rien ne change. */
function writingGuide() {
  const g = coach?.guide?.();
  return g && adaptOn() ? g.guide : undefined;
}
function renderAdapt() {
  const g = coach?.guide?.();
  const on = Boolean(g) && adaptOn();
  for (const id of ['adaptBox', 'adaptIdeas']) $(id).classList.toggle('hidden', !g);
  if (!g) return;
  for (const id of ['adaptToggle', 'adaptIdeasToggle']) $(id).checked = on;
  $('adaptText').textContent = on ? g.script : t('Script standard, de 45 à 60 secondes.');
  $('adaptIdeasText').textContent = on ? g.ideas : t('Idées standard.');
  $('adaptFaceRow').classList.toggle('hidden', !on);
  $('adaptFace').value = g.face;
}
for (const id of ['adaptToggle', 'adaptIdeasToggle']) $(id).addEventListener('change', (e) => {
  localStorage.setItem(`mb_${user.id}_adapt`, e.target.checked ? 'on' : 'off');
  renderAdapt();
});
$('adaptFace').addEventListener('change', async () => {
  $('adaptFace').disabled = true;
  if (!await coach.setFace($('adaptFace').value)) toast(t('L’enregistrement a échoué. Réessaie.'));
  $('adaptFace').disabled = false;
  renderAdapt();
});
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
const CRITERIA = { clarte: t('Clarté'), curiosite: t('Curiosité'), precision: t('Précision'), rythme: t('Rythme') };
/** La note, ce qui freine l'accroche et la version améliorée. Vide si l'accroche n'a pas été notée. */
function reviewHtml(review, i) {
  if (!review) return '';
  if (review.original) return `<div class="px-3 pb-3 flex flex-wrap justify-between gap-2 text-xs text-zinc-400"><span>${t('Version améliorée, pas encore notée')}</span>
    <button data-undo="${i}" class="text-violet-300 underline">${t('Revenir à l’originale')}</button></div>`;
  const color = review.score >= 75 ? '#34d399' : review.score >= 50 ? '#fbbf24' : '#f87171';
  return `<div class="px-3 pb-3 space-y-2 text-xs text-zinc-400">
    <div class="w-full rounded-full bg-zinc-800 overflow-hidden" style="height:6px"><div style="height:6px;width:${review.score}%;background:${color}"></div></div>
    <p>${Object.entries(CRITERIA).map(([k, name]) => `${name} ${review.criteria[k]}/25`).join(' · ')}</p>
    ${review.brake ? `<p><strong class="text-zinc-300">${t('Ce qui la freine :')}</strong> ${esc(review.brake)}</p>` : ''}
    ${review.better ? `<p><strong class="text-zinc-300">${t('Version améliorée :')}</strong> <span class="text-zinc-200">${esc(review.better)}</span></p>
    <button data-better="${i}" class="text-violet-300 underline">${t('Utiliser cette version')}</button>` : ''}</div>`;
}
function renderHooks() {
  $('hooksList').innerHTML = current.hooks.map((h, i) => {
    const on = i === hookIndex;
    const review = current.reviews[i];
    return `<div class="rounded-xl border ${on ? 'border-violet-500 bg-violet-600/20 text-white' : 'border-zinc-800 bg-zinc-950 text-zinc-300'}">
      <button data-hook="${i}" aria-pressed="${on}" class="flex w-full justify-between gap-3 text-left p-3"><span class="min-w-0 break-words">${esc(h)}</span>
      ${review && !review.original ? `<strong class="shrink-0">${review.score}/100</strong>` : ''}</button>${reviewHtml(review, i)}</div>`;
  }).join('')
    || t('Tes 3 accroches apparaîtront ici.');
  updateVideoCard();
}
$('hooksList').addEventListener('click', (e) => {
  const button = e.target.closest('[data-hook]');
  if (button) { hookIndex = Number(button.dataset.hook); return renderHooks(); }
  const swap = e.target.closest('[data-better], [data-undo]');
  if (!swap) return;
  const i = Number(swap.dataset.better ?? swap.dataset.undo);
  const review = current.reviews[i];
  if (swap.dataset.better) { review.original = current.hooks[i]; current.hooks[i] = review.better; }
  else { current.hooks[i] = review.original; delete review.original; }
  hookIndex = i;
  renderHooks();
});
$('scoreBtn').addEventListener('click', () => busy($('scoreBtn'), t('Analyse...'), async () => {
  const hook = $('ownHook').value.trim();
  if (!hook) return say('scoreMsg', t('Écris d’abord une accroche.'), 'error');
  say('scoreMsg', '');
  try {
    const { review } = await callFunction('generate', { kind: 'score', lang: LANG, hook, niche: $('niche').value, market: $('market').value, geminiKey: getKey('key_gemini') });
    if (!review) throw new Error(t('Le score n’est pas encore disponible. Réessaie plus tard.'));
    // Sans script, l'accroche est choisie. Sinon, c'est au client de la choisir.
    logActivity('score', hook, review.score);
    if (!current.hooks.length) hookIndex = $('outputScript').value.trim() ? -1 : 0;
    const same = current.hooks.indexOf(hook);
    if (same >= 0) current.reviews[same] = review;
    else { current.hooks.push(hook); current.reviews[current.hooks.length - 1] = review; }
    renderHooks();
    $('ownHook').value = '';
    say('scoreMsg', t('{0}/100. Elle est dans la liste : clique dessus pour l’utiliser.', review.score), 'ok');
  } catch (e) { say('scoreMsg', e.message, 'error'); }
  await loadProfile().catch(console.error);
}));
$('ownHook').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !$('scoreBtn').disabled) $('scoreBtn').click(); });
/** Ce qui est dit dans la vidéo : accroche, script, appel à l'action. */
const spokenLines = () => [current.hooks[hookIndex], ...$('outputScript').value.split('\n')].map((l) => (l || '').trim()).filter(Boolean);
function needScript() {
  if (spokenLines().length) return true;
  toast(t('Génère d’abord un script.'));
  return false;
}
function resetStudio(raw) {
  current = { raw, hooks: [], reviews: [], cta: '', cliches: 0 };
  say('scoreMsg', '');
  hookIndex = 0;
  $('rawIdea').value = raw;
  $('outputScript').value = '';
  $('highlightBox').classList.add('hidden');
  $('shotlistOutput').textContent = t('Tes plans apparaîtront ici.');
  renderHooks();
}
$('generateBtn').addEventListener('click', () => busy($('generateBtn'), t('Écriture en cours...'), async () => {
  const raw = $('rawIdea').value.trim();
  if (!raw) return say('studioMsg', t('Écris d’abord ton idée.'), 'error');
  const found = detectCliches(raw);
  $('highlightBox').classList.toggle('hidden', !found.count);
  $('highlightCount').textContent = pick(found.count, '{0} cliché repéré', '{0} clichés repérés');
  $('highlightedText').innerHTML = found.html;
  say('studioMsg', '');
  try {
    const r = await callFunction('generate', { kind: 'script', lang: LANG, idea: raw, guide: writingGuide(), niche: $('niche').value, market: $('market').value, geminiKey: getKey('key_gemini') });
    current = { raw, hooks: (r.hooks || []).slice(0, 3), reviews: (r.reviews || []).slice(0, 3), cta: r.cta || '', cliches: found.count };
    // L'accroche la mieux notée est choisie d'office.
    hookIndex = 0;
    current.reviews.forEach((v, i) => { if (v && v.score > (current.reviews[hookIndex]?.score ?? -1)) hookIndex = i; });
    logActivity('script', current.hooks[hookIndex], current.reviews[hookIndex]?.score);
    $('outputScript').value = [r.script, r.cta].filter(Boolean).join('\n');
    renderHooks();
    $('shotlistOutput').innerHTML = (r.shotlist || []).map((s) => `<div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
      <div class="flex justify-between gap-2"><strong class="text-violet-300">${esc(s.time)}</strong>
      <button data-broll="${esc(s.broll)}" class="text-cyan-300 underline">${esc(s.broll)}</button></div>
      <p class="mt-1 text-zinc-300">${esc(s.shot)}</p></div>`).join('');
    say('studioMsg', t('Script prêt.'), 'ok');
  } catch (e) {
    say('studioMsg', e.message, 'error');
  }
  await loadProfile().catch(console.error);
}));
$('prompterBtn').addEventListener('click', async () => {
  if (!needScript()) return;
  try { (await import('./teleprompter.js')).openTeleprompter(spokenLines()); }
  catch (e) { console.error(e); toast(t('Le téléprompteur n’a pas pu s’ouvrir. Recharge la page.')); }
});
$('copyBtn').addEventListener('click', async () => {
  if (!needScript()) return;
  try { await navigator.clipboard.writeText(spokenLines().join('\n')); toast(t('Copié.')); }
  catch { toast(t('Copie refusée par le navigateur.')); }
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
$('saveProjectBtn').addEventListener('click', () => busy($('saveProjectBtn'), t('Sauvegarde...'), async () => {
  if (!needScript()) return;
  const row = {
    user_id: user.id,
    title: (current.raw || spokenLines()[0]).slice(0, 60),
    niche: $('niche').value, target_market: $('market').value,
    raw_idea: current.raw, script_after: spokenLines().join('\n'), cliches_removed: current.cliches,
  };
  const review = current.reviews[hookIndex];
  const extra = { hook_text: spokenLines()[0].slice(0, 300), hook_score: review && !review.original ? review.score : null };
  let { error } = await supabase.from('projects').insert({ ...row, ...extra });
  // Si la base n'est pas à jour, le projet est sauvegardé quand même, sans son accroche.
  if (error) ({ error } = await supabase.from('projects').insert(row));
  if (error) { console.error(error); return toast(t('La sauvegarde a échoué. Réessaie.')); }
  toast(t('Projet sauvegardé.'));
  await loadProjects();
}));

// B-rolls
async function searchPexels(query) {
  if (!requirePaid('B-rolls')) return;
  const key = getKey('key_pexels');
  const box = $('pexelsResults');
  if (!key) { box.textContent = ''; toast(t('Ajoute ta clé Pexels (gratuite) dans « Clés API ».')); return; }
  if (!query) return;
  try {
    const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=8&orientation=portrait`, { headers: { Authorization: key } });
    if (!res.ok) throw new Error(res.status === 401 ? t('Clé Pexels refusée.') : t('Pexels ne répond pas.'));
    const { videos = [] } = await res.json();
    box.innerHTML = videos.map((v) => `<a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" class="block rounded overflow-hidden bg-zinc-950 border border-zinc-800">
      <img src="${esc(v.image)}" alt="${t('Aperçu')}" loading="lazy" class="w-full h-24 object-cover" /><span class="block p-1">${Number(v.duration)} s ↗</span></a>`).join('') || t('Aucun résultat.');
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
  if (!isPaid()) return none(t('Réservé aux offres payantes'));
  try {
    const { voices } = await callFunction('tts-generate', { action: 'voices', elevenKey: getKey('key_eleven') });
    if (!voices.length) return none(t('Aucune voix dans le compte ElevenLabs'));
    select.innerHTML = voices.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
    if (!getKey('key_eleven')) say('ttsMsg', t('50 crédits par voix-off.'));
  } catch (e) { none(t('Voix indisponibles')); say('ttsMsg', e.message, 'error'); }
}
let voiceBlob = null;
$('ttsDownload').addEventListener('click', (e) => {
  if (voiceBlob && shareFile('mb-hook-voix-off.mp3', voiceBlob)) e.preventDefault();
});
$('ttsBtn').addEventListener('click', () => busy($('ttsBtn'), t('Création...'), async () => {
  if (!needScript() || !requirePaid(t('Voix-off'))) return;
  try {
    const blob = await callFunction('tts-generate', { text: spokenLines().join('\n'), voice_id: $('voiceSelect').value, elevenKey: getKey('key_eleven') });
    voiceBlob = new Blob([blob], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(voiceBlob);
    if ($('ttsPlayer').src) URL.revokeObjectURL($('ttsPlayer').src);
    $('ttsPlayer').src = url;
    $('ttsDownload').href = url;
    $('ttsPlayer').classList.remove('hidden');
    $('ttsDownload').classList.remove('hidden');
    say('ttsMsg', t('Voix-off prête.'), 'ok');
    voicePaid = voiceId();
    updateVideoCard();
  } catch (e) { say('ttsMsg', (e.fr || '').startsWith('Crédits insuffisants') ? creditHelp(50, 'ElevenLabs') : e.message, 'error'); }
  await loadProfile().catch(console.error);
}));

// Vidéo animée ---------------------------------------------------------------------
const VIDEO_COST = 50;
const VOICE_COST = 50;
let videoUrl = '';
let videoBlob = null;
let loggedVideo = '';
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
  $('videoCost').textContent = !ready ? '' : price ? t('{0} crédits maximum', fmt(price)) : t('0 crédit');
  $('videoRedrawBtn').classList.toggle('hidden', !ready || !savedScenes());
  $('videoRedrawBtn').textContent = user && getKey('key_gemini') ? t('Changer les dessins') : t('Changer les dessins ({0} crédits)', VIDEO_COST);
  renderBrandLine();
}
/** Rappelle le style appliqué, et prévient si les dessins gardés ont d'autres couleurs. */
function renderBrandLine() {
  const b = brand?.get();
  const used = [b?.palette && t('couleurs'), b?.font !== 'moderne' && b && t('police'), b?.logo && t('logo')].filter(Boolean);
  $('videoBrandText').textContent = b ? t('Ton style de marque est appliqué : {0}.', used.join(', ')) : t('Style automatique, adapté au sujet.');
  const kept = user && b?.palette && spokenLines().length ? savedScenes()?.palette : null;
  const differ = kept && ['background', 'primary', 'accent'].some((k) => String(kept[k]).toLowerCase() !== b.palette[k].toLowerCase());
  $('videoBrandNote').classList.toggle('hidden', !differ);
}
$('videoBrandBtn').addEventListener('click', () => { switchTab('brand'); window.scrollTo(0, 0); });
function videoProgress(ratio) {
  $('videoBar').classList.toggle('hidden', ratio === null);
  $('videoBar').firstElementChild.style.width = `${Math.round((ratio || 0) * 100)}%`;
}
async function makeVideo(redraw) {
  if (!needScript() || !requirePaid(t('Vidéo animée'))) return;
  const text = videoText();
  const lines = spokenLines();
  const withVoice = $('videoSound').value === 'voice';
  if (text.length > 1500) return say('videoMsg', t('Ton script est trop long : 1 500 caractères maximum.'), 'error');
  if (withVoice && !$('voiceSelect').value) return say('videoMsg', t('Choisis une voix, ou sélectionne « Sans voix ».'), 'error');
  const price = videoPrice(redraw);
  if (price > profile.credits) return say('videoMsg', creditHelp(price, [!getKey('key_gemini') && 'Gemini', withVoice && !getKey('key_eleven') && 'ElevenLabs'].filter(Boolean).join(t(' et ta clé '))), 'error');
  // Un script modifié pendant le travail ne doit pas se mélanger à cette vidéo.
  const lang = videoLang();
  const id = voiceId();
  const captions = $('videoCaptions').checked;
  const style = brand?.get() || null;
  try {
    let voice = null;
    if (withVoice) {
      say('videoMsg', t('Étape 1 sur 3 : préparation de la voix-off...'));
      const r = await callFunction('tts-generate', { text, voice_id: $('voiceSelect').value, elevenKey: getKey('key_eleven'), timed: true });
      if (!r?.audio) throw new Error(t('La voix-off n’est pas encore prête pour la vidéo. Choisis « Sans voix » ou réessaie plus tard.'));
      voice = { audio: Uint8Array.from(atob(r.audio), (c) => c.charCodeAt(0)).buffer, timing: r.timing };
      voicePaid = id;
    }
    let plan = redraw ? null : savedScenes();
    if (!plan) {
      say('videoMsg', t('Étape 2 sur 3 : dessin des scènes. Cela peut prendre 2 minutes, garde cette page ouverte.'));
      plan = await callFunction('video-create', { lines, palette: style?.palette || undefined, geminiKey: getKey('key_gemini') });
      try { localStorage.setItem(`mb_${user.id}_video`, JSON.stringify({ text, plan })); } catch (e) { console.error(e); }
    }
    say('videoMsg', t('Étape 3 sur 3 : montage de la vidéo. Garde cette page au premier plan.'));
    videoProgress(0);
    const { renderVideo } = await import('./video.js');
    videoBlob = await renderVideo({ plan, lines, lang, voice, brand: style, captions, onProgress: videoProgress });
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(videoBlob);
    $('videoPlayer').src = videoUrl;
    $('videoDownload').href = videoUrl;
    $('videoPlayer').classList.remove('hidden');
    $('videoDownload').classList.remove('hidden');
    if (loggedVideo !== text) { loggedVideo = text; logActivity('video', lines[0]); } // refaire le montage ne compte pas deux fois
    say('videoMsg', [t('Vidéo prête. Télécharge-la avant de quitter la page.'), withVoice && t('La voix est générée par IA : indique-le quand tu publies.')].filter(Boolean).join(' '), 'ok');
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
    return busy($(id), t('Création en cours...'), () => makeVideo(redraw)).finally(() => { other.disabled = false; updateVideoCard(); });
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
  $('dubCost').textContent = !dubSeconds || !n ? '—' : usesOwnDubbing() ? t('Payé avec ta clé') : t('{0} crédits', fmt(dubMinutes() * 300 * n));
}
$('dubLangs').addEventListener('change', updateDubCost);
$('dubFile').addEventListener('change', () => {
  dubSeconds = 0;
  updateDubCost();
  say('dubStatus', '');
  const file = $('dubFile').files[0];
  if (!file) return;
  if (file.size > DUB_MAX_BYTES) return say('dubStatus', t('Le fichier dépasse 50 Mo. Exporte-le en 1080p ou en 720p.'), 'error');
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.preload = 'metadata';
  video.onloadedmetadata = () => {
    URL.revokeObjectURL(url);
    if ($('dubFile').files[0] !== file) return;
    if (video.duration > DUB_MAX_SECONDS + 1) return say('dubStatus', t('La vidéo dépasse 5 minutes.'), 'error');
    dubSeconds = video.duration;
    updateDubCost();
  };
  video.onerror = () => { URL.revokeObjectURL(url); say('dubStatus', t('Vidéo illisible. Exporte-la en MP4.'), 'error'); };
  video.src = url;
});
$('dubBtn').addEventListener('click', () => busy($('dubBtn'), t('Envoi de la vidéo...'), async () => {
  const file = $('dubFile').files[0];
  const languages = chosenLangs();
  if (!file || !dubSeconds) return say('dubStatus', t('Choisis une vidéo valide.'), 'error');
  if (!languages.length) return say('dubStatus', t('Choisis au moins une langue.'), 'error');
  if (!$('dubRights').checked) return say('dubStatus', t('Confirme que tu as le droit d’utiliser cette vidéo.'), 'error');
  if (!usesOwnDubbing() && dubMinutes() * 300 * languages.length > profile.credits) return say('dubStatus', creditHelp(dubMinutes() * 300 * languages.length, 'UnmarkAI'), 'error');
  try {
    const mov = /\.mov$/i.test(file.name);
    const path = `${user.id}/${crypto.randomUUID()}.${mov ? 'mov' : 'mp4'}`;
    const { error } = await supabase.storage.from('dub-sources').upload(path, file, { contentType: mov ? 'video/quicktime' : 'video/mp4' });
    if (error) { console.error(error); throw new Error(t('L’envoi a échoué. Vérifie ta connexion puis réessaie.')); }
    const r = await callFunction('dubbing-start', {
      path, languages, title: file.name.replace(/\.[^.]+$/, ''), eraseZone: $('dubErase').value,
      dubbingKey: usesOwnDubbing() ? getKey('key_dubbing') : '',
    });
    say('dubStatus', r.cost ? t('C’est parti. {0} crédits débités.', fmt(r.cost)) : t('C’est parti.'), 'ok');
    $('dubFile').value = '';
    dubSeconds = 0;
    updateDubCost();
  } catch (e) { say('dubStatus', e.message, 'error'); }
  await refreshDubbing();
}));

const STAGES = { new: t('Préparation'), importing: t('Préparation'), erasing: t('Effacement des sous-titres'), reimporting: t('Préparation du doublage'), translating: t('Doublage') };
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
        ${j.status === 'succeeded' ? `<span class="space-x-3"><button data-dl="${j.id}" data-kind="video" class="text-violet-300 underline">${t('Vidéo')}</button><button data-dl="${j.id}" data-kind="subtitles" class="text-violet-300 underline">${t('Sous-titres')}</button></span>`
          : j.status === 'failed' ? `<span class="text-red-400">${esc(t(j.error))}</span>` : `<span class="text-cyan-300">${STAGES[b.stage] || t('En cours')}...</span>`}</div>`).join('')}
    </div>`).join('') || t('Aucune vidéo pour le moment.');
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
    if (!url) throw new Error(t('Ce fichier n’existe pas pour cette vidéo.'));
    if (tab) { tab.opener = null; tab.location.href = url; } else if (standalone) {
      clearTimeout(dubTimer); // garder le lien affiché
      const link = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: t('Ouvrir le fichier') });
      link.className = 'text-emerald-400 underline';
      button.replaceWith(link);
    } else location.href = url;
  } catch (err) { tab?.close(); toast(err.message); }
});

// Idées ---------------------------------------------------------------------------
function renderCalendar() {
  $('calendarList').innerHTML = calendar.map((i, n) => `<div class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center gap-3">
    <span class="text-violet-400 text-xs shrink-0">${esc(i.date)}</span><span class="flex-1 text-zinc-200">${esc(i.title)}</span>
    <button data-open-idea="${n}" class="px-3 py-1.5 rounded-lg bg-violet-600/20 text-violet-300 text-xs">${t('Ouvrir')}</button></div>`).join('') || t('Aucune idée pour le moment.');
}
$('generateBatchBtn').addEventListener('click', () => busy($('generateBatchBtn'), t('Recherche...'), async () => {
  if (!requirePaid(t('10 idées'))) return;
  const niche = $('batchNiche').value.trim();
  if (!niche) return say('ideasMsg', t('Écris d’abord ton thème.'), 'error');
  try {
    const { ideas } = await callFunction('generate', { kind: 'ideas', niche, guide: writingGuide(), market: $('market').value, geminiKey: getKey('key_gemini') });
    const start = Date.parse(`${$('batchStartDate').value}T00:00:00Z`);
    calendar = ideas.slice(0, 10).map((title, i) => ({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), title }));
    renderCalendar();
    const { error } = await supabase.from('profiles').update({ calendar_items: calendar }).eq('id', user.id);
    if (error) throw new Error(t('Les idées n’ont pas pu être enregistrées.'));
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
  if (error) { console.error(error); return toast(t('Tes projets n’ont pas pu être chargés.')); }
  projects = data;
  renderDashboard();
  $('projectsList').innerHTML = projects.map((p) => `<div class="p-4 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3">
    <div class="flex justify-between gap-3"><strong class="text-white">${esc(p.title)}</strong><span class="text-xs shrink-0">${esc(p.niche)} • ${esc(p.target_market)}</span></div>
    <div class="flex flex-wrap gap-2 text-xs">
      <button data-open="${p.id}" class="px-3 py-1 rounded bg-zinc-800">${t('Ouvrir')}</button>
      <input data-ret="${p.id}" type="number" min="0" max="100" aria-label="${t('Rétention en %')}" placeholder="${t('Rétention %')}" value="${esc(p.retention)}" class="w-28 px-2 py-1 rounded bg-zinc-950 border border-zinc-800" />
      <button data-save-ret="${p.id}" class="px-3 py-1 rounded bg-violet-600">${t('Enregistrer')}</button>
      <button data-delete="${p.id}" class="px-3 py-1 rounded text-red-400 ml-auto">${t('Supprimer')}</button>
    </div></div>`).join('') || t('Aucun projet pour le moment.');
}
function openProject(id) {
  const p = projects.find((x) => x.id === id);
  if (!p) return;
  resetStudio(p.raw_idea || '');
  current.cliches = p.cliches_removed || 0;
  $('outputScript').value = p.script_after || '';
  updateVideoCard();
  $('niche').value = p.niche || '';
  if (MARKET_LANG[p.target_market]) $('market').value = p.target_market;
  switchTab('studio');
}
$('projectsList').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.open) return openProject(b.dataset.open);
  let result;
  if (b.dataset.saveRet) {
    const raw = document.querySelector(`[data-ret="${b.dataset.saveRet}"]`).value;
    const value = raw === '' ? null : Number(raw);
    if (value !== null && !(value >= 0 && value <= 100)) return toast(t('Entre un nombre entre 0 et 100.'));
    result = await supabase.from('projects').update({ retention: value }).eq('id', b.dataset.saveRet);
  } else if (b.dataset.delete) {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('Confirmer la suppression'); return; }
    result = await supabase.from('projects').delete().eq('id', b.dataset.delete);
  } else return;
  if (result.error) { console.error(result.error); return toast(t('L’enregistrement a échoué. Réessaie.')); }
  toast(b.dataset.delete ? t('Projet supprimé.') : t('Rétention enregistrée.'));
  await loadProjects();
});

// Réglages -----------------------------------------------------------------------------
$('saveVoiceBtn').addEventListener('click', async () => {
  const { error } = await supabase.from('profiles').update({ voice_samples: $('voiceSamples').value }).eq('id', user.id);
  toast(error ? t('L’enregistrement a échoué. Réessaie.') : t('Profil de voix enregistré.'));
});
$('saveKeysBtn').addEventListener('click', () => {
  for (const [name, id] of Object.entries(KEYS)) localStorage.setItem(`mb_${user.id}_${name}`, $(id).value.trim());
  toast(t('Clés enregistrées dans ce navigateur.'));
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
  if (error) return toast(t('Mot de passe refusé. Essaie-en un autre.'));
  $('passwordModal').classList.add('hidden');
  toast(t('Mot de passe changé.'));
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
    || (back.has('access_token') || back.has('code') ? t('session non enregistrée') : '');
  location.replace(`index.html?${reason ? `echec=${encodeURIComponent(reason)}` : 'connexion=1'}`);
}
else {
  user = session.user;
  $('userEmail').textContent = user.email;
  $('userDisplayName').textContent = user.email.split('@')[0];
  for (const [name, id] of Object.entries(KEYS)) $(id).value = getKey(name);
  $('batchStartDate').value = new Date().toISOString().slice(0, 10);

  await supabase.rpc('claim_pending_license');
  try { await loadProfile(); } catch (e) { console.error(e); toast(t('Ton compte n’a pas pu être chargé. Recharge la page.')); }
  $('voiceSamples').value = profile.voice_samples || '';
  calendar = Array.isArray(profile.calendar_items) ? profile.calendar_items : [];
  renderCalendar();
  await loadProjects();
  // Sans ce fichier ou sans la mise à jour de la base, le reste du site marche quand même.
  try {
    coach = await (await import('./coach.js')).initCoach({
      supabase, userId: user.id, toast, switchTab, loadStats,
      data: () => ({ projects, activity, dubs, goal: weeklyGoal, free: !isPaid(), trials: 3 - profile.free_generations_used }),
      setGoal: (n) => { weeklyGoal = n; },
      changed: renderAdapt,
    });
  } catch (e) { console.error(e); }
  try { brand = await (await import('./brand.js')).initBrand({ supabase, userId: user.id, toast, changed: updateVideoCard }); } catch (e) { console.error(e); }
  renderAdapt();
  updateVideoCard();
  let drafted = false;
  try { drafted = restoreDraft(); } catch (e) { console.error(e); }
  switchTab(projects.length && !drafted ? 'dashboard' : 'studio');
  loadVoices();

  // Offre choisie avant l'inscription : on reprend le paiement.
  const plan = localStorage.getItem('mb_pending_plan');
  localStorage.removeItem('mb_pending_plan');
  if (params.get('checkout') === 'success') {
    history.replaceState(null, '', 'app.html');
    toast(t('Merci ! Ton offre s’active dans quelques secondes.'));
    for (const wait of [2000, 4000, 8000]) { await new Promise((r) => setTimeout(r, wait)); await loadProfile().catch(console.error); }
    loadVoices();
  } else if (plan) {
    try { location.href = (await callFunction('create-checkout-session', { plan })).url; } catch (e) { toast(e.message); }
  } else if ($('passwordModal').classList.contains('hidden')) {
    coach?.welcome(); // première connexion
  }
}
