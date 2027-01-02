// Questionnaire de première connexion, analyse de la régularité, plan sur 7 jours et bilan de la semaine.
// Tout est calculé ici, à partir des réponses : aucun appel à Gemini, aucun essai ni crédit utilisé.

import { t, count as plural, pick, num, LANG, LOCALE } from './i18n.js';

const $ = (id) => document.getElementById(id);

// Questions ----------------------------------------------------------------------
// Chaque réponse est [valeur, texte]. Une question avec « when » n'est posée que si elle a un sens.
const posts = (a) => a.perDay > 0;
export const QUESTIONS = [
  { id: 'perDay', text: t('Les jours où tu publies, combien de vidéos postes-tu ?'), options: [[0, t('Je ne publie pas encore')], [1, t('1 vidéo')], [2, t('2 vidéos')], [3, t('3 vidéos ou plus')]] },
  { id: 'days', when: posts, text: t('Ces 7 derniers jours, combien de jours as-tu publié ?'), options: [[0, t('Aucun')], [1.5, t('1 ou 2 jours')], [3.5, t('3 ou 4 jours')], [5.5, t('5 ou 6 jours')], [7, t('Tous les jours')]] },
  { id: 'gap', when: posts, text: t('Ces 30 derniers jours, quelle a été ta plus longue pause sans publier ?'), options: [[1, t('1 ou 2 jours')], [2, t('3 à 6 jours')], [3, t('1 à 2 semaines')], [4, t('Plus de 2 semaines')]] },
  { id: 'stock', text: t('Combien de vidéos prêtes à publier as-tu d’avance ?'), options: [[0, t('Aucune')], [1, t('1 ou 2')], [3, t('3 à 6')], [7, t('7 ou plus')]] },
  { id: 'time', text: t('Combien de temps te prend une vidéo, de l’idée à la publication ?'), options: [[0.5, t('Moins de 30 minutes')], [1, t('30 minutes à 1 heure')], [2, t('1 à 3 heures')], [4, t('Plus de 3 heures')]] },
  { id: 'hours', text: t('Combien de temps peux-tu y consacrer chaque semaine ?'), options: [[1.5, t('Moins de 2 heures')], [3, t('2 à 4 heures')], [7, t('5 à 9 heures')], [12, t('10 heures ou plus')]] },
  { id: 'wish', text: t('Combien de vidéos aimerais-tu publier par semaine ?'), options: [[2, t('2 par semaine')], [3, t('3 par semaine')], [5, t('5 par semaine')], [7, t('1 par jour')], [14, t('2 par jour')], [21, t('3 par jour')]] },
  { id: 'blocker', text: t('Qu’est-ce qui te freine le plus ?'), options: [['ideas', t('Trouver des idées')], ['script', t('Écrire le script')], ['film', t('Filmer et monter')], ['time', t('Le manque de temps')], ['drive', t('La motivation ou la peur de publier')], ['results', t('Peu de résultats, je me décourage')]] },
];
const asked = (a) => QUESTIONS.filter((q) => !q.when || q.when(a));
const label = (a, id) => QUESTIONS.find((q) => q.id === id).options.find(([v]) => v === a[id])?.[1].toLocaleLowerCase(LANG === 'de' ? [] : LOCALE);
const wishText = (a) => ({ 2: t('2 vidéos par semaine'), 3: t('3 vidéos par semaine'), 5: t('5 vidéos par semaine'), 7: t('1 vidéo par jour'), 14: t('2 vidéos par jour'), 21: t('3 vidéos par jour') }[a.wish]);
/** Les réponses lues dans la base ne servent que si elles correspondent toutes aux questions. */
export const isComplete = (a) => Boolean(a) && asked(a).every((q) => q.options.some(([v]) => v === a[q.id]));

// Scripts adaptés -------------------------------------------------------------------
const GUIDES = {
  ideas: { ideas: t('angles faciles à décliner') },
  script: { script: t('phrases prêtes à dire'), ideas: t('sujets faciles à raconter') },
  film: { script: t('peu de plans, un seul lieu'), ideas: t('tournables dans un seul lieu') },
  time: { script: t('faisable en une prise'), ideas: t('faisables en une prise') },
  drive: { script: t('ton simple, facile à assumer'), ideas: t('sujets faciles à assumer') },
  results: { script: t('3 types d’accroches différents'), ideas: t('problèmes précis de ton public') },
};
const CAMERA = { face: t('face caméra'), noface: t('sans montrer ton visage') };
/** Ce que le studio demande à l'écriture, et sa version lisible par le client. */
export function scriptGuide(a, face) {
  const short = a.blocker === 'time' || a.hours < 2 || a.time > 3; // peu de temps par semaine, ou vidéos très longues à faire
  const camera = CAMERA[face];
  return {
    guide: { length: short ? 'short' : 'normal', camera: camera ? face : '', blocker: a.blocker },
    script: [short ? t('20 à 30 secondes') : t('45 à 60 secondes'), camera, GUIDES[a.blocker].script].filter(Boolean).join(' · '),
    ideas: [GUIDES[a.blocker].ideas, camera].filter(Boolean).join(' · '),
  };
}

// Analyse --------------------------------------------------------------------------
const hoursText = (h) => (h < 1 ? t('{0} minutes', Math.round(h * 60)) : t('{0} h', num(h)));

const BLOCKERS = {
  ideas: { title: t('Trouver des idées'), text: t('Le problème vient souvent du moment : chercher une idée le jour même, c’est commencer fatigué. Garde une liste ouverte et note chaque question qu’on te pose. Une idée peut donner 3 vidéos : l’erreur à éviter, la méthode, l’exemple.') },
  script: { title: t('Écrire le script'), text: t('Ne pars pas d’une page blanche. Note ton idée comme tu la dirais à un ami, même mal écrite, puis laisse le studio la mettre en forme. Ton profil de voix l’aide à garder ton ton.'), tab: 'voice', button: t('Remplir mon profil de voix') },
  film: { title: t('Filmer et monter'), text: t('Filme plusieurs vidéos dans la même séance, avec le même décor et la même lumière. Le téléprompteur, dans le Studio, t’évite d’apprendre ton texte. Les jours sans tournage, une vidéo animée peut prendre le relais si tu as des crédits.'), tab: 'studio', button: t('Ouvrir le Studio') },
  time: { title: t('Le manque de temps'), text: t('Bloque un seul créneau fixe dans ta semaine, toujours le même, et fais-y une étape à la fois : tous les scripts, puis tous les tournages. Changer de tâche à chaque vidéo coûte plus de temps que la vidéo elle-même.') },
  drive: { title: t('La motivation ou la peur de publier'), text: t('Vise petit et fixe l’heure à l’avance : publier doit être un rendez-vous, pas une décision à reprendre chaque jour. Ta première version n’a pas besoin d’être parfaite, elle a besoin d’exister.') },
  results: { title: t('Peu de résultats'), text: t('Juge une série de 10 vidéos, pas une seule. Ne change qu’une chose à la fois, en commençant par l’accroche. Note la rétention de chaque vidéo publiée : le tableau de bord te montrera quelles accroches retiennent le mieux.'), tab: 'projects', button: t('Noter ma rétention') },
};

/** Transforme les réponses en note, explications et objectif. Ne dépend de rien d'autre. */
export function analyse(input) {
  const posting = input.perDay > 0;
  // Rien publié depuis 7 jours : la pause est d'au moins une semaine, quoi que dise l'autre réponse.
  const a = posting && !input.days ? { ...input, gap: Math.max(3, input.gap) } : input;
  const days = posting ? a.days : 0;
  const volume = Math.round(a.perDay * days); // vidéos par semaine aujourd'hui, estimées
  const fits = Math.max(1, Math.floor(a.hours / a.time)); // ce que le temps disponible permet
  const held = posting && a.gap < 3 ? volume : 0; // un rythme coupé par de longues pauses n'est pas un rythme tenu
  const capacity = Math.max(fits, held);
  const step = volume + Math.max(2, Math.ceil(volume * 0.3)); // monter par paliers
  const goal = Math.max(1, Math.min(a.wish, capacity, step));
  const needed = a.wish * a.time;

  const axes = [
    { id: 'frequency', name: t('Fréquence'), points: { 0: 0, 1.5: 8, 3.5: 16, 5.5: 22, 7: 25 }[days],
      text: !posting ? t('Tu ne publies pas encore. C’est le meilleur moment pour prendre un rythme simple, avant d’avoir de mauvaises habitudes.')
        : !days ? t('Tu n’as rien publié ces 7 derniers jours. Le plus utile maintenant est de publier une seule vidéo, pas de tout rattraper.')
          : t('Tu as publié {0}, soit environ {1} dans la semaine. {2}', days === 7 ? t('tous les jours') : t('{0} sur 7', label(a, 'days')), plural(volume, 'vidéo'), days >= 5.5 ? t('La base est solide : il s’agit surtout de la protéger.') : a.perDay > 1 ? t('Quand tu publies, tu en mets plusieurs le même jour. Étale-les : une par jour remplit mieux ta semaine, sans travail en plus.') : t('Ajoute un seul jour fixe avant de penser à en publier plusieurs par jour.')) },
    { id: 'steady', name: t('Constance'), points: posting ? { 1: 25, 2: 17, 3: 7, 4: 0 }[a.gap] : 0,
      text: !posting ? t('Impossible à mesurer pour le moment. Elle se construira avec tes deux premières semaines.')
        : a.gap === 1 ? t('Tes pauses ne dépassent pas 1 ou 2 jours. C’est ta vraie force : ne la sacrifie pas pour publier plus.')
          : a.gap === 2 ? t('Tu t’arrêtes parfois 3 à 6 jours. Une ou deux vidéos en réserve suffisent à couvrir ces trous.')
            : t('Ta plus longue pause est de {0}. {1} Un rythme plus bas mais tenu vaut mieux.', label(a, 'gap'), days >= 3.5 ? t('Tu avances par à-coups : de bonnes semaines, puis un arrêt.') : t('Le redémarrage te coûte sans doute plus d’énergie que les vidéos elles-mêmes.')) },
    { id: 'stock', name: t('Avance'), points: { 0: 0, 1: 10, 3: 19, 7: 25 }[a.stock],
      text: a.stock === 0 ? t('Tu n’as aucune vidéo d’avance. Au moindre imprévu, ta publication s’arrête. Commence par en garder une seule de côté.')
        : a.stock === 1 ? t('Tu as 1 ou 2 vidéos d’avance : assez pour un imprévu, pas pour une semaine chargée. Vise 3.')
          : t('Tu as de la réserve. Remplace chaque vidéo que tu publies, pour qu’elle ne fonde pas sans que tu le voies.') },
    { id: 'realism', name: t('Temps réaliste'), points: Math.min(25, Math.round(25 * a.hours / needed)),
      text: t('Publier {0} demande environ {1} par semaine, et tu disposes d’environ {2}. {3}', wishText(a), hoursText(needed), hoursText(a.hours), a.hours >= needed ? t('Ton projet tient dans ton emploi du temps.') : held >= a.wish ? t('Tu y arrives déjà, mais c’est serré. Simplifie une étape pour ne pas t’épuiser.') : t('Avec ta méthode actuelle, ce temps permet plutôt {0}. Gagne du temps sur chaque vidéo avant d’augmenter le nombre.', plural(fits, 'vidéo'))) },
  ];
  const score = axes.reduce((s, x) => s + x.points, 0);
  const weakest = axes.reduce((m, x) => (x.points < m.points ? x : m));
  const strongest = axes.reduce((m, x) => (x.points > m.points ? x : m));

  const profile = !posting ? [t('Prêt à démarrer'), t('Tu pars de zéro, donc tu peux installer le bon rythme dès la première semaine.')]
    : !days || a.gap === 4 ? [t('À relancer'), t('Tu sais publier, mais ton rythme s’est arrêté. L’objectif est de repartir doucement.')]
      : a.gap === 3 || days < 3 ? [t('En dents de scie'), t('Tu publies par périodes. Ce qui te manque n’est pas le travail, c’est un rythme que tu peux tenir.')]
        : a.gap === 1 && days >= 5.5 && a.stock >= 3 ? [t('Solide'), t('Ton rythme tient et tu as de la réserve. Tu peux maintenant travailler la qualité de tes accroches.')]
          : [t('Régulier, mais fragile'), t('Tu publies souvent, mais un imprévu peut encore casser ton rythme.')];

  const reasons = [t('tu aimerais publier {0}', wishText(a)), t('ton temps permet environ {0}', plural(fits, 'vidéo')),
    volume ? t('tu en publies environ {0} aujourd’hui', volume) : t('tu pars de zéro cette semaine')];
  const why = goal === a.wish ? (goal <= held ? t('C’est le rythme que tu as choisi, et tu le tiens déjà.') : t('C’est le rythme que tu as choisi, et il tient dans ton temps disponible.'))
    : goal === capacity && held >= fits ? t('C’est le rythme que tu tiens déjà. Gagne du temps sur chaque vidéo avant d’en publier plus.')
      : goal === capacity ? t('Il est réglé sur ton temps disponible, pour que tu puisses le tenir.')
        : t('C’est un premier palier. Augmente-le quand tu l’auras tenu deux semaines de suite.');
  const priority = {
    frequency: t('Publier à jours fixes'), steady: t('Supprimer les longues pauses'),
    stock: t('Prendre de l’avance'), realism: t('Passer moins de temps par vidéo'),
  }[weakest.id];
  return { score, axes, strongest, weakest, priority, profile, goal, volume, why, reasons, blocker: BLOCKERS[a.blocker] };
}

/** Sept jours concrets. « free » : on ne propose pas ce qui est payant ni plus d'un essai gratuit. */
export function buildPlan(a, { free = false, trials = 3, goal, face } = {}) {
  const { goal: advised, weakest } = analyse(a);
  const plan = Array.from({ length: 7 }, () => []);
  const canWrite = !free || trials > 0;
  const week = Math.min(21, goal || advised); // suit l'objectif si le client l'a changé

  plan[0].push(free
    ? { text: t('Note {0} de vidéos, une phrase chacune. 10 minutes suffisent.', plural(Math.max(3, Math.min(week, 10)), 'idée')) }
    : { text: t('Génère 10 idées et garde les {0} qui te parlent le plus.', Math.max(3, Math.min(week, 10))), tab: 'ideas' });
  plan[0].push(canWrite ? { text: free ? t('Écris le script de la meilleure idée dans le Studio (1 essai gratuit).') : t('Écris le script de la meilleure idée dans le Studio.'), tab: 'studio' }
    : { text: t('Écris toi-même le script de la meilleure idée : une accroche, 3 points, une phrase de fin.') });
  plan[1].push(face === 'noface' ? { text: t('Fais cette vidéo sans te montrer : ta voix, avec des plans de tes mains, d’objets ou de ton écran. Deux prises au maximum.') } : { text: t('Filme cette vidéo avec le téléprompteur : colle ton script dans le Studio, puis lance-le. Deux prises au maximum.'), tab: 'studio' });
  plan[2].push(week > 1 ? { text: t('Écris d’un coup les scripts des prochaines vidéos, sans filmer. Une seule tâche à la fois.') }
    : { text: t('Relis ton accroche à voix haute. Si elle dépasse 3 secondes, raccourcis-la.') });
  plan[3].push({
    ideas: { text: t('Relis les commentaires et messages reçus. Note 3 questions : ce sont 3 vidéos.') },
    script: { text: t('Colle 2 ou 3 textes écrits par toi dans ton profil de voix.'), tab: 'voice' },
    film: { text: t('Prépare un coin de tournage fixe : même place, même lumière, téléphone prêt.') },
    time: { text: t('Chronomètre chaque étape d’une vidéo. La plus longue est celle à simplifier.') },
    drive: { text: t('Choisis ton heure de publication et mets une alarme pour les jours prévus.') },
    results: { text: t('Note la rétention de tes dernières vidéos publiées.'), tab: 'projects' },
  }[a.blocker]);
  plan[4].push({
    frequency: { text: t('Inscris tes jours de publication dans ton agenda, comme des rendez-vous.') },
    steady: { text: t('Prépare une vidéo de secours, simple, à garder pour un jour difficile.') },
    stock: { text: t('Filme deux vidéos dans la même séance et gardes-en une de côté.') },
    realism: { text: t('Fais une vidéo plus simple : un seul plan, un seul message, moins de 30 secondes.') },
  }[weakest.id]);
  plan[6].push({ text: t('Compte tes vidéos publiées et choisis tes sujets de la semaine prochaine. Ton bilan t’attendra lundi.') });

  // Publications réparties sur la semaine. Une semaine à 1 vidéo se termine par elle.
  const perDay = Array(7).fill(0);
  for (let k = 1; k <= week; k++) perDay[Math.ceil((k * 7) / week) - 1]++;
  perDay.forEach((n, i) => { if (n) plan[i].push({ text: t('Publie {0}.', plural(n, 'vidéo')), post: true }); });
  plan.forEach((day) => { if (!day.length) day.push({ text: t('Jour léger : avance d’une étape sur ta prochaine vidéo.') }); });
  return plan;
}

// Dates, toujours dans le fuseau du client --------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const daysBetween = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);

/** Le conseil du bilan, selon ce qui a été publié. « goal » n'est rempli que pour proposer un changement. */
export function weekAdvice({ published, created, goal, metBefore }) {
  if (published >= goal) {
    return metBefore ? { text: t('Objectif tenu deux semaines de suite. Tu peux monter d’une vidéo si tu te sens à l’aise, ou garder ce rythme.'), goal: Math.min(100, goal + 1) }
      : { text: t('Objectif tenu, bravo ! Garde exactement le même rythme cette semaine : tenir compte plus que monter.') };
  }
  if (!published) {
    const text = created ? t('Tu as fait {0} sans rien publier. Choisis-en une et publie-la aujourd’hui, même imparfaite.', plural(created, 'création'))
      : t('Semaine blanche : ça arrive. Ne rattrape rien, publie seulement une vidéo d’ici mercredi.');
    return goal > 1 ? { text, goal: Math.max(1, Math.floor(goal / 2)) } : { text };
  }
  if (published < goal / 2) return { text: t('L’objectif était trop haut pour cette semaine. Baisse-le, tiens-le, puis remonte.'), goal: published + 1 };
  return { text: t('Il manquait {0}. Garde le même objectif et prépare une vidéo d’avance dès aujourd’hui.', plural(goal - published, 'vidéo')) };
}

const activeText = (n) => pick(n, '{0} jour avec de l’activité', '{0} jours avec de l’activité');

// Interface -------------------------------------------------------------------------------
const bar = (value, max, color = '#8b5cf6') => `<div class="w-full rounded-full bg-zinc-800 overflow-hidden" style="height:8px"><div style="height:8px;width:${Math.min(100, Math.max(0, (value / max) * 100))}%;background:${color}"></div></div>`;
const tone = (ratio) => (ratio >= 0.7 ? '#34d399' : ratio >= 0.4 ? '#fbbf24' : '#f87171');
const MAIN = 'px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-sm font-semibold disabled:opacity-60';
const SOFT = 'px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs disabled:opacity-60';

/**
 * ctx : { supabase, userId, toast, switchTab, loadStats, data(), setGoal(n), changed() }
 * data() : { projects, activity, dubs, goal, free, trials }
 */
export async function initCoach(ctx) {
  const dialog = $('coachDialog');
  let state = null;
  let ready = true;
  {
    const { data, error } = await ctx.supabase.from('profiles').select('creator_checkup').eq('id', ctx.userId).maybeSingle();
    if (error) { console.error(error); ready = false; }
    state = data?.creator_checkup ?? null;
  }
  const done = () => isComplete(state?.answers);

  /** Enregistre, et ne change l'écran que si la base a bien accepté. */
  async function save(next, goal) {
    const row = { creator_checkup: next, ...(goal ? { weekly_goal: goal } : {}) };
    const { data, error } = await ctx.supabase.from('profiles').update(row).eq('id', ctx.userId).select('id');
    if (error || !data?.length) { console.error(error || 'Aucun profil modifié'); return false; }
    state = next;
    if (goal) ctx.setGoal(goal);
    renderCard();
    ctx.changed?.();
    return true;
  }

  // Questionnaire
  let answers = {};
  let step = 0;
  let saving = false;
  function renderQuestion() {
    const list = asked(answers);
    const q = list[step];
    const total = answers.perDay === undefined ? QUESTIONS.length : list.length;
    $('coachStep').textContent = t('Question {0} sur {1}', step + 1, total);
    $('coachBar').style.width = `${((step + 1) / total) * 100}%`;
    $('coachIntro').classList.toggle('hidden', step > 0);
    $('coachQuestion').textContent = q.text;
    $('coachOptions').innerHTML = q.options.map(([value, text], i) => {
      const on = answers[q.id] === value;
      return `<button type="button" data-option="${i}" aria-pressed="${on}" class="w-full text-left px-4 py-3 rounded-xl border text-sm ${on ? 'border-violet-500 bg-violet-600/20 text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'}">${text}</button>`;
    }).join('');
    $('coachBack').classList.toggle('hidden', step === 0);
    $('coachError').classList.add('hidden');
    $('coachQuestion').focus();
  }
  function openQuestions() {
    if (!ready) return ctx.toast(t('L’analyse n’est pas encore disponible. Réessaie plus tard.'));
    answers = done() ? { ...state.answers } : {};
    step = 0;
    $('coachLater').textContent = done() ? t('Annuler') : t('Plus tard');
    dialog.showModal();
    renderQuestion();
  }
  async function later() {
    if (saving) return;
    dialog.close();
    if (done() || state?.skippedAt) return;
    // Même si l'enregistrement échoue, le client peut continuer : on lui reproposera la prochaine fois.
    if (await save({ ...state, skippedAt: new Date().toISOString() })) ctx.toast(t('Tu la retrouveras dans « Mon analyse ».'));
  }
  async function finish() {
    saving = true;
    $('coachError').classList.add('hidden');
    const now = new Date();
    const clean = Object.fromEntries(asked(answers).map((q) => [q.id, answers[q.id]]));
    const { score, goal } = analyse(clean);
    const ok = await save({
      answers: clean, doneAt: now.toISOString(), since: state?.since || dayKey(now),
      previousScore: done() ? analyse(state.answers).score : null,
      planStart: dayKey(now), ticks: [], weeks: state?.weeks || {}, score, ...(state?.face ? { face: state.face } : {}),
    }, goal).catch((e) => { console.error(e); return false; });
    saving = false;
    if (!ok) {
      $('coachError').classList.remove('hidden');
      return;
    }
    dialog.close();
    ctx.switchTab('coach');
    window.scrollTo(0, 0);
  }
  $('coachOptions').addEventListener('click', (e) => {
    const button = e.target.closest('[data-option]');
    if (!button || saving) return;
    const q = asked(answers)[step];
    answers[q.id] = q.options[Number(button.dataset.option)][0];
    if (step + 1 < asked(answers).length) { step++; renderQuestion(); } else { renderQuestion(); finish(); }
  });
  $('coachBack').addEventListener('click', () => { if (step && !saving) { step--; renderQuestion(); } });
  $('coachRetry').addEventListener('click', () => { if (!saving) finish(); });
  $('coachLater').addEventListener('click', later);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); later(); });

  // Chiffres réels
  const made = () => { const d = ctx.data(); return [...d.projects, ...d.dubs, ...d.activity.filter((x) => x.kind === 'video')]; };
  const between = (list, from, to) => list.filter((x) => { const t = new Date(x.created_at); return t >= from && t < to; });
  const activeDays = (from, to) => new Set(between([...made(), ...ctx.data().activity.filter((x) => x.kind === 'script')], from, to).map((x) => dayKey(new Date(x.created_at)))).size;
  const meanScore = (from, to) => {
    const list = between(ctx.data().activity.filter((x) => x.score != null), from, to);
    return list.length ? Math.round(list.reduce((s, x) => s + Number(x.score), 0) / list.length) : null;
  };
  const lastWeek = () => { const end = mondayOf(new Date()); return { start: addDays(end, -7), end }; };
  /** Le bilan commence la première semaine qui suit le questionnaire. */
  const reviewReady = () => done() && state.since < dayKey(lastWeek().end);
  const reviewOf = (start) => state.weeks?.[dayKey(start)];

  function planHtml() {
    const d = ctx.data();
    const start = fromKey(state.planStart);
    const today = daysBetween(start, new Date());
    const plan = buildPlan(state.answers, { ...d, face: state.face });
    const ticks = state.ticks || [];
    const over = today > 6;
    return `<div class="p-5 rounded-2xl glass space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="font-semibold">${t('Ton plan sur 7 jours')}</h2><span class="text-xs text-zinc-400">${t('{0} sur 7 faits', ticks.length)}</span></div>
      ${over ? `<div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-sm"><span>${t('Ce plan est terminé.')}</span><button data-coach="replan" class="${SOFT}">${t('Repartir pour 7 jours')}</button></div>` : ''}
      ${plan.map((tasks, i) => `<div class="p-3 rounded-xl border ${i === today ? 'border-violet-500 bg-violet-600/20' : 'border-zinc-800 bg-zinc-950'} flex gap-3">
        <input type="checkbox" data-tick="${i}" ${ticks.includes(i) ? 'checked' : ''} aria-label="${t('Jour {0} fait', i + 1)}" class="accent-violet-500 shrink-0" style="width:20px;height:20px;margin-top:2px" />
        <div class="flex-1 min-w-0 space-y-1 text-sm">
          <p class="text-xs ${i === today ? 'text-violet-300 font-semibold' : 'text-zinc-400'}">${i === today ? t('Aujourd’hui :') + ' ' : ''}${addDays(start, i).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          ${tasks.map((task) => `<p class="${task.post ? 'text-white font-semibold' : 'text-zinc-300'}">${task.text}${task.tab ? ` <button data-go="${task.tab}" class="text-violet-300 underline text-xs">${t('Ouvrir')}</button>` : ''}</p>`).join('')}
        </div></div>`).join('')}</div>`;
  }
  function reviewHtml() {
    if (!reviewReady()) return '';
    const { start, end } = lastWeek();
    const before = addDays(start, -7);
    const saved = reviewOf(start);
    const created = between(made(), start, end).length;
    const score = meanScore(start, end), old = meanScore(before, start);
    const range = t('du {0} au {1}', start.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }), addDays(end, -1).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }));
    let result = '';
    if (saved) {
      const past = reviewOf(before);
      const advice = weekAdvice({ published: saved.published, created, goal: saved.goal, metBefore: Boolean(past) && past.published >= past.goal });
      result = `<div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2 text-sm">
        <p class="text-white font-semibold">${pick(saved.published, '{0} vidéo publiée pour un objectif de {1}', '{0} vidéos publiées pour un objectif de {1}', saved.goal)}</p>${bar(saved.published, saved.goal, tone(saved.published / saved.goal))}
        <p class="text-zinc-300">${advice.text}</p>
        ${advice.goal && ctx.data().goal === saved.goal ? `<button data-coach="goal" data-goal="${advice.goal}" class="${SOFT}">${t('Régler mon objectif à {0} par semaine', advice.goal)}</button>` : ''}</div>`;
    }
    const history = Object.entries(state.weeks || {}).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 4);
    return `<div class="p-5 rounded-2xl glass space-y-3">
      <div><h2 class="font-semibold">${t('Bilan de la semaine')}</h2><p class="text-xs text-zinc-400">${range}</p></div>
      <p class="text-sm text-zinc-300">${[t('Dans le studio : {0}, {1}.', plural(created, 'création'), activeText(activeDays(start, end))), score !== null && t('Note moyenne des accroches : {0}/100.', score), score !== null && old !== null && t('La semaine d’avant : {0}/100.', old)].filter(Boolean).join(' ')}</p>
      ${result}
      <form data-review class="flex flex-wrap items-center gap-2 text-sm">
        <label for="reviewInput" class="text-zinc-300">${t('Combien de vidéos as-tu publiées cette semaine-là ?')}</label>
        <input id="reviewInput" type="number" min="0" max="200" step="1" required inputmode="numeric" value="${saved ? Number(saved.published) : ''}" class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800" style="width:5rem" />
        <button class="${saved ? SOFT : MAIN}">${saved ? t('Corriger') : t('Voir mon bilan')}</button></form>
      ${history.length > 1 ? `<div class="space-y-2 pt-2"><p class="text-xs text-zinc-400">${t('Tes dernières semaines')}</p>${history.map(([key, w]) => `<div class="space-y-1 text-xs text-zinc-300"><div class="flex justify-between gap-2"><span>${t('Semaine du {0}', fromKey(key).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }))}</span><span>${t('{0} sur {1}', Number(w.published), Number(w.goal))}</span></div>${bar(w.published, w.goal, tone(w.published / w.goal))}</div>`).join('')}</div>` : ''}</div>`;
  }
  function realHtml() {
    const now = new Date();
    const from = addDays(now, -27), to = addDays(now, 1);
    const total = between(made(), from, to).length;
    const active = activeDays(from, to);
    if (!active) return '';
    return `<div class="p-5 rounded-2xl glass space-y-2"><h2 class="font-semibold">${t('Ce que le studio a enregistré')}</h2>
      <p class="text-sm text-zinc-300">${t('Ces 28 derniers jours : {0} et {1}, soit environ {2} par semaine.', plural(total, 'création'), activeText(active), num(total / 4, { maximumFractionDigits: 1 }))}</p>
      <p class="text-xs text-zinc-500">${t('Le studio ne voit pas ce que tu publies sur tes réseaux. C’est pour cela que le bilan te le demande.')}</p></div>`;
  }
  function render() {
    const box = $('coachContent');
    if (!ready) { box.innerHTML = `<p class="text-sm text-zinc-400">${t('L’analyse n’est pas encore disponible. Réessaie plus tard.')}</p>`; return; }
    if (!done()) {
      box.innerHTML = `<div class="p-6 rounded-2xl glass space-y-4"><h2 class="text-lg font-bold">${t('Où en est ta régularité ?')}</h2>
        <p class="text-sm text-zinc-300">${t('Réponds à {0} questions au maximum, en une minute environ. Tu reçois une analyse de ton rythme, un plan sur 7 jours et un objectif adapté à ton temps.', QUESTIONS.length)}</p>
        <p class="text-xs text-zinc-400">${t('Gratuit : aucun essai ni crédit n’est utilisé.')}</p>
        <button data-coach="start" class="${MAIN}">${t('Commencer')}</button></div>`;
      return;
    }
    const r = analyse(state.answers);
    const goal = ctx.data().goal;
    const diff = state.previousScore == null ? null : r.score - state.previousScore;
    const main = `<div class="p-5 rounded-2xl glass space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex-1" style="min-width:200px"><p class="text-xs text-zinc-400">${t('Ton profil')}</p><h2 class="text-xl font-bold">${r.profile[0]}</h2></div>
          <div><p class="text-xs text-zinc-400">${t('Régularité')}</p><p class="text-3xl font-extrabold">${r.score}<span class="text-sm text-zinc-400 font-normal">/100</span></p></div>
        </div>
        <p class="text-sm text-zinc-300">${r.profile[1]}</p>
        ${diff === null ? '' : `<p class="text-xs text-zinc-400">${diff ? t('{0} points par rapport à ton analyse précédente.', diff > 0 ? `+${diff}` : `−${-diff}`) : t('Même note que dans ton analyse précédente.')}</p>`}
        <div class="grid sm:grid-cols-2 gap-3 text-sm">
          <div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800"><p class="text-xs text-zinc-400">${t('Ton point fort')}</p><p class="font-semibold">${r.strongest.points >= 10 ? r.strongest.name : t('À construire, et c’est normal')}</p></div>
          <div class="p-3 rounded-xl bg-zinc-950 border border-zinc-800"><p class="text-xs text-zinc-400">${t('Ta priorité')}</p><p class="font-semibold">${r.weakest.points >= 22 ? t('Garder ce rythme') : r.priority}</p></div>
        </div></div>`;
    const target = `<div class="p-5 rounded-2xl glass space-y-2"><h2 class="font-semibold">${t('Ton objectif : {0} par semaine', plural(goal, 'création'))}</h2>
        ${goal === r.goal ? `<p class="text-sm text-zinc-300">${r.why}</p>` : `<p class="text-sm text-zinc-300">${t('Tu l’as changé depuis l’analyse, qui proposait {0}.', r.goal)}</p>`}
        <p class="text-xs text-zinc-400">${t('Le calcul : {0}. Une vidéo publiée compte pour une création. Tu peux modifier l’objectif dans le tableau de bord.', r.reasons.join(', '))}</p></div>`;
    const details = `<div class="p-5 rounded-2xl glass space-y-5"><h2 class="font-semibold">${t('Ton analyse en détail')}</h2>
        ${r.axes.map((x) => `<div class="space-y-2"><div class="flex justify-between gap-2 text-sm"><strong>${x.name}</strong><span class="text-zinc-400">${x.points}/25</span></div>${bar(x.points, 25, tone(x.points / 25))}<p class="text-sm text-zinc-300">${x.text}</p></div>`).join('')}
        <div class="space-y-2 pt-4 border-t border-zinc-800"><h3 class="text-sm font-semibold">${t('Ton frein : {0}', r.blocker.title)}</h3><p class="text-sm text-zinc-300">${r.blocker.text}</p>
        ${r.blocker.tab ? `<button data-go="${r.blocker.tab}" class="${SOFT}">${r.blocker.button}</button>` : ''}</div></div>`;
    const date = new Date(state.doneAt).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
    box.innerHTML = `${reviewHtml()}${main}${target}${planHtml()}${details}${realHtml()}
      <div class="flex flex-wrap items-center justify-between gap-3"><p class="text-xs text-zinc-500 flex-1" style="min-width:200px">${t('Analyse du {0}, calculée à partir de tes réponses. Elle t’aide à tenir un rythme. Elle ne garantit ni vues ni revenus.', date)}</p>
      <button data-coach="start" class="${SOFT}">${t('Refaire le questionnaire')}</button></div>`;
  }
  /** Le rappel du tableau de bord : une seule chose à faire à la fois. */
  function renderCard() {
    const card = $('coachCard');
    let text = '', button = t('Ouvrir');
    if (ready && !done()) { text = t('🧭 Fais analyser ta régularité : une minute, sans utiliser d’essai.'); button = t('Commencer'); }
    else if (ready && reviewReady() && !reviewOf(lastWeek().start)) { text = t('🧭 Ton bilan de la semaine dernière est prêt.'); button = t('Voir'); }
    else if (ready) {
      const today = daysBetween(fromKey(state.planStart), new Date());
      if (today >= 0 && today < 7 && !(state.ticks || []).includes(today)) text = t('🧭 Jour {0} sur 7 : {1}', today + 1, buildPlan(state.answers, { ...ctx.data(), face: state.face })[today].map((t) => t.text).join(' '));
    }
    card.classList.toggle('hidden', !text);
    $('coachCardText').textContent = text;
    $('coachCardBtn').textContent = button;
  }
  $('coachCardBtn').addEventListener('click', () => (done() ? ctx.switchTab('coach') : openQuestions()));

  $('coachContent').addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.go) return ctx.switchTab(button.dataset.go);
    const action = button.dataset.coach;
    if (action === 'start') return openQuestions();
    if (action !== 'replan' && action !== 'goal') return;
    button.disabled = true;
    const ok = action === 'replan' ? await save({ ...state, planStart: dayKey(new Date()), ticks: [] }) : await save(state, Number(button.dataset.goal));
    ctx.toast(!ok ? t('L’enregistrement a échoué. Réessaie.') : action === 'replan' ? t('Nouveau plan lancé.') : t('Objectif enregistré.'));
    render();
  });
  $('coachContent').addEventListener('change', async (e) => {
    if (e.target.dataset.tick === undefined) return;
    const i = Number(e.target.dataset.tick);
    const ticks = (state.ticks || []).filter((x) => x !== i);
    if (e.target.checked) ticks.push(i);
    document.querySelectorAll('[data-tick]').forEach((box) => { box.disabled = true; }); // un enregistrement à la fois
    if (!await save({ ...state, ticks })) ctx.toast(t('L’enregistrement a échoué. Réessaie.'));
    render();
    document.querySelector(`[data-tick="${i}"]`)?.focus();
  });
  $('coachContent').addEventListener('submit', async (e) => {
    e.preventDefault();
    const published = Number($('reviewInput').value);
    if (!Number.isInteger(published) || published < 0 || published > 200) return ctx.toast(t('Entre un nombre entre 0 et 200.'));
    const { start } = lastWeek();
    const weeks = { ...state.weeks, [dayKey(start)]: { published, goal: reviewOf(start)?.goal ?? ctx.data().goal } };
    for (const old of Object.keys(weeks).sort().slice(0, -12)) delete weeks[old]; // 12 semaines gardées
    if (!await save({ ...state, weeks })) ctx.toast(t('L’enregistrement a échoué. Réessaie.'));
    render();
  });

  return {
    async open() {
      render();
      await ctx.loadStats();
      if (document.activeElement?.id !== 'reviewInput') render(); // ne pas effacer une saisie en cours
    },
    refresh: renderCard,
    /** Les consignes d'écriture tirées des réponses, ou null sans questionnaire. */
    guide: () => (done() ? { ...scriptGuide(state.answers, state.face), face: state.face || '' } : null),
    setFace: (face) => save({ ...state, face }),
    /** Première connexion : le questionnaire s'ouvre une seule fois. */
    welcome() { if (ready && !done() && !state?.skippedAt) openQuestions(); },
  };
}
