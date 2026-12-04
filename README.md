# NavTalk AI — Conversational Navigation Co-Pilot

Mobile-first PWA that pairs Google Maps Routes API v2 with Gemini Live for two-way voice navigation. Ask follow-ups like *"Wait, what did you just say?"* and get exact meter-accurate answers from a local Turf.js spatial engine.

## Quick start

1. Copy env vars:

```bash
cp .env.example .env.local
```

2. Fill in keys:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Server-side key for ephemeral Live tokens |
| `GOOGLE_MAPS_SERVER_API_KEY` | Routes API v2 + Places Autocomplete (server) |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | Maps JavaScript API (HTTP-referrer restricted) |
| `NEXT_PUBLIC_GEMINI_LIVE_MODEL` | Live model id (default shown in `.env.example`) |

3. Install & run:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Using the prototype

1. Search a destination and pick a travel mode (Car / Two-Wheeler / Walk).
2. Enable **Route Simulator** for laptop testing without GPS.
3. Tap **Start Voice Co-Pilot** (unlocks mic + AudioContext + wake lock).
4. Use simulator **Play / 1x–5x / Simulate Missed Turn** to exercise announcements and reroutes.
5. Ask the co-pilot clarifying questions; it calls `get_navigation_context` before answering.
6. **Pocket Mode** for OLED-safe on-road HUD with long-press exit.

## Architecture

- **Local spatial engine** (`Turf.js`) — snap, distance-to-turn, thresholds, off-route (≥3 ticks).
- **Gemini Live** — ephemeral token via `/api/gemini/token`, direct browser WebSocket, tools + barge-in.
- **Proxies** — `/api/routes/compute`, `/api/places/search` keep Maps server keys off the client.
- **Audio worklets** — 16 kHz PCM mic in, 24 kHz PCM out with instant flush.

See `prd.md` for the full engineering specification and acceptance criteria.
