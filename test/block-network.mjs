import { Socket } from 'node:net';

function blocked() {
  throw new Error('Outbound network disabled in offline tests');
}
Socket.prototype.connect = blocked;
globalThis.fetch = blocked;
