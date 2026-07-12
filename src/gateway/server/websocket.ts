import * as crypto from 'node:crypto';
import type * as http from 'node:http';
import type { Duplex } from 'node:stream';

export interface WebSocketConnection {
  send(value: unknown): void;
  close(): void;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  let header: Buffer;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendFrame(socket: Duplex, opcode: number, payload: Buffer): void {
  if (!socket.destroyed) {
    socket.write(encodeFrame(opcode, payload));
  }
}

export function acceptWebSocket(options: {
  request: http.IncomingMessage;
  socket: Duplex;
  head: Buffer;
  onMessage: (connection: WebSocketConnection, message: string) => void;
  onClose?: () => void;
}): WebSocketConnection | null {
  const key = options.request.headers['sec-websocket-key'];
  if (typeof key !== 'string') {
    options.socket.destroy();
    return null;
  }

  const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
  options.socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '',
    '',
  ].join('\r\n'));

  const connection: WebSocketConnection = {
    send(value: unknown): void {
      sendFrame(options.socket, 0x1, Buffer.from(JSON.stringify(value), 'utf-8'));
    },
    close(): void {
      sendFrame(options.socket, 0x8, Buffer.alloc(0));
      options.socket.end();
    },
  };

  let buffer = options.head.length > 0 ? options.head : Buffer.alloc(0);
  let fragments: Buffer[] = [];
  let fragmentOpcode = 0;

  const flushFragment = (): void => {
    if (fragmentOpcode === 0x1 || fragmentOpcode === 0x2) {
      options.onMessage(connection, Buffer.concat(fragments).toString('utf-8'));
    }
    fragments = [];
    fragmentOpcode = 0;
  };

  const parse = (): void => {
    while (buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let payloadLength = second & 0x7f;
      let offset = 2;

      if (payloadLength === 126) {
        if (buffer.length < offset + 2) {
          return;
        }
        payloadLength = buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLength === 127) {
        if (buffer.length < offset + 8) {
          return;
        }
        const longLength = buffer.readBigUInt64BE(offset);
        if (longLength > BigInt(Number.MAX_SAFE_INTEGER)) {
          connection.close();
          return;
        }
        payloadLength = Number(longLength);
        offset += 8;
      }

      const maskLength = masked ? 4 : 0;
      if (buffer.length < offset + maskLength + payloadLength) {
        return;
      }

      const mask = masked ? buffer.subarray(offset, offset + 4) : undefined;
      offset += maskLength;
      const payload = Buffer.from(buffer.subarray(offset, offset + payloadLength));
      buffer = buffer.subarray(offset + payloadLength);

      if (mask) {
        for (let index = 0; index < payload.length; index += 1) {
          payload[index] ^= mask[index % 4];
        }
      }

      // Control frames must be unfragmented and may interleave with fragments.
      if (opcode === 0x8) {
        options.socket.end();
        return;
      }
      if (opcode === 0x9) {
        if (!fin) {
          connection.close();
          return;
        }
        sendFrame(options.socket, 0xA, payload);
        continue;
      }
      if (opcode === 0xa) {
        if (!fin) {
          connection.close();
          return;
        }
        continue;
      }

      if (opcode === 0x0) {
        // Continuation of a fragmented message.
        if (fragmentOpcode === 0) {
          connection.close();
          return;
        }
        fragments.push(payload);
        if (fin) {
          flushFragment();
        }
        continue;
      }

      // opcode 0x1 (text) or 0x2 (binary): start of a (possibly fragmented) message.
      if (fragmentOpcode !== 0) {
        connection.close();
        return;
      }
      if (fin) {
        options.onMessage(connection, payload.toString('utf-8'));
      } else {
        fragments = [payload];
        fragmentOpcode = opcode;
      }
    }
  };

  options.socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    parse();
  });
  options.socket.on('close', () => {
    options.onClose?.();
  });
  options.socket.on('error', () => {
    options.onClose?.();
  });

  parse();
  return connection;
}
