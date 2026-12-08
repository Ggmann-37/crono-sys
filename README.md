# crono-sys

## Descargas de escritorio

La página de descargas obtiene los instaladores desde la última release de GitHub. Publica en cada release los archivos `Crono-SYS.msi`, `Crono-SYS.apk` y `Crono-SYS.aab`. Detecta el sistema operativo del visitante y activa solo el instalador compatible: `Crono-SYS.msi` en Windows y `Crono-SYS.apk` en Android. En otros sistemas, o si no se puede detectar el sistema, las descargas se desactivan; el archivo AAB queda disponible como paquete de distribución para Android.

## Aplicación web para Android

La PWA de `pwa-app/` se inicia en modo `standalone` y oculta las opciones de descarga. Al instalarla desde el navegador y abrirla desde el icono del dispositivo, aparece como una ventana de aplicación sin la interfaz de pestañas de Chrome; Android sigue usando Chrome como motor web.

## Protección de autenticación con Cloudflare Turnstile

El formulario de inicio de sesión y registro usa el widget visible **Managed** de Cloudflare Turnstile. Solo aparece en esas dos vistas de autenticación; la página principal y la vista previa no lo muestran. La site key pública está en `js/app.js`; el token generado por el widget se envía a Supabase mediante `captchaToken` y Supabase valida el token usando la clave secreta configurada en **Authentication → Attack Protection → CAPTCHA protection**.

La clave secreta nunca debe añadirse al repositorio ni al código del navegador. En Supabase, selecciona **Turnstile by Cloudflare**, pega la secret key y guarda los cambios. Si el desafío no se completa o el token caduca, el formulario no permite continuar y Supabase rechaza igualmente cualquier token inválido.

## Confirmación del correo al registrarse

Cuando Supabase tiene habilitada la confirmación por correo, el registro muestra un panel que indica revisar la bandeja de entrada y permite reenviar el correo. La aplicación no entra en el panel principal hasta que el enlace de confirmación inicia una sesión activa y el usuario aparece como confirmado.

## Inicio de sesión con Google

El panel de login y registro incluye el botón **Iniciar sesión con Google** / **Registrarse con Google**. El proveedor debe estar habilitado en Supabase con las credenciales OAuth de Google y la URL de redirección configurada en el proyecto.

## Inicio de sesión con GitHub

El panel también incluye **Iniciar sesión con GitHub** / **Registrarse con GitHub**. El proveedor debe estar habilitado en Supabase con la aplicación OAuth de GitHub y la URL de redirección configurada.