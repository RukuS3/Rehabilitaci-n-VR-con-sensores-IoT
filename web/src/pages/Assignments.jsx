import React, {
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import {
  CalendarDays,
  ClipboardCheck,
  Plus,
  Power,
  UserRound
} from 'lucide-react';

import { supabase } from '../lib/supabase';
import { PageTitle } from './Dashboard';

export default function Assignments({ profile }) {
  const [patients, setPatients] = useState([]);
  const [exercises, setExercises] = useState([]);
  const [items, setItems] = useState([]);

  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('info');

  const [editing, setEditing] = useState(null);

  const [busy, setBusy] = useState(false);

  const busyRef = useRef(false);

  /*
    Solo el kinesiólogo administra pautas.

    El administrador entra en modo supervisión.
  */
  const canManage =
    profile.role === 'kinesiologo';

  /* ============================================================
     CARGAR DATOS
     ============================================================ */

  async function load() {
    /*
      Los pacientes del selector solo son necesarios
      cuando entra un kinesiólogo.
    */
    let patientQuery = supabase
      .from('profiles')
      .select(`
        id,
        full_name,
        active,
        assigned_kinesiologo_id
      `)
      .eq('role', 'paciente')
      .eq('active', true)
      .order('full_name');

    /*
      También cargamos el estado del paciente para
      ocultar pautas de pacientes desactivados.
    */
    let assignmentQuery = supabase
      .from('assignments')
      .select(`
        id,
        patient_id,
        exercise_id,
        kinesiologo_id,
        series,
        repetitions,
        duration_seconds,
        rest_seconds,
        target_sessions,
        completed_sessions,
        frequency,
        start_date,
        end_date,
        active,

        profiles:patient_id(
          full_name,
          active
        ),

        exercises:exercise_id(
          name
        ),

        kine:kinesiologo_id(
          full_name
        )
      `)
      .order('created_at', {
        ascending: false
      });

    /*
      El kinesiólogo solo puede trabajar con
      sus pacientes y sus propias pautas.
    */
    if (profile.role === 'kinesiologo') {
      patientQuery = patientQuery.eq(
        'assigned_kinesiologo_id',
        profile.id
      );

      assignmentQuery = assignmentQuery.eq(
        'kinesiologo_id',
        profile.id
      );
    }

    const requests = [
      patientQuery,

      supabase
        .from('exercises')
        .select('id, name')
        .eq('active', true)
        .order('name'),

      assignmentQuery
    ];

    const results =
      await Promise.all(requests);

    const [
      patientResult,
      exerciseResult,
      assignmentResult
    ] = results;

    const failure =
      results.find(
        (result) => result?.error
      )?.error;

    if (failure) {
      setMessage(
        failure.message
      );

      setMessageType(
        'error'
      );

      return;
    }

    setPatients(
      patientResult.data || []
    );

    setExercises(
      exerciseResult.data || []
    );

    /*
      BUG-04:
      Las pautas siguen guardadas en Supabase,
      pero las de pacientes inactivos no aparecen
      como asignaciones vigentes.
    */
    const visibleAssignments = (
      assignmentResult.data || []
    ).filter(
      (assignment) =>
        assignment.profiles?.active === true
    );

    setItems(
      visibleAssignments
    );

    /*
      Si el kinesiólogo estaba editando una pauta
      y el paciente deja de estar activo, cancelamos
      la edición.
    */
    setEditing((current) => {
      if (!current) {
        return null;
      }

      const stillVisible =
        visibleAssignments.some(
          (assignment) =>
            assignment.id === current.id
        );

      return stillVisible
        ? current
        : null;
    });
  }

  useEffect(() => {
    load();
  }, [
    profile.id,
    profile.role
  ]);

  /* ============================================================
     CONTADOR
     ============================================================ */

  const activeCount = useMemo(
    () =>
      items.filter(
        (item) =>
          item.active &&
          item.profiles?.active === true
      ).length,
    [items]
  );

  /* ============================================================
     CREAR / EDITAR PAUTA
     SOLO KINESIÓLOGO
     ============================================================ */

  async function create(event) {
    event.preventDefault();

    if (!canManage) {
      setMessage(
        'El administrador puede supervisar las pautas, pero solo el kinesiólogo responsable puede crearlas o modificarlas.'
      );

      setMessageType(
        'warning'
      );

      return;
    }

    if (busyRef.current) {
      return;
    }

    const formElement =
      event.currentTarget;

    const form =
      new FormData(formElement);

    const dose = {
      series: Number(
        form.get('series')
      ),

      repetitions: Number(
        form.get('repetitions')
      ),

      duration_seconds: Number(
        form.get('duration_seconds')
      ),

      rest_seconds: Number(
        form.get('rest_seconds')
      ),

      target_sessions: Number(
        form.get('target_sessions')
      ),

      frequency:
        form.get('frequency'),

      start_date:
        form.get('start_date') ||
        null,

      end_date:
        form.get('end_date') ||
        null
    };

    const positiveFields = [
      'series',
      'repetitions',
      'duration_seconds',
      'target_sessions'
    ];

    const invalidPositive =
      positiveFields.some(
        (key) =>
          !Number.isInteger(
            dose[key]
          ) ||
          dose[key] <= 0
      );

    const invalidRest =
      !Number.isInteger(
        dose.rest_seconds
      ) ||
      dose.rest_seconds < 0;

    const invalidTarget =
      editing &&
      dose.target_sessions <
        Number(
          editing.completed_sessions ||
            0
        );

    if (
      invalidPositive ||
      invalidRest ||
      invalidTarget
    ) {
      setMessage(
        'Revisa series, repeticiones, segundos, descanso y total de sesiones. El total no puede ser menor que las completadas.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    const patientId =
      editing?.patient_id ||
      form.get('patient_id');

    const exerciseId =
      editing?.exercise_id ||
      form.get('exercise_id');

    const kinesiologoId =
      profile.id;

    if (!patientId) {
      setMessage(
        'Selecciona un paciente.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    if (!exerciseId) {
      setMessage(
        'Selecciona un ejercicio.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    busyRef.current = true;

    setBusy(true);

    setMessage('');

    try {
      /*
        Antes de guardar comprobamos nuevamente
        que el paciente siga activo y asignado
        al kinesiólogo actual.
      */
      const {
        data: patient,
        error: patientError
      } = await supabase
        .from('profiles')
        .select(`
          id,
          active,
          assigned_kinesiologo_id
        `)
        .eq('id', patientId)
        .eq('role', 'paciente')
        .single();

      if (patientError) {
        throw patientError;
      }

      if (!patient?.active) {
        setMessage(
          'Este paciente se encuentra inactivo y no puede recibir nuevas asignaciones.'
        );

        setMessageType(
          'error'
        );

        setEditing(null);

        await load();

        return;
      }

      if (
        patient.assigned_kinesiologo_id !==
        profile.id
      ) {
        setMessage(
          'Este paciente ya no está asignado a tu atención.'
        );

        setMessageType(
          'error'
        );

        setEditing(null);

        await load();

        return;
      }

      let query;

      if (editing) {
        query = supabase
          .from('assignments')
          .update(dose)
          .eq(
            'id',
            editing.id
          );
      } else {
        query = supabase
          .from('assignments')
          .insert({
            ...dose,

            patient_id:
              patientId,

            exercise_id:
              exerciseId,

            kinesiologo_id:
              kinesiologoId
          });
      }

      const {
        error
      } = await query
        .select('id')
        .single();

      if (error) {
        throw error;
      }

      setMessage(
        editing
          ? 'Pauta actualizada. La sesión ya iniciada conserva sus indicaciones originales.'
          : 'Ejercicio asignado correctamente.'
      );

      setMessageType(
        'success'
      );

      formElement.reset();

      setEditing(null);

      await load();
    } catch (error) {
      setMessage(
        error.message ||
          'No se pudo guardar la pauta.'
      );

      setMessageType(
        'error'
      );
    } finally {
      busyRef.current = false;

      setBusy(false);
    }
  }

  /* ============================================================
     ACTIVAR / DESACTIVAR
     SOLO KINESIÓLOGO
     ============================================================ */

  async function toggle(item) {
    if (!canManage) {
      return;
    }

    if (
      item.profiles?.active !== true
    ) {
      setMessage(
        'No puedes modificar una pauta de un paciente inactivo.'
      );

      setMessageType(
        'error'
      );

      await load();

      return;
    }

    const {
      error
    } = await supabase
      .from('assignments')
      .update({
        active:
          !item.active
      })
      .eq(
        'id',
        item.id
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
      item.active
        ? 'Asignación desactivada.'
        : 'Asignación reactivada.'
    );

    setMessageType(
      'success'
    );

    await load();
  }

  /* ============================================================
     UI
     ============================================================ */

  return (
    <div>
      <PageTitle
        eyebrow="PLAN DE REHABILITACIÓN"
        title={
          canManage
            ? 'Asignación de ejercicios'
            : 'Supervisión de asignaciones'
        }
        subtitle={
          canManage
            ? 'Define las pautas de rehabilitación para los pacientes que tienes a cargo.'
            : 'Revisa las pautas creadas por los kinesiólogos y supervisa el avance de los pacientes.'
        }
      />

      {message && (
        <div
          className={`alert ${messageType}`}
        >
          {message}
        </div>
      )}

      {profile.role === 'admin' && (
        <div className="form-note top-gap">
          <strong>
            Modo supervisión:
          </strong>

          El administrador puede revisar las
          asignaciones registradas. La creación
          y modificación de pautas corresponde
          al kinesiólogo responsable del paciente.
        </div>
      )}

      <div className="summary-strip">
        <div className="summary-strip-icon">
          <ClipboardCheck
            size={21}
          />
        </div>

        <div>
          <strong>
            {activeCount}
          </strong>

          <span>
            asignaciones activas
          </span>
        </div>
      </div>

      <div
        className={
          canManage
            ? 'two-column assignment-layout'
            : 'assignment-supervision-layout'
        }
      >
        {/* =====================================================
            FORMULARIO
            SOLO KINESIÓLOGO
            ===================================================== */}

        {canManage && (
          <form
            key={
              editing?.id ||
              'new'
            }
            className="panel form-stack sticky-panel"
            onSubmit={create}
          >
            <div className="panel-heading-row">
              <div>
                <span className="section-kicker">
                  NUEVA PAUTA
                </span>

                <h3>
                  <Plus
                    size={18}
                  />

                  {editing
                    ? 'Editar pauta'
                    : 'Crear asignación'}
                </h3>
              </div>
            </div>

            <label>
              Paciente

              <select
                name="patient_id"
                defaultValue={
                  editing?.patient_id ||
                  ''
                }
                disabled={
                  !!editing ||
                  busy
                }
                required
              >
                <option value="">
                  Seleccionar paciente…
                </option>

                {patients.map(
                  (patient) => (
                    <option
                      key={
                        patient.id
                      }
                      value={
                        patient.id
                      }
                    >
                      {
                        patient.full_name
                      }
                    </option>
                  )
                )}
              </select>
            </label>

            <label>
              Ejercicio

              <select
                name="exercise_id"
                defaultValue={
                  editing?.exercise_id ||
                  ''
                }
                disabled={
                  !!editing ||
                  busy
                }
                required
              >
                <option value="">
                  Seleccionar ejercicio…
                </option>

                {exercises.map(
                  (exercise) => (
                    <option
                      key={
                        exercise.id
                      }
                      value={
                        exercise.id
                      }
                    >
                      {
                        exercise.name
                      }
                    </option>
                  )
                )}
              </select>
            </label>

            <div className="form-grid">
              <label>
                Series

                <input
                  name="series"
                  type="number"
                  min="1"
                  defaultValue={
                    editing?.series ??
                    3
                  }
                  required
                />
              </label>

              <label>
                Repeticiones

                <input
                  name="repetitions"
                  type="number"
                  min="1"
                  defaultValue={
                    editing?.repetitions ??
                    10
                  }
                  required
                />
              </label>
            </div>

            <div className="form-grid">
              <label>
                Segundos por repetición

                <input
                  name="duration_seconds"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={
                    editing?.duration_seconds ??
                    ''
                  }
                  required
                />
              </label>

              <label>
                Descanso entre series (s)

                <input
                  name="rest_seconds"
                  type="number"
                  min="0"
                  step="1"
                  defaultValue={
                    editing?.rest_seconds ??
                    0
                  }
                  required
                />
              </label>

              <label>
                Total de sesiones

                <input
                  name="target_sessions"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={
                    editing?.target_sessions ??
                    ''
                  }
                  required
                />
              </label>
            </div>

            <label>
              Frecuencia

              <input
                name="frequency"
                defaultValue={
                  editing?.frequency ??
                  '3 veces por semana'
                }
                required
              />
            </label>

            <div className="form-grid">
              <label>
                Fecha de inicio

                <input
                  name="start_date"
                  type="date"
                  defaultValue={
                    editing?.start_date ||
                    ''
                  }
                />
              </label>

              <label>
                Fecha de término

                <input
                  name="end_date"
                  type="date"
                  defaultValue={
                    editing?.end_date ||
                    ''
                  }
                />
              </label>
            </div>

            <button
              className="primary-button full"
              disabled={busy}
            >
              <ClipboardCheck
                size={18}
              />

              {busy
                ? 'Guardando…'
                : editing
                  ? 'Guardar pauta'
                  : 'Asignar ejercicio'}
            </button>

            {editing && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setEditing(null);

                  setMessage('');
                }}
              >
                Cancelar edición
              </button>
            )}
          </form>
        )}

        {/* =====================================================
            SEGUIMIENTO
            ADMIN Y KINESIÓLOGO
            ===================================================== */}

        <section className="panel">
          <div className="panel-heading-row">
            <div>
              <span className="section-kicker">
                {canManage
                  ? 'SEGUIMIENTO'
                  : 'SUPERVISIÓN'}
              </span>

              <h3>
                Asignaciones registradas
              </h3>
            </div>

            <span className="mini-pill">
              {items.length} total
            </span>
          </div>

          <div className="assignment-list">
            {items.map(
              (item) => (
                <article
                  className={`assignment-card ${
                    !item.active
                      ? 'assignment-off'
                      : ''
                  }`}
                  key={
                    item.id
                  }
                >
                  <div className="assignment-card-main">
                    <div className="assignment-icon">
                      <ClipboardCheck
                        size={20}
                      />
                    </div>

                    <div>
                      <strong>
                        {item.profiles
                          ?.full_name ||
                          'Paciente'}
                      </strong>

                      <span>
                        {item.exercises
                          ?.name ||
                          'Ejercicio'}
                      </span>
                    </div>
                  </div>

                  <div className="assignment-meta">
                    <span>
                      <UserRound
                        size={14}
                      />

                      {item.kine
                        ?.full_name ||
                        'Sin kinesiólogo'}
                    </span>

                    <span>
                      <ClipboardCheck
                        size={14}
                      />

                      {item.series}{' '}
                      series ×{' '}
                      {
                        item.repetitions
                      }{' '}
                      rep.
                    </span>

                    <span>
                      <CalendarDays
                        size={14}
                      />

                      {
                        item.frequency
                      }
                    </span>

                    <span>
                      {
                        item.duration_seconds
                      }{' '}
                      s/repetición ·{' '}
                      {
                        item.rest_seconds
                      }{' '}
                      s descanso
                    </span>

                    <span>
                      {item.completed_sessions ||
                        0}{' '}
                      de{' '}
                      {item.target_sessions ??
                        'sin meta'}{' '}
                      sesiones completadas
                    </span>
                  </div>

                  <div className="assignment-footer">
                    <span
                      className={`status ${
                        item.active
                          ? 'ok'
                          : 'off'
                      }`}
                    >
                      {item.active
                        ? 'Activa'
                        : 'Inactiva'}
                    </span>

                    {/* El admin solo supervisa */}

                    {canManage && (
                      <div
                        style={{
                          display: 'flex',
                          gap: '8px',
                          flexWrap: 'wrap'
                        }}
                      >
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => {
                            setEditing(
                              item
                            );

                            setMessage(
                              ''
                            );

                            window.scrollTo({
                              top: 0,
                              behavior: 'smooth'
                            });
                          }}
                        >
                          Editar pauta
                        </button>

                        <button
                          type="button"
                          className="ghost-button compact"
                          disabled={busy}
                          onClick={() =>
                            toggle(
                              item
                            )
                          }
                        >
                          <Power
                            size={15}
                          />

                          {item.active
                            ? 'Desactivar'
                            : 'Reactivar'}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              )
            )}

            {!items.length && (
              <div className="empty">
                <ClipboardCheck
                  size={32}
                />

                <p>
                  No hay asignaciones de
                  pacientes activos para
                  mostrar.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}