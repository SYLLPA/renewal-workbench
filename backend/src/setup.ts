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
  const origins = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim());
  app.enableCors({ origin: origins });
  app.enableShutdownHooks();
}
