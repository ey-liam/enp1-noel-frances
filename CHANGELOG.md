# Registro de cambios

## v46 · cierre persistente de votación en público y verificación final · 2026-12-07

- Se corrigió el botón cerrar (`#btn-vote-close`) en `js/ui-vote.js`: cuando un teléfono en modo público cierra la ventana de votación para seguir leyendo la letra, ahora guarda el `voteRoundId` remoto de `remoteState` y no vuelve a reabrirse solo en el siguiente ciclo de sincronización hasta que la persona pulse **Votar**.
- Se sincronizaron las referencias de compilación (`v46`, `noel-enp1-v46`, `catalog.json` v46) y se ejecutó verificación integral local y en línea para el día del evento.

## v45 · corrección de "Siguiente canción" en bloques 1–4 · 2026-12-07

- Se corrigió `selectTrack()` en `js/dj.js`: cuando se avanza con `skipToNext()` (`resetQueue: false`), la pista recién seleccionada ahora se retira de `this.queue`, evitando que al volver a pulsar **Siguiente canción** en los bloques 1–4 se repita la misma pista.
- Se sincronizaron las referencias de compilación (`v45`, `noel-enp1-v45`, `catalog.json` v45) y se desplegó el Worker de Cloudflare actualizado (incluyendo `restartSong`).

## v44 — actualización manual y continuidad de sesión — 2026-12-07

- Se eliminó la recarga automática que se ejecutaba al detectar una versión nueva o al cambiar el controlador del service worker. Las actualizaciones se pueden descargar en segundo plano; solo **Actualizar** activa la versión y recarga.
- El arranque ya no borra cookies, cachés, modo elegido ni desfase de letra. El botón **Actualizar** tampoco borra preferencias ni desregistra todos los service workers: comprueba la versión, activa una versión pendiente por mensaje explícito y recarga porque la persona lo solicitó. En la cabina local solo recarga al pulsarlo y no registra un service worker.
- El service worker deja de ejecutar `skipWaiting()` durante la instalación. Ahora solo acepta `SKIP_WAITING` cuando se pulsa el botón. Los cambios de versión se sincronizaron en `APP_BUILD`, catálogo, caché y recursos.
- Se registró esta regla en `AGENTS.md`, README y las instrucciones para Antigravity/OpenCode. No se publicó la versión en línea.

### Revisión v44

- `python scripts/audit_site.py`: `[OK] build=v44`, caché `noel-enp1-v44`, catálogo 44, 134 pistas, 5 intermedios web y 7 bloques; sin referencias rotas.
- `node --check` pasó para todos los módulos JavaScript, `sw.js` y el Worker; `git diff --check` terminó sin errores.
- Revisión de sincronización: 131 archivos de letra y 6,998 líneas con tiempo; no se encontraron marcas de tiempo descendentes.
- `python scripts/build_local.py`: cabina v44 lista, 134 pistas (116 en Bloque 4), 13 intermedios y audio Hi‑Fi verificado.
- El caché inicial de letras/MIDI medido en el catálogo ocupa unos 394 KB; el audio no se agrega al caché de la PWA.
- La publicación en línea queda para Antigravity/OpenCode. No se probó en teléfonos físicos.

## v43 — desplazamiento estable y mezcla por frase musical — 2026-12-07

- Se fijó una altura de lectura móvil para `#sb-lyrics-scroll`, con desplazamiento táctil vertical y zoom de dos dedos. La letra conserva seguimiento automático y pausa el auto-scroll mientras la persona desplaza manualmente.
- Se separó la tarjeta de versión en español del contenedor que indexa las líneas sincronizadas. Esto evita que la tarjeta desplace los índices del verso activo y del auto-follow.
- En Android, el modo plano ya no inicia el motor de nieve; iOS conserva el vinilo grande estático y reduce la nieve a 8 copos, 2 cristales, sin destellos y hasta 12 dibujos por segundo.
- **Mezclar** desde PC, pantalla completa o control PIN ahora solicita el próximo inicio de frase de cuatro compases. Un toque repetido no duplica una mezcla manual pendiente; si estaba programado el cambio automático del final, la solicitud manual lo reemplaza por la siguiente frase. La consola remota explica la espera y confirma que recibió la solicitud.
- Se actualizaron `APP_BUILD`, el catálogo, el service worker y las referencias de recursos a v43. Se corrigieron las instrucciones de publicación para Antigravity/OpenCode; la publicación en línea sigue pendiente de esa revisión.

### Revisión v43

- `python scripts/audit_site.py`: `[OK] build=v43`, caché `noel-enp1-v43`, catálogo 43, 134 pistas, 5 intermedios y 7 bloques; sin incidencias.
- `node --check` pasó para los módulos JavaScript y el Worker; `git diff --check` no reportó errores de espacios.
- El cálculo de mezcla se comprobó a 120 BPM: con la canción en 1 s, la mezcla por frase eligió 8 s frente a 2 s para el siguiente compás normal.
- `python scripts/build_local.py` generó la cabina: 134 pistas (116 en Bloque 4), 13 intermedios y audio Hi‑Fi verificado. La salida incluye los cambios v43.
- No se probó en teléfonos físicos. La comprobación de fluidez en Android/iOS reales y la publicación en línea siguen asignadas a la revisión del evento; ver [ONLINE_HANDOFF.md](ONLINE_HANDOFF.md).

## v42 — Rendimiento móvil, letra táctil y conexión directa — 2026-12-07

- Se añadió un modo rápido para móvil: en Android se desactivan animaciones, transiciones, sombras, desenfoques, máscaras y filtros, se ocultan la nieve y el vinilo decorativo, y se limita el ciclo de interfaz; en iOS se aligeran los efectos más pesados sin perder el diseño.
- El Cancionero normal ya permite desplazar la letra con el dedo: `#sb-lyrics-scroll` es una caja con scroll propio en móvil, la página se posiciona sobre la letra al abrir una canción y el auto-follow respeta el desplazamiento manual con el botón **Seguir letra**.
- En modo seguimiento se muestra la atribución “Hecho por Liam Durán del 508” en el Cancionero y en pantalla completa.
- Cada apertura del sitio abre directamente la conexión con la cabina (pestaña público por defecto); `?connect=0` la omite y `?sync=SALA` mantiene el acceso directo.
- La votación del Bloque 4 ahora tiene botones **Votar** en el Cancionero y en pantalla completa, con cierre y reapertura sin perder la ronda; el público también puede reabrir su boleta.
- La consola remota con PIN incorpora **Inicio** para reiniciar la canción en la PC; `restartSong` quedó autorizado en el Worker y en la cabina local.

## v41 · FEST REWORK (Bloques 4 y 6), votación recomendada y control remoto completo · 2026-12-07

- Se importaron 123 pistas curadas desde `FEST REWORK (FLAC comprimido)` a **Bloque 4 (116 temas)** y **Bloque 6 · Gran Cierre (10 himnos)** en formato AAC 320 kbps (`.m4a`) repartido entre los repositorios auxiliares `enp1-noel-frances-hifi` y `enp1-noel-frances-party` para respetar el límite de tamaño de GitHub Pages, conservando en la cabina local el montaje directo de los FLAC originales sin pérdida.
- Se actualizó la votación del Bloque 4 en `js/dj.js` y `js/ui-vote.js`: ya no repite canciones reproducidas hasta completar el bloque (persistido en `sessionStorage`) y destaca 1 de las 6 opciones con el distintivo `★ Recomendada`.
- Se amplió la consola remota protegida con PIN (`#remote-admin-panel`) para controlar desde celular o tablet la velocidad de reproducción (`playbackRate`), calidad (`320k`/`Hi-Fi`), interruptores de cabina (`Continuo`, `Mezclas`, `Intermedios`, `Nivelar vol.`), `FX`, apertura/cierre/sorteo de votación, fonética, desfase LRC, tamaño de letra, pantalla completa de la PC, cambio de modo, bloques, intermedios y búsqueda en cola.

## v40 · auditoría de referencias y limpieza · 2026-12-06

- Se quitó de `js/sync.js` una referencia obsoleta a un elemento de PIN que ya no existe en el HTML.
- Se quitó una regla de opacidad redundante para el vinilo del público; la regla siguiente ya lo oculta por completo.
- `scripts/audit_site.py` ahora revisa imports locales de JavaScript, IDs HTML usados desde JavaScript, archivos del precaché, versiones de recursos y coincidencia del catálogo con `APP_BUILD`.
- Se añadió avance automático de pantalla completa para el público conectado, soporte de tecla `Enter` al iniciar la sala en cabina, caché de portada en consola remota y lectura dinámica del callback en tarjetas de votación.
- Se corrigió la importación faltante de `applyCoverAura` en `js/ui-live.js` (que bloqueaba "Siguiente en cabina" y la "Cola del bloque"), se mejoró el contraste de badges/rol en el showcase claro de Bloques 4 y 6, y se ocultaron los deslizadores individuales en canciones de una sola pista (`stems.length <= 1`) dentro de la consola remota.
- Se subió la versión de la PWA, el catálogo y el service worker a v40.

### Revisión

- Auditoría aprobada: `build=v40`, `sw=noel-enp1-v40`, catálogo 40, 45 canciones, 5 intermedios web y 7 bloques.
- Sintaxis revisada en todos los módulos JavaScript, el Worker y 11 scripts Python.
- Cabina local regenerada: 45 canciones, 13 intermedios y todo el audio Hi‑Fi verificado.
- No se probó en teléfonos físicos ni durante un evento.

## v39 · pantalla completa · 2026-12-06

- Se amplió mucho el vinilo: centrado abajo cuando solo se ve la letra y grande en la esquina inferior derecha cuando está activo el espectro.
- La pantalla completa ahora cambia a la canción activa aunque se haya abierto desde una selección del Cancionero. También evita que una carga atrasada de la letra anterior reemplace la nueva.
- Se actualizó la versión del sitio, catálogo, parámetros de recursos y caché de la PWA a v39.

### Revisión

- Auditoría aprobada: `build=v39`, `sw=noel-enp1-v39`, catálogo 39, 45 canciones, 5 intermedios web y 7 bloques.
- Sintaxis aprobada para los módulos JavaScript y el Worker.
- Cabina local regenerada: 45 canciones, 13 intermedios y audio Hi‑Fi verificado.
- No se probó en un teléfono físico.

## Diagnóstico del PIN en línea · 2026-12-06

- La página publicada responde con `APP_BUILD` v36 y caché v36; el Worker publicado también devuelve un formato de salud anterior al campo `controlConfigured` que tiene la fuente actual.
- La web pública v36 no inicializa `SyncController` y `js/sync.js?v=36` responde 404, así que el formulario de control de esa publicación no puede completar la conexión.
- La sala `EC749H` de la captura corresponde al flujo antiguo. La fuente local v40 inicia el modo Nube con `NOEL1`; hay que actualizar anfitrión y teléfono juntos.
- Se añadió [ONLINE_HANDOFF.md](ONLINE_HANDOFF.md) con pasos directos para Antigravity u OpenCode: publicar el sitio y el Worker, confirmar el secreto de Cloudflare sin revelarlo y probar el PIN de forma privada.

## v38 · mejoras de En vivo y votación pública · 2026-12-06

- El vinilo de pantalla completa ahora se coloca en el centro inferior y queda parcialmente fuera de la zona de letra si no se muestra el espectro. Con el espectro abierto se amplía y pasa a la esquina inferior izquierda, por encima de las ondas y detrás del texto.
- Se corrigió la legibilidad del panel En vivo y se muestra la historia de cada canción al público conectado cuando existe información.
- La votación del Bloque 4 publica hasta seis opciones en los teléfonos. El servidor registra un voto por dispositivo, comparte el conteo con la cabina y el ganador pasa al primer lugar de la cola.
- Los deslizadores del control remoto envían también el valor final al soltar el dedo; se muestran errores cuando la cabina no recibe una orden y se ignoran ajustes de pistas que ya cambiaron.
- La consola remota ya no muestra deslizadores de voz/instrumental falsos en canciones de una sola pista; ahí indica usar el volumen general.
- Cambios y filtros del modo En vivo publican el estado inmediatamente. La votación usa la misma sincronización en línea y por Wi‑Fi local.
- Se actualizó la versión de caché a v38 para instalar estos cambios como una unidad.

### Revisión

- Auditoría aprobada: `build=v38`, `sw=noel-enp1-v38`, catálogo 38, 45 canciones, 5 intermedios y 7 bloques; sin referencias rotas.
- Sintaxis revisada en 16 módulos JavaScript, el Worker y los scripts Python.
- Cabina local regenerada con 45 canciones, 13 intermedios y todos los archivos Hi‑Fi verificados.
- Prueba local de sincronización: registra un voto, rechaza duplicados y cambios de voto, devuelve conteos a público y cabina, y entrega una orden remota de volumen.
- No se probó con un iPhone o Android físico. El Worker y GitHub siguen pendientes de publicación porque esta sesión no tiene cuentas autenticadas.

## v37 · lista en local, pendiente de publicación · 2026-12-06

### Repertorio y reproducción

- Corregidos los tiempos y el fade de `01-nutcracker`.
- Se mejoraron las mezclas de los bloques de baile para sostener el solapamiento entre pistas y evitar cortes abruptos. Las mezclas siguen limitadas a Bloques 4 y 6.
- El programa no programa intermedio entre Bloques 2 y 3.
- El espectro puede dibujarse con stems separados o una sola pista, con las ondas alineadas en el mismo eje y el progreso recorriendo la forma de inicio a fin.
- Se incorporaron fichas con historia, autoría, año y datos curiosos donde había información disponible.

### Lectura y diseño

- Las letras vocales están divididas en secciones numeradas; se corrigieron tiempos y fonética en las canciones revisadas.
- El Cancionero muestra traducción o versión en español solo cuando existe ese contenido. Se simplificaron los textos y no se muestran subtítulos de adaptación genéricos.
- Se añadieron búsquedas de canciones en Spotify, Apple Music y YouTube.
- El vinilo ahora se mantiene visible en pantalla completa y en los modos de lectura/ensayo. En Bloques 4 y 6 va sobre el espectro, con partículas blancas y azul claro, sin brillo del color de la portada.
- Mejorado el contraste de las letras, el acomodo de título/artista en baile y el tamaño de los copos sin aumentar la cantidad de partículas.
- Se conservaron mejoras de scroll táctil y rendimiento para Android/iOS, incluyendo opciones ligeras para dispositivos con menos recursos.

### Sincronización PC–teléfono

- Se preparó el seguimiento público de solo lectura con cambio automático de canción, fonética encendida, avance y siguiente tema.
- El público no recibe controles de reproducción, volumen, mezclas, efectos, pistas, MIDI ni espectros; no puede saltar versos ni escuchar desde el lector.
- Salas fijas: `NOEL1` en nube y `NOELP1` en red local.
- La clave privada no se incluye en el código ni se escribe en documentos. La cabina local la solicita de forma oculta y mantiene solo una huella en memoria. La nube requiere el secreto `SYNC_ADMIN_CODE` configurado en Cloudflare.

### Estado

- Código fuente, manuales y constructor de cabina están preparados en v37.
- Auditoría del sitio aprobada: 45 temas, 5 intermedios web y 7 bloques; sin referencias rotas.
- Sintaxis aprobada en los 16 módulos JavaScript y el Worker. Los scripts Python compilan correctamente.
- Cabina local regenerada: 45 temas, 13 intermedios y audio Hi-Fi verificado. Una prueba breve confirmó la creación de `NOELP1`, lectura pública del estado y validación del control usando una clave temporal de prueba.
- La vista de salud del Worker publicado aún devuelve el formato anterior; el código nuevo y el secreto de Cloudflare siguen pendientes de despliegue. Wrangler no tiene sesión iniciada.
- La sesión de GitHub disponible rechaza el token, por lo que no se pudo publicar la web. Los cambios permanecen en el árbol local; no se incluyó el directorio local `mcp/`.

## v36 · versión base anterior

- Correcciones de sincronización de `Vive le vent`, secciones numeradas, traducciones disponibles al español, optimizaciones de Android/iOS y nieve reactiva en pantalla completa.
- La fuente remota antes de los cambios de v37 tenía el commit `ec8030e`.
