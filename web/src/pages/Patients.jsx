import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock3,
  Dumbbell,
  Eye,
  Mail,
  Phone,
  Plus,
  Search,
  UserCog,
  UserPlus,
  UserRound,
  Users,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PageTitle } from './Dashboard';

function normalizeChileanPhone(rawPhone) {
  const phone = String(rawPhone || '').trim();

  if (!phone) {
    return { valid: true, value: null };
  }

  if (!/^[+\d\s()-]+$/.test(phone)) {
    return { valid: false, value: null };
  }

  let digits = phone.replace(/\D/g, '');

  if (digits.startsWith('56') && digits.length === 11) {
    digits = digits.slice(2);
  }

  if (digits.length !== 9 || !digits.startsWith('9')) {
    return { valid: false, value: null };
  }

  return {
    valid: true,
    value: `+56${digits}`
  };
}

function formatChileanPhone(rawPhone) {
  if (!rawPhone) return '';

  let digits = String(rawPhone).replace(/\D/g, '');

  if (digits.startsWith('56')) {
    digits = digits.slice(2);
  }

  if (digits.length !== 9) {
    return rawPhone;
  }

  return `+56 ${digits.slice(0, 1)} ${digits.slice(1, 5)} ${digits.slice(5)}`;
}

function cleanRut(rawRut) {
  return String(rawRut || '')
    .toUpperCase()
    .replace(/[^0-9K]/g, '');
}

function isValidChileanRut(rawRut) {
  const rut = cleanRut(rawRut);

  if (rut.length < 8 || rut.length > 9) {
    return false;
  }

  const body = rut.slice(0, -1);
  const verifier = rut.slice(-1);

  let sum = 0;
  let multiplier = 2;

  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }

  const remainder = 11 - (sum % 11);

  let expected;

  if (remainder === 11) {
    expected = '0';
  } else if (remainder === 10) {
    expected = 'K';
  } else {
    expected = String(remainder);
  }

  return verifier === expected;
}

function formatChileanRut(rawRut) {
  const rut = cleanRut(rawRut);

  if (rut.length < 2) {
    return rawRut || '';
  }

  const body = rut.slice(0, -1);
  const verifier = rut.slice(-1);

  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${formattedBody}-${verifier}`;
}

export default function Patients({ profile }) {
  const [patients, setPatients] = useState([]);
  const [kines, setKines] = useState([]);
  const [search, setSearch] = useState('');
  const [kineFilter, setKineFilter] = useState('all');

  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const [selectedPatient, setSelectedPatient] = useState(null);
  const [patientAssignments, setPatientAssignments] = useState([]);
  const [patientSessions, setPatientSessions] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [reassignPatient, setReassignPatient] = useState(null);
  const [reassigning, setReassigning] = useState(false);
  const [reassignMessage, setReassignMessage] = useState('');

  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('info');

  const [createMessage, setCreateMessage] = useState('');
  const [createMessageType, setCreateMessageType] = useState('error');

  const isAdmin = profile.role === 'admin';
  const isKine = profile.role === 'kinesiologo';

  async function load() {
    let query = supabase
      .from('profiles')
      .select(`
        id,
        full_name,
        email,
        phone,
        active,
        created_at,
        assigned_kinesiologo_id,
        rut,
        birth_date,
        diagnosis,
        clinical_notes
      `)
      .eq('role', 'paciente')
      .order('created_at', { ascending: false });

    if (isKine) {
      query = query.eq('assigned_kinesiologo_id', profile.id);
    }

    const { data, error } = await query;

    if (error) {
      setMessage(error.message);
      setMessageType('error');
      return;
    }

    setPatients(data || []);
  }

  async function loadKines() {
    if (!isAdmin) return;

    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, active')
      .eq('role', 'kinesiologo')
      .order('full_name');

    if (error) {
      setMessage(error.message);
      setMessageType('error');
      return;
    }

    setKines(data || []);
  }

  useEffect(() => {
    load();
    loadKines();
  }, [profile.id, profile.role]);

  const kineById = useMemo(
    () => new Map(kines.map((kine) => [kine.id, kine])),
    [kines]
  );

  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase();

    return patients.filter((patient) => {
      const matchesSearch =
        !text ||
        `${patient.full_name || ''} ${patient.email || ''} ${patient.rut || ''}`
          .toLowerCase()
          .includes(text);

      if (!matchesSearch) return false;

      if (!isAdmin || kineFilter === 'all') return true;

      if (kineFilter === 'unassigned') {
        return !patient.assigned_kinesiologo_id;
      }

      return patient.assigned_kinesiologo_id === kineFilter;
    });
  }, [patients, search, kineFilter, isAdmin]);

  const selectedKine =
    isAdmin && kineFilter !== 'all' && kineFilter !== 'unassigned'
      ? kineById.get(kineFilter)
      : null;

  async function createPatient(event) {
    event.preventDefault();

    if (!isKine) {
      setMessage('Solo un kinesiólogo puede registrar pacientes.');
      setMessageType('error');
      return;
    }

    if (creating) return;

    setCreateMessage('');

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const fullName = String(form.get('full_name') || '').trim();
    const email = String(form.get('email') || '').trim().toLowerCase();
    const password = String(form.get('password') || '');
    const rawPhone = String(form.get('phone') || '').trim();
    const rawRut = String(form.get('rut') || '').trim();

    if (fullName.length < 3) {
      setCreateMessage('El nombre completo debe contener al menos 3 caracteres.');
      setCreateMessageType('error');
      return;
    }

    if (!isValidChileanRut(rawRut)) {
      setCreateMessage(
        'Ingresa un RUT chileno válido. Revisa el dígito verificador.'
      );
      setCreateMessageType('error');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setCreateMessage('Ingresa un correo electrónico válido.');
      setCreateMessageType('error');
      return;
    }

    if (password.length < 6) {
      setCreateMessage('La contraseña debe contener al menos 6 caracteres.');
      setCreateMessageType('error');
      return;
    }

    const normalizedPhone = normalizeChileanPhone(rawPhone);

    if (!normalizedPhone.valid) {
      setCreateMessage(
        'El teléfono debe ser un celular chileno de 9 dígitos. Ejemplo: +56 9 1234 5678.'
      );
      setCreateMessageType('error');
      return;
    }

    /*
      IMPORTANTE:
      No enviamos assigned_kinesiologo_id.

      El backend obtiene el kinesiólogo desde la
      sesión autenticada y fuerza la asignación.
    */
    const payload = {
      full_name: fullName,
      email,
      password,
      phone: normalizedPhone.value,
      rut: formatChileanRut(rawRut),
      role: 'paciente'
    };

    try {
      setCreating(true);

      const { data, error } = await supabase.functions.invoke('create-user', {
        body: payload
      });

      if (error || data?.error) {
        setCreateMessage(
          data?.error ||
            error?.message ||
            'No se pudo crear el paciente.'
        );
        setCreateMessageType('error');
        return;
      }

      setMessage(
        'Paciente creado correctamente y asignado automáticamente a tu atención.'
      );
      setMessageType('success');

      formElement.reset();
      setShowCreate(false);

      await load();
    } catch (error) {
      setCreateMessage(
        error?.message ||
          'Ocurrió un error inesperado al crear el paciente.'
      );
      setCreateMessageType('error');
    } finally {
      setCreating(false);
    }
  }

  function openReassign(patient) {
    if (!isAdmin) return;

    setReassignMessage('');
    setReassignPatient(patient);
  }

  async function saveReassignment(event) {
    event.preventDefault();

    if (!isAdmin || !reassignPatient || reassigning) {
      return;
    }

    setReassignMessage('');

    const form = new FormData(event.currentTarget);

    const newKineId =
      String(form.get('assigned_kinesiologo_id') || '').trim() || null;

    if (newKineId) {
      const selected = kines.find((kine) => kine.id === newKineId);

      if (!selected || !selected.active) {
        setReassignMessage(
          'Selecciona un kinesiólogo activo.'
        );
        return;
      }
    }

    try {
      setReassigning(true);

      const { data, error } = await supabase
        .from('profiles')
        .update({
          assigned_kinesiologo_id: newKineId
        })
        .eq('id', reassignPatient.id)
        .eq('role', 'paciente')
        .select('id, full_name, assigned_kinesiologo_id')
        .single();

      if (error) {
        throw error;
      }

      const newKine = newKineId
        ? kineById.get(newKineId)
        : null;

      setMessage(
        newKine
          ? `${data.full_name} ahora está asignado a ${newKine.full_name}.`
          : `${data.full_name} quedó sin kinesiólogo asignado.`
      );
      setMessageType('success');

      setReassignPatient(null);

      await load();
    } catch (error) {
      setReassignMessage(
        error.message ||
          'No se pudo cambiar el kinesiólogo responsable.'
      );
    } finally {
      setReassigning(false);
    }
  }

  async function openPatient(patient) {
    setSelectedPatient(patient);
    setPatientAssignments([]);
    setPatientSessions([]);
    setLoadingDetail(true);
    setMessage('');

    try {
      const [assignmentsResult, sessionsResult] = await Promise.all([
        supabase
          .from('assignments')
          .select(`
            id,
            active,
            series,
            repetitions,
            frequency,
            target_sessions,
            completed_sessions,
            notes,
            created_at,
            exercises:exercise_id(
              id,
              name,
              description,
              instructions,
              category,
              duration_seconds,
              rest_seconds
            )
          `)
          .eq('patient_id', patient.id)
          .order('created_at', { ascending: false }),

        supabase
          .from('sessions')
          .select(`
            id,
            assignment_id,
            exercise_id,
            status,
            started_at,
            ended_at,
            exercises:exercise_id(name)
          `)
          .eq('patient_id', patient.id)
          .order('started_at', { ascending: false })
      ]);

      if (assignmentsResult.error) {
        throw assignmentsResult.error;
      }

      if (sessionsResult.error) {
        throw sessionsResult.error;
      }

      setPatientAssignments(assignmentsResult.data || []);
      setPatientSessions(sessionsResult.data || []);
    } catch (error) {
      setMessage(
        error.message ||
          'No se pudo cargar el seguimiento del paciente.'
      );
      setMessageType('error');
    } finally {
      setLoadingDetail(false);
    }
  }

  const totalCompleted = patientSessions.filter(
    (session) => session.status === 'completada'
  ).length;

  const totalInProgress = patientSessions.filter(
    (session) => session.status === 'en_progreso'
  ).length;

  const activeAssignments = patientAssignments.filter(
    (assignment) => assignment.active
  ).length;

  return (
    <div>
      <PageTitle
        eyebrow={isKine ? 'ATENCIÓN CLÍNICA' : 'CONTROL DE PACIENTES'}
        title={isKine ? 'Mis pacientes' : 'Pacientes'}
        subtitle={
          isKine
            ? 'Registra pacientes y consulta la información, ejercicios y progreso de las personas que tienes a cargo.'
            : 'Supervisa los pacientes del centro y corrige su kinesiólogo responsable cuando sea necesario.'
        }
        action={
          isKine ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setCreateMessage('');
                setShowCreate(true);
              }}
            >
              <UserPlus size={18} />
              Registrar paciente
            </button>
          ) : null
        }
      />

      {message && (
        <div className={`alert ${messageType}`}>
          {message}
        </div>
      )}

      <div className="summary-strip">
        <div className="summary-strip-icon">
          <Users size={21} />
        </div>

        <div>
          <strong>{filtered.length}</strong>
          <span>
            {isKine
              ? 'pacientes bajo tu seguimiento'
              : kineFilter === 'all'
                ? 'pacientes registrados'
                : 'pacientes según el filtro seleccionado'}
          </span>
        </div>
      </div>

      <div className="toolbar modern-toolbar">
        <div className="input-icon search-box">
          <Search size={18} />

          <input
            placeholder="Buscar por nombre, correo o RUT…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {isAdmin && (
          <label className="toolbar-filter">
            <span>Kinesiólogo</span>

            <select
              value={kineFilter}
              onChange={(event) => setKineFilter(event.target.value)}
            >
              <option value="all">
                Todos los kinesiólogos
              </option>

              <option value="unassigned">
                Pacientes sin kinesiólogo
              </option>

              {kines.map((kine) => (
                <option
                  key={kine.id}
                  value={kine.id}
                >
                  {kine.full_name}
                  {!kine.active ? ' (inactivo)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isAdmin && (
        <div className="form-note" style={{ marginBottom: 18 }}>
          <strong>Control administrativo:</strong>{' '}
          los pacientes son registrados por los kinesiólogos.
          El administrador puede supervisarlos y corregir el
          kinesiólogo responsable si fueron registrados desde
          una cuenta equivocada.
        </div>
      )}

      {isAdmin && selectedKine && (
        <section className="panel kine-summary-card">
          <div className="patient-card-head">
            <div className="patient-avatar">
              {selectedKine.full_name?.charAt(0)?.toUpperCase() || 'K'}
            </div>

            <div className="patient-card-title">
              <strong>{selectedKine.full_name}</strong>

              <span
                className={`status ${
                  selectedKine.active ? 'ok' : 'off'
                }`}
              >
                {selectedKine.active
                  ? 'Kinesiólogo activo'
                  : 'Kinesiólogo inactivo'}
              </span>
            </div>
          </div>

          <div className="patient-contact">
            <Mail size={15} />
            <span>{selectedKine.email || 'Sin correo'}</span>
          </div>

          <div className="patient-contact">
            <Phone size={15} />
            <span>
              {selectedKine.phone
                ? formatChileanPhone(selectedKine.phone)
                : 'Sin teléfono registrado'}
            </span>
          </div>
        </section>
      )}

      <div className="patient-grid">
        {filtered.map((patient) => {
          const assignedKine = kineById.get(
            patient.assigned_kinesiologo_id
          );

          return (
            <article
              className="patient-card"
              key={patient.id}
            >
              <div className="patient-card-head">
                <div className="patient-avatar">
                  {patient.full_name?.charAt(0)?.toUpperCase() || 'P'}
                </div>

                <div className="patient-card-title">
                  <strong>{patient.full_name}</strong>

                  <span
                    className={`status ${
                      patient.active ? 'ok' : 'off'
                    }`}
                  >
                    {patient.active ? 'Activo' : 'Inactivo'}
                  </span>
                </div>
              </div>

              <div className="patient-contact">
                <Mail size={15} />
                <span>{patient.email || 'Sin correo'}</span>
              </div>

              <div className="patient-contact">
                <Phone size={15} />
                <span>
                  {patient.phone
                    ? formatChileanPhone(patient.phone)
                    : 'Sin teléfono registrado'}
                </span>
              </div>

              {patient.rut && (
                <div className="patient-contact">
                  <UserRound size={15} />

                  <span>
                    <strong>RUT:</strong>{' '}
                    {formatChileanRut(patient.rut)}
                  </span>
                </div>
              )}

              {isAdmin && (
                <div className="patient-contact">
                  <UserRound size={15} />

                  <span>
                    <strong>Kinesiólogo:</strong>{' '}
                    {assignedKine?.full_name || 'Sin asignar'}
                  </span>
                </div>
              )}

              <div className="patient-card-footer">
                <span>
                  ID: {patient.id.slice(0, 8)}
                </span>

                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap'
                  }}
                >
                  {isAdmin && (
                    <button
                      type="button"
                      className="secondary-button compact"
                      onClick={() => openReassign(patient)}
                    >
                      <UserCog size={16} />

                      {patient.assigned_kinesiologo_id
                        ? 'Cambiar kinesiólogo'
                        : 'Asignar kinesiólogo'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="secondary-button compact"
                    onClick={() => openPatient(patient)}
                  >
                    <Eye size={16} />
                    Ver seguimiento
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {!filtered.length && (
          <div className="panel empty empty-wide">
            <Users size={34} />
            <p>No hay pacientes para mostrar.</p>
          </div>
        )}
      </div>

      {showCreate && isKine && (
        <Modal
          title="Registrar paciente"
          onClose={() => {
            if (!creating) {
              setCreateMessage('');
              setShowCreate(false);
            }
          }}
        >
          <form
            className="form-stack patient-register-form"
            onSubmit={createPatient}
          >
            <div className="form-note patient-register-note">
              Este paciente quedará asignado automáticamente a{' '}
              <strong>{profile.full_name}</strong>.
              No es necesario seleccionar un kinesiólogo.
            </div>

            <label>
              Nombre completo
              <input
                name="full_name"
                required
                minLength={3}
                placeholder="Nombre Apellido"
                autoComplete="name"
              />
            </label>

            <label>
              RUT
              <input
                name="rut"
                required
                placeholder="Ej: 12.345.678-5"
                maxLength={12}
                autoComplete="off"
              />

              <small className="field-help">
                Se valida el dígito verificador antes de crear al paciente.
              </small>
            </label>

            <label>
              Correo
              <input
                name="email"
                type="email"
                required
                placeholder="paciente@correo.cl"
                autoComplete="email"
              />
            </label>

            <label>
              Contraseña inicial
              <input
                name="password"
                type="password"
                minLength={6}
                required
                placeholder="Mínimo 6 caracteres"
                autoComplete="new-password"
              />
            </label>

            <label>
              Teléfono
              <input
                name="phone"
                type="tel"
                placeholder="+56 9 1234 5678"
                maxLength={17}
                autoComplete="tel"
              />

              <small className="field-help">
                Celular chileno de 9 dígitos.
              </small>
            </label>

            {createMessage && (
              <div
                className={`alert ${createMessageType}`}
                role="alert"
              >
                {createMessage}
              </div>
            )}

            <button
              className="primary-button full"
              type="submit"
              disabled={creating}
            >
              <Plus size={18} />

              {creating
                ? 'Creando paciente…'
                : 'Crear paciente'}
            </button>
          </form>
        </Modal>
      )}

      {reassignPatient && isAdmin && (
        <Modal
          title="Cambiar kinesiólogo responsable"
          onClose={() => {
            if (!reassigning) {
              setReassignMessage('');
              setReassignPatient(null);
            }
          }}
        >
          <form
            className="form-stack"
            onSubmit={saveReassignment}
          >
            <div className="form-note">
              Paciente:{' '}
              <strong>{reassignPatient.full_name}</strong>
              <br />
              Utiliza esta opción únicamente para corregir o cambiar
              el profesional responsable.
            </div>

            <label>
              Kinesiólogo responsable

              <select
                name="assigned_kinesiologo_id"
                defaultValue={
                  reassignPatient.assigned_kinesiologo_id || ''
                }
              >
                <option value="">
                  Sin kinesiólogo asignado
                </option>

                {kines
                  .filter((kine) => kine.active)
                  .map((kine) => (
                    <option
                      key={kine.id}
                      value={kine.id}
                    >
                      {kine.full_name}
                    </option>
                  ))}
              </select>
            </label>

            {reassignMessage && (
              <div className="alert error">
                {reassignMessage}
              </div>
            )}

            <button
              type="submit"
              className="primary-button full"
              disabled={reassigning}
            >
              <UserCog size={18} />

              {reassigning
                ? 'Guardando…'
                : 'Guardar kinesiólogo'}
            </button>
          </form>
        </Modal>
      )}

      {selectedPatient && (
        <Modal
          title={`Seguimiento · ${selectedPatient.full_name}`}
          onClose={() => setSelectedPatient(null)}
          wide
        >
          {loadingDetail ? (
            <div className="empty">
              <Activity size={34} />
              <p>Cargando seguimiento del paciente…</p>
            </div>
          ) : (
            <PatientFollowUp
              patient={selectedPatient}
              kine={
                isAdmin
                  ? kineById.get(
                      selectedPatient.assigned_kinesiologo_id
                    )
                  : profile
              }
              assignments={patientAssignments}
              sessions={patientSessions}
              activeAssignments={activeAssignments}
              completedSessions={totalCompleted}
              inProgressSessions={totalInProgress}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

function PatientFollowUp({
  patient,
  kine,
  assignments,
  sessions,
  activeAssignments,
  completedSessions,
  inProgressSessions
}) {
  return (
    <div className="patient-follow-up">
      <div className="patient-follow-up-summary">
        <div>
          <UserRound size={22} />
          <span>Kinesiólogo a cargo</span>
          <strong>{kine?.full_name || 'Sin asignar'}</strong>
        </div>

        <div>
          <Dumbbell size={22} />
          <span>Ejercicios activos</span>
          <strong>{activeAssignments}</strong>
        </div>

        <div>
          <CheckCircle2 size={22} />
          <span>Sesiones completadas</span>
          <strong>{completedSessions}</strong>
        </div>

        <div>
          <Clock3 size={22} />
          <span>Sesiones en curso</span>
          <strong>{inProgressSessions}</strong>
        </div>
      </div>

      <section className="patient-detail-section">
        <div className="panel-heading-row">
          <div>
            <span className="section-kicker">
              FICHA DEL PACIENTE
            </span>
            <h3>Información general</h3>
          </div>
        </div>

        <div className="patient-detail-grid">
          <Info
            label="Nombre"
            value={patient.full_name}
          />

          <Info
            label="RUT"
            value={
              patient.rut
                ? formatChileanRut(patient.rut)
                : 'No registrado'
            }
          />

          <Info
            label="Correo"
            value={patient.email || 'No registrado'}
          />

          <Info
            label="Teléfono"
            value={
              patient.phone
                ? formatChileanPhone(patient.phone)
                : 'No registrado'
            }
          />

          <Info
            label="Fecha de nacimiento"
            value={
              patient.birth_date
                ? new Date(
                    `${patient.birth_date}T00:00:00`
                  ).toLocaleDateString('es-CL')
                : 'No registrada'
            }
          />

          <Info
            label="Estado"
            value={patient.active ? 'Activo' : 'Inactivo'}
          />
        </div>

        <div className="patient-clinical-note">
          <strong>Diagnóstico</strong>
          <p>
            {patient.diagnosis || 'Sin diagnóstico registrado.'}
          </p>
        </div>

        <div className="patient-clinical-note">
          <strong>Notas clínicas</strong>
          <p>
            {patient.clinical_notes || 'Sin notas clínicas registradas.'}
          </p>
        </div>
      </section>

      <section className="patient-detail-section">
        <div className="panel-heading-row">
          <div>
            <span className="section-kicker">
              TRATAMIENTO
            </span>
            <h3>Ejercicios y progreso</h3>
          </div>
        </div>

        {assignments.length ? (
          <div className="patient-treatment-list">
            {assignments.map((assignment) => {
              const relatedSessions = sessions.filter(
                (session) =>
                  session.assignment_id === assignment.id
              );

              const completedForAssignment =
                relatedSessions.filter(
                  (session) =>
                    session.status === 'completada'
                ).length;

              const completed = Number(
                assignment.completed_sessions ??
                  completedForAssignment
              );

              const target = Number(
                assignment.target_sessions || 0
              );

              const progress =
                target > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (completed / target) * 100
                      )
                    )
                  : null;

              return (
                <article
                  className="patient-treatment-card"
                  key={assignment.id}
                >
                  <div className="patient-treatment-head">
                    <div>
                      <span
                        className={`status ${
                          assignment.active ? 'ok' : 'off'
                        }`}
                      >
                        {assignment.active
                          ? 'Activo'
                          : 'Finalizado'}
                      </span>

                      <h4>
                        {assignment.exercises?.name ||
                          'Ejercicio'}
                      </h4>

                      <p>
                        {assignment.exercises?.description ||
                          'Sin descripción registrada.'}
                      </p>
                    </div>

                    <Dumbbell size={24} />
                  </div>

                  <div className="patient-prescription-grid">
                    <div>
                      <strong>{assignment.series || '—'}</strong>
                      <span>Series</span>
                    </div>

                    <div>
                      <strong>
                        {assignment.repetitions || '—'}
                      </strong>
                      <span>Repeticiones</span>
                    </div>

                    <div>
                      <strong>
                        {assignment.frequency || '—'}
                      </strong>
                      <span>Frecuencia</span>
                    </div>

                    <div>
                      <strong>
                        {target > 0
                          ? `${completed}/${target}`
                          : completed}
                      </strong>
                      <span>Sesiones completadas</span>
                    </div>
                  </div>

                  {progress !== null && (
                    <div className="treatment-progress">
                      <div className="treatment-progress-label">
                        <span>Progreso</span>
                        <strong>{progress}%</strong>
                      </div>

                      <div className="treatment-progress-track">
                        <span
                          style={{
                            width: `${progress}%`
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {assignment.exercises?.instructions && (
                    <div className="patient-instruction-box">
                      <strong>
                        Instrucciones del ejercicio
                      </strong>
                      <span>
                        {assignment.exercises.instructions}
                      </span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <Dumbbell size={32} />
            <p>
              Este paciente todavía no tiene ejercicios asignados.
            </p>
          </div>
        )}
      </section>

      <section className="patient-detail-section">
        <div className="panel-heading-row">
          <div>
            <span className="section-kicker">
              HISTORIAL
            </span>
            <h3>Sesiones realizadas</h3>
          </div>
        </div>

        {sessions.length ? (
          <div className="patient-session-list">
            {sessions.map((session) => (
              <article
                className="patient-session-card"
                key={session.id}
              >
                <div
                  className={`patient-session-status ${
                    session.status === 'completada'
                      ? 'done'
                      : session.status === 'cancelada'
                        ? 'cancelled'
                        : 'progress'
                  }`}
                >
                  {session.status === 'completada' ? (
                    <CheckCircle2 size={22} />
                  ) : (
                    <Activity size={22} />
                  )}
                </div>

                <div className="patient-session-copy">
                  <strong>
                    {session.exercises?.name || 'Ejercicio'}
                  </strong>

                  <span>
                    {session.started_at
                      ? new Date(
                          session.started_at
                        ).toLocaleString('es-CL', {
                          dateStyle: 'medium',
                          timeStyle: 'short'
                        })
                      : 'Sin fecha registrada'}
                  </span>
                </div>

                <span
                  className={`patient-friendly-status ${session.status}`}
                >
                  {formatStatus(session.status)}
                </span>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty">
            <Activity size={32} />
            <p>Todavía no hay sesiones registradas.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Info({ label, value }) {
  return (
    <div className="patient-detail-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatStatus(status) {
  if (status === 'completada') return 'Completada';
  if (status === 'en_progreso') return 'En progreso';
  return 'Cancelada';
}

function Modal({
  title,
  onClose,
  children,
  wide = false
}) {
  return (
    <div className="modal-backdrop">
      <div
        className={`modal ${
          wide ? 'modal-wide' : ''
        }`}
      >
        <div className="modal-header">
          <div>
            <span className="section-kicker">
              SRD
            </span>
            <h2>{title}</h2>
          </div>

          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}