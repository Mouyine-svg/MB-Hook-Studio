import { t } from './i18n.js';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Ces deux valeurs sont publiques : elles peuvent rester dans le site.
const SUPABASE_URL = 'https://ognyamzbnbgriczyfapf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_AlEHaTxkieJ-nNUk9Y-1pw_BKklGmbt';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/** Appelle une fonction du serveur et remonte son vrai message d'erreur. */
export async function callFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data;
  const details = await error.context?.json?.().catch(() => null);
  const fr = details?.error || 'Service indisponible. Réessaie dans un instant.';
  throw Object.assign(new Error(t(fr)), { fr }); // fr : le message d'origine, pour le reconnaître dans le code
}
