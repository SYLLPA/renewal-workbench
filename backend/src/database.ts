import { Injectable, OnApplicationShutdown } from '@nestjs/common';

/**
 * Resolves the Mongo connection string.
 * - MONGODB_URI set: use it (required in production).
 * - Not set and NODE_ENV !== 'production': start an in-memory MongoDB (dev/test only, data is lost on restart).
 */
@Injectable()
export class MemoryMongoLifecycle implements OnApplicationShutdown {
  server: { getUri(): string; stop(): Promise<boolean> } | null = null;
  async onApplicationShutdown() {
    await this.server?.stop();
    this.server = null;
  }
}

export async function resolveMongoUri(lifecycle: MemoryMongoLifecycle): Promise<string> {
  const uri = process.env.MONGODB_URI?.trim();
  if (uri) return uri;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MONGODB_URI is required in production. The in-memory database is for local development only.');
  }
  // Loaded lazily: mongodb-memory-server is a devDependency and is not installed in production.
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  lifecycle.server = await MongoMemoryServer.create();
  if (process.env.NODE_ENV !== 'test') console.warn('[db] MONGODB_URI not set: using an in-memory MongoDB. Data is lost when the server stops.');
  return lifecycle.server.getUri();
}
