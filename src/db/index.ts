import { drizzle } from 'drizzle-orm/node-postgres';
import pkg from 'pg';
const { Pool } = pkg;
import * as schema from './schema.ts';

// Add global connection pool caching to persist across hot-reloads
declare global {
  var _postgresPool: InstanceType<typeof Pool> | undefined;
}

const createChainableQueryMock = (resolvedValue: any = []) => {
  const builder: any = {
    from: () => builder,
    where: () => builder,
    limit: () => builder,
    orderBy: () => builder,
    values: async () => resolvedValue,
    set: () => builder,
    returning: async () => resolvedValue,
    then: (resolve: (value: any) => any, reject?: (reason: any) => any) =>
      Promise.resolve(resolvedValue).then(resolve, reject),
  };
  return builder;
};

const createMockDrizzleDb = () => {
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: any) => d?.data ?? {},
    update: async (d: any) => d?.data ?? {},
    delete: async () => ({}),
  };

  return new Proxy(
    {
      select: () => createChainableQueryMock([]),
      insert: () => createChainableQueryMock([]),
      update: () => createChainableQueryMock([]),
      delete: () => createChainableQueryMock([]),
      query: new Proxy({}, { get: () => noOp }),
    },
    {
      get(target, prop) {
        if (prop in target) {
          return (target as any)[prop];
        }
        return () => createChainableQueryMock([]);
      },
    }
  ) as unknown as ReturnType<typeof drizzle<typeof schema>>;
};

export const createPool = () => {
  if (!process.env.SQL_HOST || !process.env.SQL_DB_NAME) {
    return null;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    // Prevent unhandled pool-level errors from crashing the application
    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

let db: ReturnType<typeof drizzle<typeof schema>>;
try {
  const pool = createPool();
  if (pool) {
    db = drizzle(pool, { schema });
  } else {
    console.warn('[AI Studio] PostgreSQL env vars not set — using in-memory Drizzle mock');
    db = createMockDrizzleDb();
  }
} catch {
  console.warn('[AI Studio] Database not connected — using mock');
  db = createMockDrizzleDb();
}

export { db };
