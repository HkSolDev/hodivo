import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { authDatabase } from '../../../scripts/helpers/auth-database.js';
import { RedisStreamTestServer } from '../../../scripts/helpers/redis-stream-test-server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

export const DEAD_NEON_URL = 'postgresql://aptus:aptus@127.0.0.1:1/dead';

export interface SchemaDbHandle {
  schema: string;
  url: string;
  prisma: PrismaClient;
  client: pg.Client;
  pool: pg.Pool;
  query: <T extends pg.QueryResultRow = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<pg.QueryResult<T>>;
  findExamPapers: (where?: {
    examKey?: string;
    slug?: string;
  }) => Promise<Array<Record<string, unknown>>>;
  findPosts: (where?: {
    id?: string;
    slug?: string;
    examKey?: string;
  }) => Promise<Array<Record<string, unknown>>>;
  findSyncOutbox: (where?: {
    entityType?: string;
    entityId?: string;
    status?: string;
  }) => Promise<Array<Record<string, unknown>>>;
  findCacheRevision: () => Promise<string | null>;
  findImportJobBatches: (where?: {
    idempotencyKey?: string;
  }) => Promise<Array<Record<string, unknown>>>;
}

export interface DualDbSchemasHandle {
  master: SchemaDbHandle;
  slave: SchemaDbHandle;
  masterUrl: string;
  slaveUrl: string;
  masterDb: PrismaClient;
  slaveDb: PrismaClient;
  close: () => Promise<void>;
}

function buildSchemaConnectionUrl(baseUrl: string, schema: string): string {
  const parsed = new URL(baseUrl);
  parsed.searchParams.set('schema', schema);
  parsed.searchParams.set('options', `-c search_path=${schema}`);
  return parsed.toString();
}

async function resolveCurrentSchema(client: pg.Client): Promise<string> {
  const result = await client.query<{ schema: string }>(
    'SELECT current_schema() AS schema',
  );
  const schema = result.rows[0]?.schema;
  if (!schema) {
    throw new Error('Failed to determine isolated schema name.');
  }
  return schema;
}

function createSchemaHelpers(
  schema: string,
  url: string,
  prismaClient: PrismaClient,
  client: pg.Client,
  baseConnectionString: string,
): SchemaDbHandle {
  const pool = new pg.Pool({
    connectionString: baseConnectionString,
    options: `-c search_path=${schema}`,
    max: 5,
    connectionTimeoutMillis: 5000,
  });

  const query = async <T extends pg.QueryResultRow = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<T>> => pool.query<T>(sql, params);

  return {
    schema,
    url,
    prisma: prismaClient,
    client,
    pool,
    query,
    async findExamPapers(where = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (where.examKey !== undefined) {
        params.push(where.examKey);
        clauses.push(`"examKey" = $${params.length}`);
      }
      if (where.slug !== undefined) {
        params.push(where.slug);
        clauses.push(`"slug" = $${params.length}`);
      }
      const sql = `SELECT * FROM "ExamPaper"${
        clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : ''
      } ORDER BY "year" DESC, "createdAt" ASC`;
      const result = await query(sql, params);
      return result.rows;
    },
    async findPosts(where = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (where.id !== undefined) {
        params.push(where.id);
        clauses.push(`"id" = $${params.length}`);
      }
      if (where.slug !== undefined) {
        params.push(where.slug);
        clauses.push(`"slug" = $${params.length}`);
      }
      if (where.examKey !== undefined) {
        params.push(where.examKey);
        clauses.push(`"examKey" = $${params.length}`);
      }
      const sql = `SELECT * FROM "Post"${
        clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : ''
      } ORDER BY "createdAt" ASC`;
      const result = await query(sql, params);
      return result.rows;
    },
    async findSyncOutbox(where = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (where.entityType !== undefined) {
        params.push(where.entityType);
        clauses.push(`"entityType"::text = $${params.length}`);
      }
      if (where.entityId !== undefined) {
        params.push(where.entityId);
        clauses.push(`"entityId" = $${params.length}`);
      }
      if (where.status !== undefined) {
        params.push(where.status);
        clauses.push(`"status"::text = $${params.length}`);
      }
      const sql = `SELECT * FROM "SyncOutbox"${
        clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : ''
      } ORDER BY "createdAt" ASC`;
      const result = await query(sql, params);
      return result.rows;
    },
    async findCacheRevision() {
      const result = await query<{ revision: string }>(
        'SELECT "revision"::text AS revision FROM "ExamPaperCacheRevision" WHERE "singleton" = true LIMIT 1',
      );
      return result.rows[0]?.revision ?? null;
    },
    async findImportJobBatches(where = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (where.idempotencyKey !== undefined) {
        params.push(where.idempotencyKey);
        clauses.push(`"idempotencyKey" = $${params.length}`);
      }
      const sql = `SELECT * FROM "ImportJobBatch"${
        clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : ''
      } ORDER BY "createdAt" ASC`;
      const result = await query(sql, params);
      return result.rows;
    },
  };
}

/**
 * Creates isolated master and slave Postgres schemas with all Prisma migrations
 * applied and constructs search_path-scoped URLs for child processes.
 */
export async function createDualDbSchemas(
  t: TestContext,
  connectionString = process.env.TEST_DATABASE_URL,
): Promise<DualDbSchemasHandle> {
  const conn = connectionString?.trim();
  if (!conn) {
    throw new Error(
      'TEST_DATABASE_URL is required to create isolated master/slave Postgres schemas.',
    );
  }

  const masterAuth = await authDatabase(t, conn);
  const slaveAuth = await authDatabase(t, conn);
  const masterSchema = await resolveCurrentSchema(masterAuth.client);
  const slaveSchema = await resolveCurrentSchema(slaveAuth.client);
  const masterUrl = buildSchemaConnectionUrl(conn, masterSchema);
  const slaveUrl = buildSchemaConnectionUrl(conn, slaveSchema);

  const master = createSchemaHelpers(
    masterSchema,
    masterUrl,
    masterAuth.database,
    masterAuth.client,
    conn,
  );
  const slave = createSchemaHelpers(
    slaveSchema,
    slaveUrl,
    slaveAuth.database,
    slaveAuth.client,
    conn,
  );

  let poolsClosed = false;
  const close = async () => {
    if (poolsClosed) return;
    poolsClosed = true;
    await Promise.allSettled([master.pool.end(), slave.pool.end()]);
  };

  t.after(close);

  return {
    master,
    slave,
    masterUrl,
    slaveUrl,
    masterDb: master.prisma,
    slaveDb: slave.prisma,
    close,
  };
}

export interface RedisStreamServerHandle {
  url: string;
  server: RedisStreamTestServer;
  close: () => Promise<void>;
}

export async function startRedisStreamServer(): Promise<RedisStreamServerHandle> {
  const server = new RedisStreamTestServer();
  await server.start(0);
  return {
    url: server.url,
    server,
    close: () => server.stop(),
  };
}

interface KvEntry {
  value: string;
  expiresAtMs: number | null;
}

interface StreamItem {
  id: string;
  fields: Array<[string, string]>;
}

interface ConsumerGroupState {
  lastDeliveredIndex: number;
  pel: Map<string, StreamItem>;
}

interface BlockedStreamWaiter {
  key: string;
  resolve: () => void;
}

function encodeSimpleString(value: string): Buffer {
  return Buffer.from(`+${value}\r\n`, 'utf8');
}

function encodeError(value: string): Buffer {
  return Buffer.from(`-${value}\r\n`, 'utf8');
}

function encodeInteger(value: number): Buffer {
  return Buffer.from(`:${value}\r\n`, 'utf8');
}

function encodeNullBulk(respVersion: 2 | 3 = 2): Buffer {
  return Buffer.from(respVersion === 3 ? '_\r\n' : '$-1\r\n', 'utf8');
}

function encodeNullArray(respVersion: 2 | 3 = 2): Buffer {
  return Buffer.from(respVersion === 3 ? '_\r\n' : '*-1\r\n', 'utf8');
}

function encodeBulkString(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([
    Buffer.from(`$${bytes.length}\r\n`, 'utf8'),
    bytes,
    Buffer.from('\r\n', 'utf8'),
  ]);
}

function encodeArray(items: Buffer[]): Buffer {
  return Buffer.concat([
    Buffer.from(`*${items.length}\r\n`, 'utf8'),
    ...items,
  ]);
}

function encodeMap(entries: Array<[Buffer, Buffer]>): Buffer {
  const parts: Buffer[] = [Buffer.from(`%${entries.length}\r\n`, 'utf8')];
  for (const [k, v] of entries) {
    parts.push(k, v);
  }
  return Buffer.concat(parts);
}

function parseRespCommands(buffer: Buffer): {
  commands: string[][];
  remainder: Buffer;
} {
  const commands: string[][] = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (buffer[offset] !== 42) {
      const lineEnd = buffer.indexOf('\r\n', offset);
      if (lineEnd === -1) break;
      const inline = buffer
        .subarray(offset, lineEnd)
        .toString('utf8')
        .trim();
      if (inline) {
        commands.push(inline.split(/\s+/));
      }
      offset = lineEnd + 2;
      continue;
    }

    const lineEnd = buffer.indexOf('\r\n', offset);
    if (lineEnd === -1) break;
    const count = Number(
      buffer.subarray(offset + 1, lineEnd).toString('utf8'),
    );
    if (!Number.isInteger(count) || count < 0) break;

    let pos = lineEnd + 2;
    const args: string[] = [];
    let incomplete = false;
    for (let i = 0; i < count; i += 1) {
      if (pos >= buffer.length || buffer[pos] !== 36) {
        incomplete = true;
        break;
      }
      const lenEnd = buffer.indexOf('\r\n', pos);
      if (lenEnd === -1) {
        incomplete = true;
        break;
      }
      const lenStr = buffer.subarray(pos + 1, lenEnd).toString('utf8');
      const len = lenStr.length > 0 ? Number(lenStr) : Number.NaN;
      if (!Number.isInteger(len) || len < 0) {
        incomplete = true;
        break;
      }
      const dataStart = lenEnd + 2;
      const dataEnd = dataStart + len;
      if (dataEnd + 2 > buffer.length) {
        incomplete = true;
        break;
      }
      args.push(buffer.subarray(dataStart, dataEnd).toString('utf8'));
      pos = dataEnd + 2;
    }

    if (incomplete) break;
    commands.push(args);
    offset = pos;
  }

  return { commands, remainder: buffer.subarray(offset) };
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.');
  return new RegExp(`^${escaped}$`);
}

export interface MockKvRedisServerHandle {
  url: string;
  port: number;
  server: net.Server;
  setDropOnExec: (drop: boolean) => void;
  getValue: (key: string) => string | null;
  getStreamEntries: (
    key: string,
  ) => Array<{ id: string; message: Record<string, string> }>;
  clear: () => void;
  close: () => Promise<void>;
}

/**
 * Starts a loopback RESP2 TCP server supporting both Redis KV/Hash operations
 * (`GET`, `SET` EX/PX/EXAT/PXAT/NX/XX/GET, `DEL`, `EXISTS`, `HGETALL`, `KEYS`, `SCAN`)
 * and Redis Streams (`XLEN`, `XADD`, `XGROUP`, `XREADGROUP`, `XACK`, `MULTI`/`EXEC`),
 * compatible with `redis` v6 client handshakes (`HELLO`, `CLIENT`, `PING`, `INFO`, `AUTH`, `SELECT`, `QUIT`).
 */
export async function startMockKvRedisServer(): Promise<MockKvRedisServerHandle> {
  const kv = new Map<string, KvEntry>();
  const hashes = new Map<string, Map<string, string>>();
  const streams = new Map<string, StreamItem[]>();
  const groups = new Map<string, Map<string, ConsumerGroupState>>();
  const sockets = new Set<net.Socket>();
  const waiters = new Set<BlockedStreamWaiter>();
  let seq = 0;
  let dropOnExec = false;

  const isExpired = (key: string): boolean => {
    const entry = kv.get(key);
    if (!entry) return false;
    if (entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      kv.delete(key);
      return true;
    }
    return false;
  };

  const readKv = (key: string): KvEntry | undefined => {
    if (isExpired(key)) return undefined;
    return kv.get(key);
  };

  const allLiveKeys = (): string[] => {
    const keys = new Set<string>();
    for (const key of [...kv.keys()]) {
      if (!isExpired(key)) keys.add(key);
    }
    for (const key of hashes.keys()) keys.add(key);
    for (const key of streams.keys()) keys.add(key);
    return [...keys];
  };

  const notifyWaiters = (key: string) => {
    for (const waiter of [...waiters]) {
      if (waiter.key === key) {
        waiters.delete(waiter);
        waiter.resolve();
      }
    }
  };

  const tryReadGroup = (
    key: string,
    groupName: string,
    idArg: string,
    count: number,
    respVersion: 2 | 3,
  ): { error?: Buffer; reply: Buffer | null } => {
    const group = groups.get(key)?.get(groupName);
    if (!group) {
      return {
        error: encodeError(
          `NOGROUP No such key '${key}' or consumer group '${groupName}'`,
        ),
        reply: null,
      };
    }

    const items = streams.get(key) ?? [];
    let selected: StreamItem[] = [];
    if (idArg === '0' || idArg === '0-0') {
      selected = [...group.pel.values()].slice(0, count);
    } else {
      selected = items.slice(
        group.lastDeliveredIndex,
        group.lastDeliveredIndex + count,
      );
      group.lastDeliveredIndex += selected.length;
      for (const item of selected) {
        group.pel.set(item.id, item);
      }
    }

    if (selected.length === 0) {
      return { reply: null };
    }

    const encodedMessages = selected.map((item) => {
      const flatFields: Buffer[] = [];
      for (const [k, v] of item.fields) {
        flatFields.push(encodeBulkString(k), encodeBulkString(v));
      }
      return encodeArray([
        encodeBulkString(item.id),
        encodeArray(flatFields),
      ]);
    });

    if (respVersion === 3) {
      return {
        reply: encodeMap([
          [encodeBulkString(key), encodeArray(encodedMessages)],
        ]),
      };
    }

    return {
      reply: encodeArray([
        encodeArray([encodeBulkString(key), encodeArray(encodedMessages)]),
      ]),
    };
  };

  const executeCommand = async (
    args: string[],
    connState: { respVersion: 2 | 3 },
  ): Promise<Buffer> => {
    const cmd = (args[0] ?? '').toUpperCase();
    const rv = connState.respVersion;
    switch (cmd) {
      case 'PING':
        return encodeSimpleString(args[1] ?? 'PONG');
      case 'ECHO':
        return encodeBulkString(args[1] ?? '');
      case 'QUIT':
      case 'AUTH':
      case 'SELECT':
      case 'CLIENT':
        return encodeSimpleString('OK');
      case 'COMMAND':
        return encodeArray([]);
      case 'INFO':
        return encodeBulkString(
          '# Server\r\nredis_version:7.2.0\r\nredis_mode:standalone\r\n# Clients\r\nconnected_clients:1\r\n',
        );
      case 'HELLO': {
        const requested = args[1] ? Number(args[1]) : 2;
        if (args[1] !== undefined && requested !== 2 && requested !== 3) {
          return encodeError('NOPROTO unsupported protocol version');
        }
        const nextProto: 2 | 3 = requested === 3 ? 3 : 2;
        connState.respVersion = nextProto;
        const fields: Array<[Buffer, Buffer]> = [
          [encodeBulkString('server'), encodeBulkString('redis')],
          [encodeBulkString('version'), encodeBulkString('7.2.0')],
          [encodeBulkString('proto'), encodeInteger(nextProto)],
          [encodeBulkString('id'), encodeInteger(1)],
          [encodeBulkString('mode'), encodeBulkString('standalone')],
          [encodeBulkString('role'), encodeBulkString('master')],
          [encodeBulkString('modules'), encodeArray([])],
        ];
        if (nextProto === 3) {
          return encodeMap(fields);
        }
        return encodeArray(fields.flat());
      }
      case 'GET': {
        const entry = readKv(args[1] ?? '');
        return entry ? encodeBulkString(entry.value) : encodeNullBulk(rv);
      }
      case 'GETDEL': {
        const key = args[1] ?? '';
        const entry = readKv(key);
        if (!entry) return encodeNullBulk(rv);
        kv.delete(key);
        return encodeBulkString(entry.value);
      }
      case 'SET': {
        const key = args[1] ?? '';
        const value = args[2] ?? '';
        let expiresAtMs: number | null = null;
        let nx = false;
        let xx = false;
        let returnGet = false;

        for (let i = 3; i < args.length; i += 1) {
          const opt = (args[i] ?? '').toUpperCase();
          if (opt === 'EX') {
            const sec = Number(args[i + 1]);
            if (!Number.isFinite(sec) || sec <= 0) {
              return encodeError('ERR invalid expire time in set');
            }
            expiresAtMs = Date.now() + sec * 1000;
            i += 1;
          } else if (opt === 'PX') {
            const ms = Number(args[i + 1]);
            if (!Number.isFinite(ms) || ms <= 0) {
              return encodeError('ERR invalid expire time in set');
            }
            expiresAtMs = Date.now() + ms;
            i += 1;
          } else if (opt === 'EXAT') {
            const sec = Number(args[i + 1]);
            if (!Number.isFinite(sec) || sec <= 0) {
              return encodeError('ERR invalid expire time in set');
            }
            expiresAtMs = sec * 1000;
            i += 1;
          } else if (opt === 'PXAT') {
            const ms = Number(args[i + 1]);
            if (!Number.isFinite(ms) || ms <= 0) {
              return encodeError('ERR invalid expire time in set');
            }
            expiresAtMs = ms;
            i += 1;
          } else if (opt === 'NX') {
            nx = true;
          } else if (opt === 'XX') {
            xx = true;
          } else if (opt === 'GET') {
            returnGet = true;
          }
        }

        const existing = readKv(key);
        if (nx && existing !== undefined) {
          return returnGet
            ? encodeBulkString(existing.value)
            : encodeNullBulk(rv);
        }
        if (xx && existing === undefined) {
          return encodeNullBulk(rv);
        }
        kv.set(key, { value, expiresAtMs });
        if (returnGet) {
          return existing
            ? encodeBulkString(existing.value)
            : encodeNullBulk(rv);
        }
        return encodeSimpleString('OK');
      }
      case 'DEL': {
        let deleted = 0;
        for (const key of args.slice(1)) {
          if (readKv(key) !== undefined && kv.delete(key)) deleted += 1;
          if (hashes.delete(key)) deleted += 1;
          if (streams.delete(key)) deleted += 1;
          groups.delete(key);
        }
        return encodeInteger(deleted);
      }
      case 'EXISTS': {
        let count = 0;
        for (const key of args.slice(1)) {
          if (
            readKv(key) !== undefined ||
            hashes.has(key) ||
            streams.has(key)
          ) {
            count += 1;
          }
        }
        return encodeInteger(count);
      }
      case 'EXPIRE':
      case 'PEXPIRE': {
        const key = args[1] ?? '';
        const amount = Number(args[2]);
        const entry = readKv(key);
        if (!entry || !Number.isFinite(amount)) return encodeInteger(0);
        const ms = cmd === 'EXPIRE' ? amount * 1000 : amount;
        if (ms <= 0) {
          kv.delete(key);
          return encodeInteger(1);
        }
        entry.expiresAtMs = Date.now() + ms;
        return encodeInteger(1);
      }
      case 'TTL':
      case 'PTTL': {
        const entry = readKv(args[1] ?? '');
        if (!entry) return encodeInteger(-2);
        if (entry.expiresAtMs === null) return encodeInteger(-1);
        const remainingMs = Math.max(0, entry.expiresAtMs - Date.now());
        return encodeInteger(
          cmd === 'TTL' ? Math.ceil(remainingMs / 1000) : remainingMs,
        );
      }
      case 'INCR':
      case 'DECR': {
        const key = args[1] ?? '';
        const entry = readKv(key);
        const current = entry ? Number(entry.value) : 0;
        if (!Number.isInteger(current)) {
          return encodeError('ERR value is not an integer or out of range');
        }
        const next = cmd === 'INCR' ? current + 1 : current - 1;
        kv.set(key, {
          value: String(next),
          expiresAtMs: entry?.expiresAtMs ?? null,
        });
        return encodeInteger(next);
      }
      case 'HSET': {
        const key = args[1] ?? '';
        const map = hashes.get(key) ?? new Map<string, string>();
        let added = 0;
        for (let i = 2; i + 1 < args.length; i += 2) {
          const field = args[i] ?? '';
          const val = args[i + 1] ?? '';
          if (!map.has(field)) added += 1;
          map.set(field, val);
        }
        hashes.set(key, map);
        return encodeInteger(added);
      }
      case 'HGET': {
        const map = hashes.get(args[1] ?? '');
        const val = map?.get(args[2] ?? '');
        return val !== undefined ? encodeBulkString(val) : encodeNullBulk(rv);
      }
      case 'HGETALL': {
        const map = hashes.get(args[1] ?? '');
        if (!map || map.size === 0) {
          return rv === 3 ? encodeMap([]) : encodeArray([]);
        }
        if (rv === 3) {
          const entries: Array<[Buffer, Buffer]> = [];
          for (const [k, v] of map.entries()) {
            entries.push([encodeBulkString(k), encodeBulkString(v)]);
          }
          return encodeMap(entries);
        }
        const items: Buffer[] = [];
        for (const [k, v] of map.entries()) {
          items.push(encodeBulkString(k), encodeBulkString(v));
        }
        return encodeArray(items);
      }
      case 'HINCRBY': {
        const key = args[1] ?? '';
        const field = args[2] ?? '';
        const delta = Number(args[3]);
        if (!Number.isInteger(delta)) {
          return encodeError('ERR value is not an integer or out of range');
        }
        const map = hashes.get(key) ?? new Map<string, string>();
        const current = Number(map.get(field) ?? '0');
        if (!Number.isInteger(current)) {
          return encodeError('ERR hash value is not an integer');
        }
        const next = current + delta;
        map.set(field, String(next));
        hashes.set(key, map);
        return encodeInteger(next);
      }
      case 'KEYS': {
        const regex = globToRegex(args[1] ?? '*');
        const matched = allLiveKeys().filter((k) => regex.test(k));
        return encodeArray(matched.map((k) => encodeBulkString(k)));
      }
      case 'SCAN': {
        const cursor = Number(args[1] ?? '0');
        let pattern = '*';
        let count = 100;
        for (let i = 2; i < args.length; i += 2) {
          const opt = (args[i] ?? '').toUpperCase();
          if (opt === 'MATCH') pattern = args[i + 1] ?? '*';
          if (opt === 'COUNT') count = Number(args[i + 1] ?? 100);
        }
        const regex = globToRegex(pattern);
        const matched = allLiveKeys().filter((k) => regex.test(k));
        const start = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0;
        const limit =
          Number.isInteger(count) && count > 0 ? count : matched.length;
        const slice = matched.slice(start, start + limit);
        const nextCursor =
          start + slice.length >= matched.length ? 0 : start + slice.length;
        return encodeArray([
          encodeBulkString(String(nextCursor)),
          encodeArray(slice.map((k) => encodeBulkString(k))),
        ]);
      }
      case 'FLUSHALL':
      case 'FLUSHDB':
        kv.clear();
        hashes.clear();
        streams.clear();
        groups.clear();
        return encodeSimpleString('OK');
      case 'XLEN': {
        const items = streams.get(args[1] ?? '') ?? [];
        return encodeInteger(items.length);
      }
      case 'XADD': {
        const key = args[1] ?? '';
        let idx = 2;
        if ((args[idx] ?? '').toUpperCase() === 'MAXLEN') {
          idx += 1;
          if (args[idx] === '~' || args[idx] === '=') idx += 1;
          idx += 1;
        }
        const entryIdArg = args[idx];
        idx += 1;
        const fields: Array<[string, string]> = [];
        for (; idx + 1 < args.length; idx += 2) {
          fields.push([args[idx] ?? '', args[idx + 1] ?? '']);
        }
        const id =
          entryIdArg === '*'
            ? `${Date.now()}-${seq++}`
            : (entryIdArg ?? `${Date.now()}-${seq++}`);
        const list = streams.get(key) ?? [];
        list.push({ id, fields });
        streams.set(key, list);
        notifyWaiters(key);
        return encodeBulkString(id);
      }
      case 'XGROUP': {
        const sub = (args[1] ?? '').toUpperCase();
        if (sub === 'CREATE') {
          const key = args[2] ?? '';
          const group = args[3] ?? '';
          const mkstream = args.some((a) => a.toUpperCase() === 'MKSTREAM');
          if (!streams.has(key)) {
            if (!mkstream) return encodeError('ERR no such key');
            streams.set(key, []);
          }
          const byGroup = groups.get(key) ?? new Map<string, ConsumerGroupState>();
          if (byGroup.has(group)) {
            return encodeError('BUSYGROUP Consumer Group name already exists');
          }
          const startId = args[4] ?? '$';
          const items = streams.get(key) ?? [];
          byGroup.set(group, {
            lastDeliveredIndex: startId === '0' ? 0 : items.length,
            pel: new Map(),
          });
          groups.set(key, byGroup);
          return encodeSimpleString('OK');
        }
        return encodeSimpleString('OK');
      }
      case 'XREADGROUP': {
        let count = 100;
        let blockMs = 0;
        let idx = 1;
        while (idx < args.length) {
          const tok = (args[idx] ?? '').toUpperCase();
          if (tok === 'GROUP') {
            idx += 3;
          } else if (tok === 'COUNT') {
            count = Number(args[idx + 1] ?? 100);
            idx += 2;
          } else if (tok === 'BLOCK') {
            blockMs = Number(args[idx + 1] ?? 0);
            idx += 2;
          } else if (tok === 'STREAMS') {
            idx += 1;
            break;
          } else {
            idx += 1;
          }
        }
        const groupName = args[2] ?? '';
        const key = args[idx] ?? '';
        const idArg = args[idx + 1] ?? '>';

        const firstTry = tryReadGroup(key, groupName, idArg, count, rv);
        if (firstTry.error) return firstTry.error;
        if (firstTry.reply) return firstTry.reply;

        if (blockMs > 0 && idArg === '>') {
          await new Promise<void>((resolve) => {
            const waiter: BlockedStreamWaiter = {
              key,
              resolve: () => {
                clearTimeout(timer);
                resolve();
              },
            };
            const timer = setTimeout(() => {
              waiters.delete(waiter);
              resolve();
            }, Math.min(blockMs, 250));
            waiters.add(waiter);
          });
          const retry = tryReadGroup(key, groupName, idArg, count, rv);
          if (retry.error) return retry.error;
          if (retry.reply) return retry.reply;
        }
        return encodeNullArray(rv);
      }
      case 'XACK': {
        const key = args[1] ?? '';
        const groupName = args[2] ?? '';
        const group = groups.get(key)?.get(groupName);
        if (!group) return encodeInteger(0);
        let acked = 0;
        for (const id of args.slice(3)) {
          if (group.pel.delete(id)) acked += 1;
        }
        return encodeInteger(acked);
      }
      default:
        return encodeError(`ERR unknown command '${cmd}'`);
    }
  };

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    let pending = Buffer.alloc(0);
    let inMulti = false;
    let queued: string[][] = [];
    let processing = Promise.resolve();
    const connState: { respVersion: 2 | 3 } = { respVersion: 2 };

    socket.on('close', () => {
      sockets.delete(socket);
    });

    socket.on('data', (chunk: Buffer | string) => {
      const bytes =
        typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      pending = Buffer.concat([pending, bytes]);
      const parsed = parseRespCommands(pending);
      pending = Buffer.from(parsed.remainder);

      processing = processing.then(async () => {
        for (const args of parsed.commands) {
          if (socket.destroyed) return;
          const cmd = (args[0] ?? '').toUpperCase();
          if (cmd === 'MULTI') {
            inMulti = true;
            queued = [];
            socket.write(encodeSimpleString('OK'));
            continue;
          }
          if (cmd === 'DISCARD') {
            inMulti = false;
            queued = [];
            socket.write(encodeSimpleString('OK'));
            continue;
          }
          if (cmd === 'EXEC') {
            inMulti = false;
            if (dropOnExec) {
              queued = [];
              socket.destroy();
              return;
            }
            const replies: Buffer[] = [];
            for (const q of queued) {
              replies.push(await executeCommand(q, connState));
            }
            queued = [];
            socket.write(encodeArray(replies));
            continue;
          }
          if (inMulti) {
            queued.push(args);
            socket.write(encodeSimpleString('QUEUED'));
            continue;
          }
          const reply = await executeCommand(args, connState);
          if (!socket.destroyed) {
            socket.write(reply);
          }
          if (cmd === 'QUIT') {
            socket.end();
          }
        }
      });
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('MockKvRedisServer failed to bind an ephemeral port.');
  }

  return {
    url: `redis://127.0.0.1:${address.port}`,
    port: address.port,
    server,
    setDropOnExec(drop: boolean) {
      dropOnExec = drop;
    },
    getValue(key: string) {
      return readKv(key)?.value ?? null;
    },
    getStreamEntries(key: string) {
      const items = streams.get(key) ?? [];
      return items.map((item) => ({
        id: item.id,
        message: Object.fromEntries(item.fields),
      }));
    },
    clear() {
      kv.clear();
      hashes.clear();
      streams.clear();
      groups.clear();
    },
    async close() {
      for (const waiter of [...waiters]) {
        waiters.delete(waiter);
        waiter.resolve();
      }
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

export interface MemoryRedisKvClient {
  isReady: boolean;
  isOpen: boolean;
  get: (key: string) => Promise<string | null>;
  set: (
    key: string,
    value: string,
    options?: {
      EX?: number;
      PX?: number;
      NX?: boolean;
      expiration?: { type: 'EX' | 'PX' | 'EXAT' | 'PXAT'; value: number };
    },
  ) => Promise<string | null>;
  hGetAll: (key: string) => Promise<Record<string, string>>;
  hSet: (key: string, field: string, value: string) => Promise<number>;
  del: (key: string) => Promise<number>;
  destroy: () => void;
  clear: () => void;
}

export function createMemoryRedisKvClient(): MemoryRedisKvClient {
  const store = new Map<string, KvEntry>();
  const hashes = new Map<string, Map<string, string>>();
  let open = true;
  let ready = true;

  const isExpired = (key: string): boolean => {
    const entry = store.get(key);
    if (!entry) return false;
    if (entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      store.delete(key);
      return true;
    }
    return false;
  };

  return {
    get isReady() {
      return ready;
    },
    get isOpen() {
      return open;
    },
    async get(key) {
      if (!ready || isExpired(key)) return null;
      return store.get(key)?.value ?? null;
    },
    async set(key, value, options) {
      if (!ready) throw new Error('MemoryRedisKvClient is closed');
      if (options?.NX && !isExpired(key) && store.has(key)) {
        return null;
      }
      let expiresAtMs: number | null = null;
      if (options?.EX !== undefined) {
        expiresAtMs = Date.now() + options.EX * 1000;
      } else if (options?.PX !== undefined) {
        expiresAtMs = Date.now() + options.PX;
      } else if (options?.expiration) {
        const { type, value: expVal } = options.expiration;
        if (type === 'EX') expiresAtMs = Date.now() + expVal * 1000;
        else if (type === 'PX') expiresAtMs = Date.now() + expVal;
        else if (type === 'EXAT') expiresAtMs = expVal * 1000;
        else if (type === 'PXAT') expiresAtMs = expVal;
      }
      store.set(key, { value, expiresAtMs });
      return 'OK';
    },
    async hGetAll(key) {
      if (!ready) return {};
      const map = hashes.get(key);
      return map ? Object.fromEntries(map.entries()) : {};
    },
    async hSet(key, field, value) {
      const map = hashes.get(key) ?? new Map<string, string>();
      const added = map.has(field) ? 0 : 1;
      map.set(field, value);
      hashes.set(key, map);
      return added;
    },
    async del(key) {
      let removed = 0;
      if (store.delete(key)) removed += 1;
      if (hashes.delete(key)) removed += 1;
      return removed;
    },
    destroy() {
      ready = false;
      open = false;
    },
    clear() {
      store.clear();
      hashes.clear();
    },
  };
}

export async function allocateFreePort(): Promise<number> {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    throw new Error('Failed to allocate an ephemeral TCP port.');
  }
  const { port } = address;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

export interface BackendApiServerOptions {
  masterUrl: string;
  slaveUrl: string;
  syncRedisUrl?: string;
  jobsRedisUrl?: string;
  ingestToken?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface BackendApiServerHandle {
  url: string;
  port: number;
  ingestToken: string;
  getStdout: () => string;
  getStderr: () => string;
  close: () => Promise<void>;
}

const AMBIENT_CHILD_ENV_KEYS = [
  'SYNC_REDIS_URL',
  'JOBS_REDIS_URL',
  'AUTH_REDIS_URL',
  'REDIS_URL',
  'REVALIDATE_URL',
  'REVALIDATE_TOKEN',
  'DATABASE_URL',
  'SLAVE_DATABASE_URL',
  'INGEST_TOKEN',
] as const;

function buildCleanChildEnv(
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = { ...process.env };
  for (const key of AMBIENT_CHILD_ENV_KEYS) {
    delete base[key];
  }
  return {
    ...base,
    DOTENV_CONFIG_PATH: '/dev/null',
    ...overrides,
  };
}

/**
 * Spawns `src/server.ts` on an ephemeral localhost port against isolated
 * master/slave schemas and loopback Redis, waiting for `/health` readiness.
 */
export async function startBackendApiServer(
  opts: BackendApiServerOptions,
): Promise<BackendApiServerHandle> {
  const port = await allocateFreePort();
  const ingestToken =
    opts.ingestToken ?? `e2e-test-ingest-token-${randomBytes(16).toString('hex')}`;

  const childEnv = buildCleanChildEnv({
    PORT: String(port),
    HOST: '127.0.0.1',
    DATABASE_URL: opts.masterUrl,
    SLAVE_DATABASE_URL: opts.slaveUrl,
    INGEST_TOKEN: ingestToken,
    AUTH_ENABLED: 'false',
    ...(opts.syncRedisUrl ? { SYNC_REDIS_URL: opts.syncRedisUrl } : {}),
    ...(opts.jobsRedisUrl ? { JOBS_REDIS_URL: opts.jobsRedisUrl } : {}),
    ...opts.env,
  });

  const child = spawn(
    process.execPath,
    ['--import', 'tsx', 'src/server.ts'],
    {
      cwd: REPO_ROOT,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer | string) => {
    stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });

  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
  let ready = false;

  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(
        `Backend API server exited early (code=${exitCode}, signal=${exitSignal}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
      );
    }
    try {
      const response = await fetch(`${baseUrl}/health`, {
        signal: AbortSignal.timeout(750),
      });
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // Wait for Fastify HTTP listener.
    }
    await delay(100);
  }

  if (!ready) {
    child.kill('SIGKILL');
    throw new Error(
      `Backend API server failed to become ready at ${baseUrl}/health.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    );
  }

  return {
    url: baseUrl,
    port,
    ingestToken,
    getStdout: () => stdout,
    getStderr: () => stderr,
    async close() {
      if (exited) return;
      const exitPromise = once(child, 'exit');
      child.kill('SIGTERM');
      const winner = await Promise.race([
        exitPromise.then(() => 'exited' as const),
        delay(5_000).then(() => 'timeout' as const),
      ]);
      if (winner === 'timeout' && !exited) {
        child.kill('SIGKILL');
        await exitPromise.catch(() => {});
      }
    },
  };
}

export interface CliCommandResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs a Node/TSX CLI script inside the repository root with DOTENV isolated.
 */
export async function runCliCommand(
  scriptPath: string,
  args: string[] = [],
  env: NodeJS.ProcessEnv = {},
  stdin?: string | Buffer,
): Promise<CliCommandResult> {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', '--no-network-family-autoselection', scriptPath, ...args],
    {
      cwd: REPO_ROOT,
      env: buildCleanChildEnv(env),
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer | string) => {
    stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });

  if (stdin !== undefined) {
    child.stdin?.end(stdin);
  } else {
    child.stdin?.end();
  }

  const [code, signal] = (await once(child, 'close')) as [
    number | null,
    NodeJS.Signals | null,
  ];
  return { code, signal, stdout, stderr };
}

export interface SyncWorkerOptions {
  masterUrl: string;
  slaveUrl: string;
  syncRedisUrl?: string;
  jobsRedisUrl?: string;
  env?: NodeJS.ProcessEnv;
}

export interface SyncWorkerProcessHandle {
  getStdout: () => string;
  getStderr: () => string;
  close: () => Promise<void>;
}

/**
 * Executes `src/worker/sync-worker.ts --backfill` once against isolated schemas.
 */
export async function runSyncWorkerOnce(
  opts: SyncWorkerOptions,
): Promise<CliCommandResult> {
  return runCliCommand('src/worker/sync-worker.ts', ['--backfill'], {
    DATABASE_URL: opts.masterUrl,
    SLAVE_DATABASE_URL: opts.slaveUrl,
    ...(opts.syncRedisUrl ? { SYNC_REDIS_URL: opts.syncRedisUrl } : {}),
    ...(opts.jobsRedisUrl ? { JOBS_REDIS_URL: opts.jobsRedisUrl } : {}),
    ...opts.env,
  });
}

/**
 * Spawns `src/worker/sync-worker.ts` in streaming mode and waits until it
 * logs that it is listening on the Redis sync stream.
 */
export async function startSyncWorkerProcess(
  opts: SyncWorkerOptions & { timeoutMs?: number },
): Promise<SyncWorkerProcessHandle> {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', 'src/worker/sync-worker.ts'],
    {
      cwd: REPO_ROOT,
      env: buildCleanChildEnv({
        DATABASE_URL: opts.masterUrl,
        SLAVE_DATABASE_URL: opts.slaveUrl,
        ...(opts.syncRedisUrl ? { SYNC_REDIS_URL: opts.syncRedisUrl } : {}),
        ...(opts.jobsRedisUrl ? { JOBS_REDIS_URL: opts.jobsRedisUrl } : {}),
        ...opts.env,
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer | string) => {
    stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });

  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  while (Date.now() < deadline) {
    if (stdout.includes('sync-worker listening on')) {
      break;
    }
    if (exited) {
      throw new Error(
        `sync-worker exited early (code=${exitCode}, signal=${exitSignal}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
      );
    }
    await delay(50);
  }

  if (!stdout.includes('sync-worker listening on')) {
    child.kill('SIGKILL');
    throw new Error(
      `sync-worker did not start listening in time.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    );
  }

  return {
    getStdout: () => stdout,
    getStderr: () => stderr,
    async close() {
      if (exited) return;
      const exitPromise = once(child, 'exit');
      child.kill('SIGTERM');
      const winner = await Promise.race([
        exitPromise.then(() => 'exited' as const),
        delay(5_000).then(() => 'timeout' as const),
      ]);
      if (winner === 'timeout' && !exited) {
        child.kill('SIGKILL');
        await exitPromise.catch(() => {});
      }
    },
  };
}
