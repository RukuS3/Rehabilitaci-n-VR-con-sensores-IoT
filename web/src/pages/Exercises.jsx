import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock3,
  Edit3,
  Eye,
  Gauge,
  Info,
  Plus,
  Power,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PageTitle } from './Dashboard';

const emptySensor = {
  name: '',
  body_zone: '',
  min_value: '',
  max_value: '',
  unit: 'grados'
};

function isVrData(sensor) {
  return String(sensor?.unit || '').trim().toLowerCase() === 'estado';
}

function isIncompleteSensor(sensor) {
  if (isVrData(sensor)) return false;

  const name = String(sensor?.name || '').trim().toLowerCase();
  const min = Number(sensor?.min_value);
  const max = Number(sensor?.max_value);

  if (!name || name === 'n/a' || name === 'na') {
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

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return true;
  }

  if (min === 0 && max === 0) {
    return true;
  }

  return false;
}

function classifySensors(sensors = []) {
  return {
    physical: sensors.filter(
      (sensor) => !isVrData(sensor) && !isIncompleteSensor(sensor)
    ),
    vr: sensors.filter((sensor) => isVrData(sensor)),
    incomplete: sensors.filter((sensor) => isIncompleteSensor(sensor))
  };
}

export default function Exercises({ profile }) {
  const [items, setItems] = useState([]);
  const canEdit = profile.role === 'admin';

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const savingRef = useRef(false);

  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);

  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('info');

  async function load() {
    const { data, error } = await supabase
      .from('exercises')
      .select('*, sensors(*)')
      .order('created_at', { ascending: false });

    if (error) {
      setMessage(error.message);
      setMessageType('error');
      return;
    }

    setItems(data || []);
  }

  useEffect(() => {
    load();
  }, []);

  function openNew() {
    if (!canEdit) return;

    setMessage('');
    setEditing({
      id: null,
      name: '',
      description: '',
      instructions: '',
      active: true,
      sensors: [{ ...emptySensor }]
    });
    setShow(true);
  }

  function openEdit(exercise) {
    if (!canEdit) return;

    setMessage('');

    setEditing({
      ...exercise,
      sensors: exercise.sensors?.length
        ? exercise.sensors.map((sensor) => ({ ...sensor }))
        : [{ ...emptySensor }]
    });

    setShow(true);
  }

  function updateSensor(index, key, value) {
    setEditing((previous) => {
      const sensors = [...previous.sensors];

      sensors[index] = {
        ...sensors[index],
        [key]: value
      };

      return {
        ...previous,
        sensors
      };
    });
  }

  function addSensor() {
    if (!editing || editing.sensors.length >= 3) return;

    setEditing((previous) => ({
      ...previous,
      sensors: [...previous.sensors, { ...emptySensor }]
    }));
  }

  function removeSensor(index) {
    if (!editing) return;

    if (editing.sensors[index]?.id) {
      setMessage(
        'Este registro ya existe. Para proteger el historial no puede eliminarse desde la edición.'
      );
      setMessageType('warning');
      return;
    }

    setEditing((previous) => ({
      ...previous,
      sensors: previous.sensors.filter(
        (_, sensorIndex) => sensorIndex !== index
      )
    }));
  }

  async function save(event) {
    event.preventDefault();

    if (!canEdit || savingRef.current || !editing) {
      return;
    }

    setMessage('');

    if (!editing.sensors.length || editing.sensors.length > 3) {
      setMessage('Cada ejercicio debe tener entre 1 y 3 registros.');
      setMessageType('error');
      return;
    }

    if (
      editing.sensors.some(
        (sensor) => Number(sensor.min_value) > Number(sensor.max_value)
      )
    ) {
      setMessage(
        'El valor mínimo debe ser menor o igual al valor máximo.'
      );
      setMessageType('error');
      return;
    }

    const exercisePayload = {
      name: editing.name,
      description: editing.description,
      instructions: editing.instructions,
      active: editing.active,
      created_by: profile.id,
      updated_at: new Date().toISOString()
    };

    savingRef.current = true;
    setSaving(true);

    try {
      let exerciseId = editing.id;

      if (exerciseId) {
        const { error } = await supabase
          .from('exercises')
          .update(exercisePayload)
          .eq('id', exerciseId)
          .select('id')
          .single();

        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('exercises')
          .insert(exercisePayload)
          .select('id')
          .single();

        if (error) throw error;

        exerciseId = data.id;
      }

      for (let index = 0; index < editing.sensors.length; index += 1) {
        const sensor = editing.sensors[index];

        const row = {
          exercise_id: exerciseId,
          name: sensor.name.trim(),
          body_zone: sensor.body_zone.trim(),
          min_value: Number(sensor.min_value),
          max_value: Number(sensor.max_value),
          unit: sensor.unit.trim()
        };

        const query = sensor.id
          ? supabase
              .from('sensors')
              .update(row)
              .eq('id', sensor.id)
              .eq('exercise_id', exerciseId)
          : supabase.from('sensors').insert(row);

        const { error } = await query.select('id').single();

        if (error) throw error;
      }

      setShow(false);

      setMessage('Ejercicio y configuración guardados correctamente.');
      setMessageType('success');

      await load();
    } catch (error) {
      setMessage(
        error.message ||
          'No se pudo guardar completamente la configuración.'
      );
      setMessageType('error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function toggle(exercise) {
    if (!canEdit || saving) return;

    const { error } = await supabase
      .from('exercises')
      .update({
        active: !exercise.active,
        updated_at: new Date().toISOString()
      })
      .eq('id', exercise.id);

    if (error) {
      setMessage(error.message);
      setMessageType('error');
      return;
    }

    setMessage(
      exercise.active
        ? 'Ejercicio desactivado.'
        : 'Ejercicio activado.'
    );

    setMessageType('success');
    await load();
  }

  async function deleteExercise(exercise) {
    if (!canEdit || deletingId) return;

    const confirmed = window.confirm(
      `¿Eliminar "${exercise.name}"?\n\nSolo podrá eliminarse si no tiene tratamientos ni sesiones asociadas.\nEsta acción no se puede deshacer.`
    );

    if (!confirmed) return;

    setDeletingId(exercise.id);
    setMessage('');

    try {
      const { count: assignmentCount, error: assignmentError } =
        await supabase
          .from('assignments')
          .select('id', {
            count: 'exact',
            head: true
          })
          .eq('exercise_id', exercise.id);

      if (assignmentError) throw assignmentError;

      const { count: sessionCount, error: sessionError } =
        await supabase
          .from('sessions')
          .select('id', {
            count: 'exact',
            head: true
          })
          .eq('exercise_id', exercise.id);

      if (sessionError) throw sessionError;

      if (
        Number(assignmentCount || 0) > 0 ||
        Number(sessionCount || 0) > 0
      ) {
        setMessage(
          `"${exercise.name}" no se puede eliminar porque ya tiene tratamientos o sesiones asociadas. Puedes desactivarlo para conservar el historial clínico.`
        );
        setMessageType('warning');
        return;
      }

      const { error } = await supabase
        .from('exercises')
        .delete()
        .eq('id', exercise.id);

      if (error) throw error;

      setMessage(`"${exercise.name}" eliminado correctamente.`);
      setMessageType('success');

      await load();
    } catch (error) {
      setMessage(
        error.message || 'No se pudo eliminar el ejercicio.'
      );
      setMessageType('error');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      <PageTitle
        eyebrow="CATÁLOGO CLÍNICO"
        title="Ejercicios de rehabilitación"
        subtitle={
          canEdit
            ? 'Gestiona el catálogo, los sensores físicos y los datos utilizados por VR.'
            : 'Consulta los ejercicios y revisa los sensores, rangos y datos de VR asociados.'
        }
        action={
          canEdit && (
            <button
              type="button"
              className="primary-button"
              onClick={openNew}
            >
              <Plus size={18} />
              Crear ejercicio
            </button>
          )
        }
      />

      {message && (
        <div className={`alert ${messageType}`}>
          {message}
        </div>
      )}

      <div className="exercise-grid">
        {items.map((exercise) => (
          <ExerciseCard
            key={exercise.id}
            exercise={exercise}
            canEdit={canEdit}
            deletingId={deletingId}
            openEdit={openEdit}
            toggle={toggle}
            deleteExercise={deleteExercise}
            setViewing={setViewing}
          />
        ))}

        {!items.length && (
          <div className="panel empty empty-wide">
            Aún no hay ejercicios registrados.
          </div>
        )}
      </div>

      {viewing && (
        <ExerciseDetailModal
          exercise={viewing}
          close={() => setViewing(null)}
        />
      )}

      {show && editing && (
        <ExerciseModal
          editing={editing}
          setEditing={setEditing}
          updateSensor={updateSensor}
          addSensor={addSensor}
          removeSensor={removeSensor}
          save={save}
          saving={saving}
          close={() => {
            if (!saving) setShow(false);
          }}
          message={messageType === 'error' ? message : ''}
        />
      )}
    </div>
  );
}

function ExerciseCard({
  exercise,
  canEdit,
  deletingId,
  openEdit,
  toggle,
  deleteExercise,
  setViewing
}) {
  const classified = useMemo(
    () => classifySensors(exercise.sensors || []),
    [exercise.sensors]
  );

  return (
    <article className="exercise-card">
      <div className="exercise-card-top">
        <span
          className={`status ${
            exercise.active ? 'ok' : 'off'
          }`}
        >
          {exercise.active ? 'Activo' : 'Desactivado'}
        </span>

        <span className="sensor-count">
          <Gauge size={14} />

          {classified.physical.length}{' '}
          {classified.physical.length === 1
            ? 'sensor'
            : 'sensores'}

          {classified.vr.length > 0 &&
            ` · ${classified.vr.length} VR`}
        </span>
      </div>

      <div className="exercise-icon">
        <DumbbellMini />
      </div>

      <h3>{exercise.name}</h3>

      <p>
        {exercise.description ||
          'Sin descripción registrada.'}
      </p>

      {classified.physical.length > 0 && (
        <div className="sensor-tags">
          {classified.physical.map((sensor, index) => (
            <span key={sensor.id || index}>
              <strong>
                Sensor {index + 1}: {sensor.name}
              </strong>

              <small>
                Zona: {sensor.body_zone || 'No especificada'}
              </small>

              <small>
                Rango: {sensor.min_value}–{sensor.max_value}{' '}
                {sensor.unit}
              </small>
            </span>
          ))}
        </div>
      )}

      {classified.vr.length > 0 && (
        <div className="sensor-tags">
          {classified.vr.map((sensor) => (
            <span key={sensor.id}>
              <strong>Dato VR: {sensor.name}</strong>

              <small>
                {sensor.body_zone || 'Estado generado por VR'}
              </small>
            </span>
          ))}
        </div>
      )}

      {classified.incomplete.length > 0 && (
        <div className="sensor-tags">
          {classified.incomplete.map((sensor) => (
            <span key={sensor.id}>
              <strong>
                ⚠ {sensor.name || 'Configuración incompleta'}
              </strong>

              <small>
                Revisar nombre, rango o unidad de este registro.
              </small>
            </span>
          ))}
        </div>
      )}

      {!exercise.sensors?.length && (
        <div className="sensor-tags">
          <span>
            <strong>Sin sensores</strong>
            <small>
              Este ejercicio todavía no tiene sensores configurados.
            </small>
          </span>
        </div>
      )}

      <div className="card-actions exercise-card-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={() => setViewing(exercise)}
        >
          <Eye size={16} />
          Ver instrucciones
        </button>

        {canEdit && (
          <>
            <button
              type="button"
              className="secondary-button"
              onClick={() => openEdit(exercise)}
            >
              <Edit3 size={16} />
              Editar
            </button>

            <button
              type="button"
              className="ghost-button"
              onClick={() => toggle(exercise)}
            >
              <Power size={16} />
              {exercise.active ? 'Desactivar' : 'Activar'}
            </button>

            <button
              type="button"
              className="danger-button"
              onClick={() => deleteExercise(exercise)}
              disabled={deletingId === exercise.id}
            >
              <Trash2 size={16} />

              {deletingId === exercise.id
                ? 'Eliminando…'
                : 'Eliminar'}
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function ExerciseDetailModal({ exercise, close }) {
  const classified = classifySensors(exercise.sensors || []);

  const duration =
    exercise.duration_seconds ??
    exercise.default_duration_seconds ??
    null;

  const rest =
    exercise.rest_seconds ??
    exercise.default_rest_seconds ??
    null;

  const commonErrors =
    exercise.common_errors ??
    exercise.common_mistakes ??
    '';

  return (
    <div className="modal-backdrop">
      <div className="modal large exercise-detail-modal">
        <div className="modal-header">
          <div>
            <span className="section-kicker">
              DETALLE DEL EJERCICIO
            </span>
            <h2>{exercise.name}</h2>
          </div>

          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        <section className="exercise-detail-section">
          <div className="exercise-detail-heading">
            <Info size={19} />

            <div>
              <span>DESCRIPCIÓN</span>
              <h3>Objetivo del ejercicio</h3>
            </div>
          </div>

          <p>
            {exercise.description ||
              'Este ejercicio no tiene una descripción registrada.'}
          </p>
        </section>

        <section className="exercise-detail-section exercise-instructions-highlight">
          <div className="exercise-detail-heading">
            <Eye size={19} />

            <div>
              <span>INSTRUCCIONES</span>
              <h3>Cómo realizarlo</h3>
            </div>
          </div>

          <p className="exercise-instruction-text">
            {exercise.instructions ||
              'No hay instrucciones registradas.'}
          </p>
        </section>

        {(duration || rest) && (
          <section className="exercise-detail-section">
            <div className="exercise-detail-heading">
              <Clock3 size={19} />

              <div>
                <span>TIEMPOS</span>
                <h3>Duración y descanso</h3>
              </div>
            </div>

            <div className="exercise-time-grid">
              <DetailValue
                label="Duración sugerida"
                value={formatSeconds(duration)}
              />

              <DetailValue
                label="Descanso sugerido"
                value={formatSeconds(rest)}
              />
            </div>
          </section>
        )}

        {commonErrors && (
          <section className="exercise-detail-section exercise-warning-section">
            <div className="exercise-detail-heading">
              <TriangleAlert size={19} />

              <div>
                <span>PRECAUCIONES</span>
                <h3>Errores comunes</h3>
              </div>
            </div>

            <p>{commonErrors}</p>
          </section>
        )}

        {classified.physical.length > 0 && (
          <section className="exercise-detail-section">
            <div className="exercise-detail-heading">
              <Gauge size={19} />

              <div>
                <span>SENSORES FÍSICOS</span>
                <h3>Sensores y rangos configurados</h3>
              </div>
            </div>

            <div className="exercise-detail-sensors">
              {classified.physical.map((sensor, index) => (
                <div
                  className="exercise-detail-sensor"
                  key={sensor.id}
                >
                  <div className="exercise-detail-sensor-number">
                    {index + 1}
                  </div>

                  <div>
                    <strong>{sensor.name}</strong>
                    <span>
                      {sensor.body_zone || 'Zona no especificada'}
                    </span>
                  </div>

                  <b>
                    {sensor.min_value}–{sensor.max_value}{' '}
                    {sensor.unit}
                  </b>
                </div>
              ))}
            </div>
          </section>
        )}

        {classified.vr.length > 0 && (
          <section className="exercise-detail-section">
            <div className="exercise-detail-heading">
              <ActivityIcon />
              <div>
                <span>DATOS VR</span>
                <h3>Estados calculados por el visor</h3>
              </div>
            </div>

            <div className="exercise-detail-sensors">
              {classified.vr.map((sensor) => (
                <div
                  className="exercise-detail-sensor"
                  key={sensor.id}
                >
                  <div className="exercise-detail-sensor-number">
                    VR
                  </div>

                  <div>
                    <strong>{sensor.name}</strong>

                    <span>
                      {sensor.body_zone ||
                        'Dato generado por el visor'}
                    </span>
                  </div>

                  <b>Estado</b>
                </div>
              ))}
            </div>
          </section>
        )}

        {classified.incomplete.length > 0 && (
          <section className="exercise-detail-section exercise-warning-section">
            <div className="exercise-detail-heading">
              <TriangleAlert size={19} />

              <div>
                <span>REVISAR CONFIGURACIÓN</span>
                <h3>Registros incompletos</h3>
              </div>
            </div>

            <div className="exercise-detail-sensors">
              {classified.incomplete.map((sensor) => (
                <div
                  className="exercise-detail-sensor"
                  key={sensor.id}
                >
                  <div className="exercise-detail-sensor-number">
                    !
                  </div>

                  <div>
                    <strong>{sensor.name || 'Sin nombre'}</strong>
                    <span>
                      {sensor.body_zone || 'Zona no especificada'}
                    </span>
                  </div>

                  <b>Revisar</b>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="primary-button"
            onClick={close}
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

function ExerciseModal({
  editing,
  setEditing,
  updateSensor,
  addSensor,
  removeSensor,
  save,
  close,
  message,
  saving
}) {
  return (
    <div className="modal-backdrop">
      <div className="modal large">
        <div className="modal-header">
          <div>
            <span className="section-kicker">
              CONFIGURACIÓN DEL EJERCICIO
            </span>

            <h2>
              {editing.id
                ? 'Editar ejercicio'
                : 'Nuevo ejercicio'}
            </h2>
          </div>

          <button
            type="button"
            className="icon-button"
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>

        <form className="form-stack" onSubmit={save}>
          <label>
            Nombre
            <input
              value={editing.name}
              onChange={(event) =>
                setEditing({
                  ...editing,
                  name: event.target.value
                })
              }
              required
            />
          </label>

          <label>
            Descripción
            <textarea
              value={editing.description || ''}
              onChange={(event) =>
                setEditing({
                  ...editing,
                  description: event.target.value
                })
              }
              rows="2"
            />
          </label>

          <label>
            Instrucciones para el paciente
            <textarea
              value={editing.instructions || ''}
              onChange={(event) =>
                setEditing({
                  ...editing,
                  instructions: event.target.value
                })
              }
              rows="3"
            />
          </label>

          <div className="section-heading">
            <div>
              <span className="section-kicker">
                SENSORES / DATOS VR
              </span>

              <h3>Configuración de mediciones</h3>

              <p>
                Los registros con unidad “estado” se mostrarán como
                datos VR y no como sensores físicos.
              </p>
            </div>

            <button
              type="button"
              className="secondary-button"
              onClick={addSensor}
              disabled={editing.sensors.length >= 3}
            >
              <Plus size={16} />
              Agregar registro
            </button>
          </div>

          {editing.sensors.map((sensor, index) => (
            <div
              className="sensor-form"
              key={sensor.id || index}
            >
              <div className="sensor-form-title">
                <strong>Registro {index + 1}</strong>

                {!sensor.id && editing.sensors.length > 1 && (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => removeSensor(index)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>

              <div className="form-grid">
                <label>
                  Nombre
                  <input
                    value={sensor.name}
                    onChange={(event) =>
                      updateSensor(
                        index,
                        'name',
                        event.target.value
                      )
                    }
                    required
                  />
                </label>

                <label>
                  Zona corporal
                  <input
                    value={sensor.body_zone}
                    onChange={(event) =>
                      updateSensor(
                        index,
                        'body_zone',
                        event.target.value
                      )
                    }
                    required
                  />
                </label>

                <label>
                  Mínimo
                  <input
                    type="number"
                    step="0.01"
                    value={sensor.min_value}
                    onChange={(event) =>
                      updateSensor(
                        index,
                        'min_value',
                        event.target.value
                      )
                    }
                    required
                  />
                </label>

                <label>
                  Máximo
                  <input
                    type="number"
                    step="0.01"
                    value={sensor.max_value}
                    onChange={(event) =>
                      updateSensor(
                        index,
                        'max_value',
                        event.target.value
                      )
                    }
                    required
                  />
                </label>

                <label>
                  Unidad
                  <input
                    value={sensor.unit}
                    readOnly={Boolean(sensor.id)}
                    onChange={(event) =>
                      updateSensor(
                        index,
                        'unit',
                        event.target.value
                      )
                    }
                    required
                  />
                </label>
              </div>
            </div>
          ))}

          {message && (
            <div className="alert error">
              {message}
            </div>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={close}
            >
              Cancelar
            </button>

            <button
              type="submit"
              className="primary-button"
              disabled={saving}
            >
              {saving ? 'Guardando…' : 'Guardar ejercicio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DetailValue({ label, value }) {
  return (
    <div className="exercise-detail-value">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatSeconds(seconds) {
  const value = Number(seconds);

  if (!Number.isFinite(value) || value <= 0) {
    return 'No definido';
  }

  if (value < 60) {
    return `${value} s`;
  }

  const minutes = Math.floor(value / 60);
  const remaining = value % 60;

  return remaining
    ? `${minutes} min ${remaining} s`
    : `${minutes} min`;
}

function DumbbellMini() {
  return (
    <div className="dumbbell-mark">
      <span />
      <b />
      <span />
    </div>
  );
}

function ActivityIcon() {
  return <Gauge size={19} />;
}