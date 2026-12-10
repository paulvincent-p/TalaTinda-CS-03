// One shared EventEmitter. Services emit events; listeners (see listeners.js) react to them.
import { EventEmitter } from 'node:events';

export const appEvents = new EventEmitter();
