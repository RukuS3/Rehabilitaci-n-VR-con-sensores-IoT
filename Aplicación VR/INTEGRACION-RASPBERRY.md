# Integración Meta Quest 3S ↔ Raspberry

Notas de la rama `integracion-raspberry`. El estado anterior, que ya funcionaba,
está intacto en la rama `master`.

> El visor es un **Meta Quest 3S**. "Oculus" sigue siendo el nombre correcto del
> SDK (`OVRCameraRig`, `com.oculus.*`, `OculusProjectConfig.asset`), pero no del
> dispositivo. En documentos e informes, Meta Quest 3S.

## Qué se añadió

| Archivo | Qué hace |
|---|---|
| `Assets/RehabWallSRD/Runtime/SRDAlignmentLogger.cs` | Graba 1 muestra/segundo del estado de alineación y la sube por lotes |
| `Assets/RehabWallSRD/Editor/SRDAlignmentSetup.cs` | Menús 7 (instalar) y 8 (comprobar) |
| `supabase/20_sensor_manos_alineadas.sql` | Crea el sensor lógico y trae la consulta de cruce |

Del código existente solo se tocó `SRDPostureSender.cs`, para añadir **tres
propiedades de solo lectura** (`AccessTokenForLogger`, `BaseUrlForLogger`,
`PublicKeyForLogger`). No cambia ningún comportamiento: permiten reutilizar la
sesión ya iniciada en vez de pedir credenciales por segunda vez.

## Cómo probarlo

1. Ejecutar `supabase/20_sensor_manos_alineadas.sql` en el SQL Editor.
2. En Unity, abrir `MR_WallExercise` → menú **Rehabilitacion VR → 7**, guardar.
3. Menú **8** para la revisión local (no toca Supabase).
4. En el visor: iniciar sesión, elegir la sesión, **Activar registro**.
5. Aparece un panel con el **ID de sesión completo**: es el que necesita la
   Raspberry para arrancar (`--session-id`).

## Decisiones tomadas y por qué

**Las muestras se escriben en disco al capturarlas.** Un corte de red, una pausa
o un cierre no pierden datos. La cola vive en
`Application.persistentDataPath/RehabWallSRD/`.

**El envío es por lotes cada 10 s, no una petición por segundo.** El enviador
original hace tres consultas de validación antes de cada escritura; a 1 Hz serían
unas cuatro peticiones por segundo desde el visor.

**Un envío sin confirmar nunca se reenvía a ciegas.** Primero se consulta la
última marca de tiempo guardada y se descartan las muestras ya escritas. Así no
se duplican datos aunque el esquema no tenga clave de idempotencia.

**No se montó un canal UDP hacia la Raspberry.** Si la Pi muestrea a 1 Hz y pasa
igualmente por Supabase, el trabajo extra no se justifica. La Pi puede encontrar
la sesión en progreso consultando la base.

## Pendiente, bloqueado por decisiones del equipo

- **Duración del ejercicio**: `assignments` tiene `series`, `repetitions` y
  `frequency`, pero **no tiene duración**. Hasta que se añada esa columna, el
  visor solo puede mostrar series y repeticiones.
- **Quién cierra la sesión**: hoy debe hacerlo alguien en el panel web. Sin eso
  la Raspberry sigue considerando el ejercicio activo y no se disparan las
  recompensas.
- **Límite de 3 sensores por ejercicio**: con postura, distancia y alineación el
  ejercicio queda lleno. Cualquier cuarto sensor exige retirar uno antes.
- **Sincronización de relojes**: el cruce de las dos series depende de que la
  Raspberry tenga NTP activo. A 1 Hz, dos segundos de deriva son dos muestras.

## Advertencias que no conviene perder

- Un muestreo de 1 Hz **no captura el máximo ni el mínimo de cada repetición**.
  Una protracción y retracción dura 2–4 s. Si hace falta la excursión real, el
  Arduino debe muestrear a 10–20 Hz y la Pi subir el resumen por repetición.
- El `in_range` de este sensor **no indica un resultado clínico**: solo si las
  manos estaban alineadas en ese segundo.
- El Quest 3S **no tiene el proyector de profundidad** del Quest 3, así que el
  escaneo de la habitación es menos preciso. Si la pared se desplaza, revisar
  primero el Space Setup del visor, no el código.
