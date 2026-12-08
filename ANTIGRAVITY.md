# Instrucciones directas para editar Noël ENP 1

La guía técnica completa está en [AGENTS.md](AGENTS.md). Este documento sirve como lista de pasos para editar repertorio sin desajustar la app.

## Añadir una canción

1. Asigna un ID estable, corto y en minúsculas, por ejemplo `13-cancion-nueva`. No lo renombres después de publicar.
2. Añade la canción una sola vez en `data/catalog.json` y su ID en `blocks[].trackIds`. Completa título, artista, bloque, duración, portada, stems y archivos de audio.
3. Si tiene pistas separadas, cada stem debe referir al audio correcto (`inst`, `back`, `lead`). Comprueba que su inicio y duración coincidan. Si solo hay una mezcla, declara un solo stem `mix`.
4. Añade letra con marcas de tiempo en `data/lyrics/` solo si está disponible y se puede usar. Mantén tiempos ascendentes, identifica versos/estribillos/puente cuando corresponda y no inventes fonética.
5. Si existe fonética, traducción o versión en español, añade solo los datos reales bajo el mismo ID en `data/phonetics.json` o `data/translations.json`. Si no existe, deja la función ausente para que no aparezca.
6. Añade autoría, año, origen o historia en `data/stories.json` solo cuando tengas datos fiables y útiles. Evita textos largos que repitan la letra.
7. Confirma que portada, stems, letra y MIDI (si se usa) existen. Después corre la auditoría y, si debe funcionar sin Internet, regenera la cabina local.

## Reemplazar audio o letra

- Conserva el ID si es la misma canción o interpretación.
- Para audio separado, reemplaza solo los stems afectados y revisa sus tiempos, duración, picos y sincronía de letra/MIDI.
- Si cambian duración o silencios iniciales/finales, corrige `duration`, análisis/cues y timestamps dependientes. No recortes stems de forma aislada si los otros dejan de coincidir.
- Tras corregir el audio, genera nuevamente la cabina local. No edites a mano su copia.

## Mover canciones entre bloques

1. Mueve el ID en `blocks[].trackIds` al bloque de destino.
2. Actualiza `block`, `blockTitle` y `order` de la canción, además de textos del programa que mencionen su posición.
3. Revisa intermedios en `data/catalog.json`: `afterBlock` decide dónde se ofrece cada intermedio. El programa no debe incluir intermedio entre Bloques 2 y 3.
4. No cambies su ID, ruta de audio ni archivos de letra por moverla.

## Fusionar registros o separar pistas

- Primero compara títulos, artistas, versión, duración, portada y audio para confirmar que son la misma interpretación.
- Antes de combinar dos IDs, busca ambos en todo el repo con `rg`. Elige un ID canónico y actualiza todas las referencias antes de retirar el otro registro.
- Conserva letras, traducciones, fonética, historias y MIDI solo cuando correspondan a la interpretación que queda.
- Para separar una mezcla en stems, verifica sincronía y duración de cada archivo. No cambies la forma del catálogo ni el orden hasta confirmar que el reproductor reconoce cada stem.

## Cambiar o eliminar una canción

- Para metadatos o título, cambia el objeto del catálogo y deja fijo el ID.
- Antes de eliminar, busca referencias en catálogo, listas de bloques, `data/`, scripts y UI. Retira solo archivos que ya no se usen y pertenezcan a este proyecto.
- No borres audio externo o archivos de otro repositorio. No borres `mcp/` ni la salida local por una limpieza de repertorio.
- Si una canción no tiene letra, adaptación, traducción, historia o MIDI, oculta esa función en vez de crear datos de relleno.

## Sincronización y publicación

- La sala de público en nube usa `NOEL1`; la sala local por Wi‑Fi usa `NOELP1`.
- Nunca escribas la clave privada de control en archivos o documentación. En línea debe estar como secreto de Cloudflare `SYNC_ADMIN_CODE`; para la cabina local el servidor la solicita al arrancar y solo conserva la huella en memoria.
- La fuente local está en v44. La última revisión en línea registrada encontró v36 en la página y un formato anterior en el Worker; antes de publicar, Antigravity u OpenCode debe volver a comprobar el estado actual. El código antiguo `EC749H` no corresponde al flujo de sala fija `NOEL1`.
- La PWA ya no se recarga al detectar o instalar una versión nueva. Para actualizar, usa el botón **Actualizar**; la comprobación de versión en segundo plano no debe borrar datos ni interrumpir audio.
- Delega la publicación en línea a Antigravity u OpenCode siguiendo [ONLINE_HANDOFF.md](ONLINE_HANDOFF.md). Para desplegar el Worker, consulta también [cloudflare-worker/README.md](cloudflare-worker/README.md).
- Actualiza la cabina con `python scripts/build_local.py` solo cuando cambie la fuente que usa la versión local.
- Actualiza el registro [CHANGELOG.md](CHANGELOG.md) y el estado técnico en [AGENTS.md](AGENTS.md) al completar el cambio.
