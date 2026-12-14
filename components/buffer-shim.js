// isomorphic-git expects a global Buffer (as in Node.js): import this module first.
import { Buffer } from 'buffer';

globalThis.Buffer ??= Buffer;
