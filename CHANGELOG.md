# Registro de cambios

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
