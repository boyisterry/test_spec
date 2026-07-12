import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';

import { acceptWebSocket } from '../../src/gateway/server/websocket.js';

function makeFrame(
  opcode: number,
  payload: Buffer,
  fin: boolean,
  maskKey: Buffer = Buffer.from([0x12, 0x34, 0x56, 0x78])
): Buffer {
  const maskedPayload = Buffer.from(payload);
  for (let index = 0; index < maskedPayload.length; index += 1) {
    maskedPayload[index] ^= maskKey[index % 4];
  }
  const length = maskedPayload.length;
  let header: Buffer;
  if (length < 126) {
    header = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | length]);
  } else if (length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, maskKey, maskedPayload]);
}

function setupSocket(): { socket: EventEmitter; request: { headers: Record<string, string> } } {
  const socket = new EventEmitter();
  (socket as { destroyed: boolean }).destroyed = false;
  (socket as { write: (chunk: Buffer) => boolean }).write = () => true;
  (socket as { end: () => void }).end = () => undefined;
  (socket as { destroy: () => void }).destroy = () => undefined;
  const request = { headers: { 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } };
  return { socket, request };
}

describe('websocket frame parser', () => {
  it('reassembles fragmented text messages', () => {
    const { socket, request } = setupSocket();
    const messages: string[] = [];
    acceptWebSocket({
      request,
      socket: socket as never,
      head: Buffer.alloc(0),
      onMessage: (_connection, message) => messages.push(message),
    });

    const frame = Buffer.concat([
      makeFrame(0x1, Buffer.from('{"method":"sendMessage","params":{"prompt":"hel'), false),
      makeFrame(0x0, Buffer.from('lo'), false),
      makeFrame(0x0, Buffer.from('"}}'), true),
    ]);
    socket.emit('data', frame);

    expect(messages).toEqual(['{"method":"sendMessage","params":{"prompt":"hello"}}']);
  });

  it('still handles single-frame unfragmented messages', () => {
    const { socket, request } = setupSocket();
    const messages: string[] = [];
    acceptWebSocket({
      request,
      socket: socket as never,
      head: Buffer.alloc(0),
      onMessage: (_connection, message) => messages.push(message),
    });

    socket.emit('data', makeFrame(0x1, Buffer.from('hello'), true));
    expect(messages).toEqual(['hello']);
  });

  it('handles fragments split across multiple data chunks and mixed with a ping', () => {
    const { socket, request } = setupSocket();
    const messages: string[] = [];
    acceptWebSocket({
      request,
      socket: socket as never,
      head: Buffer.alloc(0),
      onMessage: (_connection, message) => messages.push(message),
    });

    socket.emit('data', Buffer.concat([
      makeFrame(0x1, Buffer.from('aa'), false),
      makeFrame(0x0, Buffer.from('bb'), false),
    ]));
    // A ping interleaved mid-fragment must not corrupt the reassembled message.
    socket.emit('data', makeFrame(0x9, Buffer.from('keepalive'), true));
    socket.emit('data', makeFrame(0x0, Buffer.from('cc'), true));

    expect(messages).toEqual(['aabbcc']);
  });

  it('closes when a continuation frame arrives without an in-progress fragment', () => {
    const { socket, request } = setupSocket();
    const messages: string[] = [];
    let ended = false;
    (socket as { end: () => void }).end = () => { ended = true; };
    acceptWebSocket({
      request,
      socket: socket as never,
      head: Buffer.alloc(0),
      onMessage: (_connection, message) => messages.push(message),
    });

    socket.emit('data', makeFrame(0x0, Buffer.from('orphan'), true));
    expect(messages).toEqual([]);
    expect(ended).toBe(true);
  });
});
