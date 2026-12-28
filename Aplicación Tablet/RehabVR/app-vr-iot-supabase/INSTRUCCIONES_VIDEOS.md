# Videos de instrucciones — v13

La guía de **Mis ejercicios → Ver instrucciones** incluye los tres ejercicios:

- Protracción y retracción escapular: sensor, postura y movimiento (material anterior).
- Estabilización escapular: 1.mp4 → 2.mp4 → 3.mp4.
- Rotación externa / manguito rotador: 1.1.mp4 → 1.2.mp4 → 1.3.mp4.

El catálogo de guías está en `src/app/shared/instrucciones-ejercicio/guias-ejercicio.ts`. Los videos y sus miniaturas están en `src/assets/videos`. Se seleccionan por nombre del ejercicio, ignorando mayúsculas y acentos, y se muestran en la tablet. No se modificó Supabase.

Los videos nuevos conservan su audio opcional. No se reproducen ni precargan automáticamente. Se libera el reproductor al cambiar de paso o cerrar la ventana. Se mantienen las indicaciones personalizadas del kinesiólogo.

Comprobaciones de esta entrega: compilaciones web y Android release correctas, 16 pruebas de la guía aprobadas y nueve videos verificados dentro del APK. Pendiente prueba en tablet física. Revisa el LEEME de la entrega para instalación y firma.
