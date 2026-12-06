# Publicación en línea · instrucciones para Antigravity u OpenCode

## Diagnóstico comprobado

- La carpeta local está en v40 y usa las salas fijas `NOEL1` (Internet) y `NOELP1` (Wi‑Fi local).
- GitHub Pages todavía entrega `APP_BUILD` v36 y la caché `noel-enp1-v36`.
- En esa publicación, `js/main.js?v=36` no inicializa `SyncController` y `js/sync.js?v=36` devuelve 404. El formulario de control PIN de la captura pertenece a un cliente anterior y no puede completar el flujo actual.
- El Worker publicado responde el formato de salud anterior y no informa `controlConfigured`.
- El código de sala `EC749H` que aparece en la captura viene del flujo antiguo. El flujo actual en línea usa `NOEL1`; anfitrión y teléfono deben abrir la misma versión publicada antes de probar el control.

La causa confirmada es que la web publicada no incluye el módulo de sincronización actual; después también hay que confirmar el secreto del Worker. Publica el sitio y el Worker coordinados. No cambies el código para aceptar claves conocidas ni copies la clave privada a este archivo, al chat, a una URL o a los logs.

## Pasos de publicación

1. Revisa `git status` y publica los cambios ya preparados en la rama configurada para GitHub Pages. Conserva el directorio local `mcp/` sin seguimiento; no lo incluyas.
2. En Cloudflare, confirma que el Worker `noel-enp1-sync` tenga configurado el secreto `SYNC_ADMIN_CODE`. No muestres ni registres su valor. Si hace falta, pide al usuario que lo configure en el panel de Cloudflare o con `npx wrangler secret put SYNC_ADMIN_CODE`, que solicita la clave de forma interactiva.
3. Despliega el Worker desde `cloudflare-worker` con `npx wrangler deploy`, usando la sesión autorizada del usuario.
4. Despliega GitHub Pages con los archivos v40. Si se crea una versión nueva durante el trabajo, actualiza juntos `APP_BUILD`, `sw.js`, los parámetros `?v=`, las claves de recarga y el catálogo.
5. Espera a que ambas publicaciones estén activas. Comprueba que la página entregue v40 y que `/api/sync/health` responda `controlConfigured: true`.
6. Recarga la página sin caché en la PC y el teléfono y confirma que ya no quede activo el Service Worker v36. La PC inicia una sala Nube con `NOEL1`, usando la misma clave privada configurada como secreto del Worker. Abre el QR de Control en el teléfono, ingresa `NOEL1` y esa misma clave en el formulario; la clave no va en el QR ni en el enlace.

## Comprobación de funcionamiento

- La PC crea la sala `NOEL1` y muestra los QR de público y control.
- El teléfono de control entra al panel y muestra “Control remoto activo”.
- Prueba una orden de volumen y confirma que la PC la aplica; prueba también pausa o siguiente.
- El enlace Público conecta al Cancionero sincronizado sin controles de reproducción.
- Si la creación devuelve `Falta configurar la clave privada del Worker`, configura el secreto y vuelve a desplegar el Worker.
- Si devuelve `Clave de control incorrecta`, comprueba de forma privada que la clave introducida al iniciar la sala coincida con `SYNC_ADMIN_CODE`; no la imprimas ni la guardes.
- Si el teléfono muestra `Sala no encontrada` o `PIN incorrecto`, confirma que ambos dispositivos ya usan la publicación actual y que el código sea `NOEL1`; no sigas probando claves al azar porque el Worker limita intentos.

## Límite de esta tarea

Antigravity u OpenCode se encargará de las acciones en línea que requieren las cuentas de GitHub y Cloudflare. Si no hay una sesión autorizada, deja los cambios locales preparados y anota el bloqueo; no solicites ni copies contraseñas o secretos en el repositorio.
