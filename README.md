# Anon

Anonymous watch parties. Create a room, share the 12-character code, and watch a film or any YouTube video in sync with live chat and reactions. No accounts, no names, nothing logged.

[Live](https://anon-mu-one.vercel.app) · React 19 · Node.js · Socket.IO · Redis · BullMQ · FastAPI · Docker · nginx

![Anon landing page](docs/home.png)

## What it does

- **Synced playback.** The host holds the remote: play, pause and seek apply to everyone in the room. Hosts can load a YouTube link or one of six Creative Commons Blender films, and hand the remote to someone else.
- **Live chat.** Random aliases, a 3-second slow mode, PII masking and a toxicity filter.
- **Reaction heatmap.** Every reaction is stored against the second of the video it happened at. The timeline shows where the room reacted most, with a button to jump to the peak.
- **Gone when you leave.** Empty rooms are deleted after ten minutes and messages never reach the logs.

## Architecture

```mermaid
flowchart LR
    B1[Browser] -- WebSocket --> LB[nginx<br/>least_conn]
    B2[Browser] -- WebSocket --> LB
    LB --> N1[Node + Socket.IO]
    LB --> N2[Node + Socket.IO]
    LB --> N3[Node + Socket.IO]
    N1 & N2 & N3 <--> R[(Redis<br/>room state, Lua scripts,<br/>pub/sub adapter)]
    N1 & N2 & N3 -- BullMQ --> R
    N1 & N2 & N3 -- HTTP + circuit breaker --> T[FastAPI<br/>toxicity classifier]
```

Every backend instance is stateless. All room state lives in Redis, so any instance can serve any socket. Clients connect over WebSocket only, which removes the need for sticky sessions behind the load balancer.

## Design decisions

**Redis is the single source of truth, changed only through Lua scripts.** Joining, leaving, messages, reactions and playback changes each run as one atomic script. Two instances can never disagree about who is in a room or who holds the remote. When the host leaves, the same script that removes them hands the remote to the next person and pauses playback.

**One clock for everyone.** Playback state is stored as `{position, paused, updatedAt}`, where `updatedAt` comes from Redis `TIME`, not from any one server or browser. Each client estimates its offset from the server clock NTP-style: 5 round trips every 30 seconds, keeping the sample with the lowest round-trip time. From that, any client can compute where the video should be right now.

**Drift is corrected smoothly where possible.** For HTML5 video, small drift (over 0.15 s) is closed by nudging `playbackRate` by up to 10%, which viewers don't notice. Only drift over 2 s causes a hard seek. YouTube's player can't play at those fractional rates reliably, so it hard-seeks once drift passes 1 s. Commands from the host skip the seek cooldown, so manual scrubbing feels instant.

**The host is enforced on the server.** Playback commands are validated (YouTube ID format, film allowlist, position bounds), checked against the host stored in Redis, and limited to 8 per second per room.

**Cleanup that can't delete a live room.** Leaving an empty room schedules a BullMQ job ten minutes out. Each job carries a lifecycle token, and the delete script checks the token and room membership atomically, so a late job can't remove a room that someone rejoined. Redis key expiry is a backstop.

**A failing classifier must not take chat down.** Messages are PII-masked in Node (Aadhaar, PAN, phone numbers, email addresses, card numbers) and then sent to a FastAPI Naive Bayes classifier with a 400 ms timeout. After 5 consecutive failures a circuit breaker stops calling it for 5 seconds, then lets one probe through. While the breaker is open, `TOXICITY_FAILURE_POLICY` decides whether messages pass (masked) or are rejected.

## Load test

`loadtest/` starts three backend containers behind nginx with one Redis and one classifier, then drives them with a custom Socket.IO client. Rooms have 20 users each. Every user sends a chat message every 4.5 s and a reaction every 8 s, and each room's host seeks every 5 s. The generator measures end-to-end latency (send to receive on every other client), delivery ratio, backend CPU and its own event-loop lag, so a slow generator can't pass for a slow server.

Results on one laptop (Docker Desktop, generator on the same machine), classifier on:

| Concurrent users | Messages in/s | Deliveries out/s | Delivered | Message p50 | Message p95 | Playback p95 |
|---|---|---|---|---|---|---|
| 200 | 41 | 819 | 99.88% | 16 ms | 49 ms | 26 ms |
| 500 | 103 | 2,054 | 99.94% | 20 ms | 172 ms | 60 ms |
| 1,000 | 206 | 4,070 | 98.91% | 422 ms | 1.8 s | 1.2 s |
| 2,000 | 405 | 4,244 | 53.37% | 4.3 s | 13.4 s | 8.0 s |

**What the first run found.** The first run fell over at 1,000 users: p95 latency of 9.5 s and 93.85% delivery. The bottleneck was the toxicity service: once it saturated, every message waited on a request that timed out, and every failure was logged. The fix was the circuit breaker above plus a second classifier worker. At 1,000 users, p95 went from **9.5 s to 1.8 s** and delivery from **93.85% to 98.91%**. Both runs are saved in `loadtest/results/`.

**Limits.** At about 1,000 users the three backend containers run out of laptop CPU; the profile shows that time going to socket writes for chat fan-out, not to any one function. 2,000 users is past what this setup can handle. Numbers vary by roughly ±30% between runs on a shared machine.

Run it yourself (needs Docker):

```bash
cd loadtest && npm ci
./all.sh                                 # classifier on, then off; writes results/*.md
node run.js --rooms 25 --users 20        # one stage against http://localhost:8080
```

## Run locally

1. Copy `.env.example` to `.env`.
2. `docker compose up -d redis toxicity`
3. `cd backend && npm ci && npm start`
4. `cd frontend && npm ci && npm run dev`, then open the Vite URL, create a room and join it from a second browser window.

| Variable | Used by | Purpose |
|---|---|---|
| `REDIS_URL` | backend | Shared Redis for state, the Socket.IO adapter and BullMQ |
| `CLIENT_ORIGIN` | backend | Allowed CORS origin |
| `TOXICITY_URL`, `TOXICITY_TIMEOUT_MS` | backend | Classifier endpoint and timeout (default 400 ms) |
| `TOXICITY_FAILURE_POLICY` | backend | `fail_open` (default) or `fail_closed` |
| `TOXICITY_DISABLED` | backend | `true` skips the classifier; PII masking still runs |
| `RECONNECT_GRACE_MS` | backend | How long a dropped user keeps their alias and the remote (default 15000) |
| `CLEANUP_WORKER` | backend | `false` turns off the BullMQ worker; Redis key expiry still removes empty rooms |
| `VITE_API_URL`, `VITE_SOCKET_URL` | frontend | Backend origin |

`GET /health` checks that the backend can reach Redis.

## Tests and CI

GitHub Actions runs on every push and pull request: backend tests, frontend lint, tests and production build, the classifier evaluation, and a backend Docker build.

- `backend/`: `npm test`. Covers the socket handlers, payload validation, host-only control, remote handoff, the Lua script contracts and the circuit breaker.
- `frontend/`: `npm test`. Covers clock-offset and drift-correction math.
- `toxicity/`: `python evaluate.py`. On 104 held-out messages: precision 0.91, recall 0.80, about 14 ms per request. The set is small and hand-labeled, so treat this as a smoke test rather than a safety benchmark.

## Deployment

`vercel.json` deploys the repo as one Vercel project with two services on one domain. `/api/*`, `/socket.io/*` and `/health` route to the backend; everything else goes to the frontend, so the client defaults to same-origin URLs in production. The backend entry is `backend/server.js`, which exports the HTTP server for Vercel's WebSocket support on Fluid compute.

Serverless WebSockets close when a function reaches its maximum duration (300 s on Hobby), so the app treats reconnects as routine. Each join returns a session token, and a reconnect that presents it gets the same alias back. A host who drops keeps the remote for `RECONNECT_GRACE_MS` without the video pausing, and "X left" is only posted if they don't return in time. A long-running queue consumer can't run there either, so the BullMQ worker is off and Redis key expiry removes empty rooms after ten minutes.

Set `REDIS_URL` and `TOXICITY_DISABLED=true` in the Vercel project. The classifier isn't deployed there.

For a long-lived host (Render, a VM, or `docker compose`), run `node index.js` instead. That process also runs the BullMQ worker and listens on `PORT`.

## Privacy

Room codes are 12 random hex characters from a cryptographic generator. The server assigns aliases and ignores names sent by clients, and only sockets in a room can post to it. Rooms keep their last 50 messages in Redis and expire after ten minutes empty, or seven days without activity. Message text is never written to logs.
