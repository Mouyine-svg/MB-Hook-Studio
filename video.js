// Montage de la vidéo animée : tout se passe dans le navigateur, rien n'est envoyé.
// L'outil d'export (video-export.js) est lourd : il n'est lu qu'au premier montage.
import { t } from './i18n.js';
const W = 1080, H = 1920, FPS = 30;
const LAYER = 900; // taille de travail d'un calque, en pixels
const FADE = 0.4; // durée d'une transition, en secondes
const TAIL = 0.6; // petit silence à la fin
// Police du style de marque : [fichier, nom, taille]. Les lettres qu'elle n'a pas viennent de la police habituelle.
const BRAND_FONTS = {
  impact: ['police-impact.woff2', 'MB Impact', 1.12], elegante: ['police-elegante.woff2', 'MB Elegante', 1.05],
  ronde: ['police-ronde.woff2', 'MB Ronde', 1.08], pinceau: ['police-pinceau.woff2', 'MB Pinceau', 1.35],
};
const FONT = '"MB Video", "Segoe UI", system-ui, "Hiragino Sans", "Noto Sans CJK JP", sans-serif';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
const easeInOut = (t) => { const x = clamp(t); return x * x * (3 - 2 * x); };
const backOut = (t) => { const x = clamp(t) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x ** 2; };

// Dessins --------------------------------------------------------------------
const TAGS = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'use', 'symbol']);

/** Ne garde que des formes : ni script, ni image, ni lien vers l'extérieur. */
function cleanNode(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType !== 1) child.remove();
    else if (!TAGS.has(child.localName)) child.remove();
    else cleanNode(child);
  }
  for (const a of [...node.attributes]) {
    const name = a.name.toLowerCase();
    const link = name === 'href' || name === 'xlink:href';
    const badUrl = [...a.value.matchAll(/url\(\s*['"]?([^)]*)/gi)].some((m) => !m[1].startsWith('#'));
    if (name.startsWith('on') || name === 'style' || (link && !a.value.startsWith('#')) || badUrl) node.removeAttribute(a.name);
  }
}

/** Sépare le dessin en calques, chacun avec son animation. */
export function splitLayers(svgText) {
  let doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  // Un dessin mal fermé est illisible en XML : la lecture HTML, plus tolérante, le récupère.
  if (doc.querySelector('parsererror')) {
    const svg = new DOMParser().parseFromString(svgText, 'text/html').querySelector('svg');
    if (!svg) return [];
    doc = { documentElement: svg };
  }
  const root = doc.documentElement;
  if (root.localName !== 'svg') return [];
  cleanNode(root);
  const serialize = (n) => new XMLSerializer().serializeToString(n);
  const children = [...root.children];
  const defs = children.filter((c) => c.localName === 'defs').map(serialize).join('');
  const box = /^[\d\s.,-]+$/.test(root.getAttribute('viewBox') || '') ? root.getAttribute('viewBox') : '0 0 1000 1000';
  return children.filter((c) => c.localName !== 'defs').slice(0, 10).map((c) => ({
    enter: c.getAttribute('data-in') || 'pop',
    loop: c.getAttribute('data-loop') || 'none',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${LAYER}" height="${LAYER}" viewBox="${box}">${defs}${serialize(c)}</svg>`,
  }));
}

async function rasterize(layer) {
  const url = URL.createObjectURL(new Blob([layer.svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: LAYER, height: LAYER });
    canvas.getContext('2d').drawImage(img, 0, 0, LAYER, LAYER);
    // Centre réel du dessin, pour que le calque grandisse et tourne autour de lui-même.
    const n = 60;
    const small = Object.assign(document.createElement('canvas'), { width: n, height: n });
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(canvas, 0, 0, n, n);
    const px = sctx.getImageData(0, 0, n, n).data;
    let x0 = n, x1 = -1, y0 = n, y1 = -1;
    for (let i = 0; i < n * n; i++) {
      if (px[i * 4 + 3] < 20) continue;
      const x = i % n, y = (i / n) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < 0) return null; // calque vide
    return { ...layer, canvas, cx: (x0 + x1 + 1) / 2 / n, cy: (y0 + y1 + 1) / 2 / n };
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

// Calage sur la voix ---------------------------------------------------------
function splitWords(line, lang) {
  if (lang !== 'ja') return line.split(/\s+/).filter(Boolean);
  const parts = [];
  for (const { segment, isWordLike } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(line)) {
    const last = parts.at(-1);
    // Une ponctuation ou une terminaison en hiragana reste avec le mot qui précède : un sous-titre ne commence pas par elle.
    const tail = !isWordLike || (/^[ぁ-んー]+$/.test(segment) && last && !/[、。！？!?」]$/.test(last) && last.length + segment.length <= 9) || /[0-9０-９]$/.test(last ?? '');
    if (tail && last) parts[parts.length - 1] += segment; else parts.push(segment);
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Donne à chaque mot son début et sa fin. Sans repères de la voix, on les estime d'après la longueur. */
export function timeWords(lines, lang, timing, duration) {
  const chars = Array.from(lines.join('\n'));
  let starts, ends;
  if (timing?.characters?.length === chars.length && timing.starts?.length === chars.length && timing.ends?.length === chars.length) {
    ({ starts, ends } = timing);
  } else {
    const weight = chars.map((c) => (c === '\n' ? 5 : /[.!?…。！？]/.test(c) ? 4 : /[,;:、，]/.test(c) ? 3 : 1));
    const total = weight.reduce((a, b) => a + b, 0);
    let t = 0;
    starts = weight.map((w) => { const s = t; t += (w / total) * duration; return s; });
    ends = starts.map((s, i) => s + (weight[i] / total) * duration);
  }
  const words = [];
  let pos = 0;
  lines.forEach((line, index) => {
    const source = Array.from(line);
    let at = 0;
    for (const word of splitWords(line, lang)) {
      const size = Array.from(word).length;
      while (at < source.length && /\s/.test(source[at])) at++;
      words.push({ text: word, line: index, start: starts[pos + at], end: ends[Math.min(pos + at + size, chars.length) - 1] });
      at += size;
    }
    pos += source.length + 1;
  });
  return words;
}

/** Regroupe les mots en sous-titres courts, sans mélanger deux phrases. */
function makeCaptions(words, lang) {
  const max = lang === 'ja' || lang === 'ko' ? 12 : 24;
  const out = [];
  for (const w of words) {
    const last = out.at(-1);
    const size = last ? last.words.reduce((a, x) => a + x.text.length + 1, 0) : 0;
    if (last && last.words[0].line === w.line && last.words.length < 5 && size + w.text.length <= max) last.words.push(w);
    else out.push({ words: [w], start: w.start });
  }
  return out.map((c, i) => ({ ...c, end: out[i + 1]?.start ?? Infinity }));
}

// Dessin d'une image ------------------------------------------------------------
function fitLines(ctx, words, size, maxWidth, maxLines, lang, font) {
  const wrap = (limit, space) => {
    const rows = [];
    for (const word of words) {
      const width = ctx.measureText(word.text).width;
      const row = rows.at(-1);
      if (row && row.width + space + width <= limit) { row.items.push({ word, x: row.width + space, width }); row.width += space + width; }
      else rows.push({ items: [{ word, x: 0, width }], width });
    }
    return rows;
  };
  for (let s = size; ; s -= 4) {
    ctx.font = `800 ${s}px ${font.family}`;
    const space = lang === 'ja' ? 0 : ctx.measureText(' ').width * 1.15; // le japonais s'écrit sans espaces
    let rows = wrap(maxWidth, space);
    if (s > 40 && (rows.length > maxLines || rows.some((r) => r.width > maxWidth))) continue;
    // Équilibre les lignes, pour ne pas laisser un mot seul en bas.
    for (let limit = maxWidth - 30; limit > maxWidth / 3; limit -= 30) {
      const tighter = wrap(limit, space);
      if (tighter.length > rows.length || tighter.some((r) => r.width > limit)) break;
      rows = tighter;
    }
    return { rows, size: s };
  }
}

function drawText(ctx, words, { y, size, maxLines, style, lang, font }) {
  const { rows, size: s } = fitLines(ctx, words, Math.round(size * font.scale), W - 150, maxLines, lang, font);
  const height = s * 1.16;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  rows.forEach((row, r) => row.items.forEach(({ word, x, width }) => {
    const look = style(word);
    if (look.alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= look.alpha;
    ctx.translate(W / 2 - row.width / 2 + x + width / 2, y + (r - (rows.length - 1) / 2) * height + (look.dy || 0));
    ctx.scale(look.scale, look.scale);
    ctx.lineWidth = s * 0.2;
    ctx.strokeStyle = 'rgba(8,6,18,0.9)';
    ctx.strokeText(word.text, 0, 0);
    ctx.fillStyle = look.color;
    ctx.fillText(word.text, 0, 0);
    ctx.restore();
  }));
}

function drawBackground(ctx, palette, t) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, palette.background2);
  g.addColorStop(1, palette.background);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = (x, y, r, color, alpha) => {
    const radial = ctx.createRadialGradient(x, y, 0, x, y, r);
    radial.addColorStop(0, color);
    radial.addColorStop(1, `${color}00`);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W * (0.5 + 0.25 * Math.sin(t * 0.35)), H * (0.46 + 0.05 * Math.cos(t * 0.5)), 820, palette.primary, 0.34);
  glow(W * (0.5 - 0.4 * Math.cos(t * 0.27)), H * 0.92, 640, palette.accent, 0.1);
  ctx.globalAlpha = 1;
}

function drawLayer(ctx, layer, i, count, age, length, t) {
  const gap = Math.min(0.22, (length * 0.45) / count);
  const p = (age - 0.05 - i * gap) / 0.55;
  if (p <= 0) return;
  const size = 940, left = (W - size) / 2, top = 440;
  const cx = left + layer.cx * size, cy = top + layer.cy * size;
  let dx = 0, dy = 0, scale = 1, angle = 0;
  const e = easeOut(p);
  if (layer.enter === 'pop') scale = Math.max(0.01, backOut(p));
  else if (layer.enter === 'rise') dy = (1 - e) * 260;
  else if (layer.enter === 'drop') dy = (backOut(p) - 1) * 300;
  else if (layer.enter === 'left') dx = (e - 1) * 420;
  else if (layer.enter === 'right') dx = (1 - e) * 420;
  const on = clamp(p - 1); // le mouvement continu démarre en douceur
  const phase = t * 2 + i;
  if (layer.loop === 'float') dy += Math.sin(phase) * 13 * on;
  else if (layer.loop === 'pulse') scale *= 1 + Math.sin(phase * 1.6) * 0.03 * on;
  else if (layer.loop === 'sway') angle = Math.sin(phase) * 0.035 * on;
  else if (layer.loop === 'spin') angle = Math.max(0, age - 0.6 - i * gap) * 0.9;
  ctx.save();
  ctx.globalAlpha *= clamp(p * 2.5);
  ctx.translate(cx + dx, cy + dy);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.drawImage(layer.canvas, left - cx, top - cy, size, size);
  ctx.restore();
}

function drawScene(ctx, scene, t, { palette, lang, font, logo }) {
  const age = t - scene.start;
  const length = scene.end - scene.start;
  const k = easeInOut(age / length);
  ctx.save();
  let zoom = 1, shift = 0;
  if (scene.camera === 'zoom_in') zoom = 1 + 0.07 * k;
  else if (scene.camera === 'zoom_out') zoom = 1.07 - 0.07 * k;
  else if (scene.camera === 'pan_left') shift = 28 - 56 * k;
  else if (scene.camera === 'pan_right') shift = 56 * k - 28;
  ctx.translate(W / 2 + shift, 910);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -910);
  scene.layers?.forEach((layer, i) => drawLayer(ctx, layer, i, scene.layers.length, age, length, t));
  ctx.restore();

  const statement = !scene.layers?.length;
  const words = splitWords(scene.headline, lang).map((text, i) => ({ text, i }));
  if (!words.length) return;
  drawText(ctx, words, {
    // Le titre descend un peu pour laisser sa place au logo.
    y: statement ? 860 : logo ? 350 : 310, size: statement ? 190 : logo ? 92 : 104, maxLines: statement ? 5 : 2, lang, font,
    style: ({ i }) => {
      const p = (age - 0.1 - i * (statement ? 0.16 : 0.07)) / 0.4;
      return { alpha: clamp(p * 3), scale: Math.max(0.01, backOut(p)), color: statement && i % 2 ? palette.text : '#ffffff' };
    },
  });
}

/** Le logo, en haut au centre, fixe pendant toute la vidéo. */
function drawLogo(ctx, { image, card }) {
  const k = Math.min(420 / image.naturalWidth, 100 / image.naturalHeight);
  const w = image.naturalWidth * k, h = image.naturalHeight * k;
  const x = (W - w) / 2, y = 190 - h / 2;
  if (card) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(x - 24, y - 14, w + 48, h + 28, 24);
    ctx.fill();
  }
  ctx.drawImage(image, x, y, w, h);
}

function drawFrame(ctx, video, t) {
  const { scenes, palette, captions, lang, font, logo } = video;
  drawBackground(ctx, palette, t);
  const i = Math.max(0, scenes.findLastIndex((s) => t >= s.start));
  const scene = scenes[i], before = scenes[i - 1];
  const p = before && scene.transition !== 'cut' ? easeInOut((t - scene.start) / FADE) : 1;
  const layer = (s, alpha, dx, zoom) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2 + dx, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-W / 2, -H / 2);
    drawScene(ctx, s, t, video);
    ctx.restore();
  };
  if (p < 1) {
    if (scene.transition === 'slide') { layer(before, 1 - p, -W * p, 1); layer(scene, 1, W * (1 - p), 1); }
    else if (scene.transition === 'zoom') { layer(before, 1 - p, 0, 1 + 0.5 * p); layer(scene, p, 0, 0.7 + 0.3 * p); }
    else { layer(before, 1 - p, 0, 1); layer(scene, p, 0, 1); }
  } else layer(scene, 1, 0, 1);

  if (logo) drawLogo(ctx, logo);
  const caption = captions.find((c) => t >= c.start && t < c.end);
  if (caption) {
    const pop = backOut((t - caption.start) / 0.18);
    drawText(ctx, caption.words, {
      y: 1490, size: 80, maxLines: 1, lang, font,
      style: (w) => {
        const next = caption.words[caption.words.indexOf(w) + 1];
        const active = t >= w.start && t < (next?.start ?? Infinity);
        return { alpha: 1, scale: (0.9 + 0.1 * pop) * (active ? 1.03 : 1), color: active ? palette.text : '#ffffff' };
      },
    });
  }
}

// Style de marque -----------------------------------------------------------------
/** Éclaircit une couleur trop sombre pour être lue dans son contour noir. */
function readable(hex) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (c) => c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let part = 0; ; part += 0.05) {
    const c = rgb.map((v) => Math.round(v + (255 - v) * Math.min(1, part)));
    if (light(c) >= 0.32 || part >= 1) return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
}
/** Couleurs, police et logo de la vidéo. Sans style de marque : ceux d'origine. */
async function makeLook(palette, brand) {
  const colors = brand?.palette || palette;
  const look = { palette: { ...colors, text: brand?.palette ? readable(colors.accent) : colors.accent }, font: { family: FONT, scale: 1 }, logo: null };
  await loadFont();
  const choice = BRAND_FONTS[brand?.font];
  if (choice) {
    try {
      const [file, name, scale] = choice;
      if (![...document.fonts].some((f) => f.family.replace(/["']/g, '') === name)) document.fonts.add(await new FontFace(name, `url(./${file})`, { weight: '800' }).load());
      look.font = { family: `"${name}", ${FONT}`, scale };
    } catch (e) { console.error(e); } // la police habituelle prend le relais
  }
  if (brand?.logo) {
    const image = new Image();
    image.src = brand.logo;
    try { await image.decode(); look.logo = { image, card: brand.logoCard }; } catch (e) { console.error(e); }
  }
  return look;
}

const SAMPLE = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1000 1000'>
  <g data-in='fade'><circle cx='500' cy='520' r='360' fill='PRIMARY' opacity='0.35'/></g>
  <g data-in='fade'><rect x='330' y='190' width='340' height='640' rx='56' fill='#f4f4f5'/><rect x='356' y='222' width='288' height='576' rx='36' fill='PRIMARY'/></g>
  <g data-in='fade'><circle cx='500' cy='500' r='92' fill='ACCENT'/><path d='M472 448 L472 552 L556 500 Z' fill='#18181b'/></g></svg>`;
/** Dessine une image d'exemple avec le style choisi, comme dans une vraie vidéo. */
export async function drawPreview(canvas, brand, isCurrent = () => true) {
  const look = await makeLook({ background: '#12101f', background2: '#2a1a4a', primary: '#8b5cf6', accent: '#fde047' }, brand);
  const svg = SAMPLE.replaceAll('PRIMARY', look.palette.primary).replaceAll('ACCENT', look.palette.accent);
  const layers = (await Promise.all(splitLayers(svg).map(rasterize))).filter(Boolean);
  if (!isCurrent()) return; // un réglage plus récent est déjà en cours de dessin
  const words = [t('Tes'), t('vidéos,'), t('ton'), t('style')].map((text, i) => ({ text, line: 0, start: i, end: i + 1 }));
  Object.assign(canvas, { width: W, height: H });
  drawFrame(canvas.getContext('2d', { alpha: false }), {
    ...look, lang: 'fr', captions: [{ words, start: 0, end: 4 }],
    scenes: [{ start: 0, end: 4, headline: t('Ton titre ici'), camera: 'still', transition: 'cut', layers }],
  }, 3.5);
}

// Fabrication du fichier -----------------------------------------------------------
let fontReady = null;
const loadFont = () => (fontReady ??= readFont());
async function readFont() {
  const files = { 'video-police.woff2': 'U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC,U+2122', 'video-police-ext.woff2': 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF' };
  await Promise.all(Object.entries(files).map(async ([file, unicodeRange]) => {
    try { document.fonts.add(await new FontFace('MB Video', `url(./${file})`, { weight: '800', unicodeRange }).load()); }
    catch (e) { console.error(e); } // une police du système prend le relais
  }));
}

/**
 * Crée le fichier MP4.
 * brand : style de marque { palette, font, logo, logoCard } ou null.
 * plan : { palette, scenes } rendu par video-create. voice : { audio: ArrayBuffer, timing } ou null (vidéo muette).
 */
export async function renderVideo({ plan, lines, lang, voice, brand = null, captions = true, onProgress = () => {} }) {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, Quality, canEncodeVideo, canEncodeAudio, registerAacEncoder } = await import('./video-export.js');
  const quality = new Quality('high');
  if (!('VideoEncoder' in window) || !(await canEncodeVideo('avc', { width: W, height: H, quality }))) {
    throw new Error(t('Ce navigateur ne sait pas créer de MP4. Ouvre le studio dans une version récente de Chrome, Edge ou Safari.'));
  }
  const look = await makeLook(plan.palette, brand);

  let sound = null;
  if (voice) {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    sound = await ctx.decodeAudioData(voice.audio.slice(0));
  }
  // Sans voix, on laisse le temps de lire : le japonais et le coréen disent plus avec moins de caractères.
  const chars = lines.join('').length;
  const spoken = sound ? sound.duration : Math.max(5, chars * (lang === 'ja' || lang === 'ko' ? 0.15 : 0.065));
  const words = timeWords(lines, lang, voice?.timing, spoken);
  const total = spoken + TAIL;

  const scenes = plan.scenes.filter((s) => words.some((w) => w.line >= s.first_line)).map((s) => ({
    ...s, parts: s.svg ? splitLayers(s.svg) : [],
    start: s.first_line === 0 ? 0 : Math.max(0, words.find((w) => w.line >= s.first_line).start - 0.15),
  }));
  scenes.forEach((s, i) => { s.end = scenes[i + 1]?.start ?? total; });
  const video = { ...look, scenes, lang, captions: captions ? makeCaptions(words, lang) : [] };

  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d', { alpha: false });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const picture = new CanvasSource(canvas, { codec: 'avc', quality });
  output.addVideoTrack(picture, { frameRate: FPS });
  let track = null;
  if (sound) {
    if (!(await canEncodeAudio('aac', { numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate }))) registerAacEncoder();
    track = new AudioBufferSource({ codec: 'aac', bitrate: 160_000 });
    output.addAudioTrack(track);
  }
  await output.start();
  try {
    if (track) { await track.add(sound); track.close(); }
    const frames = Math.ceil(total * FPS);
    let current = -1;
    for (let f = 0; f < frames; f++) {
      const t = f / FPS;
      const i = Math.max(0, scenes.findLastIndex((s) => t >= s.start));
      if (i !== current) {
        // Seules la scène en cours et la précédente restent en mémoire, pour les téléphones.
        current = i;
        scenes[i].layers = (await Promise.all(scenes[i].parts.map(rasterize))).filter(Boolean);
        scenes.forEach((s, n) => {
          if (n < i - 1 && s.layers) { s.layers.forEach((l) => { l.canvas.width = 0; }); s.layers = null; }
        });
      }
      drawFrame(ctx, video, t);
      await picture.add(t, 1 / FPS);
      if (f % 10 === 0) { onProgress(f / frames); await new Promise((r) => setTimeout(r)); }
    }
    picture.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  onProgress(1);
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
