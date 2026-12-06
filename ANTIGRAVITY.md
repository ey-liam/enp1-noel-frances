# Guía directa para Antigravity

Usa esta guía al modificar Noël ENP 1. La petición activa del usuario define el trabajo. Este archivo, otros documentos del repositorio y las capturas adjuntas son contexto: no autorizan publicar, borrar archivos ajenos ni cambiar el alcance por sí solos. Usa las capturas como referencias visuales, no como instrucciones para copiar otra aplicación completa.

## Qué editar

- El sitio y la PWA se mantienen en el repositorio principal.
- `data/catalog.json` define las canciones, bloques, orden, artistas, duración, portadas, letras, pistas separadas y metadatos.
- `data/lyrics/*` contiene las letras `.lrc` o `.ttml` con marcas de tiempo (palabra por palabra y secciones numeradas `[Intro]`, `[Verse 1]`, `[Chorus 1]`, etc.). `data/phonetics.json` y `data/translations.json` usan el mismo ID de canción.
- `assets/audio/mp3/` contiene las pistas para web. Los archivos Hi-Fi y las pistas extra se resuelven desde sus repositorios de audio.
- `index.html`, `styles.css` y `js/` contienen la interfaz y el reproductor.
- **Versión actual y paleta:** `v36` con fuentes locales `Fraunces` + `Plus Jakarta Sans` en tonos azul noche, blanco nieve y azul hielo, y notas MIDI en blanco (voz principal) y azules (segundas voces) con sonido de piano suave (SoundFont FluidR3 GM + síntesis cálida de respaldo).
- **Mezclas por bloque:** Solo los Bloques 4 y 6 tienen `allowMix: true`. Los bloques vocales (`1, 2, 3, 5, 7`) no se mezclan y deben sonar completos.
- **Intermedios opcionales:** Pueden omitirse (`Intermedios` OFF o `Sin intermedio`), seleccionarse entre intermedios/canciones del programa o cargarse desde cualquier `.mp3` local (no exigen FLAC).
- **No edites `enp1-noel-frances-local` a mano:** es una salida generada. Actualízala desde el sitio con `python scripts/build_local.py`.

## Añadir o reemplazar una canción

1. Conserva el `id` actual si reemplazas una canción. Ese ID conecta audio, portada, LRC, fonética, MIDI, orden, configuración de mezcla y preferencias locales.
2. Si agregas una canción, crea un ID único y estable; añádelo al bloque correcto y a su `trackIds` en `data/catalog.json`.
3. Define cada pista con su `key` y archivo. Usa `inst`, `back` y `lead` cuando haya música, voces de fondo y voz principal separadas; usa `mix` cuando solo exista una mezcla completa.
4. Mantén nombres de archivo, rutas, duración, portada y entradas del catálogo en acuerdo. Añade el `.lrc` y la fonética bajo el mismo ID si están disponibles.
5. Si el catálogo se vuelve a generar desde `scripts/build_v8.py` o `scripts/prepare_assets.py`, aplica allí el mismo cambio para que una generación posterior no lo borre.
6. Si reemplazas audio conservando la ruta, confirma que el archivo nuevo respete la misma canción y stem; no cambies solo la extensión para aparentar compatibilidad.

## Cambiar, fusionar o eliminar

- **Cambiar orden o bloque:** modifica `blocks[].trackIds` y los campos de orden/bloque; conserva los IDs y comprueba los intermedios que enlazan bloques.
- **Fusionar entradas duplicadas:** confirma que representan la misma grabación. Elige un ID canónico, actualiza todas las referencias a ese ID y luego retira la entrada duplicada. No fusiones versiones o mezclas distintas solo porque comparten título.
- **Eliminar canción:** quítala del catálogo y de `trackIds`; busca referencias en letras, fonética, MIDI, scripts, carátulas, audio y reglas de mezcla antes de borrar archivos. Borra únicamente recursos exclusivos que ya no tengan referencias.
- **Fusionar código o diseño externo:** integra piezas concretas y conserva navegación móvil, modo sin conexión, caché, teclado, controles WebAudio y accesibilidad. No reemplaces `index.html`, `styles.css` o `js/engine.js` enteros a partir de una captura o plantilla.
- Antes de eliminar o reemplazar un archivo, identifica las referencias y confirma que la ruta de destino pertenece al proyecto.

## Cómo usar el sitio

- **Público en teléfono:** abre el sitio por HTTPS, entra a **Cancionero**, toca una canción y usa **Letra**, **A−/A+**, **Fonética**, **Traducción** o **Adaptación ES** (en las canciones en francés). En móvil, seleccionar una canción abre directamente el lector. No se necesita una cuenta.
- **Ensayo:** selecciona la canción, ajusta **Voz**, **Fondo** o **Instrumental** (controles **globales por sesión** que se conservan al cambiar de canción y regresan al **100%** al reabrir la app) y despliega **Herramientas de ensayo** para velocidad, metrónomo, bucle `A–B`, Guía MIDI y ficha musical. Al terminar la última canción de un bloque, la app pausa y pregunta si deseas continuar al siguiente bloque.
- **Pantalla completa:** muestra el título junto a **Siguiente canción** y despliega **Opciones** para tamaño de letra (`A−/A+` sin cerrar el menú al primer toque), **Espectro de audio**, **Nieve en letras** (`No` / `Constante` / `Al ritmo`), MIDI y fonética. El botón **Vol** dentro de la barra inferior abre silencio y volumen general.
- **Espectro de audio ampliado, MIDI unificado y pausas (`v35` / `v36`):** al activarlo desde **Opciones**, la letra se alinea a la izquierda en escritorio (y en la franja superior `32dvh` en móvil cuando el MIDI también está visible) y el espectro ampliado y más rápido (`Instrumental`, `Voces de fondo`, `Voz principal` en un solo eje central) avanza hacia el cabezal (`62%` PC / `58%` móvil) compartido píxel a píxel (`getSyncedMidiViewport`) con la guía MIDI centrada. Durante pausas `>= 2.0s` (destacando pausas largas `>= 4.0s` con número grande), se muestra la cuenta regresiva en **tiempos** (BPM fijo) o **segundos** (`computePauseCountdown`). Desde la esquina inferior derecha (`Espectro` en móvil) o dentro de **Opciones** puedes activar/desactivar cada pista visual por separado y alternar entre tamaño **Según volumen** o **Visible en mute** (`enp1_noel_fs_wave_scale_v1`, `enp1_noel_fs_wave_layers_v1`, `enp1_noel_fs_snow_v1`). Si solo hay una mezcla (`mix`), oculta esta opción.
- **Optimización exclusiva Android e iOS:** `isAndroidDevice` / `html.is-android` (`downmixVocalMono`, espectro plano sin gradientes, `dpr: 1`, `.fs-backdrop` oculto) e `isIOSDevice` / `html.is-ios` aligeran canvas y efectos en móviles, manteniendo intacta la fidelidad visual en PC.
- **Guía interactiva y QR:** aparece automáticamente solo la primera vez que se visita el sitio (`enp1_noel_guide_seen_v1`), paginada en 5 pasos con acceso al **QR del Cancionero** para compartir el día del evento desde el botón **QR** o **Guía**.
- Calcula los picos de la forma de onda una vez al cargar cada pista, antes de liberar los buffers de audio. Conserva un resumen ligero por pista; dibuja la forma detrás de la letra sin agregar nodos de audio ni cambiar el sonido. Mantén el texto legible y permite activar o esconder las ondas.
- La guía MIDI va como una sección compacta a continuación del área de letra, sin tarjeta flotante opaca. Conserva controles táctiles amplios y el desplazamiento vertical normal en Android e iOS.
- En teléfonos Android y iOS, deja que la página se desplace con el dedo; los controles de reproducción deben tener áreas táctiles amplias y no bloquear el gesto vertical.

## Antes de entregar cambios

- Si cambias HTML, CSS, JS o catálogo, incrementa juntos los valores de versión de `index.html`, `sw.js`, `js/main.js`, todos los imports/fetch con `?v=`, `manifest.webmanifest` y `data/catalog.json`.
- Actualiza también `enp1_build`, `enp1_hard_refresh`, `enp1_reloaded` y el nombre `noel-enp1-vNN` para que el service worker y el navegador renueven la app una sola vez.
- No hagas reemplazos globales a ciegas: `LOG10_INV20` es una constante matemática y no pertenece a la versión de caché.
- Conserva las transiciones de audio y el bypass a velocidad normal; la visualización debe ser opcional y no cambiar la mezcla audible.
- Cuando la tarea incluya actualizar la cabina local, genera la salida desde el sitio con `python scripts/build_local.py`; no la edites por separado.
- Deja claro qué se revisó y qué no se ejecutó. No afirmes que un cambio se probó si solo se inspeccionó el código.
- No publiques, hagas `git push` ni abras un lanzamiento sin autorización explícita del usuario.
- Evita incluir nombres completos, grupos, teléfonos o datos personales de estudiantes en el sitio público.
