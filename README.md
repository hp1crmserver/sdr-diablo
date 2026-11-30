# SDR-Diablo Beta

Receptor de radio **RTL-SDR** con analizador de espectro FFT y cascada en tiempo real, arquitectura **Multi-VFO**, **Gestor de Frecuencias**, decodificación de sincronismo digital (**DMR, P25, TETRA, POCSAG**) e interfaz personalizable para dispositivos móviles.

## Compatibilidad de Hardware y Drivers
- **Conexión directa WebUSB (`RTL2832U`)** y **puente de red (`rtl_tcp` / `SDR++ Server` WebSocket)**.
- Perfiles y drivers para sintonizadores: **R820T, R820T2 / R860 (RTL-SDR Blog V3 / NESDR), R828D (RTL-SDR Blog V4 con upconverter HF), E4000, FC0012, FC0013, FC2580** y **Muestreo Directo ADC (HF 0.5–28.8 MHz)**.

---

## Despliegue en GitHub (GitHub Pages + Actions)

1. Sube este repositorio a GitHub (`main` o `master`).
2. En tu repositorio ve a **Settings → Pages → Build and deployment → Source** y selecciona **GitHub Actions**.
3. El flujo `.github/workflows/pages.yml` compilará automáticamente la aplicación (`dist/`) y la publicará sin errores en tu URL de GitHub Pages.
4. El flujo `.github/workflows/ci-cd.yml` valida `npm run lint`, `npm run build` y la verificación del servidor en cada `push` o `pull_request`.

## Ejecución Local
```bash
npm install
npm run build
npm start
```
Disponible en `http://localhost:3000`.
