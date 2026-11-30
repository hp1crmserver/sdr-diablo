import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DIST_DIR = fs.existsSync(path.join(__dirname, 'index.html'))
  ? __dirname
  : path.resolve(__dirname, 'dist');

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Allow WebUSB inside secure contexts and local deployments
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'usb=(self)');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      app: 'SDR-Diablo',
      version: '0.1.0-beta',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  const hasBuiltDist = fs.existsSync(indexHtmlPath);

  if (hasBuiltDist && (process.env.NODE_ENV === 'production' || !fs.existsSync(path.resolve(__dirname, 'vite.config.ts')))) {
    app.use('/assets', express.static(path.join(DIST_DIR, 'assets'), { maxAge: '1y', immutable: true }));
    app.use(express.static(DIST_DIR, { maxAge: '1h', index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return next();
      }
      if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(indexHtmlPath);
    });
  } else if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use((_req, res) => {
      res.status(503).send('Build directory (dist/index.html) not found. Run npm run build first.');
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`SDR-Diablo Beta listening on http://${HOST}:${PORT}`);
  });

  server.on('error', (err) => {
    console.error('Server failed to start:', err);
    process.exit(1);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
