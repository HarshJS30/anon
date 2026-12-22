# Anon

Anon is a temporary, anonymous real-time chat app. People join a room with a shared code; there are no accounts. The server assigns an alias when a socket joins and stores temporary room state in Redis. Message content is never written to application logs.

## Repository

- `backend/`: Express HTTP API and Socket.IO server, including server-side room state and tests.
- `frontend/`: React 19 and Vite client with create, join, and chat screens.
- `docker-compose.yml`: local Redis 7 service.
- `.env.example`: local configuration template.

## Local development

1. Copy `.env.example` to `.env`.
2. Start Redis and the toxicity API with `docker compose up -d redis toxicity`. Check Redis with `docker compose exec redis redis-cli ping` (expected response: `PONG`) and the classifier with `Invoke-RestMethod http://localhost:8000/health` (Windows PowerShell) or `curl http://localhost:8000/health`.
3. In one terminal, run `npm ci` and `npm start` from `backend/` (the start script loads the root `.env`, including `REDIS_URL`).
4. In another terminal, run `npm ci` and `npm run dev` from `frontend/`.
5. Open the Vite URL, create a room, then join it with the displayed 12-character code in another browser session.

The frontend reads `VITE_API_URL` and `VITE_SOCKET_URL`; the server reads `PORT`, `CLIENT_ORIGIN`, `REDIS_URL`, `TOXICITY_URL`, `TOXICITY_TIMEOUT_MS`, and `TOXICITY_FAILURE_POLICY`. Do not put secrets in frontend `VITE_` variables.

## Phase 2 scaling

Room metadata, participant aliases, and a rolling Redis Stream of 50 messages live in Redis with expiration. Socket.IO uses the Redis Pub/Sub adapter to broadcast room events across Node instances. A BullMQ queue schedules empty-room removal after ten minutes; its Worker runs in the same long-running Node process as Socket.IO. Redis expirations provide a cleanup backstop. Empty-room jobs carry a lifecycle token and check membership atomically before deleting, so a stale job cannot remove a rejoined room.

Run one backend process per Render instance as a long-lived service, and provide the same `REDIS_URL` to every instance. Keep the BullMQ worker in that Node process; do not deploy it as a Vercel function. Local Redis is provided by `docker-compose.yml`.

## Phase 3 live rooms

The room view embeds a public HLS test stream with the browser’s native video player. Native HLS playback depends on browser support. Reactions are validated and counted in Redis; server instances atomically drain shared counts and broadcast batches about once per second. The room shows a live viewer count. Messages use a three-second per-participant slow mode enforced atomically in Redis.

## Phase 5 interface

The home page follows the attached room-feed reference with a responsive timeline, sample room cards, and a sticky code-join sidebar. The sample cards are clearly marked examples; real room codes and participant aliases are never listed. The sidebar counts come from `GET /api/rooms/summary`, which returns aggregate live-room and participant totals only. Create and join controls continue using the private room-code flow.

## Phase 4 message guardrails

The Node server masks Aadhaar-style numbers, PANs, Indian phone numbers, email addresses, and card-like numbers before sending the sanitized text to the local FastAPI classifier or storing/broadcasting it. A classifier timeout defaults to 400 ms. If the classifier is unavailable, `TOXICITY_FAILURE_POLICY=fail_open` allows the PII-masked message and logs only a generic failure; `fail_closed` rejects it. Toxic messages are rejected before storage or broadcast.

The free, CPU-only classifier is a small Naive Bayes baseline trained from `toxicity/training.jsonl`; it downloads no model weights. Run `python evaluate.py` from `toxicity/` in an environment with `requirements.txt` installed. The script starts the FastAPI service locally, checks that the labeled test set has no exact training-message duplicates, and prints precision, recall, and mean local HTTP latency per message.

Recorded evaluation: **104 messages**, precision **0.9091** (40 true positives, 4 false positives), recall **0.8000** (40 true positives, 10 false negatives), mean local HTTP latency **14.243 ms/message**. These are the output of `python evaluate.py` in this workspace. Latency includes the local HTTP request and FastAPI handling, but excludes the Node-to-container network hop. The small hand-labeled set is a smoke test, not a representative safety benchmark; this lexical classifier can miss context, sarcasm, and new abuse patterns.

## Checks

Run backend tests with `npm test` in `backend/`. Run the production frontend build with `npm run build` in `frontend/`.

## Deployment

Run `backend/index.js` as a long-running Node service on Render. Deploy the static Vite build to Vercel and set `VITE_API_URL` and `VITE_SOCKET_URL` to the backend origin. Set `CLIENT_ORIGIN` on the backend to the deployed frontend origin. The server is not designed to run as a serverless function; later background workers must run inside the long-lived Node process.

## Privacy and room lifecycle

Room codes contain 12 cryptographically generated hexadecimal characters. The server ignores client-supplied aliases and allows chat only from sockets currently joined to the target room. Empty rooms and unjoined invites are removed after ten minutes; active room state expires after seven days without refresh. Redis persistence depends on the configured Redis service. Messages are not logged.
