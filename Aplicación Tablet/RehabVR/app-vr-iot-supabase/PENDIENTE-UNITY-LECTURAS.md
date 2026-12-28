# RehabVR: integración pendiente con el visor

Estado: propuesta para revisar con el código Unity del compañero. No es una migración aplicada ni una función existente. La versión de interfaz adjunta todavía conserva el inicio de sesión actual: no bloquea por presencia del visor y no añade espera por postura a Raspberry.

## Flujo solicitado

1. El paciente se autentica en tablet y visor. Unity informa que la aplicación está activa, junto con una identidad de dispositivo y una señal de presencia periódica.
2. La tablet habilita iniciar únicamente cuando existe una señal reciente del visor para ese paciente. Una señal antigua, la mera existencia de una sesión o encender el aparato sin abrir/autenticar la aplicación no bastan.
3. El servidor revalida presencia, paciente, asignación y ausencia de otra sesión activa dentro de una operación atómica. Devuelve un solo UUID de sesión para tablet, visor y Raspberry.
4. La sesión puede existir en preparación mientras la captura del sensor está en espera. El tiempo desde la creación y el tiempo de ejercicio válido deben ser métricas distintas.
5. Unity confirma seguimiento disponible y postura de manos adecuada para ese ejercicio. Solo entonces Raspberry habilita nuevas muestras consideradas válidas.
6. Si se pierde postura, seguimiento o presencia, la captura vuelve a espera; ante estado desconocido también espera. Al terminar/cancelar, no se reabre por una respuesta atrasada.

## Archivos que necesitamos de Unity

- Login de Supabase y restauración/cierre de la cuenta del paciente.
- Selección, inicio, consulta, finalización y cancelación de sesiones.
- SRDAlignmentLogger y el componente que decide postura correcta/seguimiento perdido.
- Código de suspensión, retirada del visor, cambio de escena y desconexión.
- Contrato de API y migraciones SQL más recientes, sin contraseñas, tokens ni claves privadas.

Hay que confirmar si «manos alineadas» debe permanecer verdadero durante todo el movimiento, o si solo es una condición de preparación. No conviene pausar movimientos correctos por una condición diseñada exclusivamente para la postura inicial.

## Cambios necesarios por componente

### Unity

Enviar presencia antes de crear la sesión y vincular después las señales al UUID confirmado. Informar explícitamente seguimiento perdido y postura falsa cuando sea posible. La pérdida inesperada se detecta mediante caducidad. Incluir secuencia e identificador de ejecución para descartar mensajes antiguos o reordenados.

### Supabase

Definir contrato de presencia y estados de captura. El paciente se deriva de la autenticación; no se confía en un patient_id arbitrario enviado por otro cliente. Registrar recepción con reloj del servidor y conservar el historial de estados para validar lecturas diferidas.

Sustituir el INSERT directo de la tablet por una operación de inicio que compruebe presencia. Revisar permisos/policies para que el INSERT directo no permita saltarse el requisito. Mantener la cancelación autorizada y la asociación entre paciente, ejercicio, sensor y sesión. No incrustar service_role en aplicaciones.

La caducidad debe acordarse y probarse en la red real. Para señales nominales de 1 Hz puede evaluarse una ventana corta de pocos segundos; no representa una garantía de sincronización instantánea. El servidor debe rechazar estados atrasados y distinguir preparación, captura y pausa sin inventar muestras.

### Raspberry

Extender SessionGate: en_progreso por sí solo ya no habilita la captura. Comprobar además permiso reciente de captura para el mismo UUID y ejercicio. Si falta el contrato/estado, permanecer en espera, sin una caída silenciosa al comportamiento antiguo.

El puerto serie puede seguir abierto y drenando los mensajes mientras espera. Esto evita incorporar como movimiento válido datos acumulados antes de confirmar postura. No hace falta apagar físicamente el ultrasonido para lograr este comportamiento.

Conservar lecturas pendientes con su UUID, instante y procedencia originales. El permiso de una sesión nueva no valida lecturas de otra. La ingestión debe evaluar el estado correspondiente al momento de captura, no solo el estado más reciente al recibir un reintento.

### Tablet y gráficos

Mostrar «Esperando visor», «Esperando postura», «Registrando movimiento» y «Pausa» basándose en estados confirmados. El botón deshabilitado es una ayuda visual; la comprobación del servidor sigue siendo necesaria.

Las muestras históricas sin evidencia de postura quedan como «sin verificar». No rellenar huecos con cero ni asumir que todas las lecturas de una sesión en progreso son movimientos válidos.

## Sobre el sensor lógico Manos alineadas

El registro 0/1 sirve como evidencia de alineación, pero no reemplaza por sí solo la presencia del visor antes del inicio. Para alineación, usar el valor y su antigüedad; in_range puede ser true tanto para 0 como para 1 si el catálogo tiene rango 0–1.

La consulta de cruce enviada originalmente tiene un problema: filtra el nombre del sensor en un segundo LEFT JOIN, pero ya selecciona a.value del primero. Puede devolver valores de otros sensores. El cruce debe restringir el sensor de alineación antes de elegir su valor y usar el mismo session_id; no basta truncar ambos tiempos al mismo segundo. Deben tratarse señales ausentes, desordenadas y relojes desincronizados como información desconocida.

## Pruebas de aceptación de la integración futura

- Visor apagado, aplicación VR cerrada, otro paciente autenticado o presencia caducada: no iniciar desde tablet ni mediante una llamada directa a la API.
- Dos pulsaciones simultáneas: un solo UUID.
- Sesión creada y postura todavía no lista: ninguna lectura etiquetada válida.
- Postura correcta y seguimiento vigente: captura habilitada para ese UUID.
- Pérdida de seguimiento, red o postura: pausa y descarte del búfer previo al reanudar.
- Cancelación y respuesta antigua en vuelo: no reactivar.
- Cola de una sesión anterior: no reasignar ni borrar sus lecturas.
- Sesiones sin evidencia histórica de postura: mantenerlas sin verificar.
