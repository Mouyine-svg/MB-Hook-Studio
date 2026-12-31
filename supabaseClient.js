import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://ognyamzbnbgriczyfapf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_AlEHaTxkieJ-nNUk9Y-1pw_BKklGmbt';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Inscription
export async function signUp(email, password, profileData = {}) {
  return await supabase.auth.signUp({
    email,
    password,
    options: {
      data: profileData
    }
  });
}


// Connexion
export async function signIn(email, password) {
  return await supabase.auth.signInWithPassword({ email, password });
}

// Déconnexion
export async function signOut() {
  return await supabase.auth.signOut();
}

// Sauvegarder un projet généré
export async function saveProject(project) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Non connecté');

  return await supabase
    .from('projects')
    .insert([{ ...project, user_id: user.id }])
    .select()
    .single();
}
