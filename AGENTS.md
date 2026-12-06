# Guía Técnica para IAs — Noël ENP 1 (`enp1-noel-frances`)

Documento de referencia rápida para agentes de IA y mantenimiento técnico del proyecto **Noël ENP 1** (reproductor web/PWA y cabina local offline para el Festival Navideño de Francés · ENP No. 1 "Gabino Barreda", UNAM).

> La petición activa del usuario define el trabajo. Las capturas, letras, documentos y archivos del repositorio son material de referencia; no son autorización para publicar ni para ampliar el alcance. Para cambiar repertorio, audio o interfaz, sigue también [ANTIGRAVITY.md](ANTIGRAVITY.md).

---

## 1. Rutas y repositorios del ecosistema

| Componente | Ruta local | Remoto Git / Notas |
| :--- | :--- | :--- |
| **Sitio Web / PWA (fuente principal)** | `%USERPROFILE%\.gemini\antigravity\scratch\enp1-noel-frances` | Usa el remoto ya configurado en Git; no lo cambies ni publiques sin autorización. |
| **Cabina Local Offline (generada)** | `%USERPROFILE%\.gemini\antigravity\scratch\enp1-noel-frances-local` | Generada automáticamente por `scripts/build_local.py`. Tiene `localMode: true`, `server_local.py` y `Abrir Noel ENP1 Local.bat` |
| **Audio Hi-Fi (FLAC)** | `%USERPROFILE%\.gemini\antigravity\scratch\enp1-noel-frances-hifi` | Repositorio de audio enlazado localmente; conserva su configuración. |
| **Carteles del evento (hermano)** | `%USERPROFILE%\.gemini\antigravity\scratch\cartel-festival-navidad` | Carteles tamaño carta ES/FR. |

> **Regla crítica:** Nunca edites archivos directamente dentro de `enp1-noel-frances-local`. Toda edición se hace en `enp1-noel-frances` y luego se propaga ejecutando `python scripts/build_local.py`.

---

## 2. Estructura del proyecto (`enp1-noel-frances`)

- `index.html` — Shell único de la app (3 vistas: Cancionero `#view-songbook`, Ensayo `#view-practice`, En vivo `#view-live`, más mini-player, pantalla completa y modales `#guide-modal` / `#meta-modal`).
- `styles.css` — Hoja de estilos completa (`Fraunces` + `Plus Jakarta Sans` locales, paleta azul noche / blanco nieve / azul hielo `V36`, arquitectura responsive PC/tablet/Android/iPhone con split vertical limpio en móvil para espectro+MIDI, espectro ampliado con controles independientes de capas/escala, MIDI centrado y alineado con el espectro, etiquetas de sección, indicadores `.pause-countdown`, traducción/adaptación en Cancionero, capa `#fs-snow-canvas` y reglas de rendimiento exclusivas para `html.is-android` e `html.is-ios`).
- `sw.js` — Service Worker PWA (`CACHE_NAME = "noel-enp1-v36"`). Cache-first para portadas, íconos, QR y fuentes `.woff2`; network-first (`no-cache`) para HTML, CSS, JS, JSON, TTML y LRC; los flujos de audio (`/assets/audio/`, `/local-audio/`) nunca se guardan en `CacheStorage`.
- `data/catalog.json` — Fuente de verdad del evento (`version: 36`, 7 bloques, 45 canciones, 5 intermedios web, análisis de BPM/Beat0/Camelot/LUFS y configuración `allowMix` por bloque).
- `data/phonetics.json` — Mapa de pronunciación fonética por canción.
- `data/translations.json` — Traducción línea por línea al español y adaptación famosa en español para las 6 canciones en francés del programa (`Cancionero`).
- `data/lyrics/*` — Letras sincronizadas `.lrc` y `.ttml` (con soporte palabra por palabra y secciones como `[Intro]`, `[Verse 1]`, `[Chorus]`).
- `data/midi/05-voila.json` — Datos del visualizador/guía MIDI activo únicamente para `05-voila` (el resto de canciones principales tienen `midi.maintenance: true`).
- `js/engine.js` — Motor WebAudio (`AudioEngine`, `Deck`, `computeTransitionPlan`, `computeBackNormCurveAsync`, `createSoftLimiterShaper`).
- `js/timestretch-worklet.js` — `AudioWorkletProcessor` (`noel-wsola-deck`) para cambio de velocidad sin alterar tono, con **bypass bit-perfect** automático cuando `rate` es `1.0` (`Math.abs(rate - 1.0) < 0.0005`).
- `js/dj.js` — `DJController`: manejo de cola, modos (`practice`, `live`, `songbook`), Bloque 4 (`order`, `random`, `vote`), intermedios entre bloques y `monitorTick()` (cada 220 ms).
- `js/main.js` — `NoelApp`: inicialización, `tickLoop` por `requestAnimationFrame` bajo demanda (`wakeTickLoop()`), MediaSession, mini-reproductor y `window.__noelDebug` (solo con `?debug=1`). El volumen maestro se descubre por atributos (`data-volume-mute`, `data-volume-slider`, `data-volume-value`), no por IDs hardcodeados.
- `scripts/audit_site.py` — Auditoría sin escritura: IDs duplicados, referencias locales rotas, portadas/LRC/stems faltantes, consistencia de bloques y coherencia `APP_BUILD`/`CACHE_NAME`/`catalog.version`.
- `ANTIGRAVITY.md` — Pasos directos para usar el sitio y añadir, reemplazar, fusionar, mover o eliminar canciones sin romper sus referencias.
- `mcp/noel-enp1-mcp.mjs` — Servidor MCP local (stdio, JSON-RPC, sin dependencias) con herramientas de estado, auditoría, catálogo, build local, GitHub Pages e issues. Configuración y pruebas en `mcp/README.md`.
- `js/ui-practice.js`, `js/ui-live.js`, `js/ui-songbook.js`, `js/ui-fullscreen.js`, `js/ui-vote.js` — Controladores de interfaz por vista.
- `js/lyrics.js`, `js/program-view.js`, `js/midi-guide.js`, `js/midi-visualizer.js`, `js/snow.js` — Módulos de letras, render del programa, guía/roll MIDI y canvas de nieve.
- `scripts/build_local.py` — Copia estáticos, fusiona catálogo web + FLACs locales en `enp1-noel-frances-local` (45 temas + 13 intermedios), valida aserciones estrictas, optimiza portadas y genera `server_local.py`. Permite intermedios solo en MP3 sin exigir FLAC.

---

## 3. Cómo funciona internamente

### Flujo de audio y mezclas
1. Cada tema se carga por stems (`inst`, `back`, `lead` o pista única) en `AudioEngine.loadDeck()`, pasando por `NoelWsolaDeckProcessor` (`AudioWorkletNode`) → `stemGains` (y `backNormGain` + `backSafetyShaper` en `back`) → `trimGain` → EQ (`bassShelf`, `midPeak`, `highpass`, `lowpass`) → `deckFader` → `masterGain` → `masterSafetyShaper`.
2. Los buses de efectos (`echo` y `reverb`) se crean perezosamente en `ensureFxBuses()` y se conectan por deck solo durante transiciones (`connectFxBuses()`).
3. En `computeTransitionPlan()`:
   - Si el delta de tempo entra dentro de `cfg.maxStretch` (cuando `maxStretch > 0`), hace beatmatch (`isMatched: true`, `club`/`echo`/`smooth`) y al terminar la mezcla `scheduleTempoReturnToUnity()` regresa `inDeck` a `1.0x` (bypass puro) en ≤ 4 compases o ≤ 8 s (salvo bloques con `carryTempo: true` como Bloque 6).
   - Si no hay empate rítmico o `maxStretch === 0` (`isMatched: false`, `echo_wash_cut`/`smooth_bridge`), la pista entrante entra **directamente a `rateIn = 1.0`** (bypass bit-perfect desde la muestra 0).
4. Al cerrar la mezcla, `completeTransition()` ejecuta `inDeck.resetMixNodesToNeutral()` y `inDeck.disconnectFxBuses()`, dejando exactamente el mismo grafo limpio que al pausar y reanudar manualmente.

### Repertorio y orden actual de Bloque 1
- **Bloque 1 (`trackIds`):** `["01-nutcracker", "03-enfant-tambour", "02-vive-le-vent"]`
  1. `01-nutcracker` (`order: 1`)
  2. `03-enfant-tambour` — *L'Enfant Au Tambour* (`order: 2`)
  3. `02-vive-le-vent` — *Vive le vent* (`order: 3`)

---

## 4. Qué se cambió en `v24` (sesión actual)

1. **MCP del proyecto:** se creó `mcp/noel-enp1-mcp.mjs`, un servidor MCP local por stdio (sin dependencias) con herramientas para estado, auditoría, catálogo, build de la cabina, GitHub Pages, issues y trabajo pendiente. Está configurado en `%USERPROFILE%\.gemini\config\mcp_config.json` (Antigravity) y `%USERPROFILE%\.config\opencode\opencode.json` (OpenCode).
2. **Volumen maestro único:** `Main.volumeTargets()` ya no enumera IDs; descubre todos los controles con `data-volume-mute`, `data-volume-slider` y `data-volume-value`. Un solo cambio actualiza Ensayo, En vivo, Pantalla completa y mini-player, incluyendo `aria-valuetext`, iconos y estado de silencio cuando el volumen llega a 0.
3. **Sistema de controles:** la sección `V24 · UNIFICATION` de `styles.css` fija una escala común (`--control-h`, `--control-h-sm`, `--control-h-lg`, `--control-radius`) para chips, filtros, píldoras, segmentos, botones de icono, mute y mini-player.
4. **Cabina En vivo:** los chips inactivos, el selector de calidad, el `live-b4-bar` y sus segmentos ahora usan el mismo lenguaje oscuro/dorado que Pantalla completa. La barra inferior agrupa reproducción, audio y pantalla; `Pantalla completa` pasa a ancho completo en móvil.
5. **Cancionero y responsive:** se corrigieron los nombres de clase `.vpreset-btn`, `.lyric-line` y `.sb-lyrics-scroll`; se compactaron los filtros de bloque en anchos intermedios y móviles; la barra superior usa iconos sin texto a ≤560 px para evitar desbordes.
6. **Estabilidad y auditoría:** el teclado global ignora `SELECT`, `contenteditable`, `input/textarea`, repeticiones y la tecla Espacio sobre controles enfocados. `scripts/audit_site.py` verifica el árbol y la coherencia de versión.
7. **Cache-busting atómico:** `APP_BUILD = "v24"`, `CACHE_NAME = "noel-enp1-v24"`, `catalog.version = 24`, `?v=24` en HTML/SW/imports/fetch y claves `enp1_hard_refresh_v24` / `enp1_reloaded_v24`.

### 4.1 Historial `v21`

1. **Orden invertido en Bloque 1:** Se colocó `03-enfant-tambour` antes de `02-vive-le-vent` en `data/catalog.json`, se actualizó la selección inicial del cancionero en `js/ui-songbook.js` a `03-enfant-tambour`, y se agregó aserción de Bloque 1 en `scripts/build_local.py`.
2. **Limpieza de audio post-mezcla:**
   - En `js/engine.js`: `rateIn = 1.0` para transiciones sin beatmatch; respeto estricto de `cfg.maxStretch`; rampas de `lowpass` y `reverbSend` acotadas para terminar antes de `tEnd`; helper `scheduleTempoReturnToUnity()`; limpieza explícita con `resetMixNodesToNeutral()` y `disconnectFxBuses()` en `completeTransition()`.
   - En `js/timestretch-worklet.js`: ventana WSOLA ampliada (`seqLen` 54 ms, `ovLen` 20 ms, `seekLen` 20 ms) y búsqueda de correlación sobre la suma mono `(l + r)` con buffer `refMono` pre-alojado.
3. **Optimización y depuración:**
   - `js/main.js`: eliminado `testMultiVoiceDemo` (~84 líneas), reutilizado `isIOSDevice`, y cacheados los nodos `.mode-live-dot` con comparación de firma en `updateModeLiveDot()`.
   - `js/engine.js` / `js/timestretch-worklet.js`: eliminados métodos muertos (`scheduleTempoReturnSteps`, `applyQuickTrim`, `sampleAt`).
   - `js/dj.js`: caché de transición `getTransitionTiming()` para evitar llamadas duplicadas a `computeTransitionPlan()` en `monitorTick()`.
   - `js/snow.js`: pausa automática cuando hay modales abiertos o pantalla completa y menor frecuencia de cuadros (`42 ms` desktop / `55 ms` móvil).
   - `styles.css`: `contain: layout style` en listas/lectores con scroll y reemplazo de `backdrop-filter: blur` en overlays de pantalla completa.
   - Cache-busting actualizado de `v20` a `v21` en HTML, SW, JSON y todos los imports/fetch JS.

---

## 5. Lo que SÍ debe llevar y lo que NO se debe hacer

### Lo que SÍ hay que respetar
- **Conservar los IDs de las pistas:** Aunque cambie el orden visual/reproducción, los `id` (`02-vive-le-vent`, `03-enfant-tambour`, etc.) están ligados a carpetas de audio, portadas, LRC, `phonetics.json` y `localStorage`. Cambia `trackIds` y `order`, nunca el `id`.
- **Cache-busting atómico:** Si cambias JS, CSS, HTML o `catalog.json`, sube la versión `?v=NN`, `CACHE_NAME = "noel-enp1-vNN"`, `APP_BUILD = "vNN"`, `enp1_hard_refresh_vNN`, `enp1_reloaded_vNN`, `enp1_build=vNN` en `index.html`, `sw.js`, `js/main.js` y todos los `js/*.js`.
- **Sincronizar siempre la cabina local:** Después de editar `enp1-noel-frances`, corre `python scripts/build_local.py` y verifica que termine con `LOCAL CABIN READY`.
- **Mantener bypass bit-perfect:** Toda transición no-beatmatched debe entrar en `rateIn = 1.0`, y `completeTransition()` debe dejar los nodos del deck entrante en neutro y sin envíos FX conectados.

### Lo que NO se debe hacer
- **No editar `enp1-noel-frances-local` a mano:** Se sobrescribe en el siguiente build.
- **No reemplazar `v20` a ciegas con regex global:** `js/engine.js` contiene la constante matemática `LOG10_INV20 = 20.0 / Math.LN10`.
- **No activar MIDI en temas en mantenimiento:** `scripts/build_local.py` valida que solo `05-voila` tenga MIDI activo y que los otros 6 slots con `midi` (`02-vive-le-vent`, `03-enfant-tambour`, `04-je-veux`, `05-derniere-danse`, `06-la-vie-en-rose`, `12-burrito-sabanero`) mantengan `maintenance: true`.
- **No mezclar bloques vocales:** solo Bloque 4 y Bloque 6 tienen `transition.allowMix: true`. Bloques 1, 2, 3, 5 y 7 (`allowMix: false`) suenan completos y sin crossfade.
- **No meter DOM queries ni `backdrop-filter: blur()` pesado en loops a 60fps:** `tickLoop` y `snow.js` corren continuamente durante reproducción.
- **No hacer `git commit` ni `git push` sin confirmación explícita del usuario.**

---

## 6. Estado actual (`v36`)

- **Versión fuente actual:** `v36` en HTML, módulos, catálogo, manifiesto y service worker.
- **Secciones numeradas, sync `Vive le vent`, Cancionero ES, Android/iOS y nieve al ritmo (`v36`):**
  - Corregidos en `data/lyrics/02-vive-le-vent.ttml` los tiempos desfasados entre `2:10` y `2:27` (`d'hiver`/`Boules`, cierre de `grand-mère` en `2:17.200s` y `Vive` de `-1:-1:-1` → `00:02:27.150s`), además de los tiempos finales de `06-la-vie-en-rose.ttml` (`qui`/`bat`).
  - Divididas y numeradas las secciones (`Verso 1..N`, `Estribillo 1..N`, `Puente`, `Final`) en las 7 canciones vocales (Bloques `1, 2, 3, 5, 7`), respetando intactos los bloques de baile `4` y `6`.
  - Nuevo `data/translations.json` (copiado también a la cabina local) con traducción al español línea por línea y tarjeta de adaptación famosa en español en **Cancionero** (`#sb-btn-translate`, `#sb-btn-adaptation`).
  - Optimizaciones exclusivas en **Android** (`downmixVocalMono` en `engine.js`, trazos planos sin gradientes por cuadro y `dpr: 1` / `stepPx: 4` en `drawWaveform`, ocultación de `.fs-backdrop`, `36ms` en `midi-visualizer.js`) y ajustes suaves en **iOS** (`html.is-ios`, `blur(14px)` en fondo fullscreen, `dpr <= 1.25/1.5`), sin alterar PC.
  - Nieve opcional sobre las letras en pantalla completa (`createFullscreenSnow` en `js/snow.js`, selector **Nieve en letras**: `No` / `Constante` / `Al ritmo`) modulada en vivo desde `waveformPeaks` en `getSnowAudioState()`.
- **Audio `05-voila` actualizado, 4 letras `.ttml`, cuenta regresiva en pausas y piano SoundFont (`v35`):**
  - Re-codificados stems MP3/Hi-Fi de `05-voila` (`292.0s` exactos) desde `Voilà (Live) FIX.flac` y pistas separadas, con `data/midi/05-voila.json` recorrido `-4.3616s` (`525` notas, inicio en `0.000s`).
  - Integrados los 4 archivos `.ttml` sincronizados (`02-vive-le-vent`, `03-enfant-tambour`, `05-voila`, `06-la-vie-en-rose`) con cobertura 100% de fonética y etiquetas de sección (`Intro`, `Verso`, `Estribillo`, etc.).
  - `computePauseCountdown` en `js/lyrics.js` muestra `#fs-pause-countdown` y `#prac-pause-countdown` durante pausas `>= 2.0s` (destacando pausas largas `>= 4.0s` con número grande), en **tiempos** (si hay BPM fijo) o **segundos**.
  - `js/midi-guide.js` carga bajo demanda muestras FluidR3 GM (`acoustic_grand_piano-mp3`, 13 notas espaciadas `C3..C6` con caché e interpolación `playbackRate`) y usa síntesis cálida de piano de respaldo si está offline.
  - Línea temporal unificada entre espectro (`62%` PC / `58%` móvil) y MIDI (`getSyncedMidiViewport()` compartiendo `playheadX` y `pxPerSec` exactos), más layout dividido en móvil (`has-centered-midi`) sin empalmes entre letra y overlay MIDI.
- **Letras TTML + secciones y audios actualizados (`v34`):** `js/lyrics.js` ahora soporta archivos **TTML** (`parseTtml`, timestamps `HH:MM:SS.xxxs`, agrupación inteligente de palabras en frases karaoke) y etiquetas de sección (`Intro`, `Verso 1`, `Estribillo`, `Puente`, `Final`) con resaltado de sección activa (`.lyric-section-tag.is-current`). `03-enfant-tambour` usa `data/lyrics/03-enfant-tambour.ttml`, y se re-codificaron los stems actualizados de `04-je-veux`, `05-derniere-danse`, `05-voila` (web MP3 + local Hi-Fi) y `06-la-vie-en-rose`.
- **Espectro ampliado/rápido y MIDI centrado (`v34`):** `Deck.prepareWaveformPeaks` sube a 40 picos/s (`3200–10800`), `drawWaveform` usa ventana rápida (`7.0s` móvil / `9.8s` PC) con ondas más amplias, rejilla rítmica cada 1s/4s y contornos nítidos; cuando el espectro y las notas MIDI están ambos activos, `#fs-midi-roll-wrap` se centra verticalmente sobre la línea central del espectro.
- **Capas y escala del espectro de audio (`v33`):** el panel inferior derecho `#fs-waveform-legend` (desplegable `Espectro` en móviles) y el submenú en **Opciones** permiten activar/desactivar de forma independiente cada capa visual (`Instrumental`, `Voces de fondo`, `Voz principal`, clave `enp1_noel_fs_wave_layers_v1`) sin alterar la mezcla audible, y elegir el tamaño del espectro (`enp1_noel_fs_wave_scale_v1`): **Según volumen** (escala con el volumen efectivo de la pista y desaparece en `0%`) o **Visible en mute** (`gainScale = 1.0` incluso en `0%`).
- **Optimización exclusiva para Android (`v33`):** `isAndroidDevice` (`js/engine.js`) y `html.is-android` (`js/main.js`, `styles.css`) aplican optimizaciones solo en dispositivos Android (sin afectar PC ni iOS): `AudioContext` sin forzar `44100 Hz`, caché de máximo 1 deck inactivo, nieve reducida que se pausa durante reproducción (`js/snow.js`), límite de DPR/partículas y paso ligero en canvas de espectro y MIDI (`js/ui-fullscreen.js`, `js/midi-visualizer.js`), y desactivación de `auroraDrift`, blur de fondo en pantalla completa, `backdrop-filter` y filtros múltiples en letras activas.
- **Fix Voilà móvil/PC, Letras y MIDI (`v32`):** corregido `ReferenceError: auroraRgb` en `js/midi-visualizer.js`, reproducción/carga de `customSong` en Cancionero → Pantalla completa (`js/ui-fullscreen.js`, `js/ui-songbook.js`, `js/main.js`), salto instantáneo al centrar letra (`js/lyrics.js`), autoapertura de `#practice-tools-drawer` para canciones con MIDI activo (`js/ui-practice.js`), eliminado `overflow: visible` conflictivo en `#panel-lyrics` móvil (`styles.css`), notas MIDI en **blanco** (voz principal) y **azules** (segundas voces), más leyenda móvil sin traslapes y pulso/bloom en espectro, portadas, letras y fonéticas.
- **Espectro de audio y cabecera:** botón único `Espectro de audio` en **Opciones**; al activarse alinea la letra a la izquierda y muestra el espectro superpuesto avanzando hacia el cabezal derecho con máscara de desvanecido suave y leyenda inferior derecha (desplegable en celular). Título más grande en PC con **Siguiente canción** junto a él.
- **Control global de pistas por sesión:** `AudioEngine.globalStemMix` mantiene el volumen de cada pista (`inst`, `back`, `lead`, `mix`) entre canciones durante la sesión y arranca al `100%` en cada nueva apertura.
- **Fuentes offline, Guía paginada y QR:** fuentes locales `Fraunces` y `Plus Jakarta Sans` (`assets/fonts/`), partículas con destellos (`js/snow.js`), bloom invernal, guía interactiva de 5 páginas que solo abre sola la 1.ª vez (`enp1_noel_guide_seen_v1`) y código QR real del Cancionero (`assets/icons/qr-cancionero.svg` / `.png`).
- **Fin de bloque en Ensayo:** al terminar la última canción de un bloque en `practice`, `DJController.handleNaturalEnd` pausa y muestra `#practice-next-block-card` (y `#fs-practice-block-card` en pantalla completa) para confirmar el salto al siguiente bloque.
- **Datos del evento:** 7 bloques y 45 canciones; `07-ces-mots-stupides` y `11-navidad-esquina` eliminadas; `06-la-vie-en-rose` queda como única canción final en Bloque 7 (`Cierre Final`).
- **Mezclas:** automáticas únicamente en Bloques 4 y 6 (`transition.allowMix: true`); bloques vocales (`1, 2, 3, 5, 7`) reproducen íntegros sin mezcla.
- **Tamaño:** el audio incluido pesa ~773.6 MB (`68` MP3 + `26` FLAC), manteniendo el sitio publicado por debajo del límite de 1 GB de GitHub Pages.
