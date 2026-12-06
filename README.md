# Cortador para Estados de WhatsApp (Android)

App que corta videos y canciones en partes de 30/60/90 s, muestra la vista previa
y abre directamente la pantalla «Compartir en estado» de WhatsApp.

## Funciones
- Videos: corte rápido sin recomprimir o corte exacto.
- Canciones: se convierten en video con tu imagen o un fondo con el título.
- «Subir a mi estado»: usa el enlace oficial de WhatsApp para estados (`https://wa.me/status`).
- «Compartir todas»: envía todas las partes a WhatsApp (elige «Mi estado»).
- «Guardar»: guarda en la galería (Películas/Estados).
- Aparece en el menú «Compartir» de la galería para abrir videos directo en la app.
- Soporta WhatsApp y WhatsApp Business. Todo se procesa en el teléfono.

## Obtener el APK
Cada vez que se sube un cambio a `main`, GitHub Actions compila la app y publica
`CortadorEstados.apk` en la sección **Releases** del repositorio.
Ábrelo desde el teléfono, descárgalo e instálalo (Android pedirá permitir
«instalar apps de origen desconocido» la primera vez).

## Compilar en tu computador
Requisitos: Node 24, JDK 21 y Android Studio.

    npm install
    npx cap sync android
    npx cap open android     # y pulsa Run en Android Studio

## Estructura
- `www/` — interfaz (HTML + ffmpeg.wasm)
- `android/app/src/main/java/co/cortador/estados/WhatsAppStatusPlugin.java` — integración nativa
- `.github/workflows/android.yml` — compilación automática

## Play Store
Para publicarla cambia la clave de firma (`android/app/estados.keystore`) por una
propia y privada, genera un AAB (`./gradlew bundleRelease`) y súbelo a Play Console.
