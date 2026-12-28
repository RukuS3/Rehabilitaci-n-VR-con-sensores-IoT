# Versión con responsabilidades por rol

## Edición en una página independiente

El perfil del paciente queda como resumen de información clínica, ejercicios y
sesiones. Conserva los botones Editar tratamiento y Eliminar, además del botón +
para asignar un ejercicio. Ya no contiene el formulario de edición.

Editar tratamiento abre `editar-ejercicio/:id`, donde el identificador es el de
la asignación, con `pacienteId` en los parámetros de consulta. La página carga
los valores del tratamiento del paciente y guarda mediante el mismo servicio de
asignaciones, sin modificar el ejercicio base. Guardar y Cancelar vuelven al
perfil, que recarga la información.

La edición del catálogo del administrador se conserva en la ruta independiente
`editar-ejercicio-base/:id`, usando el identificador del ejercicio base.

Este cambio no requiere SQL adicional respecto de la versión anterior. Incluye
el HTML, TypeScript, SCSS y estilos compartidos de ambas pantallas. La compilación
Angular, Sass y las pruebas de navegación y aislamiento simulados pasaron.

## Corrección de navegación y botones

La flecha del perfil del paciente ahora lleva al inicio médico y limpia la pila
de pantallas de Ionic. Guardar, cancelar o volver desde Asignar ejercicio regresa
al perfil del paciente con navegación de regreso; si no hay paciente, lleva al inicio.
El perfil recarga sus asignaciones al entrar, incluida la vuelta desde el formulario.

El acceso para asignar ejercicios es ahora un botón “+” a la derecha de la cabecera
Ejercicios asignados, con etiqueta accesible. Las dos pantallas utilizan el mismo
estilo de flecha, incluido el tamaño para pantallas pequeñas.

Esta corrección es solo del frontend y no requiere ejecutar otro SQL si ya
configuraste la versión anterior. Se verificaron la compilación de Angular, los
estilos y las rutas de salida con navegación simulada (`node scripts/test-navegacion.cjs`).

## Qué incluye

Es el mismo proyecto Ionic y Angular, con su configuración de Supabase. Conserva la corrección del inicio de sesión, los saludos y el contador de pacientes activos asignados a cada kinesiólogo.

## Administrador

- En Ejercicios puede crear y editar el ejercicio base con **nombre, descripción y categoría**.
- Ya no se muestran series, repeticiones, duración ni descanso en esos formularios. La aplicación no escribe esos valores en el catálogo.
- En **Perfil → Fotos de kinesiólogos**, selecciona al profesional y agrega o cambia su foto (JPG, PNG o WebP hasta 5 MB).
- Conserva la consulta de pacientes, pero la creación y edición del tratamiento está reservada al kinesiólogo.

## Kinesiólogo

- En **Pacientes → perfil del paciente → Asignar ejercicio a este paciente**, selecciona un ejercicio base y define series, repeticiones, duración y descanso en segundos, además de sesiones, frecuencia e indicaciones.
- Debe ingresar explícitamente los cuatro valores del tratamiento; no se toman automáticamente del catálogo.
- Puede cambiar después esos valores con **Editar tratamiento**, exclusivamente en esa asignación de su paciente.
- No puede crear o editar el ejercicio base ni subir o reemplazar fotos.
- Su foto, cargada por el administrador, se muestra en su perfil cuando vuelve a entrar.

## Independencia de tratamientos

Los tres ejercicios base siguen compartidos. Los datos terapéuticos se guardan en `assignments`, vinculados a un paciente y un ejercicio. Un cambio afecta solo la asignación seleccionada, sin modificar otras asignaciones ni reiniciar el progreso.

Nombre, descripción y categoría siguen siendo información compartida administrada por el administrador. No se crean copias del catálogo ni se eliminan ejercicios existentes para imponer un límite de tres.

## Aplicar en Supabase

El archivo entregado **ACTUALIZAR_SUPABASE_ROLES.sql** reúne las migraciones 04, 06 y 07 en una sola transacción. Se puede usar si ya aplicaste las versiones anteriores o si todavía no aplicaste ninguna de nuestras ampliaciones. Se presupone la base original de este proyecto, con sus esquemas 01 y 02 instalados. No vuelvas a ejecutar el SQL de sincronización global de los primeros ZIP.

El SQL:

- Conserva las fotos existentes y prepara el bucket privado.
- Retira la sincronización global de dosis del catálogo.
- Agrega duración y descanso individuales si todavía faltan y conserva los valores ya personalizados.
- Limita las escrituras de tratamientos al kinesiólogo actual del paciente.
- Restringe las fotos al administrador, tanto en Storage como al modificar directamente `profiles.avatar_path`.
- Conserva las columnas clínicas antiguas del catálogo para compatibilidad de lectura. Las modificaciones autenticadas de esas dosis base se rechazan: deben hacerse en la asignación.

No se ha ejecutado este SQL en tu Supabase. Al aplicarlo, las restricciones también afectan a cualquier otra web conectada a la misma base con las mismas cuentas: las asignaciones se gestionan como kinesiólogo y las fotos como administrador. Para probar la integración antes de cambiar tu entorno habitual, utiliza una copia de la base.

Si ya tenías aplicadas 04 y 06 y prefieres la actualización incremental, el archivo equivalente es `supabase/07_admin_catalog_and_photos.sql`, incluido en el proyecto. El SQL combinado evita tener que identificar qué ampliaciones anteriores faltan.

El inicio de sesión continúa funcionando sin `avatar_path`; leer asignaciones también funciona sin sus columnas nuevas de duración y descanso. Guardar fotos y asignaciones con los nuevos parámetros necesita las migraciones. La aplicación no aplica cambios de base automáticamente.

## Ejecutar la aplicación

Extraer el ZIP y abrir una terminal dentro de la carpeta del proyecto:

```
npm ci
ionic serve
```

El ZIP incluye fuentes y archivos de dependencias, no `node_modules` ni compilados.

## Verificación

Compilación de TypeScript y plantillas Angular correcta. Pruebas con Supabase simulado:

- Catálogo creado con nombre, descripción y categoría, sin dosis enviadas desde el administrador.
- Dosis elegidas por el kinesiólogo al asignar y rechazo de pacientes ajenos.
- Edición de un tratamiento sin alterar otro paciente ni el catálogo.
- Fotos guardadas por administrador, rechazo al kinesiólogo y conservación de la sesión del administrador al editar a otro usuario.
- Validación de imagen y limpieza de la subida si falla el guardado del perfil.
- Inicio de sesión con y sin la columna opcional de foto.

Pruebas reproducibles: `node scripts/test-roles.cjs`, `node scripts/test-tratamientos.cjs` y `node scripts/test-login-compatible.cjs`.

No se ha validado contra tu Supabase real ni mediante una prueba visual completa. El compilador Angular y los estilos sí se verificaron; el empaquetado completo de Angular había encontrado una restricción del entorno al lanzar subprocesos.
