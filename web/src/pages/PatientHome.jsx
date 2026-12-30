import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import {
  Activity,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Dumbbell,
  Gauge,
  Play,
  Sparkles,
  Star,
  StopCircle,
  Trophy,
  X
} from 'lucide-react';

import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { loadPatientRewards } from '../lib/rewards';
import {
  iniciarSesionVr,
  cancelarSesionVr
} from '../lib/rehabvr-sesiones.mjs';
import { useVrControl } from '../lib/useVrControl';
import VrControlStatus from '../components/VrControlStatus';
import { PageTitle } from './Dashboard';

/* ============================================================
   CLASIFICACIÓN DE SENSORES

   El paciente solo ve sensores físicos válidos.

   unit = estado -> dato VR
   N/A / vacío / 0-0 -> configuración incompleta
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

function getPhysicalSensors(
  sensors = []
) {
  return sensors.filter(
    (sensor) =>
      !isVrData(sensor) &&
      !isIncompleteSensor(sensor)
  );
}

function formatMovementLabel(sensor) {
  const unit =
    String(
      sensor?.unit || ''
    ).toLowerCase();

  if (
    unit.includes('grado')
  ) {
    return 'Movimiento esperado';
  }

  if (
    unit === 'cm' ||
    unit.includes(
      'centímetro'
    ) ||
    unit.includes(
      'centimetro'
    )
  ) {
    return 'Distancia esperada';
  }

  return 'Rango esperado';
}

export default function PatientHome({
  profile
}) {
  const [
    items,
    setItems
  ] = useState([]);

  const [
    sessions,
    setSessions
  ] = useState([]);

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

  const [
    celebration,
    setCelebration
  ] = useState(null);

  const [
    rewards,
    setRewards
  ] = useState({
    total_points: 0,
    current_streak: 0,
    level: 'Comenzando'
  });

  const alive =
    useRef(true);

  const revision =
    useRef(0);

  const busyRef =
    useRef(false);

  const handled =
    useRef(new Set());

  const observed =
    useRef(new Map());

  /* ============================================================
     CELEBRACIÓN AL COMPLETAR SESIÓN
     ============================================================ */

  const announceTerminal =
    useCallback(
      (
        state,
        nextRewards
      ) => {
        const id =
          state.session_id ||
          state.id;

        const before =
          observed.current.get(
            id
          );

        if (
          !before ||
          handled.current.has(
            id
          )
        ) {
          return;
        }

        handled.current.add(
          id
        );

        if (
          state.status ===
          'completada'
        ) {
          setCelebration({
            exerciseName:
              before.name,

            points:
              Math.max(
                0,
                Number(
                  nextRewards.total_points ||
                    0
                ) -
                  before.points
              ),

            totalPoints:
              nextRewards.total_points ||
              0,

            streak:
              nextRewards.current_streak ||
              0,

            level:
              nextRewards.level ||
              'Comenzando'
          });

          setMessage(
            'Sesión completada al terminar todas las series.'
          );

          setMessageType(
            'success'
          );
        } else {
          setMessage(
            'Sesión cancelada. No cuenta como completada.'
          );

          setMessageType(
            'info'
          );
        }
      },
      []
    );

  /* ============================================================
     CARGAR PLAN Y SESIONES
     ============================================================ */

  const load =
    useCallback(
      async () => {
        const version =
          ++revision.current;

        try {
          const [
            assignmentsResult,
            sessionsResult
          ] =
            await Promise.all([
              supabase
                .from(
                  'assignments'
                )
                .select(`
                  id,
                  series,
                  repetitions,
                  duration_seconds,
                  rest_seconds,
                  target_sessions,
                  completed_sessions,
                  frequency,
                  start_date,
                  end_date,
                  kinesiologo_id,
                  exercises:exercise_id(
                    id,
                    name,
                    description,
                    instructions,
                    sensors(*)
                  )
                `)
                .eq(
                  'patient_id',
                  profile.id
                )
                .eq(
                  'active',
                  true
                ),

              supabase
                .from(
                  'sessions'
                )
                .select(`
                  id,
                  assignment_id,
                  exercise_id,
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
                )
            ]);

          if (
            assignmentsResult.error ||
            sessionsResult.error
          ) {
            throw (
              assignmentsResult.error ||
              sessionsResult.error
            );
          }

          let rewardData = {
            rewards
          };

          try {
            rewardData =
              await loadPatientRewards(
                profile.id
              );
          } catch (
            rewardError
          ) {
            console.warn(
              'Recompensas todavía no configuradas:',
              rewardError
            );
          }

          if (
            !alive.current ||
            version !==
              revision.current
          ) {
            return null;
          }

          for (
            const row of
              sessionsResult.data ||
            []
          ) {
            if (
              row.status ===
                'en_progreso' &&
              !observed.current.has(
                row.id
              )
            ) {
              observed.current.set(
                row.id,
                {
                  name:
                    row.exercises
                      ?.name ||
                    'tu ejercicio',

                  points:
                    Number(
                      rewardData
                        .rewards
                        ?.total_points ||
                        0
                    )
                }
              );
            } else if (
              row.status ===
                'completada' ||
              row.status ===
                'cancelada'
            ) {
              announceTerminal(
                row,
                rewardData.rewards ||
                  rewards
              );
            }
          }

          setItems(
            assignmentsResult.data ||
              []
          );

          setSessions(
            sessionsResult.data ||
              []
          );

          setRewards(
            rewardData.rewards ||
              rewards
          );

          return rewardData;
        } catch (error) {
          if (
            alive.current &&
            version ===
              revision.current
          ) {
            setMessage(
              error.message ||
                'No se pudo actualizar tu plan.'
            );

            setMessageType(
              'error'
            );
          }

          return null;
        }
      },
      [
        profile.id,
        announceTerminal
      ]
    );

  useEffect(() => {
    alive.current = true;

    let stopped = false;
    let timer;

    async function refresh() {
      await load();

      if (!stopped) {
        timer =
          setTimeout(
            refresh,
            3000
          );
      }
    }

    void refresh();

    return () => {
      alive.current =
        false;

      stopped = true;

      revision.current +=
        1;

      clearTimeout(
        timer
      );
    };
  }, [load]);

  /* ============================================================
     SESIÓN ACTIVA
     ============================================================ */

  const activeSession =
    useMemo(
      () =>
        sessions.find(
          (session) =>
            session.status ===
            'en_progreso'
        ) || null,
      [sessions]
    );

  const completed =
    useMemo(
      () =>
        sessions.filter(
          (session) =>
            session.status ===
            'completada'
        ).length,
      [sessions]
    );

  async function handleTerminal(
    state
  ) {
    const id =
      state.session_id ||
      state.id;

    if (
      !id ||
      handled.current.has(id)
    ) {
      return;
    }

    setSessions(
      (current) =>
        current.map(
          (session) =>
            session.id ===
            id
              ? {
                  ...session,
                  status:
                    state.status
                }
              : session
        )
    );

    const data =
      await load();

    if (
      !alive.current ||
      !data
    ) {
      return;
    }

    announceTerminal(
      state,
      data.rewards ||
        rewards
    );
  }

  const control =
    useVrControl(
      activeSession?.id,
      (state) => {
        void handleTerminal(
          state
        );
      }
    );

  /* ============================================================
     INICIAR SESIÓN
     ============================================================ */

  async function start(
    assignment
  ) {
    if (
      busyRef.current
    ) {
      return;
    }

    if (
      activeSession
    ) {
      setMessage(
        'Ya tienes una sesión en curso. Complétala en el visor o cancélala antes de iniciar otra.'
      );

      setMessageType(
        'warning'
      );

      return;
    }

    busyRef.current =
      true;

    setBusy(true);
    setMessage('');

    try {
      const row =
        await iniciarSesionVr(
          supabase,
          assignment.id
        );

      if (
        !alive.current
      ) {
        return;
      }

      if (
        !observed.current.has(
          row.id
        )
      ) {
        observed.current.set(
          row.id,
          {
            name:
              assignment
                .exercises
                ?.name ||
              'tu ejercicio',

            points:
              Number(
                rewards.total_points ||
                  0
              )
          }
        );
      }

      setSessions(
        (current) => [
          {
            ...row,
            exercises:
              assignment.exercises
          },

          ...current.filter(
            (session) =>
              session.id !==
              row.id
          )
        ]
      );

      setMessage(
        'Sesión iniciada. Selecciona esta sesión en el visor y sigue las indicaciones.'
      );

      setMessageType(
        'success'
      );

      void load();
    } catch (error) {
      if (
        alive.current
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
        alive.current
      ) {
        setBusy(false);
      }
    }
  }

  /* ============================================================
     CANCELAR SESIÓN
     ============================================================ */

  async function cancelCurrentSession() {
    if (
      !activeSession ||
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

    busyRef.current =
      true;

    setBusy(true);
    setMessage('');

    try {
      const row =
        await cancelarSesionVr(
          supabase,
          activeSession.id
        );

      if (
        alive.current
      ) {
        await handleTerminal(
          row
        );
      }
    } catch (error) {
      if (
        alive.current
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
        alive.current
      ) {
        setBusy(false);
      }
    }
  }

  return (
    <div className="patient-friendly-page">
      <PageTitle
        eyebrow="MI PLAN"
        title="Mi rehabilitación"
        subtitle="Aquí encontrarás solo lo que necesitas para realizar tus ejercicios de manera sencilla."
      />

      {message && (
        <div
          className={`alert patient-alert ${messageType}`}
        >
          {message}
        </div>
      )}

      {activeSession ? (
        <section className="current-session-card">
          <div className="current-session-icon">
            <Activity
              size={32}
            />
          </div>

          <div className="current-session-copy">
            <span className="patient-kicker">
              SESIÓN EN CURSO
            </span>

            <h2>
              {activeSession
                .exercises
                ?.name ||
                'Tu ejercicio actual'}
            </h2>

            <p>
              La sesión se completa
              automáticamente cuando
              terminas todas las
              series en el visor.
            </p>
          </div>

          <VrControlStatus
            control={control}
          />

          <button
            className="patient-finish-action"
            onClick={
              cancelCurrentSession
            }
            disabled={busy}
          >
            <StopCircle
              size={23}
            />

            {busy
              ? 'Confirmando…'
              : 'Cancelar mi sesión'}
          </button>
        </section>
      ) : (
        <section className="patient-progress-banner patient-progress-banner-large">
          <div className="progress-banner-icon">
            <Activity
              size={30}
            />
          </div>

          <div>
            <span>
              Tu seguimiento SRD
            </span>

            <strong>
              {items.length}{' '}
              ejercicios activos ·{' '}
              {completed}{' '}
              sesiones completadas
            </strong>
          </div>

          <Link
            className="progress-rewards-link"
            to="/rewards"
          >
            <Star size={18} />

            {rewards.total_points ||
              0}{' '}
            puntos
          </Link>
        </section>
      )}

      <div className="patient-simple-exercise-list">
        {items.map(
          (assignment) => {
            const physicalSensors =
              getPhysicalSensors(
                assignment
                  .exercises
                  ?.sensors ||
                  []
              );

            return (
              <article
                className="patient-simple-exercise"
                key={
                  assignment.id
                }
              >
                <div className="patient-exercise-number">
                  <Dumbbell
                    size={26}
                  />
                </div>

                <div className="patient-simple-exercise-main">
                  <span className="status ok">
                    <CheckCircle2
                      size={14}
                    />
                    Asignado por
                    tu kinesiólogo
                  </span>

                  <h2>
                    {assignment
                      .exercises
                      .name}
                  </h2>

                  <p>
                    {assignment
                      .exercises
                      .description ||
                      'Realiza este ejercicio siguiendo las indicaciones entregadas por tu profesional.'}
                  </p>

                  <div className="patient-prescription-grid">
                    <div>
                      <strong>
                        {
                          assignment.series
                        }
                      </strong>

                      <span>
                        Series
                      </span>
                    </div>

                    <div>
                      <strong>
                        {
                          assignment.repetitions
                        }
                      </strong>

                      <span>
                        Repeticiones
                      </span>
                    </div>

                    <div>
                      <strong>
                        {assignment.duration_seconds ??
                          '—'}

                        {assignment.duration_seconds
                          ? ' s'
                          : ''}
                      </strong>

                      <span>
                        Por repetición
                      </span>
                    </div>

                    <div>
                      <strong>
                        {assignment.rest_seconds ??
                          '—'}

                        {assignment.rest_seconds !==
                          null &&
                        assignment.rest_seconds !==
                          undefined
                          ? ' s'
                          : ''}
                      </strong>

                      <span>
                        Descanso entre
                        series
                      </span>
                    </div>

                    <div>
                      <CalendarDays
                        size={20}
                      />

                      <span>
                        {
                          assignment.frequency
                        }
                      </span>
                    </div>
                  </div>

                  {assignment
                    .exercises
                    .instructions && (
                    <div className="patient-instruction-box">
                      <strong>
                        Antes de comenzar
                      </strong>

                      <span>
                        {
                          assignment
                            .exercises
                            .instructions
                        }
                      </span>
                    </div>
                  )}

                  {/* ======================================
                      INFORMACIÓN SIMPLE PARA EL PACIENTE

                      Solo mostramos sensores físicos válidos.
                      No mostramos VR ni configuraciones malas.
                      ====================================== */}

                  {physicalSensors.length >
                    0 && (
                    <details className="patient-details">
                      <summary>
                        <Gauge
                          size={18}
                        />

                        Rangos de
                        movimiento

                        <ChevronDown
                          size={18}
                        />
                      </summary>

                      <div className="patient-sensor-list">
                        {physicalSensors.map(
                          (
                            sensor
                          ) => (
                            <div
                              key={
                                sensor.id
                              }
                            >
                              <strong>
                                {sensor.body_zone ||
                                  sensor.name}
                              </strong>

                              <span>
                                {formatMovementLabel(
                                  sensor
                                )}
                                :{' '}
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
                            </div>
                          )
                        )}
                      </div>
                    </details>
                  )}
                </div>

                <button
                  className="patient-main-action patient-exercise-action"
                  onClick={() =>
                    start(
                      assignment
                    )
                  }
                  disabled={
                    Boolean(
                      activeSession
                    ) ||
                    busy
                  }
                >
                  <Play
                    size={23}
                  />

                  {activeSession
                    ? 'Termina tu sesión actual'
                    : busy
                      ? 'Iniciando…'
                      : 'Iniciar mi sesión'}
                </button>
              </article>
            );
          }
        )}

        {!items.length && (
          <div className="patient-simple-panel empty patient-empty-state">
            <Dumbbell
              size={38}
            />

            <h2>
              No tienes ejercicios
              asignados
            </h2>

            <p>
              Cuando tu kinesiólogo
              prepare un ejercicio,
              aparecerá
              automáticamente en
              esta pantalla.
            </p>
          </div>
        )}
      </div>

      {celebration && (
        <CelebrationModal
          data={
            celebration
          }
          onClose={() =>
            setCelebration(
              null
            )
          }
        />
      )}
    </div>
  );
}

/* ============================================================
   MODAL DE CELEBRACIÓN
   ============================================================ */

function CelebrationModal({
  data,
  onClose
}) {
  return (
    <div
      className="modal-backdrop celebration-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Sesión completada"
    >
      <div className="celebration-modal">
        <button
          className="celebration-close"
          onClick={onClose}
          aria-label="Cerrar"
        >
          <X size={22} />
        </button>

        <div
          className="confetti"
          aria-hidden="true"
        >
          {Array.from({
            length: 18
          }).map(
            (_, index) => (
              <i
                key={index}
                style={{
                  '--i':
                    index
                }}
              />
            )
          )}
        </div>

        <div className="celebration-icon">
          <Trophy
            size={46}
          />
        </div>

        <span className="patient-kicker">
          ¡SESIÓN COMPLETADA!
        </span>

        <h2>
          ¡Muy bien! 🎉
        </h2>

        <p>
          Completaste{' '}
          <strong>
            {
              data.exerciseName
            }
          </strong>
          . Tu avance quedó
          guardado correctamente.
        </p>

        <div className="celebration-stats">
          <div>
            <Star
              size={22}
            />

            <strong>
              +{data.points}
            </strong>

            <span>
              Puntos ganados
            </span>
          </div>

          <div>
            <Sparkles
              size={22}
            />

            <strong>
              {
                data.totalPoints
              }
            </strong>

            <span>
              Puntos totales
            </span>
          </div>

          <div>
            <Activity
              size={22}
            />

            <strong>
              {data.streak}
            </strong>

            <span>
              Racha actual
            </span>
          </div>
        </div>

        <div className="celebration-level">
          Nivel actual:{' '}

          <strong>
            {data.level}
          </strong>
        </div>

        <div className="celebration-actions">
          <Link
            to="/rewards"
            className="patient-secondary-action"
            onClick={
              onClose
            }
          >
            <Star
              size={19}
            />

            Ver mis logros
          </Link>

          <button
            className="patient-main-action"
            onClick={
              onClose
            }
          >
            <CheckCircle2
              size={21}
            />

            Volver
          </button>
        </div>
      </div>
    </div>
  );
}