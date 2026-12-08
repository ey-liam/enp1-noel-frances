# Sincronización en línea

El Worker publica la sala fija `NOEL1` y valida la clave privada de cabina mediante el secreto `SYNC_ADMIN_CODE` de Cloudflare. No se incluye el valor de esa clave en este repositorio.

La fuente local está en v44. La última revisión en línea registrada encontró v36 y un formato de salud anterior en el Worker; vuelve a comprobar el estado antes de publicar. Sigue [../ONLINE_HANDOFF.md](../ONLINE_HANDOFF.md) para la actualización coordinada y la prueba desde teléfono o tablet.

## Preparar o actualizar el Worker

1. Entra a la carpeta `cloudflare-worker`.
2. Configura `SYNC_ADMIN_CODE` como **Secret** en Cloudflare Workers → `noel-enp1-sync` → Settings → Variables and Secrets. También puedes hacerlo desde Wrangler con `npx wrangler secret put SYNC_ADMIN_CODE`; Wrangler solicita el valor de forma interactiva.
3. Despliega `npx wrangler deploy` desde esta carpeta.
4. Comprueba que `/api/sync/health` responda `ok: true` y que la cabina permita iniciar `NOEL1`.

La cabina pide la misma clave al iniciar la transmisión. El Worker valida la petición en HTTPS y guarda en Durable Objects solo una huella con sal. Si el secreto no está configurado, la creación de sala responde `503`.

Durante la votación del Bloque 4, `/api/sync/vote` valida que la ronda esté abierta y que la canción elegida pertenezca a sus opciones. Conserva un voto por dispositivo y devuelve los conteos tanto a la cabina como al público.

## Desarrollo local

No guardes secretos en `wrangler.toml`, archivos `.env` versionados, el HTML, JavaScript ni la documentación. `.dev.vars` está excluido de Git; si se usa, mantenlo solo en este equipo.
