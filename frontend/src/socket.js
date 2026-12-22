import { io } from 'socket.io-client';
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3000'
// WebSocket-only: every packet stays on one connection, so multiple backend
// instances behind a load balancer do not need sticky sessions.
export const socket = io(SOCKET_URL, { transports: ['websocket'] })
