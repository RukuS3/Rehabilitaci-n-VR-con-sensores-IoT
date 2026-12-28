import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeRut(value: string) {
  return value.replace(/\./g, "").replace(/-/g, "").replace(/\s/g, "").toLowerCase();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: "Configuración de Supabase incompleta." }, 500);
    }

    const body = await req.json();
    const identifier = String(body.identifier ?? "").trim().toLowerCase();
    const activationCode = String(body.activation_code ?? "").trim().toUpperCase();
    const newPassword = String(body.new_password ?? "");

    if (!identifier) return json({ error: "Ingresa el RUT o correo registrado." }, 400);
    if (!activationCode) return json({ error: "Ingresa el código de activación." }, 400);
    if (newPassword.length < 6) return json({ error: "La contraseña debe tener al menos 6 caracteres." }, 400);

    const admin = createClient(supabaseUrl, serviceRoleKey);
    let profile: any = null;

    if (identifier.includes("@")) {
      const { data } = await admin
        .from("profiles")
        .select("id, full_name, email, rut, role, active, activation_code, account_activated")
        .eq("role", "paciente")
        .eq("email", identifier)
        .maybeSingle();
      profile = data;
    } else {
      const { data } = await admin
        .from("profiles")
        .select("id, full_name, email, rut, role, active, activation_code, account_activated")
        .eq("role", "paciente")
        .not("rut", "is", null);

      profile = data?.find((row) => normalizeRut(row.rut ?? "") === normalizeRut(identifier)) ?? null;
    }

    if (!profile) {
      return json({ error: "No existe una ficha clínica asociada a ese RUT o correo." }, 404);
    }

    if (!profile.active) {
      return json({ error: "Esta cuenta se encuentra desactivada." }, 403);
    }

    if (profile.account_activated) {
      return json({ error: "Esta cuenta ya fue activada. Ingresa desde Iniciar sesión." }, 409);
    }

    if (String(profile.activation_code ?? "").toUpperCase() !== activationCode) {
      return json({ error: "El código de activación no es válido." }, 400);
    }

    const { error: passwordError } = await admin.auth.admin.updateUserById(profile.id, {
      password: newPassword,
      email_confirm: true,
    });

    if (passwordError) return json({ error: passwordError.message }, 400);

    const { data: updated, error: profileError } = await admin
      .from("profiles")
      .update({ account_activated: true, activation_code: null })
      .eq("id", profile.id)
      .select("id, full_name, email, phone, rut, birth_date, diagnosis, clinical_notes, account_activated, created_at")
      .single();

    if (profileError || !updated) {
      return json({ error: profileError?.message || "No fue posible activar la cuenta." }, 400);
    }

    return json({ ok: true, patient: updated });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error inesperado." }, 500);
  }
});
