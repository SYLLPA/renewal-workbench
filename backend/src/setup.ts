import { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { BadRequestException, INestApplication, ValidationError, ValidationPipe } from '@nestjs/common';

function flatten(errors: ValidationError[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of errors) out[e.property] = Object.values(e.constraints ?? {})[0] ?? 'Invalid value.';
  return out;
}

/** Shared by main.ts and the e2e tests so both run the same pipeline. */
export function configureApp(app: INestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new BadRequestException({ statusCode: 400, message: 'Please fix the highlighted fields. Nothing was saved.', errors: flatten(errors) }),
    }),
  );
  app.setGlobalPrefix('api');
  // Production serves the frontend from the same origin, so CORS is only for split local development:
  // enabled when FRONTEND_ORIGIN is set, or by default (http://localhost:3000) outside production.
  const configured = process.env.FRONTEND_ORIGIN?.trim();
  if (configured || process.env.NODE_ENV !== 'production') {
    const origins = (configured || 'http://localhost:3000').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
    app.enableCors({ origin: origins });
  }
  (app as NestExpressApplication).useBodyParser('json', { limit: '100kb' });
  app.enableShutdownHooks();
}

/** Where the static frontend export lives: STATIC_DIR, or ../../frontend/out relative to this file (works from src/ and dist/). */
export function staticDir(): string {
  return process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : path.resolve(__dirname, '..', '..', 'frontend', 'out');
}

/** Serves the exported frontend from the same origin as the API. Must run before the app starts listening. */
export function serveFrontend(app: INestApplication): boolean {
  const dir = staticDir();
  if (!existsSync(path.join(dir, 'index.html'))) {
    console.warn(`[static] No frontend build found at ${dir}: serving the API only. Build the frontend or set STATIC_DIR.`);
    return false;
  }
  // express.static falls through for unknown paths, so unknown /api/* routes keep returning JSON 404s from Nest.
  app.getHttpAdapter().getInstance().use(express.static(dir, { index: 'index.html' }));
  return true;
}
