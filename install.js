// Installation de MB Hook Studio comme application.
import { t } from './i18n.js';

const buttons = document.querySelectorAll('[data-install]');
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Un iPad récent se présente comme un Mac, mais avec un écran tactile.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMacSafari = !isIOS && /Macintosh/.test(navigator.userAgent) && /Version\/[\d.]+ Safari/.test(navigator.userAgent);
let promptEvent = null;

const show = (on) => buttons.forEach((b) => b.classList.toggle('hidden', !on));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(console.error);
}
if (!installed) {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); promptEvent = e; show(true); });
  addEventListener('appinstalled', () => { promptEvent = null; show(false); });
  if (isIOS || isMacSafari) show(true);
}

function help(steps) {
  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'margin:auto;max-width:360px;padding:24px;border:1px solid #3f3f46;border-radius:16px;background:#18181b;color:#f4f4f5;font-size:15px;line-height:1.6';
  dialog.innerHTML = `<h2 style="font-size:18px;font-weight:700;margin:0 0 12px">${t('Installer l\'application')}</h2>
    <ol style="padding-left:20px;margin:0 0 20px;list-style:decimal">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <button style="width:100%;padding:10px;border-radius:10px;background:#7c3aed;color:#fff;font-weight:600">${t('Compris')}</button>`;
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
buttons.forEach((b) => b.addEventListener('click', async () => {
  if (promptEvent) {
    const event = promptEvent;
    promptEvent = null; // ne peut servir qu'une fois
    event.prompt();
    if ((await event.userChoice).outcome === 'accepted') show(false);
    else help([t('Ouvre le menu de ton navigateur.'), t('Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».')]);
  } else if (isIOS) {
    help([t('Touche le bouton Partager (un carré avec une flèche), parfois rangé dans le menu « ••• ».'), t('Choisis « Sur l’écran d’accueil ».'), t('Touche « Ajouter », puis ouvre MB Hook depuis ton écran d’accueil et connecte-toi.')]);
  } else if (isMacSafari) {
    help([t('Dans le menu Fichier, choisis « Ajouter au Dock ».'), t('Clique sur « Ajouter ».')]);
  } else {
    help([t('Ouvre le menu de ton navigateur.'), t('Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».')]);
  }
}));
