import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2023-10-16",
  httpClient: Stripe.createFetchHttpClient(),
});

// Remplace ces Price IDs par ceux de ton Dashboard Stripe (Test ou Live)
const PLAN_CONFIG: Record<
  string,
  { priceId: string; mode: "subscription" | "payment" }
> = {
  essentiel: {
    priceId: Deno.env.get("STRIPE_PRICE_ESSENTIEL") || "price_essentiel_xxx",
    mode: "subscription",
  },
  createur: {
    priceId: Deno.env.get("STRIPE_PRICE_CREATEUR") || "price_createur_xxx",
    mode: "subscription",
  },
  pro: {
    priceId: Deno.env.get("STRIPE_PRICE_PRO") || "price_pro_xxx",
    mode: "subscription",
  },
  lifetime: {
    priceId: Deno.env.get("STRIPE_PRICE_LIFETIME") || "price_lifetime_xxx",
    mode: "payment",
  },
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Authentification requise" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Session invalide" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { plan } = await req.json();
    const cfg = PLAN_CONFIG[String(plan || "").toLowerCase()];
    if (!cfg || cfg.priceId.endsWith("_xxx")) {
      return new Response(JSON.stringify({ error: "Offre invalide ou non configurée" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const origin = req.headers.get("origin") || "https://ton-domaine.com";

    const session = await stripe.checkout.sessions.create({
      mode: cfg.mode,
      line_items: [{ price: cfg.priceId, quantity: 1 }],
      customer_email: user.email,
      client_reference_id: user.id,
      metadata: {
        user_id: user.id,
        plan: String(plan).toLowerCase(),
      },
      success_url: `${origin}/app.html?checkout=success&plan=${encodeURIComponent(plan)}`,
      cancel_url: `${origin}/index.html?checkout=cancel#pricing`,
    });

    return new Response(JSON.stringify({ url: session.url }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
