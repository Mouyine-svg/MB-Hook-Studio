// Style de marque : couleurs, police et logo repris dans les vidéos animées.
// Tout se règle dans le navigateur. Sans réglage, les vidéos gardent leur style automatique.

import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const FONTS = { moderne: t('Moderne'), impact: 'Impact', elegante: t('Élégante'), ronde: t('Ronde'), pinceau: t('Pinceau') };
const DEFAULT = { background: '#12101f', primary: '#8b5cf6', accent: '#fde047' };
const COLORS = { brandBackground: 'background', brandPrimary: 'primary', brandAccent: 'accent' };
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const LOGO = { width: 504, height: 120, maxChars: 280_000 };

/** Le style lu dans la base, ou null s'il n'y a rien à appliquer. Rien d'autre que ces valeurs n'est utilisé. */
export function cleanBrand(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw.colors;
  const brand = {
    colors: c && Object.keys(DEFAULT).every((k) => isHex(c[k])) ? { background: c.background, primary: c.primary, accent: c.accent } : null,
    font: Object.hasOwn(FONTS, raw.font) ? raw.font : 'moderne',
    logo: typeof raw.logo === 'string' && raw.logo.length <= LOGO.maxChars && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw.logo) ? raw.logo : null,
    logoCard: raw.logoCard === true,
  };
  return brand.colors || brand.logo || brand.font !== 'moderne' ? brand : null;
}

function mix(a, b, part) {
  const at = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(at(a, i) * (1 - part) + at(b, i) * part).toString(16).padStart(2, '0')).join('')}`;
}
/** Les 4 couleurs d'une vidéo, à partir des 3 choisies. Null : couleurs adaptées au sujet. */
export const brandPalette = (brand) => (brand?.colors ? { ...brand.colors, background2: mix(brand.colors.background, brand.colors.primary, 0.22) } : null);

/** Réduit le logo et retire ses bords transparents. Un SVG devient une simple image. */
async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new Error(t('Image illisible. Essaie avec un fichier PNG ou JPG.')); }
    if (!img.naturalWidth || !img.naturalHeight) throw new Error(t('Ce fichier n’a pas de taille. Exporte ton logo en PNG.'));
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const full = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = full.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] < 12) continue;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) throw new Error(t('Ce logo est entièrement transparent.'));
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const s = Math.min(1, LOGO.width / cw, LOGO.height / ch);
    const out = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(cw * s)), height: Math.max(1, Math.round(ch * s)) });
    const octx = out.getContext('2d');
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(full, x0, y0, cw, ch, 0, 0, out.width, out.height);
    const data = out.toDataURL('image/png');
    if (data.length > LOGO.maxChars) throw new Error(t('Ce logo est trop lourd. Choisis une version plus simple, avec moins de détails.'));
    return data;
  } finally { URL.revokeObjectURL(url); }
}

/** ctx : { supabase, userId, toast, changed() } */
export async function initBrand(ctx) {
  const { data, error } = await ctx.supabase.from('profiles').select('brand_style').eq('id', ctx.userId).maybeSingle();
  if (error) throw error;
  let saved = cleanBrand(data?.brand_style);
  let logo = null;
  let dirty = false;

  function fill() {
    const colors = saved?.colors;
    $('brandOwnColors').checked = Boolean(colors);
    for (const [id, key] of Object.entries(COLORS)) $(id).value = (colors || DEFAULT)[key];
    document.querySelector(`input[name="brandFont"][value="${saved?.font || 'moderne'}"]`).checked = true;
    logo = saved?.logo || null;
    $('brandLogoCard').checked = Boolean(saved?.logoCard);
    dirty = false;
    refresh();
  }
  const read = () => cleanBrand({
    colors: $('brandOwnColors').checked ? Object.fromEntries(Object.entries(COLORS).map(([id, key]) => [key, $(id).value])) : null,
    font: document.querySelector('input[name="brandFont"]:checked').value,
    logo, logoCard: Boolean(logo) && $('brandLogoCard').checked,
  });
  let turn = 0;
  async function refresh() {
    $('brandColors').classList.toggle('hidden', !$('brandOwnColors').checked);
    $('brandLogoOptions').classList.toggle('hidden', !logo);
    $('brandReset').classList.toggle('hidden', !saved);
    if (logo) $('brandLogoImage').src = logo; else $('brandLogoImage').removeAttribute('src');
    if ($('tab-brand').classList.contains('hidden')) return; // l'aperçu se prépare à l'ouverture de l'onglet
    const mine = ++turn;
    const brand = read();
    try {
      const { drawPreview } = await import('./video.js');
      await drawPreview($('brandPreview'), { ...brand, palette: brandPalette(brand) }, () => mine === turn);
    } catch (e) { console.error(e); }
  }
  async function save(next) {
    const { data: rows, error: failed } = await ctx.supabase.from('profiles').update({ brand_style: next }).eq('id', ctx.userId).select('id');
    if (failed || !rows?.length) { console.error(failed || 'Aucun profil modifié'); ctx.toast(t('L’enregistrement a échoué. Réessaie.')); return false; }
    saved = next;
    fill();
    ctx.changed();
    return true;
  }

  $('brandFonts').innerHTML = Object.entries(FONTS).map(([value, name]) => `<label class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm flex items-center gap-2"><input type="radio" name="brandFont" value="${value}" class="accent-violet-500" />${name}</label>`).join('');
  $('brandForm').addEventListener('input', (e) => { if (e.target.id !== 'brandLogo') { dirty = true; refresh(); } });
  $('brandLogo').addEventListener('change', async () => {
    const file = $('brandLogo').files[0];
    $('brandLogo').value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return ctx.toast(t('Ce fichier dépasse 10 Mo.'));
    try { logo = await readLogo(file); dirty = true; refresh(); } catch (e) { console.error(e); ctx.toast(e.message); }
  });
  $('brandLogoRemove').addEventListener('click', () => { logo = null; $('brandLogoCard').checked = false; dirty = true; refresh(); });
  $('brandForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('brandSave').disabled = true;
    if (await save(read())) ctx.toast(t('Style enregistré. Tes prochaines vidéos animées l’utiliseront.'));
    $('brandSave').disabled = false;
  });
  $('brandReset').addEventListener('click', async () => {
    $('brandReset').disabled = true;
    if (await save(null)) ctx.toast(t('Tes vidéos reprennent le style automatique.'));
    $('brandReset').disabled = false;
  });
  $('brandContent').classList.remove('hidden');
  $('brandMissing').classList.add('hidden');
  fill();

  return {
    open() { if (dirty) refresh(); else fill(); },
    /** Le style enregistré, prêt pour le montage, ou null. */
    get: () => (saved ? { ...saved, palette: brandPalette(saved) } : null),
  };
}
