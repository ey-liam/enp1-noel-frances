# Noël ENP 1 · Festival Navideño

Reproductor web/PWA y cabina local para ensayos, presentación en vivo y lectura sincronizada de letras del Festival Navideño de Francés de la ENP 1. La fuente local está en **v44**; la última revisión en línea registrada encontró GitHub Pages en v36 y el Worker con un formato de salud anterior. Sigue [ONLINE_HANDOFF.md](ONLINE_HANDOFF.md) para que Antigravity u OpenCode publiquen y prueben el control remoto.

## Modos

- **Cancionero:** repertorio por bloques, buscador, letra sincronizada, fonética, traducción cuando existe, versiones en español disponibles, historia de canciones y accesos para buscar en Spotify, Apple Music o YouTube.
- **Ensayo:** pistas de voz, voces de fondo e instrumental con volúmenes separados; velocidad, metrónomo, bucle A–B y guía MIDI cuando está disponible.
- **En vivo:** mezclas automáticas solo en Bloques 4 y 6. Las canciones vocales se reproducen completas. Incluye cola, intermedios configurables, votación del Bloque 4 y cierre final.
- **Pantalla completa:** letras grandes con avance sincronizado, fonética, ondas de audio opcionales, MIDI, nieve y disco de vinilo. Las pistas visuales no modifican el audio.
- **Público conectado:** vista ligera para teléfono que cambia automáticamente con la canción del escenario. Muestra letra, fonética, siguiente tema y avance; no reproduce ni controla audio.
- **Votación del Bloque 4:** al abrirse, el público recibe hasta seis opciones y cada dispositivo puede registrar un voto. La cabina recibe los conteos y pone en primer lugar la canción ganadora.
- **Cabina local:** reproductor offline con archivos Hi‑Fi desde el disco y sincronización de letras por Wi‑Fi local.
- **Móvil y rendimiento:** en Android la interfaz usa un modo plano sin animaciones, filtros ni capas costosas; en iOS se aligeran los efectos más pesados. La letra del Cancionero se desplaza con el dedo y sigue la canción automáticamente, con la leyenda “Hecho por Liam Durán del 508”.
- **Mezcla a petición:** desde la cabina o el control remoto, **Mezclar** prepara la siguiente pista y espera al siguiente inicio de frase musical para hacer la transición; no corta al tocar el botón.
- **Actualizaciones estables:** la aplicación puede preparar una versión en segundo plano sin interrumpir el ensayo. El cambio y la recarga solo ocurren al pulsar **Actualizar**; las preferencias y letras guardadas se conservan.
- **Conexión al abrir:** cada apertura del sitio lleva directo a la pantalla de conexión con la cabina. Usa `?connect=0` para omitirla o `?sync=SALA` para entrar directo a una sala.
- **Votación visible:** cuando la cabina abre la votación del Bloque 4, el botón **Votar** aparece tanto en el Cancionero como en pantalla completa.

## Salas para el evento

- **Internet / datos móviles:** la sala pública usa `NOEL1`.
- **Wi‑Fi local:** la cabina local usa `NOELP1`.
- El anfitrión inicia la sala desde la PC y comparte el QR. El público abre el lector. El control de cabina usa una clave privada que no se guarda en el sitio ni en estos documentos.
- Para sincronización online debe estar desplegado el Worker y su secreto de Cloudflare. Sigue [cloudflare-worker/README.md](cloudflare-worker/README.md).

## Enlaces

- [Abrir el sitio en GitHub Pages](https://ey-liam.github.io/enp1-noel-frances/)
- Para una lectura directa del cancionero, agrega `?mode=songbook&noguide=1` a la dirección.
- Para trabajar con el repertorio, consulta [ANTIGRAVITY.md](ANTIGRAVITY.md) y [AGENTS.md](AGENTS.md).
- Historial resumido: [CHANGELOG.md](CHANGELOG.md).

## Cabina sin conexión

Desde el repositorio ejecuta `python scripts/build_local.py`. La salida se crea en la carpeta hermana `enp1-noel-frances-local`. Abre `Abrir Noel ENP1 Local.bat` y conserva la ventana del servidor abierta durante el evento. Para compartir la lectura sincronizada por Wi‑Fi, la cabina solicitará la clave privada al arrancar.

## Estructura de datos

- `data/catalog.json`: canciones, pistas, orden, bloques e intermedios.
- `data/lyrics/`: letras con marcas de tiempo.
- `data/phonetics.json`, `data/translations.json`, `data/stories.json`: apoyos de lectura e información de las canciones.
- `assets/audio/mp3/`: audio del sitio. El generador local agrega FLAC y otros archivos disponibles en las rutas locales del equipo.

## Revisiones

- `python scripts/audit_site.py` revisa catálogo, referencias, imports de JavaScript, IDs HTML, archivos precargados y versiones.
- `python scripts/build_local.py` valida y regenera la cabina local.
- Guía para cambios y verificación: [AGENTS.md](AGENTS.md).
