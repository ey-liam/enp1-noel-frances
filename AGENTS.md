# Noël ENP 1 · Guía de mantenimiento

Guía principal para futuras IAs y personas que editen este proyecto. Actualizada el 7 de diciembre de 2026. El estado y los cambios recientes están en [CHANGELOG.md](CHANGELOG.md); las instrucciones paso a paso para editar repertorio están en [ANTIGRAVITY.md](ANTIGRAVITY.md).

## Fuente y salidas

- La fuente del sitio y la PWA es este repositorio: `enp1-noel-frances`.
- La cabina local se genera en la carpeta hermana `enp1-noel-frances-local`. No la edites a mano: se reemplaza desde `scripts/build_local.py`.
- `mcp/` es un directorio local existente y sin seguimiento de Git. Consérvalo; no lo borres ni lo agregues a un commit salvo que la tarea lo pida.
- No cambies IDs de canciones para moverlas o corregirlas. El ID conecta catálogo, bloques, audio, portada, letras, fonética, traducción, historia y preferencias locales.

## Mapa de archivos

- `index.html`, `styles.css`: estructura, diseño responsive, lector, reproductor, modales y modo de pantalla completa.
- `js/main.js`: arranque, modos, teclado, tamaño de letra, ciclo de interfaz y PWA.
- `js/engine.js`, `js/dj.js`: Web Audio, pistas separadas, transiciones, mezclas, cola y reproducción.
- `js/ui-practice.js`, `js/ui-live.js`, `js/ui-songbook.js`, `js/ui-fullscreen.js`, `js/ui-vote.js`: interfaces de Ensayo, En vivo, Cancionero, pantalla completa y votación.
- `js/sync.js`, `js/qr.js`, `cloudflare-worker/sync-worker.js`: sincronización, enlaces/QR, comandos remotos y sala en la nube.
- `scripts/build_local.py`: prepara la cabina local, catálogo, servidor LAN y documentación local.
- `data/catalog.json`: repertorio, bloques, pistas, tiempos y configuración de mezclas.
- `data/lyrics/`, `data/phonetics.json`, `data/translations.json`, `data/stories.json`: letra sincronizada, fonética, traducciones/adaptaciones disponibles e historias.
- `assets/audio/mp3/`: audio ligero del sitio. Audio Hi-Fi y archivos extra se resuelven desde los repositorios locales indicados por `scripts/build_v8.py`.
- `scripts/audit_site.py`: revisa referencias, imports locales de JavaScript, IDs HTML usados desde JavaScript, archivos precargados por el service worker y coherencia de versiones.

## Estado de la aplicación

- La fuente está en **v44**: 7 bloques, 134 pistas de audio y 5 intermedios web. La cabina local añade sus audios y 13 intermedios.
- Cancionero: búsqueda, filtros, fonética, traducción cuando existe, versión en español solo cuando hay material, historia de canciones y enlaces de búsqueda a Spotify, Apple Music y YouTube.
- Ensayo: stems con volumen individual, velocidad, metrónomo, bucle A–B y guía MIDI donde está habilitada.
- En vivo: mezclas automáticas solo en Bloques 4 y 6. Las canciones vocales de los demás bloques se reproducen completas y sin mezcla. No hay intermedio programado entre Bloques 2 y 3.
- Pantalla completa: letra sincronizada, fonética, formas de onda superpuestas en el mismo eje y cabezal temporal, MIDI opcional, nieve y vinilo independiente de la portada. Las ondas no conectan audio ni cambian lo que suena; funcionan también con una sola pista.
- Móvil: mantener scroll táctil vertical. Evitar capas o gestos que bloqueen el desplazamiento en Android/iOS. La PWA no debe descargar ni cachear el audio completo.
- Actualizaciones de la PWA: se pueden buscar y descargar en segundo plano, pero nunca se debe activar una versión ni recargar la página automáticamente. La activación y recarga ocurren solo cuando se pulsa **Actualizar**. No borrar cachés, cookies ni preferencias guardadas al abrir el sitio.
- Rendimiento móvil: Android recibe `html.is-android` con un bloque final en `styles.css` que apaga animaciones, transiciones, sombras, máscaras y filtros, oculta nieve/vinilo decorativo y fuerza `scroll-behavior: auto`. El motor de nieve no se inicia en Android. iOS conserva la nieve reducida y el vinilo grande estático, sin partículas alrededor ni giro. No añadir efectos nuevos que dependan de esas propiedades sin revisar ambos bloques.
- Cancionero normal: la letra vive en `#sb-lyrics-scroll`, con altura de lectura explícita y scroll táctil vertical en móvil (`.sb-lyrics-scroll` + reglas `data-sb-mobile="reader"`). La tarjeta de versión en español vive en `#sb-adaptation-wrap`, fuera del contenedor cuyos hijos indexa `updateLyricsView`; no moverla dentro de la lista de versos. `SongbookUI.tick()` sigue la canción automáticamente y los gestos marcan `manualScrollUntil` para respetar el desplazamiento manual.
- Atribución: en modo seguimiento se muestra “Hecho por Liam Durán del 508” en `#sb-attribution` y `#fs-attribution`; no quitar esos nodos ni su alternancia desde `setFollowState()`.

## Sincronización entre cabina y público

- Sala pública en línea: `NOEL1`. Sala local por Wi‑Fi: `NOELP1`.
- La cabina solicita la clave de control al iniciar. Nunca la escribas en archivos, HTML, documentación, `localStorage`, `sessionStorage`, logs ni capturas. En web debe existir como secreto `SYNC_ADMIN_CODE` en Cloudflare; en cabina local se ingresa en el diálogo oculto de la ventana del servidor o se proporciona con `NOEL_SYNC_CONTROL_CODE`.
- El navegador no recibe la clave al crear una sala. El Worker conserva una huella con sal; el teléfono de control la conserva solo en memoria mientras controla la cabina.
- Público conectado: solo Cancionero y letra en vivo, fonética encendida, nombre del siguiente tema y avance de tiempo. No inicia ni escucha audio, no pausa, busca, salta versos o canciones, no cambia mezcla/FX/volumen/pistas y no ve espectros. En pantalla completa conserva avance informativo y tamaño de letra.
- La consola remota controla el volumen general y la reproducción, e incluye reinicio de la canción (`restartSong`); solo muestra controles por pista cuando la canción tiene stems separados. **Mezclar** solicita desde tablet o PC una transición alineada al siguiente inicio de frase musical de cuatro compases. Si ya hay una mezcla manual por frase pendiente, otro toque no la duplica; si estaba pendiente el cambio automático del final, la petición manual lo reemplaza por el siguiente punto musical. Todo comando nuevo debe agregarse a `ALLOWED_CMDS` del Worker y a `SYNC_ALLOWED_CMDS` de `scripts/build_local.py`.
- Al abrir el sitio se muestra la conexión con la cabina (`audience` por defecto). `?connect=0` la omite y `?sync=SALA` entra directo. Las votaciones del Bloque 4 se abren con el botón **Votar** del Cancionero y de pantalla completa, además del modal automático del público. Para canciones de una sola pista se usa el volumen general.
- En Bloque 4, si la cabina abre una votación, el público puede elegir una de hasta seis canciones. El servidor acepta un voto por dispositivo y la cabina recibe los conteos antes de resolver al ganador.
- El código de sala es público y no sirve como clave de control. Un solo anfitrión a la vez reemplaza la sala activa al volver a iniciarla.
- La sala en nube requiere desplegar `cloudflare-worker/sync-worker.js` y el secreto de Cloudflare. Las acciones en línea quedan asignadas a Antigravity u OpenCode y siguen [ONLINE_HANDOFF.md](ONLINE_HANDOFF.md); la guía técnica del Worker está en [cloudflare-worker/README.md](cloudflare-worker/README.md).

## Audio y estructura del programa

- Mantener `allowMix: true` solo en Bloques 4 y 6. No añadir mezcla a canciones vocales.
- Una mezcla debe conservar solapamiento real, fades y liberación de efectos sin cortar el deck saliente. Revisar cambios de `js/engine.js` y `js/dj.js` en equipo con audio real.
- Los intermedios se enlazan por `afterBlock`; el orden del programa vive en `blocks[].trackIds`. Para mover o quitar una canción, actualizar también referencias relacionadas y conservar su ID.
- No inventar versiones/adaptaciones ni traducciones. Si faltan, no mostrar el botón o una tarjeta vacía. Usar español neutro y directo; no añadir rótulos como “Adaptación lírica”.
- No copiar letras completas de sitios externos. Mantener el material autorizado que ya está en el proyecto y editar solo lo necesario para la sincronización.

## Versionado y edición

- Para cada versión, actualiza juntos `data/catalog.json`, `APP_BUILD`, el nombre de caché de `sw.js`, parámetros `?v=` y el manifiesto si aplica. Las recargas automáticas o el borrado de preferencias al abrir están prohibidos; prueba el flujo con el botón **Actualizar**.
- No cambies identificadores o constantes que solo contienen dígitos al actualizar una versión; `LOG10_INV20` es una constante matemática, no una versión.
- Tras cambios en el sitio, usa `python scripts/audit_site.py`. Si la tarea incluye cabina local, corre `python scripts/build_local.py` desde el origen y revisa la salida `LOCAL CABIN READY`.
- No asegures que un equipo fue probado si solo se revisó el código. Prueba Android/iOS cuando los cambios afectan gestos, fullscreen, Web Audio o PWA.
- Actualiza `README.md`, esta guía y `CHANGELOG.md` cuando cambie una función, un flujo o una ruta relevante. Evita duplicar manuales; `AGENTS.md` es la referencia técnica principal.
- Conserva los cambios locales que ya estaban en el árbol. No incluyas `mcp/` al guardar cambios. Publicar o desplegar requiere autorización del usuario. Si falta una sesión o secreto de la plataforma, deja el despliegue pendiente y registra el bloqueo sin copiar credenciales al repositorio.
