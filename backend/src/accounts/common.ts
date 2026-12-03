import { BadRequestException, createParamDecorator, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

export type Role = 'cs' | 'owner';
export const ROLE_LABEL: Record<Role, string> = { cs: 'Customer Success', owner: 'Account owner (simulated)' };

/** Every write must say which simulated role performs it. There is no login: the header is the demo's stand-in. */
export const DemoRole = createParamDecorator((_data: unknown, ctx: ExecutionContext): Role => {
  const raw = ctx.switchToHttp().getRequest().headers['x-demo-role'];
  if (raw !== 'cs' && raw !== 'owner') {
    throw new ForbiddenException({ statusCode: 403, code: 'ROLE_REQUIRED', message: 'Send the header X-Demo-Role: cs or owner.' });
  }
  return raw;
});

export function fail(errors: Record<string, string>, message = 'Please fix the highlighted fields. Nothing was saved.'): never {
  throw new BadRequestException({ statusCode: 400, message, errors });
}

export function forbidRole(allowed: Role, action: string): never {
  throw new ForbiddenException({
    statusCode: 403, code: 'WRONG_ROLE',
    message: `Only ${ROLE_LABEL[allowed]} can ${action}. You are viewing as the other role.`,
  });
}

export function requireRole(role: Role, allowed: Role, action: string) {
  if (role !== allowed) forbidRole(allowed, action);
}

export interface LogEntry { at: string; day: string; actor: string; kind: string; text: string }

export function pushLog(raw: { log?: LogEntry[] }, day: string, actor: string, kind: string, text: string) {
  raw.log = [...(raw.log ?? []), { at: new Date().toISOString(), day, actor, kind, text }];
}

/** Single-instance mutex: serialises writes so the weekly cap cannot be raced. */
@Injectable()
export class LockService {
  private chain: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.chain.then(fn, fn);
    this.chain = result.catch(() => undefined);
    return result;
  }
}
