import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(
  body: unknown,
  status = 200,
) {
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    },
  );
}

function cleanRut(
  rawRut: unknown,
) {
  return String(rawRut || "")
    .toUpperCase()
    .replace(/[^0-9K]/g, "");
}

function validRut(
  rawRut: unknown,
) {
  const rut =
    cleanRut(rawRut);

  if (
    rut.length < 8 ||
    rut.length > 9
  ) {
    return false;
  }

  const body =
    rut.slice(0, -1);

  const verifier =
    rut.slice(-1);

  let sum = 0;
  let multiplier = 2;

  for (
    let index =
      body.length - 1;
    index >= 0;
    index -= 1
  ) {
    sum +=
      Number(body[index]) *
      multiplier;

    multiplier =
      multiplier === 7
        ? 2
        : multiplier + 1;
  }

  const remainder =
    11 - (sum % 11);

  let expected;

  if (remainder === 11) {
    expected = "0";
  } else if (
    remainder === 10
  ) {
    expected = "K";
  } else {
    expected =
      String(remainder);
  }

  return (
    verifier === expected
  );
}

function formatRut(
  rawRut: unknown,
) {
  const rut =
    cleanRut(rawRut);

  const body =
    rut.slice(0, -1);

  const verifier =
    rut.slice(-1);

  const formattedBody =
    body.replace(
      /\B(?=(\d{3})+(?!\d))/g,
      ".",
    );

  return `${formattedBody}-${verifier}`;
}

function normalizePhone(
  rawPhone: unknown,
) {
  if (!rawPhone) {
    return {
      valid: true,
      value: null,
    };
  }

  let digits =
    String(rawPhone)
      .replace(/\D/g, "");

  if (
    digits.startsWith("56") &&
    digits.length === 11
  ) {
    digits =
      digits.slice(2);
  }

  if (
    digits.length !== 9 ||
    !digits.startsWith("9")
  ) {
    return {
      valid: false,
      value: null,
    };
  }

  return {
    valid: true,
    value: `+56${digits}`,
  };
}

Deno.serve(
  async (req) => {
    if (
      req.method === "OPTIONS"
    ) {
      return new Response(
        "ok",
        {
          headers:
            corsHeaders,
        },
      );
    }

    try {
      const authHeader =
        req.headers.get(
          "Authorization",
        );

      if (!authHeader) {
        return jsonResponse(
          {
            error:
              "No autenticado.",
          },
          401,
        );
      }

      const supabaseUrl =
        Deno.env.get(
          "SUPABASE_URL",
        );

      const anonKey =
        Deno.env.get(
          "SUPABASE_ANON_KEY",
        );

      const serviceKey =
        Deno.env.get(
          "SUPABASE_SERVICE_ROLE_KEY",
        );

      if (
        !supabaseUrl ||
        !anonKey ||
        !serviceKey
      ) {
        throw new Error(
          "Configuración de Supabase incompleta.",
        );
      }

      /*
        Cliente autenticado como
        usuario que hizo la petición.
      */
      const userClient =
        createClient(
          supabaseUrl,
          anonKey,
          {
            global: {
              headers: {
                Authorization:
                  authHeader,
              },
            },
          },
        );

      const {
        data: {
          user: caller,
        },
        error:
          callerError,
      } =
        await userClient
          .auth
          .getUser();

      if (
        callerError ||
        !caller
      ) {
        return jsonResponse(
          {
            error:
              "Sesión inválida.",
          },
          401,
        );
      }

      /*
        Obtenemos rol Y estado.
      */
      const {
        data:
          callerProfile,
        error:
          callerProfileError,
      } =
        await userClient
          .from("profiles")
          .select(
            "role, active",
          )
          .eq(
            "id",
            caller.id,
          )
          .single();

      if (
        callerProfileError ||
        !callerProfile
      ) {
        return jsonResponse(
          {
            error:
              "No se pudo validar tu perfil.",
          },
          403,
        );
      }

      if (
        callerProfile.active !==
        true
      ) {
        return jsonResponse(
          {
            error:
              "Tu cuenta está desactivada.",
          },
          403,
        );
      }

      /*
        Solo admin y kine
        utilizan create-user.
      */
      if (
        ![
          "admin",
          "kinesiologo",
        ].includes(
          callerProfile.role,
        )
      ) {
        return jsonResponse(
          {
            error:
              "No tienes permisos para crear usuarios.",
          },
          403,
        );
      }

      const body =
        await req.json();

      const fullName =
        String(
          body.full_name ||
            "",
        ).trim();

      const email =
        String(
          body.email || "",
        )
          .trim()
          .toLowerCase();

      const password =
        String(
          body.password ||
            "",
        );

      const requestedRole =
        String(
          body.role || "",
        );

      const rawPhone =
        body.phone;

      const rawRut =
        body.rut;

      if (
        fullName.length < 3
      ) {
        return jsonResponse(
          {
            error:
              "Nombre inválido.",
          },
          400,
        );
      }

      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
          email,
        )
      ) {
        return jsonResponse(
          {
            error:
              "Correo electrónico inválido.",
          },
          400,
        );
      }

      if (
        password.length < 6
      ) {
        return jsonResponse(
          {
            error:
              "La contraseña debe tener al menos 6 caracteres.",
          },
          400,
        );
      }

      const normalizedPhone =
        normalizePhone(
          rawPhone,
        );

      if (
        !normalizedPhone.valid
      ) {
        return jsonResponse(
          {
            error:
              "El teléfono debe ser un celular chileno válido.",
          },
          400,
        );
      }

      /*
        ========================================================
        REGLA 1
        ADMIN CREA SOLO PERSONAL
        ========================================================
      */

      if (
        callerProfile.role ===
        "admin"
      ) {
        if (
          ![
            "admin",
            "kinesiologo",
          ].includes(
            requestedRole,
          )
        ) {
          return jsonResponse(
            {
              error:
                "El administrador solo puede crear cuentas de administrador o kinesiólogo. Los pacientes deben ser registrados por un kinesiólogo.",
            },
            403,
          );
        }
      }

      /*
        ========================================================
        REGLA 2
        KINE CREA SOLO PACIENTES
        ========================================================
      */

      if (
        callerProfile.role ===
        "kinesiologo" &&
        requestedRole !==
          "paciente"
      ) {
        return jsonResponse(
          {
            error:
              "Un kinesiólogo solo puede crear pacientes.",
          },
          403,
        );
      }

      /*
        ========================================================
        REGLA 3
        PACIENTE EXIGE RUT
        ========================================================
      */

      let normalizedRut:
        string | null =
        null;

      if (
        requestedRole ===
        "paciente"
      ) {
        if (!rawRut) {
          return jsonResponse(
            {
              error:
                "El RUT es obligatorio para registrar un paciente.",
            },
            400,
          );
        }

        if (
          !validRut(rawRut)
        ) {
          return jsonResponse(
            {
              error:
                "El RUT ingresado no es válido.",
            },
            400,
          );
        }

        normalizedRut =
          formatRut(
            rawRut,
          );
      }

      /*
        Service Role para
        crear el usuario.
      */
      const adminClient =
        createClient(
          supabaseUrl,
          serviceKey,
        );

      /*
        ========================================================
        REGLA 4
        KINE NO ELIGE RESPONSABLE

        Si crea paciente:
        assigned_kinesiologo_id
        SIEMPRE = caller.id

        Ignoramos cualquier ID
        enviado desde el frontend.
        ========================================================
      */

      const assignedKine =
        callerProfile.role ===
          "kinesiologo" &&
        requestedRole ===
          "paciente"
          ? caller.id
          : null;

      const {
        data: created,
        error:
          createError,
      } =
        await adminClient
          .auth
          .admin
          .createUser({
            email,
            password,
            email_confirm:
              true,

            user_metadata: {
              full_name:
                fullName,
              role:
                requestedRole,
            },
          });

      if (
        createError ||
        !created.user
      ) {
        return jsonResponse(
          {
            error:
              createError
                ?.message ||
              "No se pudo crear la cuenta.",
          },
          400,
        );
      }

      /*
        Guardamos perfil.
      */
      const {
        error:
          profileError,
      } =
        await adminClient
          .from("profiles")
          .upsert({
            id:
              created
                .user.id,

            full_name:
              fullName,

            email,

            phone:
              normalizedPhone
                .value,

            rut:
              normalizedRut,

            role:
              requestedRole,

            assigned_kinesiologo_id:
              assignedKine,

            active:
              true,
          });

      /*
        Si falla profiles,
        eliminamos Auth para
        no dejar usuario huérfano.
      */
      if (profileError) {
        await adminClient
          .auth
          .admin
          .deleteUser(
            created.user.id,
          );

        return jsonResponse(
          {
            error:
              profileError.message ||
              "No se pudo crear el perfil.",
          },
          400,
        );
      }

      return jsonResponse({
        ok: true,

        user_id:
          created.user.id,

        role:
          requestedRole,

        assigned_kinesiologo_id:
          assignedKine,
      });
    } catch (error) {
      return jsonResponse(
        {
          error:
            error instanceof
            Error
              ? error.message
              : "Error inesperado.",
        },
        400,
      );
    }
  },
);