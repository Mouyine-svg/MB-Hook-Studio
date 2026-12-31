import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Mapping : ID visible dans MB Studio -> Voice ID ElevenLabs réel
const VOICE_MAP: Record<string, string> = {
  "mb-fr-calm": "21m00Tcm4TlvDq8ikWAM", // Camille — Narrateur posé
  "mb-fr-hype": "pNInz6obpgDQGcFmaJgB", // Léo — Rythme rapide
  "mb-en-pro": "ErXwobaYiN019PkySvjV",  // Ethan — Direct & punchy
  "mb-de-clear": "VR6AewLTigWG4xSOukaG", // Jonas — Clair & structuré
};

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const elevenApiKey = Deno.env.get("ELEVENLABS_API_KEY");

    if (!elevenApiKey) {
      return new Response(JSON.stringify({ error: "ELEVENLABS_API_KEY manquante côté serveur." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Vérifier l'utilisateur connecté
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Session invalide" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { voice_id, text } = await req.json();
    const cleanText = String(text || "").trim().slice(0, 1200);
    const providerVoiceId = VOICE_MAP[voice_id] || VOICE_MAP["mb-fr-calm"];

    if (!cleanText) {
      return new Response(JSON.stringify({ error: "Texte vide" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const cacheKey = `${await sha256(`${voice_id}:${cleanText}`)}.mp3`;

    // 1. Vérifier si l'audio existe déjà dans le cache Storage
    const { data: cached } = await adminClient.storage
      .from("tts-cache")
      .download(cacheKey);

    if (cached) {
      return new Response(cached, {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "audio/mpeg", "X-Cache": "HIT" },
      });
    }

    // 2. Sinon, générer via ElevenLabs
    const ttsRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${providerVoiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": elevenApiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: cleanText,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      return new Response(JSON.stringify({ error: `Erreur TTS: ${errText}` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const audioBuffer = await ttsRes.arrayBuffer();

    // 3. Sauvegarder dans le cache pour les prochains appels
    await adminClient.storage
      .from("tts-cache")
      .upload(cacheKey, audioBuffer, {
        contentType: "audio/mpeg",
        upsert: true,
      });

    return new Response(audioBuffer, {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "audio/mpeg", "X-Cache": "MISS" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
