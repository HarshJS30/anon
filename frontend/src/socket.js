import { io } from 'socket.io-client';
import { SOCKET_URL } from './config';

// WebSocket-only: every packet stays on one connection, so multiple backend
// instances behind a load balancer do not need sticky sessions. An empty URL
// connects to the page's own origin.
export const socket = io(SOCKET_URL || undefined, { transports: ['websocket'] });
