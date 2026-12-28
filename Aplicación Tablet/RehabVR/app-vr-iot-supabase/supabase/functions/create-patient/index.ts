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

function activationCode() {
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  const value = (bytes[0] % 900000) + 100000;
  return `RV-${value}`;
}

function temporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const encoded = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `Tmp!${encoded}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No autenticado." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json({ error: "Configuración de Supabase incompleta." }, 500);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user: caller },
      error: callerError,
    } = await userClient.auth.getUser();

    if (callerError || !caller) return json({ error: "Sesión inválida." }, 401);

    const { data: callerProfile, error: callerProfileError } = await userClient
      .from("profiles")
      .select("id, role, active")
      .eq("id", caller.id)
      .single();

    if (callerProfileError || !callerProfile || !callerProfile.active) {
      return json({ error: "No fue posible validar tu perfil." }, 403);
    }

    if (!["admin", "kinesiologo"].includes(callerProfile.role)) {
      return json({ error: "No tienes permisos para registrar pacientes." }, 403);
    }

    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const rut = String(body.rut ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    const birthDate = String(body.birth_date ?? "").trim() || null;
    const diagnosis = String(body.diagnosis ?? "").trim();
    const clinicalNotes = String(body.clinical_notes ?? "").trim();

    if (!fullName || !email || !rut) {
      return json({ error: "Nombre, RUT y correo son obligatorios." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const normalizedRut = normalizeRut(rut);

    const { data: rutOwner } = await admin
      .from("profiles")
      .select("id")
      .not("rut", "is", null)
      .limit(5000);

    // El índice único de la BD es la validación definitiva. Esta revisión permite
    // devolver un mensaje más claro antes de crear el usuario en Auth.
    if (rutOwner?.length) {
      const { data: allRuts } = await admin.from("profiles").select("id, rut").not("rut", "is", null);
      if (allRuts?.some((row) => normalizeRut(row.rut ?? "") === normalizedRut)) {
        return json({ error: "Ya existe un paciente registrado con ese RUT." }, 409);
      }
    }

    const assignedKinesiologoId =
      callerProfile.role === "kinesiologo"
        ? caller.id
        : body.assigned_kinesiologo_id || null;

    let code = activationCode();
    for (let i = 0; i < 5; i += 1) {
      const { data: existing } = await admin
        .from("profiles")
        .select("id")
        .eq("activation_code", code)
        .maybeSingle();
      if (!existing) break;
      code = activationCode();
    }

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password: temporaryPassword(),
      email_confirm: true,
      user_metadata: { full_name: fullName, role: "paciente" },
    });

    if (createError || !created.user) {
      const message = createError?.message?.toLowerCase().includes("already")
        ? "Ya existe una cuenta asociada a ese correo."
        : createError?.message || "No fue posible crear la cuenta del paciente.";
      return json({ error: message }, 400);
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .update({
        full_name: fullName,
        email,
        phone: phone || null,
        role: "paciente",
        active: true,
        assigned_kinesiologo_id: assignedKinesiologoId,
        rut,
        birth_date: birthDate,
        diagnosis: diagnosis || null,
        clinical_notes: clinicalNotes || null,
        activation_code: code,
        account_activated: false,
      })
      .eq("id", created.user.id)
      .select("id, full_name, email, phone, rut, birth_date, diagnosis, clinical_notes, activation_code, account_activated, created_at")
      .single();

    if (profileError || !profile) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: profileError?.message || "No fue posible crear la ficha clínica." }, 400);
    }

    return json({ ok: true, patient: profile }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error inesperado." }, 500);
  }
});
