// Traduction du site. Le texte français sert de clé : un texte sans traduction reste en français.
const state = window.mbLang || { lang: 'fr', langs: ['fr'], ready: Promise.resolve({}) };
const clean = (s) => s.replace(/['’]/g, '’').replace(/\s+/g, ' ').trim();
const dict = new Map(Object.entries(await state.ready));
export const LANG = state.lang;
export const LOCALE = { fr: 'fr-FR', en: 'en-US', de: 'de-DE', es: 'es-MX', pt: 'pt-BR', ja: 'ja-JP', ko: 'ko-KR' }[LANG];
const NAMES = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', pt: 'Português', ja: '日本語', ko: '한국어' };

/** Traduit un texte. {0}, {1}... sont remplacés par les valeurs données. */
export function t(text, ...values) {
  const source = String(text ?? ''), found = dict.get(clean(source));
  const s = found === undefined ? source : /^\s*/.exec(source)[0] + found + /\s*$/.exec(source)[0];
  return values.length ? s.replace(/\{(\d)\}/g, (m, i) => values[i] ?? m) : s;
}
const rule = new Intl.PluralRules(LOCALE);
/** Singulier ou pluriel, selon les règles de la langue. Le nombre est {0}. */
export const pick = (n, one, many, ...values) => t(rule.select(Number(n)) === 'one' ? one : many, num(n), ...values);
/** « 3 vidéos » */
export const count = (n, word) => pick(n, `{0} ${word}`, `{0} ${word}s`);
export const num = (n, options) => Number(n).toLocaleString(LOCALE, options);

/** Traduit une partie de la page. data-t : le contenu est traduit d'un bloc, balises comprises. */
export function translate(root) {
  if (LANG === 'fr') return;
  root.querySelectorAll('[data-t]').forEach((n) => { n.innerHTML = t(n.innerHTML); });
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.trim() || /^(SCRIPT|STYLE)$/.test(node.parentNode.nodeName)) continue;
    node.data = t(node.data);
  }
  for (const name of ['placeholder', 'aria-label', 'alt', 'content']) {
    root.querySelectorAll(`[${name}]`).forEach((n) => n.setAttribute(name, t(n.getAttribute(name))));
  }
}

let beforeSwitch = () => true;
/** L'application garde le travail en cours avant de changer de langue, ou refuse pendant une création. */
export const onSwitch = (fn) => { beforeSwitch = fn; };
function switchTo(lang) {
  if (!beforeSwitch()) return false;
  try { localStorage.setItem('mb_lang', lang); } catch { /* stockage bloqué : le lien suffit */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', lang);
  for (const old of ['echec', 'connexion', 'error', 'error_description', 'checkout']) url.searchParams.delete(old);
  // Une ancre seule ne recharge pas la page : « lang » a changé, donc elle est bien rechargée.
  if (url.href === location.href) location.reload(); else location.replace(url);
  return true;
}
/** Le bouton de langue, dans chaque élément data-langue. */
document.querySelectorAll('[data-langue]').forEach((box) => {
  box.style.cssText += ';position:relative;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 10px;border-radius:8px;border:1px solid #3f3f46;color:#e4e4e7;font-size:13px;white-space:nowrap';
  box.innerHTML = `<span aria-hidden="true">🌐 ${box.dataset.langue === 'court' ? LANG.toUpperCase() : NAMES[LANG]}</span>
    <select aria-label="Langue / Language" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px;color:#111;background:#fff">${state.langs.map((l) => `<option value="${l}" lang="${l}"${l === LANG ? ' selected' : ''}>${NAMES[l]}</option>`).join('')}</select>`;
  const select = box.querySelector('select');
  select.addEventListener('focus', () => { box.style.outline = '2px solid #a78bfa'; });
  select.addEventListener('blur', () => { box.style.outline = ''; });
  select.addEventListener('change', () => { if (!switchTo(select.value)) select.value = LANG; });
});
translate(document.documentElement);
state.show?.();
