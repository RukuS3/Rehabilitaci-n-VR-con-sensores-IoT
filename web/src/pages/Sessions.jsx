import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import {
  Activity,
  CheckCircle2,
  Gauge,
  History,
  Play,
  Radio,
  StopCircle,
  TriangleAlert
} from 'lucide-react';

import { supabase } from '../lib/supabase';
import {
  iniciarSesionVr,
  cancelarSesionVr
} from '../lib/rehabvr-sesiones.mjs';
import { useVrControl } from '../lib/useVrControl';
import VrControlStatus from '../components/VrControlStatus';
import { PageTitle } from './Dashboard';

/* ============================================================
   CLASIFICACIÓN DE SENSORES
   Misma regla utilizada en Exercises.jsx
   ============================================================ */

function isVrData(sensor) {
  return (
    String(sensor?.unit || '')
      .trim()
      .toLowerCase() === 'estado'
  );
}

function isIncompleteSensor(sensor) {
  if (isVrData(sensor)) {
    return false;
  }

  const name = String(
    sensor?.name || ''
  )
    .trim()
    .toLowerCase();

  const min = Number(
    sensor?.min_value
  );

  const max = Number(
    sensor?.max_value
  );

  if (
    !name ||
    name === 'n/a' ||
    name === 'na'
  ) {
    return true;
  }

  if (
    sensor?.min_value === null ||
    sensor?.min_value === undefined ||
    sensor?.min_value === '' ||
    sensor?.max_value === null ||
    sensor?.max_value === undefined ||
    sensor?.max_value === ''
  ) {
    return true;
  }

  if (
    !Number.isFinite(min) ||
    !Number.isFinite(max)
  ) {
    return true;
  }

  if (
    min === 0 &&
    max === 0
  ) {
    return true;
  }

  return false;
}

function classifySensors(
  sensors = []
) {
  return {
    physical:
      sensors.filter(
        (sensor) =>
          !isVrData(sensor) &&
          !isIncompleteSensor(
            sensor
          )
      ),

    vr:
      sensors.filter(
        (sensor) =>
          isVrData(sensor)
      ),

    incomplete:
      sensors.filter(
        (sensor) =>
          isIncompleteSensor(
            sensor
          )
      )
  };
}

export default function Sessions({
  profile
}) {
  if (
    profile.role ===
    'paciente'
  ) {
    return (
      <PatientSessions
        key={profile.id}
        profile={profile}
      />
    );
  }

  return (
    <StaffSessions
      key={profile.id}
      profile={profile}
    />
  );
}

/* ============================================================
   ADMIN / KINESIÓLOGO
   ============================================================ */

function StaffSessions({
  profile
}) {
  const [
    sessions,
    setSessions
  ] = useState([]);

  const [
    assignments,
    setAssignments
  ] = useState([]);

  const [
    selected,
    setSelected
  ] = useState(null);

  const [
    live,
    setLive
  ] = useState(null);

  const [
    sensors,
    setSensors
  ] = useState([]);

  const [
    latestReadings,
    setLatestReadings
  ] = useState([]);

  const [
    readingError,
    setReadingError
  ] = useState('');

  const [
    message,
    setMessage
  ] = useState('');

  const [
    messageType,
    setMessageType
  ] = useState('info');

  const [
    busy,
    setBusy
  ] = useState(false);

  const busyRef =
    useRef(false);

  const mounted =
    useRef(true);

  const revision =
    useRef(0);

  const handledTerminal =
    useRef(new Set());

  const isAdmin =
    profile?.role ===
    'admin';

  const isKine =
    profile?.role ===
    'kinesiologo';

  /* ============================================================
     CLASIFICACIÓN
     ============================================================ */

  const classifiedSensors =
    useMemo(
      () =>
        classifySensors(
          sensors
        ),
      [sensors]
    );

  /* ============================================================
     CARGA GENERAL
     ============================================================ */

  const load =
    useCallback(
      async () => {
        const request =
          ++revision.current;

        try {
          let sessionQuery =
            supabase
              .from(
                'sessions'
              )
              .select(`
                *,
                profiles:patient_id(
                  full_name
                ),
                exercises:exercise_id(
                  name
                )
              `)
              .order(
                'started_at',
                {
                  ascending:
                    false
                }
              );

          if (isKine) {
            sessionQuery =
              sessionQuery.eq(
                'kinesiologo_id',
                profile.id
              );
          }

          const sessionResult =
            await sessionQuery;

          if (
            sessionResult.error
          ) {
            throw sessionResult.error;
          }

          if (
            !mounted.current ||
            request !==
              revision.current
          ) {
            return;
          }

          setSessions(
            sessionResult.data ||
              []
          );

          /*
            Solo el kinesiólogo
            necesita tratamientos
            para iniciar sesiones.
          */
          if (isKine) {
            const assignmentResult =
              await supabase
                .from(
                  'assignments'
                )
                .select(`
                  id,
                  patient_id,
                  exercise_id,
                  kinesiologo_id,
                  series,
                  repetitions,
                  frequency,
                  duration_seconds,
                  rest_seconds,
                  target_sessions,
                  completed_sessions,
                  notes,
                  profiles:patient_id(
                    full_name
                  ),
                  exercises:exercise_id(
                    name
                  )
                `)
                .eq(
                  'active',
                  true
                )
                .eq(
                  'kinesiologo_id',
                  profile.id
                )
                .order(
                  'created_at',
                  {
                    ascending:
                      false
                  }
                );

            if (
              assignmentResult.error
            ) {
              throw assignmentResult.error;
            }

            if (
              !mounted.current ||
              request !==
                revision.current
            ) {
              return;
            }

            setAssignments(
              assignmentResult.data ||
                []
            );
          } else {
            setAssignments([]);
          }
        } catch (error) {
          if (
            mounted.current &&
            request ===
              revision.current
          ) {
            setMessage(
              error.message ||
                'No se pudieron cargar las sesiones.'
            );

            setMessageType(
              'error'
            );
          }
        }
      },
      [
        profile.id,
        isKine
      ]
    );

  useEffect(() => {
    mounted.current = true;

    void load();

    return () => {
      mounted.current = false;

      revision.current += 1;
    };
  }, [load]);

  /* ============================================================
     CONTROL VR

     BUG QA:
     solo procesamos eventos
     correspondientes a la sesión
     actualmente abierta.
     ============================================================ */

  const control =
    useVrControl(
      live?.id,
      (state) => {
        if (
          !state?.session_id ||
          !live?.id ||
          state.session_id !==
            live.id ||
          handledTerminal.current.has(
            state.session_id
          )
        ) {
          return;
        }

        handledTerminal.current.add(
          state.session_id
        );

        setLive(
          (current) =>
            current?.id ===
            state.session_id
              ? {
                  ...current,
                  status:
                    state.status
                }
              : current
        );

        setMessage(
          state.status ===
            'completada'
            ? 'Sesión completada automáticamente por el visor. El progreso fue actualizado.'
            : 'Sesión cancelada. No contará como completada.'
        );

        setMessageType(
          state.status ===
            'completada'
            ? 'success'
            : 'info'
        );

        void load();
      }
    );

  /* ============================================================
     CARGAR SENSORES DEL EJERCICIO
     ============================================================ */

  useEffect(() => {
    let disposed =
      false;

    async function loadSensors() {
      setSensors([]);

      if (
        !live?.exercise_id
      ) {
        return;
      }

      try {
        const {
          data,
          error
        } = await supabase
          .from('sensors')
          .select(`
            id,
            exercise_id,
            name,
            body_zone,
            min_value,
            max_value,
            unit,
            created_at
          `)
          .eq(
            'exercise_id',
            live.exercise_id
          )
          .order(
            'created_at',
            {
              ascending:
                true
            }
          );

        if (error) {
          throw error;
        }

        if (!disposed) {
          setSensors(
            data || []
          );
        }
      } catch (error) {
        if (!disposed) {
          setReadingError(
            error.message ||
              'No se pudieron cargar los sensores del ejercicio.'
          );
        }
      }
    }

    void loadSensors();

    return () => {
      disposed = true;
    };
  }, [
    live?.exercise_id
  ]);

  /* ============================================================
     LECTURAS DE SENSORES
     ============================================================ */

  useEffect(() => {
    setLatestReadings([]);
    setReadingError('');

    if (!live?.id) {
      return undefined;
    }

    let stopped =
      false;

    let timer;

    const sessionId =
      live.id;

    async function refreshReadings() {
      try {
        const {
          data,
          error
        } = await supabase
          .from(
            'sensor_readings'
          )
          .select(`
            id,
            session_id,
            exercise_id,
            sensor_id,
            value,
            unit,
            in_range,
            recorded_at,
            sensor:sensor_id(
              id,
              name,
              body_zone,
              min_value,
              max_value,
              unit
            )
          `)
          .eq(
            'session_id',
            sessionId
          )
          .order(
            'recorded_at',
            {
              ascending:
                false
            }
          )
          .limit(30);

        if (error) {
          throw error;
        }

        if (!stopped) {
          setLatestReadings(
            data || []
          );

          setReadingError('');
        }
      } catch (error) {
        if (!stopped) {
          setReadingError(
            error.message ||
              'No se pudieron actualizar las lecturas.'
          );
        }
      } finally {
        if (!stopped) {
          timer =
            setTimeout(
              refreshReadings,
              1500
            );
        }
      }
    }

    void refreshReadings();

    return () => {
      stopped = true;

      clearTimeout(
        timer
      );
    };
  }, [live?.id]);

  /* ============================================================
     ÚLTIMA LECTURA POR SENSOR
     ============================================================ */

  const latestBySensor =
    useMemo(() => {
      const map =
        new Map();

      for (
        const reading of
          latestReadings
      ) {
        if (
          !reading.sensor_id ||
          map.has(
            reading.sensor_id
          )
        ) {
          continue;
        }

        map.set(
          reading.sensor_id,
          reading
        );
      }

      return map;
    }, [latestReadings]);

  /* ============================================================
     INICIAR SESIÓN
     ============================================================ */

  async function startSession() {
    if (!isKine) {
      setMessage(
        'Solo el kinesiólogo puede iniciar una sesión clínica.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    if (!selected) {
      setMessage(
        'Selecciona un tratamiento antes de iniciar la sesión.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    if (
      selected.kinesiologo_id !==
      profile.id
    ) {
      setMessage(
        'No puedes iniciar una sesión correspondiente a otro kinesiólogo.'
      );

      setMessageType(
        'error'
      );

      return;
    }

    if (
      busyRef.current ||
      live
    ) {
      return;
    }

    busyRef.current =
      true;

    setBusy(true);
    setMessage('');

    try {
      const data =
        await iniciarSesionVr(
          supabase,
          selected.id
        );

      if (
        !mounted.current
      ) {
        return;
      }

      handledTerminal.current.delete(
        data.id
      );

      setLive({
        ...data,
        profiles:
          selected.profiles,
        exercises:
          selected.exercises
      });

      setSensors([]);

      setLatestReadings(
        []
      );

      setMessage(
        'Sesión iniciada. Selecciona esta sesión en el visor del paciente para comenzar.'
      );

      setMessageType(
        'success'
      );

      void load();
    } catch (error) {
      if (
        mounted.current
      ) {
        setMessage(
          error.message ||
            'No se pudo iniciar la sesión.'
        );

        setMessageType(
          'error'
        );
      }
    } finally {
      busyRef.current =
        false;

      if (
        mounted.current
      ) {
        setBusy(false);
      }
    }
  }

  /* ============================================================
     CANCELAR SESIÓN
     ============================================================ */

  async function cancelSession() {
    if (
      !isKine ||
      !live ||
      live.status !==
        'en_progreso' ||
      busyRef.current
    ) {
      return;
    }

    if (
      !window.confirm(
        '¿Cancelar esta sesión? No contará como completada.'
      )
    ) {
      return;
    }

    const sessionId =
      live.id;

    busyRef.current =
      true;

    setBusy(true);
    setMessage('');

    try {
      const row =
        await cancelarSesionVr(
          supabase,
          sessionId
        );

      if (
        !mounted.current
      ) {
        return;
      }

      setLive(
        (current) =>
          current?.id ===
          sessionId
            ? {
                ...current,
                ...row
              }
            : current
      );

      setMessage(
        row.status ===
          'completada'
          ? 'La sesión ya había sido completada por el visor.'
          : 'Sesión cancelada. No contará como completada.'
      );

      setMessageType(
        row.status ===
          'completada'
          ? 'success'
          : 'info'
      );

      void load();
    } catch (error) {
      if (
        mounted.current
      ) {
        setMessage(
          error.message ||
            'No se pudo cancelar la sesión.'
        );

        setMessageType(
          'error'
        );
      }
    } finally {
      busyRef.current =
        false;

      if (
        mounted.current
      ) {
        setBusy(false);
      }
    }
  }

  function closeLiveView() {
    if (
      busyRef.current
    ) {
      return;
    }

    setLive(null);
    setSelected(null);
    setSensors([]);
    setLatestReadings([]);
    setReadingError('');
    setMessage('');
  }

  function openSession(
    row
  ) {
    if (
      !isKine ||
      busyRef.current
    ) {
      return;
    }

    setLive(row);
    setMessage('');
    setReadingError('');

    setSelected(
      assignments.find(
        (assignment) =>
          assignment.id ===
          row.assignment_id
      ) || null
    );
  }

  /* ============================================================
     ADMIN
     ============================================================ */

  if (isAdmin) {
    return (
      <div>
        <PageTitle
          eyebrow="SUPERVISIÓN CLÍNICA"
          title="Sesiones de rehabilitación"
          subtitle="Consulta el historial general de sesiones realizadas por kinesiólogos y pacientes."
        />

        <div className="alert info">
          <strong>
            Vista administrativa.
          </strong>{' '}
          El administrador supervisa
          las sesiones. Su inicio y
          control corresponde al
          kinesiólogo responsable y
          al sistema VR.
        </div>

        {message && (
          <div
            className={`alert ${messageType}`}
          >
            {message}
          </div>
        )}

        <section className="panel history-panel">
          <div className="panel-heading-row">
            <div>
              <span className="section-kicker">
                HISTORIAL GENERAL
              </span>

              <h3>
                <History
                  size={18}
                />
                Sesiones
                registradas
              </h3>
            </div>

            <span className="mini-pill">
              {sessions.length}{' '}
              sesiones
            </span>
          </div>

          <SessionHistory
            sessions={
              sessions
            }
          />
        </section>
      </div>
    );
  }

  /* ============================================================
     KINESIÓLOGO
     ============================================================ */

  return (
    <div>
      <PageTitle
        eyebrow="MONITORIZACIÓN"
        title="Sesiones de rehabilitación"
        subtitle="Inicia una sesión y revisa claramente los sensores físicos, los datos VR y las lecturas recibidas."
      />

      {message && (
        <div
          role="status"
          className={`alert ${messageType}`}
        >
          {message}
        </div>
      )}

      <div className="session-layout">
        <section className="panel session-control-panel">
          <div className="panel-heading-row">
            <div>
              <span className="section-kicker">
                CONTROL DE SESIÓN
              </span>

              <h3>
                <Play
                  size={18}
                />
                Monitorización
                VR
              </h3>
            </div>

            <span className="connection-pill">
              <span />

              {live
                ? live.status !==
                  'en_progreso'
                  ? formatStatus(
                      live.status
                    )
                  : control.fresh
                    ? 'Estado confirmado'
                    : 'Esperando visor'
                : 'Listo'}
            </span>
          </div>

          {!live && (
            <>
              <label>
                Tratamiento del
                paciente

                <select
                  value={
                    selected?.id ||
                    ''
                  }
                  onChange={(
                    event
                  ) =>
                    setSelected(
                      assignments.find(
                        (
                          assignment
                        ) =>
                          assignment.id ===
                          event.target
                            .value
                      ) || null
                    )
                  }
                  disabled={busy}
                >
                  <option value="">
                    Seleccionar
                    paciente y
                    ejercicio…
                  </option>

                  {assignments.map(
                    (
                      assignment
                    ) => (
                      <option
                        key={
                          assignment.id
                        }
                        value={
                          assignment.id
                        }
                      >
                        {assignment
                          .profiles
                          ?.full_name ||
                          'Paciente'}
                        {' · '}
                        {assignment
                          .exercises
                          ?.name ||
                          'Ejercicio'}
                      </option>
                    )
                  )}
                </select>
              </label>

              {!assignments.length && (
                <div className="alert info">
                  No tienes
                  tratamientos
                  activos.
                </div>
              )}

              {selected && (
                <div className="form-note">
                  <strong>
                    Pauta:
                  </strong>{' '}
                  {selected.series}{' '}
                  series ×{' '}
                  {
                    selected.repetitions
                  }{' '}
                  repeticiones

                  {selected.duration_seconds
                    ? ` · ${selected.duration_seconds} s por repetición`
                    : ''}

                  {selected.rest_seconds !==
                    null &&
                  selected.rest_seconds !==
                    undefined
                    ? ` · ${selected.rest_seconds} s descanso`
                    : ''}

                  {selected.frequency
                    ? ` · ${selected.frequency}`
                    : ''}
                </div>
              )}

              <button
                type="button"
                className="primary-button full top-gap"
                onClick={
                  startSession
                }
                disabled={
                  !selected ||
                  busy
                }
              >
                <Play
                  size={17}
                />

                {busy
                  ? 'Iniciando…'
                  : 'Iniciar sesión VR'}
              </button>
            </>
          )}

          {live && (
            <div className="live-session">
              <div className="live-session-head">
                <span className="live-dot">
                  <Radio
                    size={14}
                  />
                  SESIÓN VR
                </span>

                <span>
                  Sesión #
                  {live.id?.slice(
                    0,
                    6
                  )}
                </span>
              </div>

              <h3>
                {live.profiles
                  ?.full_name ||
                  selected
                    ?.profiles
                    ?.full_name ||
                  'Paciente'}
              </h3>

              <p className="live-exercise">
                {live.exercises
                  ?.name ||
                  selected
                    ?.exercises
                    ?.name ||
                  'Ejercicio'}
              </p>

              <VrControlStatus
                control={
                  control
                }
              />

              <div className="form-note">
                La sesión se
                completa
                automáticamente
                cuando el paciente
                termina todas las
                series en el visor.
              </div>

              <div className="button-row">
                {live.status ===
                  'en_progreso' && (
                  <button
                    type="button"
                    className="danger-button filled"
                    onClick={
                      cancelSession
                    }
                    disabled={
                      busy
                    }
                  >
                    <StopCircle
                      size={
                        17
                      }
                    />

                    {busy
                      ? 'Confirmando…'
                      : 'Cancelar sesión'}
                  </button>
                )}

                <button
                  type="button"
                  className="secondary-button"
                  onClick={
                    closeLiveView
                  }
                  disabled={
                    busy
                  }
                >
                  Volver al
                  historial
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="panel live-data-panel">
          <div className="panel-heading-row">
            <div>
              <span className="section-kicker">
                MONITORIZACIÓN
              </span>

              <h3>
                <Gauge
                  size={18}
                />
                Sensores y
                lecturas
              </h3>
            </div>
          </div>

          {readingError && (
            <div
              role="alert"
              className="alert warning"
            >
              {readingError}
            </div>
          )}

          {!live ? (
            <div className="empty">
              <Radio
                size={34}
              />

              <p>
                Inicia una
                sesión o abre una
                del historial para
                visualizar sus
                datos.
              </p>
            </div>
          ) : (
            <>
              {/* ============================
                  SENSORES FÍSICOS
                  ============================ */}

              <div className="section-heading">
                <div>
                  <span className="section-kicker">
                    SENSORES
                    FÍSICOS
                  </span>

                  <h3>
                    {
                      classifiedSensors
                        .physical
                        .length
                    }{' '}
                    {classifiedSensors
                      .physical
                      .length ===
                    1
                      ? 'sensor válido'
                      : 'sensores válidos'}
                  </h3>
                </div>
              </div>

              {classifiedSensors
                .physical
                .length ? (
                <div className="exercise-detail-sensors">
                  {classifiedSensors.physical.map(
                    (
                      sensor,
                      index
                    ) => {
                      const lastReading =
                        latestBySensor.get(
                          sensor.id
                        );

                      return (
                        <div
                          className="exercise-detail-sensor"
                          key={
                            sensor.id
                          }
                        >
                          <div className="exercise-detail-sensor-number">
                            {index +
                              1}
                          </div>

                          <div>
                            <strong>
                              {
                                sensor.name
                              }
                            </strong>

                            <span>
                              Zona:{' '}
                              {sensor.body_zone ||
                                'No especificada'}
                            </span>

                            <span>
                              Rango:{' '}
                              {
                                sensor.min_value
                              }
                              –
                              {
                                sensor.max_value
                              }{' '}
                              {
                                sensor.unit
                              }
                            </span>

                            {lastReading ? (
                              <span>
                                Última
                                lectura:{' '}
                                <strong>
                                  {
                                    lastReading.value
                                  }{' '}
                                  {
                                    lastReading.unit
                                  }
                                </strong>
                              </span>
                            ) : (
                              <span>
                                Esperando
                                lectura…
                              </span>
                            )}
                          </div>

                          {lastReading ? (
                            <span
                              className={`status ${
                                lastReading.in_range
                                  ? 'ok'
                                  : 'off'
                              }`}
                            >
                              {lastReading.in_range
                                ? 'Dentro de rango'
                                : 'Fuera de rango'}
                            </span>
                          ) : (
                            <span className="status pending">
                              Sin datos
                            </span>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              ) : (
                <div className="empty">
                  <Gauge
                    size={30}
                  />

                  <p>
                    Este ejercicio
                    no tiene
                    sensores físicos
                    válidos.
                  </p>
                </div>
              )}

              {/* ============================
                  DATOS VR
                  ============================ */}

              {classifiedSensors
                .vr.length >
                0 && (
                <>
                  <div
                    className="section-heading"
                    style={{
                      marginTop:
                        22
                    }}
                  >
                    <div>
                      <span className="section-kicker">
                        DATOS VR
                      </span>

                      <h3>
                        {
                          classifiedSensors
                            .vr
                            .length
                        }{' '}
                        {classifiedSensors
                          .vr
                          .length ===
                        1
                          ? 'estado del visor'
                          : 'estados del visor'}
                      </h3>

                      <p>
                        Estos datos
                        son
                        calculados
                        por VR. No
                        corresponden
                        a sensores
                        físicos.
                      </p>
                    </div>
                  </div>

                  <div className="exercise-detail-sensors">
                    {classifiedSensors.vr.map(
                      (
                        sensor
                      ) => {
                        const lastReading =
                          latestBySensor.get(
                            sensor.id
                          );

                        return (
                          <div
                            className="exercise-detail-sensor"
                            key={
                              sensor.id
                            }
                          >
                            <div className="exercise-detail-sensor-number">
                              VR
                            </div>

                            <div>
                              <strong>
                                {
                                  sensor.name
                                }
                              </strong>

                              <span>
                                {sensor.body_zone ||
                                  'Estado generado por VR'}
                              </span>

                              {lastReading ? (
                                <span>
                                  Estado
                                  actual:{' '}
                                  <strong>
                                    {formatVrValue(
                                      lastReading
                                    )}
                                  </strong>
                                </span>
                              ) : (
                                <span>
                                  Esperando
                                  datos del
                                  visor…
                                </span>
                              )}
                            </div>

                            {lastReading ? (
                              <span
                                className={`status ${
                                  lastReading.in_range
                                    ? 'ok'
                                    : 'off'
                                }`}
                              >
                                {lastReading.in_range
                                  ? 'Correcto'
                                  : 'Revisar'}
                              </span>
                            ) : (
                              <span className="status pending">
                                Sin datos
                              </span>
                            )}
                          </div>
                        );
                      }
                    )}
                  </div>
                </>
              )}

              {/* ============================
                  INCOMPLETOS
                  ============================ */}

              {classifiedSensors
                .incomplete
                .length >
                0 && (
                <>
                  <div
                    className="section-heading"
                    style={{
                      marginTop:
                        22
                    }}
                  >
                    <div>
                      <span className="section-kicker">
                        REVISAR
                        CONFIGURACIÓN
                      </span>

                      <h3>
                        Registros
                        incompletos
                      </h3>
                    </div>
                  </div>

                  <div className="exercise-detail-sensors">
                    {classifiedSensors.incomplete.map(
                      (
                        sensor
                      ) => (
                        <div
                          className="exercise-detail-sensor"
                          key={
                            sensor.id
                          }
                        >
                          <div className="exercise-detail-sensor-number">
                            !
                          </div>

                          <div>
                            <strong>
                              {sensor.name ||
                                'Sin nombre'}
                            </strong>

                            <span>
                              {sensor.body_zone ||
                                'Zona no especificada'}
                            </span>

                            <span>
                              Este
                              registro no
                              será
                              considerado
                              como sensor
                              válido.
                            </span>
                          </div>

                          <span className="status off">
                            Revisar
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </>
              )}

              {/* ============================
                  LECTURAS RECIENTES
                  ============================ */}

              <div
                className="section-heading"
                style={{
                  marginTop: 22
                }}
              >
                <div>
                  <span className="section-kicker">
                    ÚLTIMAS
                    LECTURAS
                  </span>

                  <h3>
                    Historial
                    reciente
                  </h3>
                </div>
              </div>

              {latestReadings.length ? (
                <div className="reading-list">
                  {latestReadings.map(
                    (
                      readingItem
                    ) => {
                      const sensor =
                        readingItem.sensor;

                      const vr =
                        isVrData(
                          sensor
                        );

                      const incomplete =
                        isIncompleteSensor(
                          sensor
                        );

                      return (
                        <div
                          className="reading-row"
                          key={
                            readingItem.id
                          }
                        >
                          <div
                            className={`reading-status ${
                              readingItem.in_range
                                ? 'reading-ok'
                                : 'reading-bad'
                            }`}
                          >
                            {readingItem.in_range ? (
                              <CheckCircle2
                                size={
                                  17
                                }
                              />
                            ) : (
                              <TriangleAlert
                                size={
                                  17
                                }
                              />
                            )}
                          </div>

                          <div>
                            <strong>
                              {sensor
                                ?.name ||
                                'Sensor'}
                            </strong>

                            <span>
                              {vr
                                ? `Dato VR · ${formatVrValue(
                                    readingItem
                                  )}`
                                : incomplete
                                  ? `Configuración incompleta · ${readingItem.value} ${readingItem.unit}`
                                  : `${sensor?.body_zone || 'Zona no especificada'} · ${readingItem.value} ${readingItem.unit}`}
                            </span>

                            {!vr &&
                              !incomplete && (
                                <span>
                                  {readingItem.in_range
                                    ? 'Dentro del rango esperado'
                                    : 'Fuera del rango esperado'}
                                </span>
                              )}
                          </div>

                          <time>
                            {new Date(
                              readingItem.recorded_at
                            ).toLocaleTimeString(
                              'es-CL',
                              {
                                hour:
                                  '2-digit',
                                minute:
                                  '2-digit',
                                second:
                                  '2-digit'
                              }
                            )}
                          </time>
                        </div>
                      );
                    }
                  )}
                </div>
              ) : (
                <div className="empty">
                  <Activity
                    size={34}
                  />

                  <p>
                    Todavía no se
                    han recibido
                    lecturas para
                    esta sesión.
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <section className="panel history-panel">
        <div className="panel-heading-row">
          <div>
            <span className="section-kicker">
              HISTORIAL
            </span>

            <h3>
              <History
                size={18}
              />
              Mis sesiones
              registradas
            </h3>
          </div>

          <button
            type="button"
            className="secondary-button"
            onClick={load}
          >
            Actualizar
            historial
          </button>
        </div>

        <SessionHistory
          sessions={
            sessions
          }
          onOpen={
            openSession
          }
        />
      </section>
    </div>
  );
}

/* ============================================================
   PACIENTE - HISTORIAL SIMPLE
   ============================================================ */

function PatientSessions({
  profile
}) {
  const [
    sessions,
    setSessions
  ] = useState([]);

  const [
    error,
    setError
  ] = useState('');

  useEffect(() => {
    let disposed =
      false;

    let timer;

    async function refresh() {
      try {
        const {
          data,
          error: failure
        } = await supabase
          .from('sessions')
          .select(`
            id,
            status,
            started_at,
            ended_at,
            exercises:exercise_id(
              name
            )
          `)
          .eq(
            'patient_id',
            profile.id
          )
          .order(
            'started_at',
            {
              ascending:
                false
            }
          );

        if (failure) {
          throw failure;
        }

        if (!disposed) {
          setSessions(
            data || []
          );

          setError('');
        }
      } catch (failure) {
        if (!disposed) {
          setError(
            failure.message ||
              'No se pudo actualizar el historial.'
          );
        }
      } finally {
        if (!disposed) {
          timer =
            setTimeout(
              refresh,
              3000
            );
        }
      }
    }

    void refresh();

    return () => {
      disposed = true;

      clearTimeout(
        timer
      );
    };
  }, [profile.id]);

  const completed =
    sessions.filter(
      (session) =>
        session.status ===
        'completada'
    ).length;

  const inProgress =
    sessions.filter(
      (session) =>
        session.status ===
        'en_progreso'
    ).length;

  return (
    <div className="patient-friendly-page">
      <PageTitle
        eyebrow="MI SEGUIMIENTO"
        title="Mis sesiones"
        subtitle="Revisa las sesiones que realizaste y las que todavía están en curso."
      />

      {error && (
        <div
          role="alert"
          className="alert error"
        >
          {error}
        </div>
      )}

      <div className="patient-session-summary">
        <div>
          <History
            size={26}
          />

          <span>
            Total
          </span>

          <strong>
            {sessions.length}
          </strong>
        </div>

        <div>
          <CheckCircle2
            size={26}
          />

          <span>
            Completadas
          </span>

          <strong>
            {completed}
          </strong>
        </div>

        <div>
          <Activity
            size={26}
          />

          <span>
            En curso
          </span>

          <strong>
            {inProgress}
          </strong>
        </div>
      </div>

      <section className="patient-simple-panel">
        <div className="patient-panel-title">
          <div>
            <History
              size={24}
            />

            <div>
              <span>
                HISTORIAL
              </span>

              <h2>
                Mis sesiones
              </h2>
            </div>
          </div>
        </div>

        {sessions.length ? (
          <div className="patient-session-list">
            {sessions.map(
              (
                session
              ) => (
                <article
                  className="patient-session-card"
                  key={
                    session.id
                  }
                >
                  <div
                    className={`patient-session-status ${
                      session.status ===
                      'completada'
                        ? 'done'
                        : session.status ===
                            'cancelada'
                          ? 'cancelled'
                          : 'progress'
                    }`}
                  >
                    {session.status ===
                    'completada' ? (
                      <CheckCircle2
                        size={
                          23
                        }
                      />
                    ) : (
                      <Activity
                        size={
                          23
                        }
                      />
                    )}
                  </div>

                  <div className="patient-session-copy">
                    <strong>
                      {session
                        .exercises
                        ?.name ||
                        'Ejercicio'}
                    </strong>

                    <span>
                      {new Date(
                        session.started_at
                      ).toLocaleString(
                        'es-CL',
                        {
                          dateStyle:
                            'medium',
                          timeStyle:
                            'short'
                        }
                      )}
                    </span>
                  </div>

                  <span
                    className={`patient-friendly-status ${session.status}`}
                  >
                    {formatStatus(
                      session.status
                    )}
                  </span>
                </article>
              )
            )}
          </div>
        ) : (
          <div className="empty patient-empty-state">
            <History
              size={36}
            />

            <h2>
              Todavía no hay
              sesiones
            </h2>

            <p>
              Cuando realices tu
              primer ejercicio,
              aparecerá aquí.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

/* ============================================================
   HISTORIAL STAFF
   ============================================================ */

function SessionHistory({
  sessions,
  onOpen
}) {
  if (
    !sessions.length
  ) {
    return (
      <div className="empty">
        <History
          size={32}
        />

        <p>
          Todavía no hay
          sesiones registradas.
        </p>
      </div>
    );
  }

  return (
    <div className="session-history-list">
      {sessions.map(
        (
          session
        ) => (
          <div
            className="session-history-row"
            key={session.id}
          >
            <div className="session-history-icon">
              <Activity
                size={18}
              />
            </div>

            <div className="session-history-main">
              <strong>
                {session
                  .profiles
                  ?.full_name ||
                  'Paciente'}
              </strong>

              <span>
                {session
                  .exercises
                  ?.name ||
                  'Ejercicio'}
              </span>
            </div>

            <div className="session-date">
              {new Date(
                session.started_at
              ).toLocaleString(
                'es-CL',
                {
                  dateStyle:
                    'short',
                  timeStyle:
                    'short'
                }
              )}
            </div>

            <span
              className={`status ${
                session.status ===
                'completada'
                  ? 'ok'
                  : session.status ===
                      'cancelada'
                    ? 'off'
                    : 'pending'
              }`}
            >
              {formatStatus(
                session.status
              )}
            </span>

            {onOpen && (
              <button
                type="button"
                className="ghost-button compact"
                onClick={() =>
                  onOpen(
                    session
                  )
                }
              >
                Ver
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}

/* ============================================================
   HELPERS
   ============================================================ */

function formatVrValue(
  reading
) {
  const value =
    Number(
      reading?.value
    );

  if (
    String(
      reading?.unit ||
        ''
    )
      .trim()
      .toLowerCase() ===
    'estado'
  ) {
    if (value === 1) {
      return 'Correcto';
    }

    if (value === 0) {
      return 'No correcto';
    }

    if (value === -1) {
      return 'Sin detectar';
    }

    return `Estado ${reading.value}`;
  }

  return `${reading?.value ?? '—'} ${reading?.unit || ''}`;
}

function formatStatus(
  status
) {
  if (
    status ===
    'en_progreso'
  ) {
    return 'En progreso';
  }

  if (
    status ===
    'completada'
  ) {
    return 'Completada';
  }

  return 'Cancelada';
}