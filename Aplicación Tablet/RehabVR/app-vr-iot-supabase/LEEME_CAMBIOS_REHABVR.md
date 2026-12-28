Entrega actual: v20 (28/11/2026). Consulta ../LEEME_PRIMERO.txt para instalar
la APK y revisar los cambios. El contenido siguiente describe cambios históricos.

# RehabVR — entrega actualizada

## Cambios incluidos

- Botón accesible de mostrar/ocultar contraseña para médico y paciente. Al abandonar el login se borra el campo y vuelve a quedar oculto.
- Restauración de la sesión persistida por Supabase al abrir la aplicación: acceso directo al portal correspondiente. Se verifica el usuario y el perfil; una cuenta inactiva o un paciente sin activar no obtiene acceso. No se almacena la contraseña.
- Cierre de sesión explícito en este dispositivo; se limpia también el perfil en memoria cuando Supabase informa la salida.
- Perfil → Apariencia en ambos portales: Claro, Oscuro y Según el sistema. Preferencia local al dispositivo y adaptación de los fondos, tarjetas, textos, formularios y navegación.
- Corrección del nombre de importación en la prueba preexistente del servicio de PDF.

El tutorial de ejercicios con videos/imágenes propuesto posteriormente NO está incluido en esta entrega: falta definir y proporcionar el material y el protocolo de sensores.

## Abrir y compilar

1. Extraer el ZIP completo en una carpeta nueva.
2. Instalar las dependencias desde la raíz con `npm ci` (Node compatible con Angular 20 y Capacitor 8; se compiló con Node 22.14).
3. Ejecutar `npm run build` y `npx cap sync android`.
4. Abrir la carpeta `android` desde Android Studio y permitir la sincronización de Gradle. Android Studio debe configurar la ruta del SDK local. El proyecto utiliza SDK 36.
5. Ejecutar en el dispositivo o generar un APK desde Android Studio.

Ya se incluyen `www` y los recursos web sincronizados en Android. Se omiten node_modules, cachés, compilaciones temporales y local.properties, porque contienen dependencias o rutas propias de cada equipo. `npm ci` es necesario también para resolver las referencias a los plugins de Capacitor.

## Validación

- Compilación web de producción completada. Advertencias de dependencias CommonJS de la generación de PDF; no impiden compilar.
- Capacitor: sincronización Android completada.
- Android: `assembleDebug` finalizó correctamente. Se entrega un APK de prueba firmado con una clave de desarrollo local; no es una versión de publicación. Si su firma difiere de la aplicación ya instalada, conviene compilar con la clave original para actualizar sin desinstalar.
- 12 pruebas específicas pasaron en Chrome: tema persistente, cambios del sistema, valores inválidos, redirección por rol, cuentas inactivas, fallos de red, sesión restaurada y cierre explícito, limpieza de contraseña en ambos logins.
- Ejecutar esas pruebas con: `npm test -- --watch=false --browsers=ChromeHeadless --include=src/app/services/rehab-preferences.spec.ts`.
- No se inició sesión con una cuenta real ni se probaron sensores físicos. Verificar en un Android real ambos roles, cerrar y reabrir la aplicación, cerrar sesión explícitamente y volver a abrir, y comprobar los tres modos de apariencia.

## Consideraciones de sesión

La sesión persiste al cerrar la aplicación mientras siga siendo válida. Supabase puede revocarla o exigir una nueva autenticación según su configuración. La recuperación del perfil requiere conexión; un fallo de red no borra deliberadamente las credenciales persistidas. No se agregó un modo sin conexión para los datos clínicos.

La preferencia de apariencia se comparte entre las cuentas que usan esta instalación. No modifica datos del paciente ni la base de datos.
