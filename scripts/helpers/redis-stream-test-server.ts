import net from 'node:net';

interface StreamItem {
  id: string;
  fields: Array<[string, string]>;
}

interface PendingEntry {
  item: StreamItem;
  consumer: string;
  deliveredAt: number;
}

interface ConsumerGroupState {
  lastDeliveredIndex: number;
  pel: Map<string, PendingEntry>;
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

function encodeBulkString(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([
    Buffer.from(`$${bytes.length}\r\n`, 'utf8'),
    bytes,
    Buffer.from('\r\n', 'utf8'),
  ]);
}

function encodeNullArray(): Buffer {
  return Buffer.from('*-1\r\n', 'utf8');
}

function encodeArray(items: Buffer[]): Buffer {
  return Buffer.concat([Buffer.from(`*${items.length}\r\n`, 'utf8'), ...items]);
}

function parseRespCommands(buffer: Buffer): {
  commands: string[][];
  remainder: Buffer;
} {
  const commands: string[][] = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (buffer[offset] !== 42) break; // '*'
    const lineEnd = buffer.indexOf('\r\n', offset);
    if (lineEnd === -1) break;
    const count = Number(buffer.subarray(offset + 1, lineEnd).toString('utf8'));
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
      const len = Number(buffer.subarray(pos + 1, lenEnd).toString('utf8'));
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

/**
 * Lightweight in-process RESP2 TCP server supporting the Redis Stream subset
 * used by sync-queue and sync-worker (MULTI/EXEC, XADD, XGROUP, XREADGROUP, XACK).
 */
export class RedisStreamTestServer {
  private readonly streams = new Map<string, StreamItem[]>();
  private readonly groups = new Map<string, Map<string, ConsumerGroupState>>();
  private readonly sockets = new Set<net.Socket>();
  private server: net.Server | null = null;
  private seq = 0;
  private _port = 0;
  public dropOnExec = false;

  get url(): string {
    if (!this._port) throw new Error('RedisStreamTestServer is not listening');
    return `redis://127.0.0.1:${this._port}`;
  }

  getStreamEntries(key: string): Array<{
    id: string;
    message: Record<string, string>;
  }> {
    const items = this.streams.get(key) ?? [];
    return items.map((item) => ({
      id: item.id,
      message: Object.fromEntries(item.fields),
    }));
  }

  async start(port = 0): Promise<void> {
    if (this.server) return;
    this.server = net.createServer((socket) => {
      this.sockets.add(socket);
      socket.on('error', () => {});
      let pending = Buffer.alloc(0);
      let inMulti = false;
      let queued: string[][] = [];

      socket.on('close', () => {
        this.sockets.delete(socket);
      });

      socket.on('data', (chunk: Buffer | string) => {
        const bytes =
          typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
        pending = Buffer.concat([pending, bytes]);
        const parsed = parseRespCommands(pending);
        pending = Buffer.from(parsed.remainder);

        for (const args of parsed.commands) {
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
            if (this.dropOnExec) {
              queued = [];
              socket.destroy();
              return;
            }
            const replies = queued.map((q) => this.executeCommand(q));
            queued = [];
            socket.write(encodeArray(replies));
            continue;
          }
          if (inMulti) {
            queued.push(args);
            socket.write(encodeSimpleString('QUEUED'));
            continue;
          }

          const reply = this.executeCommand(args);
          socket.write(reply);
          if (cmd === 'QUIT') {
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '127.0.0.1', () => {
        const addr = this.server!.address();
        this._port = typeof addr === 'object' && addr ? addr.port : port;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    if (!this.server) return;
    const closing = this.server;
    this.server = null;
    await new Promise<void>((resolve) => closing.close(() => resolve()));
  }

  private executeCommand(args: string[]): Buffer {
    const cmd = (args[0] ?? '').toUpperCase();
    switch (cmd) {
      case 'PING':
        return encodeSimpleString(args[1] ?? 'PONG');
      case 'QUIT':
      case 'CLIENT':
        return encodeSimpleString('OK');
      case 'HELLO':
        return encodeArray([
          encodeBulkString('server'),
          encodeBulkString('redis'),
          encodeBulkString('version'),
          encodeBulkString('7.2.0'),
          encodeBulkString('proto'),
          encodeInteger(2),
          encodeBulkString('id'),
          encodeInteger(1),
          encodeBulkString('mode'),
          encodeBulkString('standalone'),
          encodeBulkString('role'),
          encodeBulkString('master'),
          encodeBulkString('modules'),
          encodeArray([]),
        ]);
      case 'DEL': {
        let deleted = 0;
        for (const key of args.slice(1)) {
          if (this.streams.delete(key)) deleted += 1;
          this.groups.delete(key);
        }
        return encodeInteger(deleted);
      }
      case 'XLEN': {
        const items = this.streams.get(args[1]) ?? [];
        return encodeInteger(items.length);
      }
      case 'XADD': {
        const key = args[1];
        let idx = 2;
        if ((args[idx] ?? '').toUpperCase() === 'MAXLEN') {
          idx += 1;
          if (args[idx] === '~' || args[idx] === '=') idx += 1;
          idx += 1; // threshold
        }
        const entryIdArg = args[idx];
        idx += 1;
        const fields: Array<[string, string]> = [];
        for (; idx + 1 < args.length; idx += 2) {
          fields.push([args[idx], args[idx + 1]]);
        }
        const id =
          entryIdArg === '*'
            ? `${Date.now()}-${this.seq++}`
            : (entryIdArg ?? `${Date.now()}-${this.seq++}`);
        const list = this.streams.get(key) ?? [];
        list.push({ id, fields });
        this.streams.set(key, list);
        return encodeBulkString(id);
      }
      case 'XGROUP': {
        const sub = (args[1] ?? '').toUpperCase();
        if (sub === 'CREATE') {
          const key = args[2];
          const group = args[3];
          const mkstream = args.some((a) => a.toUpperCase() === 'MKSTREAM');
          if (!this.streams.has(key)) {
            if (!mkstream) return encodeError('ERR no such key');
            this.streams.set(key, []);
          }
          const byGroup = this.groups.get(key) ?? new Map();
          if (byGroup.has(group)) {
            return encodeError('BUSYGROUP Consumer Group name already exists');
          }
          const startId = args[4] ?? '$';
          const items = this.streams.get(key) ?? [];
          byGroup.set(group, {
            lastDeliveredIndex: startId === '0' ? 0 : items.length,
            pel: new Map(),
          });
          this.groups.set(key, byGroup);
          return encodeSimpleString('OK');
        }
        return encodeSimpleString('OK');
      }
      case 'XREADGROUP': {
        let count = 100;
        let idx = 1;
        // GROUP <group> <consumer> [COUNT <n>] [BLOCK <ms>] STREAMS <key> <id>
        while (idx < args.length) {
          const tok = args[idx].toUpperCase();
          if (tok === 'GROUP') {
            idx += 3;
          } else if (tok === 'COUNT') {
            count = Number(args[idx + 1] ?? 100);
            idx += 2;
          } else if (tok === 'BLOCK') {
            idx += 2;
          } else if (tok === 'STREAMS') {
            idx += 1;
            break;
          } else {
            idx += 1;
          }
        }
        const consumer = args[3];
        const groupName = args[2];
        const key = args[idx];
        const idArg = args[idx + 1];
        const byGroup = this.groups.get(key);
        const group = byGroup?.get(groupName);
        if (!group) {
          return encodeError(
            `NOGROUP No such key '${key}' or consumer group '${groupName}'`,
          );
        }

        const items = this.streams.get(key) ?? [];
        const now = Date.now();
        let selected: StreamItem[] = [];
        if (idArg === '0' || idArg === '0-0') {
          const ownEntries = [...group.pel.values()].filter(
            (entry) => entry.consumer === consumer,
          );
          selected = ownEntries.slice(0, count).map((entry) => {
            entry.deliveredAt = now;
            return entry.item;
          });
        } else {
          selected = items.slice(
            group.lastDeliveredIndex,
            group.lastDeliveredIndex + count,
          );
          group.lastDeliveredIndex += selected.length;
          for (const item of selected) {
            group.pel.set(item.id, { item, consumer, deliveredAt: now });
          }
        }

        if (selected.length === 0) {
          return encodeNullArray();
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

        return encodeArray([
          encodeBulkString(key),
          encodeArray(encodedMessages),
        ]);
      }
      case 'XAUTOCLAIM': {
        const key = args[1];
        const groupName = args[2];
        const consumer = args[3];
        const minIdleTimeMs = Number(args[4] ?? 0);
        const startId = args[5] ?? '0-0';
        let count = 100;
        for (let i = 6; i < args.length; i += 1) {
          if (args[i]?.toUpperCase() === 'COUNT') {
            count = Number(args[i + 1] ?? 100);
            i += 1;
          }
        }
        const group = this.groups.get(key)?.get(groupName);
        if (!group) {
          return encodeError(
            `NOGROUP No such key '${key}' or consumer group '${groupName}'`,
          );
        }
        const now = Date.now();
        const claimed: StreamItem[] = [];
        for (const entry of group.pel.values()) {
          if (claimed.length >= count) break;
          if (startId !== '0-0' && startId !== '0' && entry.item.id < startId) {
            continue;
          }
          if (now - entry.deliveredAt >= minIdleTimeMs) {
            entry.consumer = consumer;
            entry.deliveredAt = now;
            claimed.push(entry.item);
          }
        }
        const encodedMessages = claimed.map((item) => {
          const flatFields: Buffer[] = [];
          for (const [k, v] of item.fields) {
            flatFields.push(encodeBulkString(k), encodeBulkString(v));
          }
          return encodeArray([
            encodeBulkString(item.id),
            encodeArray(flatFields),
          ]);
        });
        return encodeArray([
          encodeBulkString('0-0'),
          encodeArray(encodedMessages),
          encodeArray([]),
        ]);
      }
      case 'XACK': {
        const key = args[1];
        const groupName = args[2];
        const group = this.groups.get(key)?.get(groupName);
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
  }
}
