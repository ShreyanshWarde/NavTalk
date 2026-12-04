# Product Requirements Document (PRD): NavTalk AI — Conversational Navigation Co-Pilot

**Document Version:** 1.0.0  
**Status:** Engineering Ready (One-Shot Build Specification)  
**Target Form Factor:** Mobile-First Progressive Web App (PWA) & Desktop Simulation Mode  
**Primary Tech Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS, Zustand, Turf.js, Google Maps Platform (Routes API v2, Places API New, Maps JS API), Gemini Live API (`gemini-3.8-live` / `gemini-4-live` via `@google/genai` & Native WebSockets)

---

## 1. Executive Summary & Problem Statement

### 1.1 The Problem
Standard turn-by-turn navigation apps (like Google Maps or Apple Maps) operate as **one-way broadcast systems**. They read an instruction aloud (*"In 300 meters, keep left toward Baner Road"*) and go silent. If a driver or two-wheeler rider zones out, is distracted by heavy traffic, or cannot tell *which* left turn the voice meant at a complex intersection, they cannot ask the GPS a follow-up question. Looking down at the screen to re-orient is dangerous and often results in missed turns.

### 1.2 The Solution
**NavTalk AI** is a web-based **Conversational Navigation Voice Companion**. It pairs deterministic, high-precision spatial routing from the **Google Maps Routes API v2** with real-time, low-latency, two-way voice conversation powered by the **Gemini Live API**. 

Instead of acting like a robotic announcer, NavTalk AI acts like an attentive human passenger sitting next to the driver:
- **Proactive Guidance:** Announces upcoming turns naturally at dynamic distance thresholds based on current speed.
- **Instant Clarification & Memory:** If the user loses focus and asks, *"Wait, what did you just say?"*, *"Am I turning at this signal or the next one?"*, or *"What comes after this turn?"*, the AI immediately queries the live local telemetry state and answers in under a second.
- **Barge-In Support:** Users can interrupt the AI mid-sentence at any time.
- **Calm Off-Route Recovery:** Automatically detects missed turns locally, fetches an updated route in the background, and calmly guides the driver back on track without jarring "Recalculating!" spam.

---

## 2. Core Engineering Hurdles & Architectural Solutions (Web App Constraints)

Building a real-time GPS voice companion inside a **mobile web browser** introduces severe OS, audio, and security hurdles. Engineers MUST implement the exact solutions below—do not take shortcuts.

| # | Web / Navigation Hurdle | Exact Engineering Solution |
| :- | :--- | :--- |
| **1** | **Screen Lock Kills GPS & WebSockets:** Mobile browsers suspend `navigator.geolocation` and drop WebSockets when the phone screen turns off. | Implement the **HTML5 Screen Wake Lock API** (`navigator.wakeLock.request('screen')`) coupled with a **High-Contrast OLED "Pocket / HUD Mode"** (95% pure `#000000` black screen with minimal dim status text) so the screen stays awake with minimal battery drain and accidental-touch lock. Re-acquire lock on `visibilitychange`. |
| **2** | **API Key Exposure in Browser:** Connecting directly from browser to Gemini Live with a raw `GEMINI_API_KEY` leaks credentials. Proxying raw PCM audio through a Node serverless backend adds 250ms+ latency and breaks Vercel serverless timeouts. | Use **Gemini Live Ephemeral Tokens** (`AuthTokenService` / `v1alpha` ephemeral token minting via Next.js Route Handler `/api/gemini/token`) and connect directly from the browser WebSocket to `BidiGenerateContentConstrained` (`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained`). Proxy REST calls for Google Routes API through `/api/routes/compute` to keep the server-side Maps key hidden. |
| **3** | **Browser Audio Sample Rate Mismatch:** Mobile mics capture at `44.1kHz` or `48kHz` Float32, while Gemini Live requires **16-bit PCM, 16kHz, mono, little-endian** input and outputs **16-bit PCM, 24kHz, little-endian** audio. | Build dedicated **Web Audio API `AudioWorkletProcessor` scripts** (`pcm-recorder-worklet.js` for downsampling + Float32-to-Int16 conversion, and `pcm-player-worklet.js` as a ring-buffer jitter-free 24kHz audio player that can flush its buffer in `<10ms` on user barge-in). Enable `echoCancellation: true`, `noiseSuppression: true`, and `autoGainControl: true` on `getUserMedia`. |
| **4** | **Road / Wind Noise & Earbud Triggers:** Driving with windows down or riding a two-wheeler with Bluetooth earbuds creates wind noise that triggers false Voice Activity Detection (VAD) interruptions. | Support **Three Listening Modes**: <br>1. *Hands-Free VAD* (Default in car, tuned silence threshold)<br>2. *Tap-to-Ask* (Giant full-screen touch target in OLED HUD mode)<br>3. **Bluetooth Earbud Play/Pause Hook**: Register the **HTML5 Media Session API** (`navigator.mediaSession.setActionHandler('play', ...)` / `'pause'`) playing a silent looping audio track so clicking a single physical button on steering wheels or earbuds toggles mic mute/unmute without touching the phone! |
| **5** | **LLM Hallucination & Token Drain from Raw GPS:** Streaming 1Hz GPS coordinates directly into the Gemini Live WebSocket wastes thousands of tokens, bloats context, and causes the LLM to miscalculate distances. | **Zero-LLM Local Spatial Engine (`Turf.js`):** All GPS snapping, distance-to-turn math, step progression, and off-route detection run 100% deterministically in the browser at 1Hz using `Turf.js`. Gemini Live ONLY receives: (a) discrete `[SYSTEM_NAV_TRIGGER]` text events when crossing announce thresholds, and (b) synchronous JSON snapshots when Gemini invokes the client-side tool `get_navigation_context()`. |
| **6** | **Desktop Testing Without Driving:** Engineers cannot get in a car every 5 minutes to test code changes, missed turns, and voice barge-ins. | Build a **First-Class Route Simulator Engine** directly into the UI. When toggled ON, it interpolates a virtual GPS puck along the decoded route polyline at configurable speeds (`1x`, `2x`, `5x`), plus a **"Simulate Missed Turn (Go Off-Route)"** button that steers the virtual GPS coordinate 80 meters perpendicular to the active road to verify live rerouting end-to-end. |
| **7** | **Google Maps Terms & Attribution Compliance:** Reading Google Maps route data via voice requires visual attribution and text transcript visibility. | Include a persistent Google Maps attribution badge, an interactive Google Map view (`@vis.gl/react-google-maps`), and a collapsible live **Conversation & Turn Log** drawer showing spoken transcripts. |

---

## 3. Selected Tech Stack & Architecture

### 3.1 Tech Stack Specification
- **Framework:** Next.js 15+ (App Router), React 19, TypeScript 5.x (Strict mode)
- **Styling & UI:** Tailwind CSS v4, Lucide React Icons (High-contrast automotive dark theme by default)
- **State Management:** `zustand` (Single source of truth accessible both inside React components and non-React WebSocket/Geolocation callbacks via `useNavStore.getState()`)
- **Spatial & Geometry Math:** `@turf/turf` (`pointToLineDistance`, `distance`, `along`, `bearing`, `nearestPointOnLine`) + `@googlemaps/polyline-codec`
- **Google Maps Platform:**
  - **Routes API v2** (`POST https://routes.googleapis.com/directions/v2:computeRoutes`) — Server-proxied for turn-by-turn steps, maneuvers, polylines, and `DRIVE` / `TWO_WHEELER` / `WALK` support.
  - **Places API (New) Autocomplete** — Origin/Destination search bar.
  - **Maps JavaScript API** (`@vis.gl/react-google-maps`) — Visual route polyline, live user heading puck, and maneuver markers.
- **Voice AI Engine:**
  - **Gemini Live API** via `@google/genai` SDK (Server-side ephemeral token generation; Client-side `ai.live.connect` or direct typed WebSocket client).
  - **Model ID:** `gemini-3.8-live` (configurable via `NEXT_PUBLIC_GEMINI_LIVE_MODEL` to `gemini-4-live` or `gemini-3.8-live`).

### 3.2 High-Level System Architecture

```
+-----------------------------------------------------------------------------------+
|                        BROWSER CLIENT (Next.js PWA Frontend)                      |
|                                                                                   |
|  +-----------------------+     1Hz Lat/Lng/Speed    +--------------------------+  |
|  | Geolocation Watcher   | -----------------------> | Local Spatial Engine     |  |
|  | OR Route Simulator    |                          | (Turf.js + Zustand Store)|  |
|  +-----------------------+                          +------------+-------------+  |
|                                                                  |                |
|         +--------------------------------------------------------+                |
|         |Threshold Crossed                        |Off-Route (>45m for 3 ticks)   |
|         v                                         v                               |
|  +------------------------------+          +-----------------------------------+  |
|  | Gemini Live Session Manager  |          | Route Fetcher Client              |  |
|  | - Sends [SYSTEM_NAV_TRIGGER] |          | Calls POST /api/routes/compute    |  |
|  | - Executes Tool Calls:       |          +-----------------+-----------------+  |
|  |   * get_navigation_context   |                            |                    |
|  |   * get_upcoming_steps       |                            |                    |
|  |   * trigger_reroute          |                            |                    |
|  +--------------+---------------+                            |                    |
|                 ^                                            |                    |
|                 | PCM 16kHz In / 24kHz Out                   |                    |
|                 v                                            |                    |
|  +------------------------------+                            |                    |
|  | Web Audio Worklet Pipeline   |                            |                    |
|  | + MediaSession Earbud Button |                            |                    |
|  +--------------+---------------+                            |                    |
+-----------------|--------------------------------------------|--------------------+
                  | Direct WSS (Ephemeral Token)               | HTTPS JSON
                  v                                            v
+-----------------------------------+        +--------------------------------------+
| Google Gemini Live API            |        | Next.js Serverless API Routes        |
| (BidiGenerateContentConstrained)  |        | - POST /api/gemini/token             |
| Model: gemini-3.8-live            |        | - POST /api/routes/compute           |
+-----------------------------------+        | - POST /api/places/autocomplete      |
                                             +-----------------+--------------------+
                                                               | HTTPS + FieldMask
                                                               v
                                             +--------------------------------------+
                                             | Google Maps Platform APIs            |
                                             | - Routes API v2 (computeRoutes)      |
                                             | - Places API (New)                   |
                                             +--------------------------------------+
```

---

## 4. Repository Structure

The engineer must initialize the repository with the exact file layout below:

```text
navtalk-ai/
├── .env.example
├── next.config.ts
├── package.json
├── tsconfig.json
├── public/
│   ├── manifest.json
│   ├── silent-keepalive.mp3          # Generated 1-sec silent WAV/MP3 or synthesized buffer for MediaSession
│   └── worklets/
│       ├── pcm-recorder-worklet.js   # Mic Float32 -> 16kHz Int16 PCM chunker
│       └── pcm-player-worklet.js     # 24kHz Int16 PCM ring buffer player with instant clear()
└── src/
    ├── app/
    │   ├── layout.tsx
    │   ├── page.tsx                  # Main application shell
    │   ├── globals.css
    │   └── api/
    │       ├── gemini/
    │       │   └── token/route.ts    # Mints short-lived Gemini Live ephemeral token
    │       ├── routes/
    │       │   └── compute/route.ts  # Proxies Google Routes API v2 with strict FieldMask
    │       └── places/
    │           └── search/route.ts   # Proxies Places API (New) text/autocomplete search
    ├── types/
    │   ├── navigation.ts             # Route, Step, Telemetry, Maneuver interfaces
    │   └── gemini-live.ts            # Live session state, tool schemas, transcript entries
    ├── store/
    │   └── useNavStore.ts            # Zustand global store (route, GPS, history, UI mode)
    ├── lib/
    │   ├── spatial-engine.ts         # Turf.js snapping, distance-to-turn, step advance, off-route
    │   ├── simulator-engine.ts       # Tick-based polyline simulator + off-route drift injector
    │   ├── gemini-live-client.ts     # WebSocket / @google/genai Live session + tool dispatcher
    │   ├── audio-pipeline.ts         # AudioContext manager, worklet loader, VAD/mute & barge-in
    │   ├── hardware-locks.ts         # Screen Wake Lock API + MediaSession Bluetooth button handler
    │   └── prompts.ts                # System instructions & dynamic trigger formatters
    └── components/
        ├── SetupPanel.tsx            # Destination search, Travel Mode (Car/2-Wheeler/Walk), Sim toggle
        ├── MapViewport.tsx           # @vis.gl/react-google-maps dark-mode map, polyline & user puck
        ├── ActiveNavHUD.tsx          # Giant turn card, distance counter, voice orb, Tap-to-Ask
        ├── PocketModeOverlay.tsx     # 95% pitch-black OLED screen saver with Earbud/Tap trigger
        ├── SimulatorControls.tsx     # Play/Pause, 1x/2x/5x speed, "Force Missed Turn" test button
        └── TranscriptDrawer.tsx      # Required Google Maps attribution + live voice/system log
```

---

## 5. Data Models & TypeScript Interfaces (`src/types/navigation.ts`)

```typescript
export type TravelMode = 'DRIVE' | 'TWO_WHEELER' | 'WALK';
export type ListeningMode = 'VAD_HANDS_FREE' | 'PUSH_TO_TALK';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface NormalizedRouteStep {
  stepIndex: number;
  distanceMeters: number;
  staticDurationSeconds: number;
  encodedPolyline: string;
  decodedPath: [number, number][]; // [lng, lat] pairs for Turf.js! Note GeoJSON order: [longitude, latitude]
  startLocation: LatLng;
  endLocation: LatLng;
  maneuver: string; // e.g., "TURN_LEFT", "TURN_SLIGHT_RIGHT", "MERGE", "ROUNDABOUT_LEFT", "DEPART"
  rawInstruction: string; // Clean plain-text instruction from Routes API
  localizedDistanceText: string;
  announcedThresholds: {
    far: boolean;   // e.g., 500m (or 800m on highway)
    near: boolean;  // e.g., 150m
    final: boolean; // e.g., 35m ("Turn now")
  };
}

export interface NormalizedRoute {
  routeId: string;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  encodedPolyline: string;
  decodedPath: [number, number][]; // [lng, lat] full route geometry
  steps: NormalizedRouteStep[];
  destinationName: string;
  travelMode: TravelMode;
}

export interface SpokenInstructionRecord {
  timestamp: number;
  stepIndex: number;
  text: string;
  distanceAtAnnouncementMeters: number;
}

export interface LiveTelemetry {
  currentLocation: LatLng | null;
  headingDegrees: number | null;
  speedMetersPerSecond: number;
  accuracyMeters: number;
  snappedLocation: LatLng | null;
  distanceFromRouteMeters: number;
  isOffRoute: boolean;
  offRouteConsecutiveTicks: number;
}
```

> **CRITICAL COORDINATE ORDER WARNING FOR ENGINEERS:**  
> Google Maps APIs use `{ latitude, longitude }`, whereas **GeoJSON / Turf.js strictly requires `[longitude, latitude]`**. Write a dedicated helper `toTurfPoint(loc: LatLng): Feature<Point>` inside `spatial-engine.ts` so coordinates are never swapped!

---

## 6. Backend API Specifications

### 6.1 Environment Variables (`.env.example`)
```bash
# Server-side secret keys (NEVER prefix with NEXT_PUBLIC_)
GEMINI_API_KEY="your_google_ai_studio_api_key"
GOOGLE_MAPS_SERVER_API_KEY="your_maps_routes_and_places_key"

# Client-side restricted browser key (Restrict to HTTP Referrer + Maps JS API only)
NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY="your_maps_js_browser_key"
NEXT_PUBLIC_GEMINI_LIVE_MODEL="gemini-3.8-live"
```

### 6.2 `POST /api/gemini/token/route.ts` — Ephemeral Token Endpoint
- **Purpose:** Mints a short-lived ephemeral token using `@google/genai` so the browser connects directly to Gemini Live WebSockets with zero proxy latency and zero leaked master keys.
- **Implementation Details:**
  1. Instantiate `const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1alpha' } })`.
  2. Call `await ai.authTokens.create({ config: { uses: 1, expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(), newSessionExpireTime: new Date(Date.now() + 2 * 60 * 1000).toISOString() } })`.
  3. Return `{ token: response.name, expiresAt }` with `Cache-Control: no-store`.

### 6.3 `POST /api/routes/compute/route.ts` — Google Routes API v2 Proxy
- **Endpoint Called:** `POST https://routes.googleapis.com/directions/v2:computeRoutes`
- **Mandatory Headers:**
  - `Content-Type: application/json`
  - `X-Goog-Api-Key: process.env.GOOGLE_MAPS_SERVER_API_KEY`
  - `X-Goog-FieldMask` (NO SPACES ALLOWED):
    ```text
    routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.startLocation,routes.legs.steps.endLocation,routes.legs.steps.navigationInstruction,routes.legs.steps.localizedValues
    ```
- **Request Payload Rules:**
  - Accept `{ origin: LatLng, destination: LatLng | { placeId: string }, travelMode: 'DRIVE' | 'TWO_WHEELER' | 'WALK', heading?: number }`.
  - Set `routingPreference: travelMode === 'WALK' ? undefined : 'TRAFFIC_AWARE'` (*Important: Google Routes API v2 throws a 400 error if `routingPreference` is sent when `travelMode === 'WALK'`!*).
  - If `origin` includes `heading` (when rerouting a moving vehicle), include `heading` inside `origin.location` so Google computes a forward route rather than telling the driver to do an illegal instant 180-degree flip.
  - Set `languageCode: "en-US"` (or user-selected locale) and `units: "METRIC"`.
- **Normalization:** Decode the step polylines server-side or client-side into `NormalizedRoute` and strip any newline characters (`
`) in `navigationInstruction.instructions` into clean readable sentences (e.g., `"Head southwest
Restricted usage road"` -> `"Head southwest (Restricted usage road)"`).

### 6.4 `POST /api/places/search/route.ts` — Destination Search
- **Endpoint Called:** `POST https://places.googleapis.com/v1/places:autocomplete`
- **Headers:** `X-Goog-Api-Key` and `X-Goog-FieldMask: suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat`.
- Pass `locationBias` centered on the user's current GPS coordinates (`radius: 25000.0`) so local landmarks, streets, and businesses appear at the top.

---

## 7. Local Deterministic Spatial Engine (`src/lib/spatial-engine.ts`)

This module runs on every GPS update (`watchPosition` or Simulator tick at `1Hz`) and updates `useNavStore`. **Never delegate geometry calculations to the LLM.**

### 7.1 Step-by-Step Spatial Loop Algorithm
Given `rawGps: LatLng`, `speedMps: number`, and active `route: NormalizedRoute`:

1. **GPS Noise Filtering:**
   - Ignore GPS fixes where `accuracyMeters > 65` unless it is the very first fix.
2. **Snap-to-Route & Off-Route Check:**
   - Compute perpendicular distance from `rawGps` to the active step's polyline (and next step's polyline) using `turf.nearestPointOnLine(routeLine, userPoint, { units: 'meters' })`.
   - **Off-Route Rule:** Let `threshold = route.travelMode === 'WALK' ? 30 : 45` meters.
   - If `distanceFromRouteMeters > threshold`, increment `offRouteConsecutiveTicks`.
   - If `offRouteConsecutiveTicks >= 3` (sustained off-route for 3 seconds, preventing single GPS bounce false alarms) AND `!isRerouting`:
     - Set `isRerouting = true`.
     - Automatically call `/api/routes/compute` from `rawGps` (with current `headingDegrees`) to `destination`.
     - Load new `NormalizedRoute` at `currentStepIndex = 0` and inject a `[SYSTEM_NAV_TRIGGER: REROUTED]` event into Gemini Live.
   - Else if `distanceFromRouteMeters <= threshold`, reset `offRouteConsecutiveTicks = 0`.
3. **Distance to Upcoming Maneuver:**
   - For the active `step = route.steps[currentStepIndex]`, compute remaining path distance along the step polyline from `snappedPoint` to `step.endLocation` in meters (`distanceToManeuverMeters`).
4. **Automatic Step Advancement:**
   - Advance `currentStepIndex += 1` when EITHER:
     - `distanceToManeuverMeters < 18` meters (10 meters for `WALK`), OR
     - User's `snappedPoint` lies closer to `steps[currentStepIndex + 1].decodedPath` (`< 12m`) and user has moved past `step.endLocation`.
   - If `currentStepIndex >= route.steps.length - 1` and `distanceToManeuverMeters < 20`, mark `navigationStatus = 'ARRIVED'` and trigger arrival announcement.
5. **Dynamic Speed-Adaptive Voice Trigger Thresholds:**
   - Calculate dynamic lookahead based on current speed (`speedMps`):
     - **Far Alert (`far`):** `Math.max(350, Math.round(speedMps * 25))` meters (e.g., ~350m in city traffic, ~700m on highway). Skip `far` if `step.distanceMeters < 400`.
     - **Near Alert (`near`):** `Math.max(120, Math.round(speedMps * 10))` meters (e.g., ~120m–220m before turn). Skip if `step.distanceMeters < 140`.
     - **Final Execution Alert (`final`):** `Math.max(30, Math.round(speedMps * 3.5))` meters (right before executing the maneuver).
   - **Compound Maneuver Lookahead ("Quick Follow-Up Turn"):**
     - Check `nextStep = route.steps[currentStepIndex + 1]`. If `nextStep` exists and `nextStep.distanceMeters <= 80`, append compound note to the trigger: `"Immediately followed in {nextStep.distanceMeters}m by: {nextStep.rawInstruction}"` so the driver gets in the right lane early!

---

## 8. Gemini Live Voice Co-Pilot Architecture (`src/lib/gemini-live-client.ts`)

### 8.1 WebSocket Connection & Setup Payload
Connect using `@google/genai` Live client (with the ephemeral token as `apiKey` on `v1alpha`) and configure:

- **Model:** `process.env.NEXT_PUBLIC_GEMINI_LIVE_MODEL || "gemini-3.8-live"`
- **Response Modalities:** `["AUDIO"]`
- **Audio Transcription:** Enable both `inputAudioTranscription: {}` and `outputAudioTranscription: {}` so user questions and AI spoken directions populate `TranscriptDrawer.tsx` and `spokenHistory` in real time.
- **Speech Config:** Clear, calm, articulate prebuilt voice (e.g., `"Puck"` or `"Aoede"`), user-selectable in settings.
- **Context Window Compression / Session Resumption:** Enable `contextWindowCompression: { slidingWindow: {} }` and `sessionResumption: {}` so drives lasting 30–90+ minutes never hit WebSocket timeout or context limits!

### 8.2 Exact System Instruction (`src/lib/prompts.ts`)
```text
You are NavTalk, an expert, calm, safety-first navigation co-pilot riding alongside the user.

CORE BEHAVIOR RULES:
1. BREVITY IS SAFETY: The user is driving, riding a two-wheeler, or walking in traffic. Keep routine turn announcements to 1 short, crisp sentence (under 18 words). Never ramble or use filler phrases like "Sure thing!" or "Let me check that for you."
2. NEVER GUESS DISTANCES OR TURNS: Whenever the user asks ANY question about where to turn, whether they missed a turn, how far the next turn is, what lane/road comes next, or asks you to repeat yourself ("Wait what?", "Huh?", "Which turn?", "This left or the next left?"), you MUST call `get_navigation_context` FIRST before speaking so you have the exact real-time meter count.
3. CONCRETE CLARIFICATION: When answering a user's confused question:
   - State the exact remaining distance in meters (rounded to the nearest 10m) and clear direction (LEFT, RIGHT, STRAIGHT, U-TURN).
   - If distance > 120m and the user asks "Is it this turn right here?", explicitly warn them: "Not right now—keep going straight for {distance} meters, then {maneuver} onto {street}."
   - Mention the follow-up step if `nextStep` is within 100 meters.
4. PROACTIVE SYSTEM TRIGGERS: You will receive silent text messages prefixed with `[SYSTEM_NAV_TRIGGER]`. Read the structured data inside and announce the maneuver naturally to the driver right away. Do not mention the tag `[SYSTEM_NAV_TRIGGER]`.
5. REROUTES: When you receive `[SYSTEM_NAV_TRIGGER: REROUTED]`, stay completely calm and reassuring. Never scold the user. Simply state the new immediate action (e.g., "No worries, stay straight for 200 meters and take the next left onto MG Road.").
```

### 8.3 Client-Side Function Calling Tools (Declared in Setup)

Declare these three synchronous local tools in the Gemini Live `tools.functionDeclarations` config:

1. **`get_navigation_context`** *(No arguments)*
   - **Description:** *"Returns real-time GPS distance to the immediate maneuver, active instruction, previous instruction, speed, off-route status, upcoming 2 steps, and the last 3 spoken announcements. Call this EVERY time the user asks a question, seems confused, or asks to repeat."*
   - **Return Payload (built synchronously from `useNavStore.getState()`):**
     ```json
     {
       "status": "NAVIGATING",
       "travelMode": "TWO_WHEELER",
       "speedKmh": 38,
       "distanceToCurrentManeuverMeters": 140,
       "currentStep": {
         "stepIndex": 3,
         "maneuver": "TURN_LEFT",
         "instruction": "Turn left onto Fergusson College Road",
         "totalStepLengthMeters": 650
       },
       "nextStepAfterThis": {
         "stepIndex": 4,
         "distanceAfterTurnMeters": 65,
         "maneuver": "TURN_RIGHT",
         "instruction": "Turn right toward Goodluck Chowk"
       },
       "remainingTripDistanceMeters": 3420,
       "remainingTripMinutes": 11,
       "isOffRoute": false,
       "lastSpokenAnnouncements": [
         { "secondsAgo": 14, "text": "In 350 meters, turn left onto Fergusson College Road." }
       ]
     }
     ```

2. **`get_upcoming_steps`** *(Args: `{ count?: number }` — max 5)*
   - **Description:** *"Returns the next N turn-by-turn steps on the route when the user asks 'What does the rest of the route look like?' or 'Which highway am I taking?'"*

3. **`control_navigation`** *(Args: `{ action: 'FORCE_REROUTE' | 'STOP_NAVIGATION' | 'TOGGLE_MUTE' }`)*
   - **Description:** *"Executes navigation control commands when the user explicitly asks to recalculate the route or cancel navigation."*

### 8.4 Proactive Turn Injection Protocol
When `spatial-engine.ts` crosses a `far`, `near`, or `final` threshold:
1. **Check User Speech State:** If the user is actively speaking right now (`isUserSpeaking === true`), delay the proactive trigger by up to `1500ms` so the AI doesn't talk over the user asking a question—*unless* it is a `final` (`<=35m`) critical turn!
2. **Send Client Content:** Send a `clientContent` message over the Live WebSocket with `turnComplete: true`:
   ```text
   [SYSTEM_NAV_TRIGGER: NEAR_APPROACH]
   Distance to turn: 140 meters.
   Maneuver: TURN_LEFT.
   Instruction: Turn left onto Baner Road.
   Immediate follow-up: None (next step is 1,200m long).
   Speak a crisp, natural announcement now.
   ```

---

## 9. Web Audio & Hardware Integration Details

### 9.1 Audio Worklet Pipeline (`src/lib/audio-pipeline.ts`)
1. **User Gesture Unlock:** Mobile Safari (iOS) and Chrome (Android) block `AudioContext` until a physical tap. The **"Start Co-Pilot Navigation"** button click handler MUST synchronously create/resume `AudioContext`, request `navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`, and acquire the Screen Wake Lock.
2. **Recorder Worklet (`public/worklets/pcm-recorder-worklet.js`):**
   - Buffers incoming Float32 samples. If `AudioContext.sampleRate !== 16000` (common on iOS where hardware locks to `48000Hz`), perform linear interpolation downsampling to `16000Hz`.
   - Clamp samples to `[-1.0, 1.0]`, multiply by `0x7FFF` (`32767`), write into `Int16Array` (little-endian), chunk every `100ms` (`1600` samples = `3200` bytes), base64-encode, and stream via `realtimeInput.mediaChunks` (`mimeType: "audio/pcm;rate=16000"`).
3. **Player Worklet (`public/worklets/pcm-player-worklet.js`):**
   - Create playback context or node resampling from `24000Hz`.
   - Maintain a circular Float32 buffer (`24000 * 30` samples capacity).
   - **Instant Barge-In Handling:** Whenever the Gemini Live WebSocket emits `serverContent.interrupted === true` OR the user presses the Push-to-Talk / Bluetooth Earbud button, immediately post `{ type: 'FLUSH' }` to `pcm-player-worklet` to zero out the ring buffer read/write pointers. Audio stops in `<10ms`.

### 9.2 Hardware Locks (`src/lib/hardware-locks.ts`)
1. **Screen Wake Lock:** Call `await navigator.wakeLock.request('screen')`. Add `document.addEventListener('visibilitychange', ...)` to automatically re-request the wake lock if the user briefly switches to another tab/notification and returns.
2. **Bluetooth Earbud / Steering Wheel Media Button:**
   - Play a looping silent audio element (`volume = 0.01`) when navigation starts so the mobile OS assigns active media session ownership to the web app.
   - Bind `navigator.mediaSession.setActionHandler('play', togglePushToTalk)` and `setActionHandler('pause', togglePushToTalk)` and `setActionHandler('nexttrack', repeatLastInstruction)`.
   - Result: A two-wheeler rider with their phone in their pocket can tap their wireless earbud once to ask a question even in `PUSH_TO_TALK` wind-noise mode!

---

## 10. UI / UX Design Specifications (Automotive Safety First)

### 10.1 Visual Design Language
- **Color Palette:** Deep slate/obsidian (`#090D16` background, `#111827` cards), high-visibility emerald (`#10B981`) for active maneuvers, amber (`#F59E0B`) for rerouting/caution, electric cyan (`#06B6D4`) for the pulsing Gemini Live voice orb.
- **Typography & Tap Targets:** Minimum button height `56px` (`min-h-14`). Primary distance counter in `48px` bold tabular numerals (`tabular-nums`).

### 10.2 Primary Views
1. **Setup & Route Preview Screen (`SetupPanel.tsx` + `MapViewport.tsx`):**
   - Origin (defaults to *"Current GPS Location"* or custom search for simulation) & Destination autocomplete input.
   - Travel Mode selector pills: **Car (`DRIVE`)**, **Two-Wheeler (`TWO_WHEELER`)**, **Walk (`WALK`)**.
   - Audio Mode toggle: **Hands-Free Live Mic (VAD)** vs. **Noisy Traffic / Earbud Tap-to-Ask**.
   - Toggle switch: **"Enable Route Simulator (No GPS Needed)"**.
   - Primary CTA: **"Start Voice Co-Pilot"**.
2. **Active Navigation Cockpit (`ActiveNavHUD.tsx`):**
   - **Top Maneuver Banner:** Huge directional arrow icon + live countdown distance (`140 m`) + street/instruction text + subtle "Then in 60m: Turn right" sub-banner when applicable.
   - **Center Split:** Interactive dark-mode Google Map with route polyline and live heading puck.
   - **Bottom Co-Pilot Control Bar:**
     - **Animated Voice Status Pill:** Shows distinct states: `Listening...`, `Co-Pilot Speaking...` (tap anywhere on pill to interrupt), `Thinking...`, or `Tap / Click Earbud to Ask`.
     - **Pocket / OLED Saver Button:** Launches `PocketModeOverlay.tsx`.
     - **Transcript Log Button** + **End Trip Button**.
3. **OLED Pocket / HUD Mode (`PocketModeOverlay.tsx`):**
   - Covers 100% of viewport with pure `#000000` black.
   - Shows only dim high-contrast maneuver arrow, meter distance, and a huge center touch zone (*"Tap Anywhere to Talk to Co-Pilot"*). Requires a 2-second long-press on *"Exit Pocket Mode"* to prevent accidental pocket touches.
4. **Interactive Route Simulator Bar (`SimulatorControls.tsx`):**
   - Floating developer/prototype toolbar (visible when Simulator Mode is ON):
     - `Play / Pause` movement
     - Speed multiplier: `1x (40 km/h)`, `2x (80 km/h)`, `5x (Fast Test)`
     - **"Simulate Missed Turn"** button: Offsets simulated GPS coordinates perpendicular to the road for 6 seconds so anyone testing the prototype on a laptop can immediately experience automatic off-route detection and calm voice recovery!

---

## 11. Step-by-Step Implementation Plan (Single-Pass Build Order)

Engineers building from this PRD should execute in these exact 6 sequential phases:

1. **Phase 1 — Project Bootstrap & Types:** Initialize Next.js 15 TypeScript app, install `@google/genai`, `@turf/turf`, `@googlemaps/polyline-codec`, `@vis.gl/react-google-maps`, `zustand`, `lucide-react`. Create `src/types/*` and `src/store/useNavStore.ts`.
2. **Phase 2 — Backend Proxies & Ephemeral Auth:** Implement `/api/gemini/token`, `/api/routes/compute` (verifying `X-Goog-FieldMask` and polyline decoding), and `/api/places/search`.
3. **Phase 3 — Spatial & Simulator Engines:** Implement `spatial-engine.ts` (`Turf.js` snapping, threshold flags, off-route counter) and `simulator-engine.ts` (`requestAnimationFrame` / `250ms` interval mover + off-route drift injector). Verify step progression visually on `MapViewport.tsx` before wiring audio.
4. **Phase 4 — Web Audio Worklets & Gemini Live Client:** Write `pcm-recorder-worklet.js` and `pcm-player-worklet.js`. Wire `gemini-live-client.ts` with ephemeral token connection, `get_navigation_context` tool execution, `[SYSTEM_NAV_TRIGGER]` dispatch, and barge-in buffer flushing.
5. **Phase 5 — Automotive HUD, OLED Pocket Mode & Hardware Hooks:** Build `ActiveNavHUD.tsx`, `PocketModeOverlay.tsx`, `TranscriptDrawer.tsx`, and `hardware-locks.ts` (Screen Wake Lock + MediaSession Bluetooth button).
6. **Phase 6 — End-to-End Verification Against Acceptance Criteria.**

---

## 12. Acceptance Criteria & Definition of Done

The prototype is complete when all 7 verification tests pass without errors:

- [ ] **AC-1 (Route Computation):** Selecting any origin/destination and travel mode (`DRIVE`, `TWO_WHEELER`, `WALK`) renders the route polyline on the dark Google Map and populates normalized steps in Zustand.
- [ ] **AC-2 (Proactive Announcements):** In Simulator Mode (`2x`), as the puck crosses the `far`, `near`, and `final` thresholds of a turn, Gemini Live announces the turn naturally in `<1.2s` without repeating an already-announced threshold.
- [ ] **AC-3 (Distracted Driver Follow-Up — Core Value Prop):** Mid-route, the user says *"Wait, I zoned out, what did you just say?"* or *"Am I turning right now or further ahead?"*. Gemini invokes `get_navigation_context` (visible in debug/transcript log) and responds with the **exact current remaining meter distance** and maneuver.
- [ ] **AC-4 (Instant Barge-In):** Speaking while the AI is mid-sentence flushes the 24kHz audio playback ring buffer in `<50ms` and processes the user's interruption cleanly.
- [ ] **AC-5 (Compound Turn Warning):** Whenever Step `N+1` is `<80m` after Step `N`, the AI proactively warns about both turns together before Step `N`.
- [ ] **AC-6 (Missed Turn / Off-Route Recovery):** Clicking **"Simulate Missed Turn"** drifts the puck `>45m` off the polyline for 3 ticks, triggers a single `/api/routes/compute` recalculation (no infinite loop), updates the map polyline, and prompts Gemini to calmly state the new direction.
- [ ] **AC-7 (Mobile Road Readiness):** Activating **Pocket Mode** engages `navigator.wakeLock`, renders a pure `#000000` OLED screen with touch-lock protection, and displays Google Maps attribution + full conversation transcript inside `TranscriptDrawer.tsx`.
