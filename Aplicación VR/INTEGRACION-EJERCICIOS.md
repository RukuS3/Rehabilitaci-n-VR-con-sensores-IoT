# Integración de los ejercicios de cuadrupedia y elevación frontal

Notas de la rama `integracion-cuadrupedia`. El prototipo aparte (escena
`MR_Cuadrupedia` y `RehabCuadrupedia.apk`) sigue funcionando igual para probar sin
conexión.

## Qué cambió

**Una sola app con los dos ejercicios.** La cuadrupedia vive ahora también en
`MR_WallExercise`, junto a la pared, y comparte cámara, manos, inicio de sesión,
panel, pulso del protocolo, registro 1 Hz e indicador de ritmo.

**La sesión elige el ejercicio.** Cuando el paciente selecciona su sesión en el
panel, `RehabExerciseSelector` mira primero el UUID del ejercicio de la sesión
(`exercise_id`, campo *Session Exercise Ids* de cada ejercicio) y, si no hay UUID
configurado, su nombre (sin importar mayúsculas ni tildes):

| Ejercicio | Nombre en Supabase | Palabras clave en el visor |
|---|---|---|
| Pared | Protracción y Retracción Escapular | *protraccion y retraccion escapular* |
| Cuadrupedia | Estabilización escapular | *estabilizacion escapular* |
| Elevación frontal (ej. 3) | Elevación escapular | *elevacion escapular*, *elevacion frontal* |

"Rotación externa - Manguito rotador" es otro ejercicio, con su propio historial: **no**
abre el ejercicio 3 (abre la pared, como cualquier nombre desconocido). Si se renombra un
ejercicio en Supabase hay que cambiar sus palabras clave y repetir los menús 11 y 13.

**La conexión ya no depende de la pared.** Los componentes SRD leen la clase común
`RehabExercise` (`Assets/RehabWall/Runtime/RehabExercise.cs`), que implementan los
dos ejercicios. Para la pared el comportamiento es exactamente el de antes.

| | Pared | Cuadrupedia |
|---|---|---|
| Logro que se registra una vez por sesión | Ambas manos correctas, tras retirarlas y volver a colocarlas | Una repetición completa |
| Postura correcta (pulso y registro 1 Hz) | Ambas manos en los círculos | Mano de apoyo en su marca y sin compensar |
| Seguimiento suficiente | Las dos manos | La mano de apoyo (la que se levanta puede salir de la vista) |
| Indicador de ritmo | Sobre los círculos | En el suelo, entre las manos, bajo la cara |

## Cómo rehacerlo o comprobarlo

- Menú **Rehabilitacion VR → 11** añade la cuadrupedia a la escena de pared
  (repetirlo no duplica nada).
- Menú **12** comprueba la integración con la escena abierta.
- Sin abrir Unity: `RehabQuad.Editor.RehabQuadIntegration.VerifyAllBatch` pasa todas
  las comprobaciones del proyecto (menús 2, 6, 8, 9, 12 y 14).

## Registro detallado de la cuadrupedia (parche v14.1)

`SRDQuadLogger` (`Assets/RehabWallSRD/Runtime/`, en el mismo objeto que
`SRDPostureSender`) guarda el estado de la cuadrupedia una vez por segundo y en cada
repetición: brazo, ángulo, apoyo, postura, deriva de la cabeza y repeticiones. Lo envía
a la función `registrar_muestras_estabilizacion` de Supabase (tabla `quad_samples`, SQL 15
de Lucas, que debe estar instalado antes de probar).

- Solo registra con la **cuenta del paciente** dueño de la sesión; con otra cuenta lo
  dice en el HUD de operador.
- Cada muestra se guarda en el visor antes de enviarla y se reenvía sin duplicados.
  Una muestra rechazada se aparta en `RehabQuadTelemetry/{paciente}/Rejected` con su
  motivo y las demás siguen llegando.
- Convive con el registro 1 Hz anterior (`Apoyo correcto`); la tablet usa
  `quad_samples` cuando existe y no suma los dos.
- Las pruebas de aceptación en el Quest están en la sección 7 del documento del parche.

## Cuadrupedia: solo por tiempo y brazo fuera de la vista

- **Solo por tiempo** (*Time Based Only*): la serie la marca el reloj del servidor. El
  paciente no ve repeticiones como meta y el ejercicio no termina por repeticiones;
  alterna de brazo cada *Reps Per Side* (5). Las repeticiones se siguen registrando.
- **Brazo fuera de la vista** (*Infer When Out Of View*): mirando al suelo, la mano que
  sube sale del campo de las cámaras cerca de la meta. Si se la vio llegar a 50°
  (*Infer Min Elevation*) y luego se pierde, el tiempo mantenido
  sigue y la repetición se cuenta. El ángulo **no** se inventa: esa muestra va con
  `arm_tracked=false` y ángulo `null`. El HUD de operador muestra cuántas fueron
  estimadas. Si se pierde antes de 50°, no cuenta. La solución definitiva es el IMU del
  brazo (`armSource`).

## Ultrasónico antes de comenzar (ejercicio 2)

`SRDSensorPresence` (`Assets/RehabWallSRD/Runtime/`, en el mismo objeto que
`SRDPostureSender`; lo añade el menú 11) consulta cada segundo el RPC
`sensor_presence_status` con el sensor ultrasónico **del ejercicio de la sesión**: el
único sensor con unidad `cm` de ese ejercicio en SRD (hoy "Ultrasónico - Estabilización
escapular"). Como el paciente alterna entre los tres ejercicios, no se fija un UUID: se
busca de nuevo con cada sesión. El campo *Sensor Id* queda vacío; solo se llena si el
ejercicio llega a tener más de un sensor en cm.

- Solo consulta mientras el ejercicio activo es la cuadrupedia y hay una sesión en curso.
- Antes de consultar, comprueba en `sensors` que ese sensor pertenezca al ejercicio de la
  sesión; si no, no habilita el inicio y lo dice.
- `SRDSessionProtocol` publica el permiso VR (`p_ready`) solo con manos, postura y
  seguimiento correctos **y** el ultrasónico presente. Esto reemplaza esperar una lectura
  del sensor: el visor publica el permiso y la Raspberry, que ya lo espera, empieza.
- Se exige al comenzar **cada serie**. Una vez que el servidor habilitó la serie
  (`capture_allowed`), una caída breve del sensor no la detiene; una serie nueva o una
  pérdida de conexión/foco lo vuelve a exigir.
- El indicador de ritmo muestra *ESPERANDO EL SENSOR* y el estado del protocolo dice el
  motivo: sin señal, falta el RPC, sin conexión, sin permiso o sensor de otro ejercicio.
- Es un sensor de distancia (cm), no el IMU: no cambia de dónde sale el ángulo del brazo.
- Si se recrea el sensor en SRD no hay que tocar el visor: se busca por ejercicio y unidad.
- Del lado de Supabase/Raspberry: el RPC `sensor_presence_status` debe estar instalado, y
  el servidor ya no debe esperar una lectura del ultrasónico para dar `capture_allowed`;
  si la espera, el visor y la Raspberry se quedarían esperándose. Eso no está en Unity.

## Pendiente, bloqueado por decisiones del equipo

- **Sus sensores** (máximo 3 por ejercicio). El visor espera, en ese ejercicio:
  1. `Postura correcta VR` (estado, 1-1): logro puntual, una repetición completa.
  2. `Apoyo correcto` (estado, rango que cubra 0 y 1): registro 1 Hz. El nombre se
     cambia en el campo *Sample Sensor Name* de `RehabQuad_System`.
  3. Queda un hueco: lo natural es el IMU del brazo o de la escápula.
- **IMU del brazo**: `RehabQuadExercise.armSource` ya acepta una fuente externa del
  ángulo. Falta el componente que la lea de la Raspberry.

## Tercer ejercicio: elevación frontal

Confirmado por Lucas: de pie, **los dos brazos a la vez**, rectos hacia **adelante** hasta
la altura del hombro (90°), **pulgares arriba**, sin peso. Solo usa el visor: no hay
Arduino, Raspberry, ultrasónico ni IMU. Vive en la misma escena (`RehabScaption_System`;
el nombre interno viene de la primera versión, que era scaption en el plano escapular).

Se elige por el UUID que devuelve el **SQL 21** (`RehabScaptionIntegration.ExerciseIds`,
vacío hasta tenerlo) o, mientras tanto, si el nombre contiene *elevacion escapular* (el
nombre actual en Supabase) o *elevacion frontal*. Nunca
por "Rotación externa" ni "Estabilización escapular". Al tener el UUID: ponerlo en
`ExerciseIds`, ejecutar el menú **13** y comprobar con el **14**.

1. **Calibración:** brazos extendidos al frente a la altura de los hombros, quietos
   1,5 s. Fija el frente, la altura y el ancho de los hombros y el largo de cada brazo.
2. **Repetición:** subir los dos brazos rectos al frente hasta los anillos, mantener 1 s
   y bajar. 10 repeticiones por defecto.
3. **Controla:** altura (90° ± 12°), dirección recto al frente (± 20°), codos estirados
   (≥ 85 % del largo calibrado), pulgares arriba (la palma mira hacia el centro del
   cuerpo), los dos brazos parejos (diferencia ≤ 15°) y el tronco quieto (la cabeza no
   se desplaza más de 5 cm).

Qué se mide y qué se estima: la posición de las palmas y su orientación vienen del
seguimiento de manos; **el hombro y el codo se estiman** (el hombro a partir de la cabeza y
la calibración; el codo por la distancia palma-hombro). **El pulgar se infiere** de la
orientación de la palma. Sin seguimiento de una mano, su ángulo y su pulgar quedan como
desconocidos y la repetición no avanza: nunca se dan por correctos.

| | Elevación frontal |
|---|---|
| Logro puntual en SRD | No (no usa sensores) |
| Postura correcta (pulso y registro propio) | Tronco quieto y, al subir, los dos brazos al frente, estirados y con pulgar arriba |
| Seguimiento suficiente | Con los brazos abajo, la cabeza; arriba, las dos manos |
| Indicador de ritmo | Al frente, encima del texto de estado |

**Sin sensores en SRD** (`useSrdSensors = false`): al elegir la sesión el visor no busca
`Postura correcta VR`, la acepta y habilita *Continuar sesión*. No escribe en
`sensor_readings` ni guarda logro puntual. Pared y cuadrupedia siguen exigiendo su sensor.

**Registro del ejercicio 3 (parche v21, SQL 21).** `SRDScaptionLogger`
(`Assets/RehabWallSRD/Runtime/`, en el mismo objeto que `SRDPostureSender`; lo añade el
menú 13) envía además del pulso:

- Al elegir la sesión, pide la pauta con `preparar_elevacion_vr` (repeticiones y series) y
  reinicia el ejercicio. **También lo reinicia al empezar cada serie**: el paciente vuelve
  a calibrar (brazos al frente 1,5 s).
- Una muestra por segundo y una en cada repetición a `registrar_muestras_elevacion`: por
  brazo elevación, desvío, extensión del codo y pulgar; deriva de la cabeza, postura,
  compensación, repeticiones, tiempo mantenido y los umbrales usados. Lo que no se mide
  va como `null`.
- Solo con la cuenta del paciente dueño de la sesión y sin fuente externa (`armSource`
  vacío). Cola local en `RehabScaptionTelemetry/{paciente}/`, reenvío sin duplicados y
  rechazadas en `Rejected/`. El estado aparece en el HUD de operador.
- Si el SQL 21 no está instalado, el ejercicio funciona igual pero no registra (lo avisa
  y reintenta).

**Al terminar las repeticiones** el ejercicio queda completado: ya no ofrece repetir con
el pellizco (*Allow Pinch Restart* apagado). El visor envía al instante lo pendiente,
muestra *¡Ejercicio completado!* (o *Serie N de M completada* si quedan series) y si los
datos llegaron. Como el visor no puede cerrar la sesión, sigue publicando *listo* para
que el reloj del servidor termine la serie y la cierre; ese tramo final no genera
muestras (ni del registro v21 ni del 1 Hz).

El CSV local del visor sigue guardando ángulo, dirección, codo y pulgar a 10 Hz.

Con los brazos al frente las manos quedan delante de las cámaras del visor, así que el
riesgo de perder el seguimiento es menor que en la scaption. La dirección se puede volver
a la scaption con *Arm Direction Angle* = 30.

## Probar en el visor sin sesión en SRD

En `RehabWall_System`, componente *Rehab Exercise Selector*, campo **Force Exercise**:
0 pared, 1 cuadrupedia, 2 elevación frontal. Con -1 (por defecto) lo decide la sesión. Volver a
-1 antes de entregar.

## Advertencias

- El hombro es una estimación (vertical sobre la marca) y la escápula no se mide con
  el visor. Las tolerancias son técnicas, no una prescripción.
- Nada de esto se ha probado aún en el visor con una sesión real.
