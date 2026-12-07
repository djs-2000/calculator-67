import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response, type NextFunction } from 'express';
import { isSupabaseConfigured } from './server/config.js';
import { registerAccessRoutes } from './server/auth.js';
import { registerGuideRoutes } from './server/guidesRoutes.js';
import { registerAdminAccessRoutes } from './server/adminAccessRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function registerModuleStaticGuards(app: express.Express, moduleDirs: string[]) {
  for (const dir of moduleDirs) {
    if (fs.existsSync(dir)) {
      app.use(
        '/modules',
        express.static(dir, {
          index: 'index.html',
          redirect: true,
        })
      );
    }
  }

  // Fallback for shared identical audio/font/lib assets deduplicated from motox3m variants
  app.use('/modules', (req: Request, res: Response, next: NextFunction) => {
    const match = req.path.match(/^\/motox3m-(?:pool|spooky|winter)\/(assets\/.+)$/);
    if (!match) {
      next();
      return;
    }
    const normalizedRel = path.posix
      .normalize(match[1])
      .replace(/^assets\/box2dweb\//, 'assets/lib/');
    if (normalizedRel.startsWith('..') || path.isAbsolute(normalizedRel)) {
      next();
      return;
    }
    for (const dir of moduleDirs) {
      const sharedRoot = path.resolve(dir, 'motox3m');
      const candidate = path.resolve(sharedRoot, normalizedRel);
      if (
        candidate.startsWith(sharedRoot + path.sep) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        res.sendFile(candidate);
        return;
      }
    }
    next();
  });

  // Never allow missing /modules/* requests to fall back to the SPA Calculator shell
  app.use('/modules', (_req: Request, res: Response) => {
    res.status(404).type('text/plain').send('Module asset not found.');
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseConfigured(),
    });
  });

  registerAccessRoutes(app);
  registerGuideRoutes(app);
  registerAdminAccessRoutes(app);

  const distDir = path.resolve(__dirname, 'dist');
  const publicDir = path.resolve(__dirname, 'public');

  if (IS_PROD) {
    registerModuleStaticGuards(app, [path.join(publicDir, 'modules')]);
    app.use(express.static(distDir));
    app.use('/assets', (_req: Request, res: Response) => {
      res.status(404).type('text/plain').send('Asset not found.');
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    registerModuleStaticGuards(app, [path.join(publicDir, 'modules')]);
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Calculator running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
