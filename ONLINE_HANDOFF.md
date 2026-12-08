# Publicación en línea · instrucciones para Antigravity u OpenCode

## Estado de la fuente

- La fuente local está en **v44** y usa las salas `NOEL1` (Internet) y `NOELP1` (Wi‑Fi local).
- La última revisión en línea registrada encontró GitHub Pages en v36 y un Worker con formato de salud anterior. Vuelve a comprobar ambos antes de publicar; este registro no confirma su estado actual.
- La fuente v44 incorpora el control de cabina por PIN, lectura sincronizada para público, votación del Bloque 4, mezcla remota alineada a frase musical y actualización de la PWA solo por acción manual.
- `mcp/` es local y sin seguimiento: consérvalo fuera de cualquier publicación o commit. No copies claves ni valores secretos a archivos, URLs, capturas, logs o este documento.

## Publicación coordinada

1. Revisa la rama y los cambios locales actuales. Publica el sitio desde esta fuente v44; no restaures archivos a v36 ni descartes cambios que ya estaban preparados.
2. Comprueba en Cloudflare que `noel-enp1-sync` tenga el secreto `SYNC_ADMIN_CODE` configurado. No muestres ni registres el valor. Si falta, pide al responsable que lo configure de forma privada antes del despliegue.
3. Despliega el Worker desde `cloudflare-worker` con la sesión autorizada de Cloudflare. No cambies `ALLOWED_CMDS` para aceptar claves conocidas.
4. Publica GitHub Pages con los archivos v44: `APP_BUILD`, catálogo, caché de `sw.js` y URLs `?v=` deben coincidir. La nueva versión del service worker debe esperar al botón **Actualizar** y no recargar automáticamente.
5. Espera a que la web y el Worker estén activos. Comprueba `APP_BUILD=v44` y que `/api/sync/health` informe `controlConfigured: true`.
6. En PC y teléfono/tablet, pulsa **Actualizar** para instalar la versión nueva; confirma que `APP_BUILD` corresponda a v44. La cabina inicia `NOEL1`; el control debe usar la misma clave privada configurada como secreto, sin ponerla en el QR ni en el enlace.

## Prueba del evento

- La PC crea `NOEL1` y muestra los QR de público y control.
- Un teléfono abre Público y recibe la letra, fonética, historia, avance de tiempo y, al abrirse en Bloque 4, las opciones de votación. No obtiene controles de audio.
- El teléfono de control muestra “Control remoto activo”. Prueba el volumen general y, en una canción con stems, un volumen por pista; confirma que el cambio ocurra en la PC.
- Prueba **Mezclar** desde la tablet durante una canción mezclable. La cabina prepara la pista y espera al siguiente inicio de frase musical adecuado; no debe cortar al tocar el botón. Repite también desde PC o pantalla completa.
- Comprueba pausa, siguiente, reinicio, pantalla completa de la PC y una votación del Bloque 4.
- Si la creación de sala informa que falta el secreto, configúralo de forma privada y vuelve a desplegar el Worker. Si el PIN no coincide, verifica de forma privada que la PC y el Worker usen la misma clave; evita intentos repetidos porque el Worker limita fallos.

## Límite de publicación

Antigravity u OpenCode se encarga de las acciones que requieren las cuentas de GitHub y Cloudflare. Si no hay una sesión autorizada, deja v44 preparado y registra el paso pendiente; no solicites ni copies contraseñas o secretos al repositorio.
