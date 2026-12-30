import { useEffect, useState } from 'react';
import {
  Power,
  UserPlus,
  Users as UsersIcon
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PageTitle } from './Dashboard';

function normalizeChileanPhone(rawPhone) {
  const phone = String(rawPhone || '').trim();

  if (!phone) {
    return {
      valid: true,
      value: null
    };
  }

  let digits = phone.replace(/\D/g, '');

  if (
    digits.startsWith('56') &&
    digits.length === 11
  ) {
    digits = digits.slice(2);
  }

  if (
    digits.length !== 9 ||
    !digits.startsWith('9')
  ) {
    return {
      valid: false,
      value: null
    };
  }

  return {
    valid: true,
    value: `+56${digits}`
  };
}

function formatChileanPhone(rawPhone) {
  if (!rawPhone) {
    return '';
  }

  let digits =
    String(rawPhone).replace(
      /\D/g,
      ''
    );

  if (digits.startsWith('56')) {
    digits = digits.slice(2);
  }

  if (digits.length !== 9) {
    return rawPhone;
  }

  return `+56 ${digits.slice(0, 1)} ${digits.slice(1, 5)} ${digits.slice(5)}`;
}

function roleLabel(role) {
  if (role === 'admin') {
    return 'Administrador';
  }

  if (role === 'kinesiologo') {
    return 'Kinesiólogo';
  }

  return 'Paciente';
}

export default function Users({
  profile
}) {
  const [users, setUsers] =
    useState([]);

  const [
    message,
    setMessage
  ] = useState('');

  const [
    messageType,
    setMessageType
  ] = useState('info');

  const [
    creating,
    setCreating
  ] = useState(false);

  async function load() {
    const {
      data,
      error
    } = await supabase
      .from('profiles')
      .select(`
        id,
        full_name,
        email,
        phone,
        role,
        active,
        created_at
      `)
      .order(
        'created_at',
        {
          ascending: false
        }
      );

    if (error) {
      setMessage(
        error.message
      );
      setMessageType(
        'error'
      );
      return;
    }

    setUsers(
      data || []
    );
  }

  useEffect(() => {
    load();
  }, []);

  async function create(
    event
  ) {
    event.preventDefault();

    if (creating) {
      return;
    }

    const formElement =
      event.currentTarget;

    const form =
      new FormData(
        formElement
      );

    const fullName =
      String(
        form.get(
          'full_name'
        ) || ''
      ).trim();

    const email =
      String(
        form.get(
          'email'
        ) || ''
      )
        .trim()
        .toLowerCase();

    const password =
      String(
        form.get(
          'password'
        ) || ''
      );

    const role =
      String(
        form.get(
          'role'
        ) || ''
      );

    const phone =
      normalizeChileanPhone(
        form.get('phone')
      );

    if (
      fullName.length < 3
    ) {
      setMessage(
        'Ingresa un nombre válido.'
      );
      setMessageType(
        'error'
      );
      return;
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        email
      )
    ) {
      setMessage(
        'Ingresa un correo válido.'
      );
      setMessageType(
        'error'
      );
      return;
    }

    if (
      password.length < 6
    ) {
      setMessage(
        'La contraseña debe tener al menos 6 caracteres.'
      );
      setMessageType(
        'error'
      );
      return;
    }

    /*
      El administrador solo crea
      cuentas de personal.
    */
    if (
      ![
        'admin',
        'kinesiologo'
      ].includes(role)
    ) {
      setMessage(
        'Desde Usuarios solo se pueden crear administradores y kinesiólogos.'
      );
      setMessageType(
        'error'
      );
      return;
    }

    if (!phone.valid) {
      setMessage(
        'El teléfono debe ser un celular chileno válido.'
      );
      setMessageType(
        'error'
      );
      return;
    }

    const payload = {
      full_name:
        fullName,

      email,

      password,

      role,

      phone:
        phone.value
    };

    try {
      setCreating(true);

      setMessage('');

      const {
        data,
        error
      } =
        await supabase
          .functions
          .invoke(
            'create-user',
            {
              body:
                payload
            }
          );

      if (
        error ||
        data?.error
      ) {
        setMessage(
          data?.error ||
            error?.message ||
            'No se pudo crear el usuario.'
        );

        setMessageType(
          'error'
        );

        return;
      }

      setMessage(
        `${
          role ===
          'kinesiologo'
            ? 'Kinesiólogo'
            : 'Administrador'
        } creado correctamente.`
      );

      setMessageType(
        'success'
      );

      formElement.reset();

      await load();
    } catch (error) {
      setMessage(
        error.message ||
          'No se pudo crear el usuario.'
      );

      setMessageType(
        'error'
      );
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(
    user
  ) {
    if (
      user.id === profile.id
    ) {
      setMessage(
        'No puedes desactivar tu propia cuenta.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    if (user.active) {
      const confirmed =
        window.confirm(
          `¿Estás segura de desactivar a ${user.full_name}?\n\nEl usuario dejará de tener acceso a la plataforma SRD.`
        );

      if (!confirmed) {
        return;
      }
    }

    const {
      error
    } = await supabase
      .from('profiles')
      .update({
        active:
          !user.active
      })
      .eq(
        'id',
        user.id
      );

    if (error) {
      setMessage(
        error.message
      );
      setMessageType(
        'error'
      );
      return;
    }

    setMessage(
      user.active
        ? 'Usuario desactivado correctamente.'
        : 'Usuario activado correctamente.'
    );

    setMessageType(
      'success'
    );

    await load();
  }

  return (
    <div>
      <PageTitle
        eyebrow="ADMINISTRACIÓN"
        title="Usuarios"
        subtitle="Gestiona las cuentas del personal de SRD. Los pacientes son registrados por sus kinesiólogos."
      />

      {message && (
        <div
          className={`alert ${messageType}`}
        >
          {message}
        </div>
      )}

      <div className="two-column">
        <form
          className="panel form-stack"
          onSubmit={create}
        >
          <h3>
            <UserPlus
              size={19}
            />

            Crear cuenta de personal
          </h3>

          <div className="form-note">
            Los pacientes no se crean
            desde esta sección. Cada
            kinesiólogo registra a sus
            propios pacientes.
          </div>

          <label>
            Nombre completo

            <input
              name="full_name"
              required
              minLength={3}
            />
          </label>

          <label>
            Correo

            <input
              name="email"
              type="email"
              required
            />
          </label>

          <label>
            Contraseña inicial

            <input
              name="password"
              type="password"
              minLength={6}
              required
            />
          </label>

          <label>
            Teléfono

            <input
              name="phone"
              type="tel"
              placeholder="+56 9 1234 5678"
            />
          </label>

          <label>
            Rol

            <select
              name="role"
              defaultValue="kinesiologo"
            >
              <option value="kinesiologo">
                Kinesiólogo
              </option>

              <option value="admin">
                Administrador
              </option>
            </select>
          </label>

          <button
            className="primary-button full"
            disabled={creating}
          >
            <UserPlus
              size={18}
            />

            {creating
              ? 'Creando cuenta…'
              : 'Crear cuenta'}
          </button>
        </form>

        <section className="panel table-wrap">
          <div className="panel-heading-row">
            <div>
              <span className="section-kicker">
                CONTROL DE ACCESOS
              </span>

              <h3>
                <UsersIcon
                  size={19}
                />

                Usuarios registrados
              </h3>
            </div>

            <span className="mini-pill">
              {users.length} total
            </span>
          </div>

          <table>
            <thead>
              <tr>
                <th>
                  Usuario
                </th>

                <th className="user-desktop-role">
                  Rol
                </th>

                <th className="user-desktop-status">
                  Estado
                </th>

                <th>
                  Acción
                </th>
              </tr>
            </thead>

            <tbody>
              {users.map(
                (user) => (
                  <tr
                    key={
                      user.id
                    }
                  >
                    <td>
                      <strong>
                        {
                          user.full_name
                        }
                      </strong>

                      <br />

                      <small>
                        {
                          user.email
                        }
                      </small>

                      {user.phone && (
                        <>
                          <br />

                          <small>
                            {formatChileanPhone(
                              user.phone
                            )}
                          </small>
                        </>
                      )}

                      <div className="user-mobile-meta">
                        <span>
                          {roleLabel(
                            user.role
                          )}
                        </span>

                        <span
                          className={`status ${
                            user.active
                              ? 'ok'
                              : 'off'
                          }`}
                        >
                          {user.active
                            ? 'Activo'
                            : 'Inactivo'}
                        </span>
                      </div>
                    </td>

                    <td className="user-desktop-role">
                      {roleLabel(
                        user.role
                      )}
                    </td>

                    <td className="user-desktop-status">
                      <span
                        className={`status ${
                          user.active
                            ? 'ok'
                            : 'off'
                        }`}
                      >
                        {user.active
                          ? 'Activo'
                          : 'Inactivo'}
                      </span>
                    </td>

                    <td>
                      {user.id ===
                      profile.id ? (
                        <small>
                          Tu cuenta
                        </small>
                      ) : (
                        <button
                          type="button"
                          className="ghost-button compact"
                          onClick={() =>
                            toggleActive(
                              user
                            )
                          }
                        >
                          <Power
                            size={15}
                          />

                          {user.active
                            ? 'Desactivar'
                            : 'Activar'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}