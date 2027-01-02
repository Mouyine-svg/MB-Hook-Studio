// Choisit la langue avant l'affichage : le lien (?lang=en), puis le dernier choix, puis la langue de l'appareil.
// Les textes sont dans langue-en.json, langue-de.json, etc. Le français est écrit dans les pages.
(function () {
  var langs = ['fr', 'en', 'de', 'es', 'pt', 'ja', 'ko'];
  var root = document.documentElement;
  var known = function (v) { v = String(v || '').slice(0, 2).toLowerCase(); return langs.indexOf(v) < 0 ? '' : v; };
  var saved = '';
  var asked = known(new URLSearchParams(location.search).get('lang'));
  try { if (asked) localStorage.setItem('mb_lang', asked); saved = known(localStorage.getItem('mb_lang')); } catch (e) { /* stockage bloqué */ }
  var device = (navigator.languages || [navigator.language]).map(known).filter(Boolean)[0];
  // Les moteurs de recherche lisent la page en français. Un visiteur d'une autre langue la voit en anglais.
  var robot = /bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent);
  var lang = asked || saved || (robot ? 'fr' : device || 'en');
  root.lang = lang;
  window.mbLang = { lang: lang, langs: langs, ready: Promise.resolve({}) };
  if (lang === 'fr') return;
  // En coréen et en japonais, une ligne ne doit pas couper un mot.
  if (lang === 'ko' || lang === 'ja') {
    var style = document.createElement('style');
    style.textContent = 'body { word-break: ' + (lang === 'ko' ? 'keep-all' : 'auto-phrase') + '; overflow-wrap: anywhere; }';
    document.head.appendChild(style);
  }
  // La page reste cachée un court instant, pour ne pas montrer le français puis le traduire.
  root.style.visibility = 'hidden';
  window.mbLang.show = function () { root.style.visibility = ''; };
  setTimeout(window.mbLang.show, 4000);
  window.mbLang.ready = fetch('/langue-' + lang + '.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('langue ' + r.status); return r.json(); })
    .catch(function (e) { console.error(e); root.lang = window.mbLang.lang = 'fr'; return {}; }); // secours : le français
})();
