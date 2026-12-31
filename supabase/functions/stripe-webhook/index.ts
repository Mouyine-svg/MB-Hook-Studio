import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2023-10-16",
  httpClient: Stripe.createFetchHttpClient(),
});

const cryptoProvider = Stripe.createSubtleCryptoProvider();

serve(async (req) => {
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!signature || !webhookSecret) {
    return new Response("Missing signature", { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(rawBody, signature, webhookSecret, undefined, cryptoProvider);
  } catch (err) {
    return new Response(`Invalid signature: ${(err as Error).message}`, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const email = (session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
    if (!email) return new Response("No email", { status: 200 });

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: existingProfile } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();

    if (existingProfile?.id) {
      await supabase
        .from("profiles")
        .update({ license_tier: "lifetime", email })
        .eq("id", existingProfile.id);
    } else {
      await supabase
        .from("pending_licenses")
        .upsert(
          { email, stripe_session_id: session.id, license_tier: "lifetime" },
          { onConflict: "stripe_session_id" }
        );
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2023-10-16",
  httpClient: Stripe.createFetchHttpClient(),
});

const cryptoProvider = Stripe.createSubtleCryptoProvider();

// Correspondance plan -> crédits mensuels ajoutés
const PLAN_CREDITS: Record<string, number> = {
  essentiel: 9000,
  createur: 90000,
  pro: 210000,
};

serve(async (req) => {
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!signature || !webhookSecret) {
    return new Response("Missing signature or webhook secret", { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    return new Response(`Invalid signature: ${(err as Error).message}`, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const plan = String(session.metadata?.plan || "lifetime").toLowerCase();
    const userId = String(session.metadata?.user_id || session.client_reference_id || "").trim();
    const email = (session.customer_details?.email || session.customer_email || "")
      .trim()
      .toLowerCase();

    const isLifetime = plan === "lifetime";
    const creditsToAdd = PLAN_CREDITS[plan] || 0;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    let targetProfile: { id: string; credits: number | null } | null = null;

    if (userId) {
      const { data } = await supabase
        .from("profiles")
        .select("id, credits")
        .eq("id", userId)
        .maybeSingle();
      targetProfile = data;
    }

    if (!targetProfile && email) {
      const { data } = await supabase
        .from("profiles")
        .select("id, credits")
        .ilike("email", email)
        .maybeSingle();
      targetProfile = data;
    }

    if (targetProfile?.id) {
      const nextCredits = Number(targetProfile.credits || 0) + creditsToAdd;
      const updatePayload: Record<string, unknown> = {
        credits: nextCredits,
        updated_at: new Date().toISOString(),
      };
      if (isLifetime) {
        updatePayload.license_tier = "lifetime";
      } else if (PLAN_CREDITS[plan]) {
        updatePayload.license_tier = plan;
      }
      if (email) {
        updatePayload.email = email;
      }

      await supabase.from("profiles").update(updatePayload).eq("id", targetProfile.id);
    } else if (email) {
      await supabase.from("pending_licenses").upsert(
        {
          email,
          stripe_session_id: session.id,
          license_tier: isLifetime ? "lifetime" : plan,
          credits_to_add: creditsToAdd,
        },
        { onConflict: "stripe_session_id" },
      );
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
