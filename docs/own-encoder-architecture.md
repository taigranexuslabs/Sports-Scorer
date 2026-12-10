# Built-in RTMP Encoder Architecture

**Status:** Proposed architecture only; no encoder implementation is included in this document.

## Goal and scope

Make the mobile Sports-Scorer app a complete live-broadcasting client: capture video from the phone's camera and audio from its microphone, preview and composite the live score graphics, encode the finished audio/video, and publish it directly to YouTube or another RTMP/RTMPS destination using the user's ingest URL and stream key. The mobile broadcaster must not require OBS, PRISM, a separate camera app, a Browser Source, or a Sports-Scorer overlay server to send a live picture.

The first product is an encoder inside the existing Expo iOS/Android app. Desktop broadcasting is a separate product/workflow and may use a separate encoder; it is not a dependency or prerequisite for mobile streaming.

## Important distinction: overlay URL vs. direct RTMP

The current overlay URL is a **Browser Source for an optional desktop workflow**. A desktop encoder can open the URL, draw it over a camera source, encode the finished scene, and send that video to the platform. This is not the mobile broadcast path.

A direct mobile stream must include the phone's camera video and microphone audio as well as the scoreboard. The RTMP/RTMPS connection carries the already-encoded audio/video; the platform does not open Sports-Scorer's URL, access the phone camera, or composite graphics. The mobile app must capture, compose, encode, and publish the finished audio/video itself.

Keep the workflows separate:

1. **Mobile app:** phone camera + microphone + local score composition → native encoder in Sports-Scorer → RTMP(S).
2. **Desktop:** desktop capture/encoder → optional Browser Source graphics → RTMP(S). This may use a separate encoder and is outside the mobile pipeline.

## Recommended architecture

```mermaid
flowchart LR
  subgraph App["Sports-Scorer Expo app"]
    UI["Broadcast Control UI"]
    TS["DirectStreamService<br/>session, config, status"]
    Score["Scorer state + OverlaySnapshot"]
    Assets["Branding and logo assets"]
    UI --> TS
    Score --> TS
    Assets --> TS
  end

  subgraph Native["Native media pipeline — iOS / Android"]
    Capture["Camera capture"]
    AudioCapture["Microphone capture"]
    Composite["Video compositor<br/>camera frames + scoreboard"]
    VideoEncode["Hardware H.264 encoder"]
    AudioEncode["AAC encoder"]
    Mux["FLV / RTMP packetization"]
    Capture --> Composite --> VideoEncode --> Mux
    AudioCapture --> AudioEncode --> Mux
  end

  TS -->|"small config, snapshots, start/stop"| Composite
  Mux -->|"RTMPS preferred"| Ingest["YouTube or custom platform ingest"]
  Native -->|"status, errors, stream health"| TS
  TS --> UI

  subgraph Desktop["Optional, separate desktop workflow"]
    DesktopCapture["Desktop capture + separate encoder"]
    Page["Optional Browser Source graphics"]
    DesktopCapture --> Page -->|"RTMP(S)"| Ingest
  end

  Backend["Optional score sync / overlay backend"]
  Score -. "optional sync; not required to compose or publish mobile video" .-> Backend
```

### Main components

| Component | Responsibility |
| --- | --- |
| `BroadcastControlScreen` | Provides a distinct **Go live from this phone** flow. Any desktop-encoder controls remain a separate optional workflow. |
| `DirectStreamPanel` | Destination URL/key setup, camera/mic permissions, live camera preview, camera selection, quality selection, start/stop, and stream-health UI. |
| `DirectStreamService` (TypeScript) | Validates destination settings, owns the session state machine, forwards local score/branding changes, and translates native events into UI state. It never handles video frames. |
| Expo native module | A narrow Swift/Kotlin API for preview, start, stop, camera/audio selection, overlay updates, and status events. It owns the long-running media resources. |
| Native capture and compositor | Captures camera and microphone and combines each camera frame with a local rendering of the current scoreboard, match logo, team logos, and sponsor graphics. |
| Native encoder and RTMP transport | Uses hardware video encoding where available, audio encoding, muxing, reconnect handling, and RTMP/RTMPS delivery. |
| Existing overlay backend | May continue supporting optional score sync and the separate desktop Browser Source. It is not required in the mobile video, composition, or publishing path. |

Keep the media plane native: camera frames, audio buffers, and encoded packets must not cross the React Native JavaScript boundary. JavaScript sends configuration and the latest small score snapshot only; native code reports lifecycle and health events.

## Data flow and wiring

1. The scorer chooses **Go live from this phone**, selects a destination, and enters its RTMP/RTMPS server URL and stream key. YouTube users create or select a live stream in YouTube Live Control Room first; the MVP does not create platform events through OAuth. The mobile broadcast itself does not require opening another encoder app.
2. The app requests camera and microphone permissions, opens the camera and microphone directly, and shows a local camera preview. The scorer checks framing and audio before going live. The app validates the endpoint protocol and keeps the stream key on the device.
3. The scorer's current on-device state is converted with `createOverlaySnapshot` from [`src/services/overlay.ts`](../src/services/overlay.ts). The TypeScript service sends the current snapshot and branding to the native compositor. Updates are sent when score or branding changes, not on every video frame. Scoring and graphics composition must continue locally if the overlay-session backend is unavailable.
4. The native compositor draws the camera feed and selected Sports-Scorer overlay layout into each outgoing video frame. Branding images are resolved and cached on-device before publishing; the live composition must not fetch the public overlay URL or depend on the overlay server.
5. Native code encodes the composited camera video and microphone audio, muxes them, and publishes the finished live stream directly to the configured platform ingest URL using the stream key.
6. Native status events update the UI with states such as connecting, live, reconnecting, and stopped, plus bitrate, dropped frames, and connection errors. The app is the broadcaster; the destination platform is the only external service in the mobile media path.
7. On stop, the app stops publication, releases camera/microphone/encoder resources, clears in-memory credentials, and returns to preview/idle.

### Proposed TypeScript/native contract

Keep the public API small and asynchronous. Exact names are implementation details.

```ts
type StreamConfig = {
  ingestUrl: string;
  streamKey: string;
  video: { width: number; height: number; fps: number; bitrate: number };
  audio: { bitrate: number; sampleRate: number };
};

interface NativeLiveEncoder {
  preparePreview(): Promise<void>;
  start(config: StreamConfig, initialOverlay: OverlaySnapshot): Promise<void>;
  updateOverlay(snapshot: OverlaySnapshot): void;
  stop(): Promise<void>;
  addListener(event: 'status' | 'stats' | 'error', listener: (event: unknown) => void): Subscription;
}
```

Do not expose a JavaScript API that accepts raw frames or audio buffers. Normalize native errors into typed error codes before showing them in the app.

## Media and overlay composition

### Video pipeline

```text
Camera capture ─┐
                ├─> Native compositor ─> H.264 encoder ─┐
Score graphics ─┘                                       ├─> RTMP mux/transport ─> platform ingest
Microphone ───────────────> AAC encoder ────────────────┘
```

- Start with one rear-camera source and one microphone source. Multi-camera switching, screen capture, replay, and remote guests are later features.
- Use a hardware H.264 encoder where supported. Add codec and device capability checks instead of assuming every device supports the selected profile.
- Prefer RTMPS whenever the selected platform provides it. YouTube documents RTMP/RTMPS, H.264, AAC/MP3, CBR, and a recommended two-second keyframe interval (not exceeding four seconds).
- Make output quality selectable and validate the user's upload bandwidth before going live. YouTube's current H.264 guidance lists 720p30 at 3 Mbps minimum and 8 Mbps recommended; these are platform targets, not a guarantee that a mobile connection can sustain them.
- Keep the initial frame size and frame rate conservative, expose quality presets, and monitor encoder load, dropped frames, thermal state, and network throughput.

### Scoreboard rendering

The direct encoder should render a native scoreboard layer from the same `OverlaySnapshot` and branding data that currently drives the Browser Source. This avoids dependence on the overlay server, bearer URL, polling interval, or network availability for graphics composition. The camera feed is the underlying live video, not an optional or externally supplied source. The mobile app must be able to score, preview, composite, and publish from one installed app.

The renderer should support the six existing layout keys and keep design tokens shared or checked against the Browser Source. Logo images should be loaded once and cached in native memory; score text updates should not reload assets. The composition canvas must support landscape output and safe margins, with the match identity at the top left and the compact score bar near the bottom.

Do not try to record a hidden WebView as the first implementation. WebView surface capture, transparency, frame synchronization, and device-specific behavior add risk. A native renderer is the recommended MVP; an embedded WebView can be reconsidered only if parity becomes too costly and a physical-device spike proves it reliable.

## Destination and credential handling

### MVP destinations

- **YouTube:** user provides the ingest URL and stream key from YouTube Live Control Room. Prefer the secure RTMPS endpoint when provided.
- **Custom RTMP:** user supplies an RTMP/RTMPS URL and key for another service that accepts encoder input.
- **Later:** add provider-specific account linking and event creation only after a separate OAuth/API design and platform review.

### Security requirements

- Store keys only in OS-backed secure storage (iOS Keychain / Android Keystore through an appropriate secure-storage implementation). Never put them in AsyncStorage, the overlay URL, analytics, crash reports, or logs.
- Keep the key out of server requests. The mobile encoder connects directly to the destination; the current backend may support optional score synchronization and separate desktop Browser Source assets, but is not in the mobile publishing path.
- Mask the key in forms and errors. Do not include it in diagnostic reports or copy/share actions.
- Validate URL scheme and host, reject credentials embedded in URL user-info, and avoid logging full ingest URLs if they contain sensitive query parameters.
- Explain to users that a stream key is equivalent to a publishing credential. Provide replace/delete controls and clear saved credentials on request.

## Stream lifecycle

```text
idle
  -> requesting-permissions
  -> preview-ready
  -> connecting
  -> live
  -> reconnecting -> live
  -> stopping -> idle
```

Any state may transition to `error`; the user can retry or return to preview. The UI must distinguish a locally ready preview from a platform-accepted live stream. Do not display **LIVE** until the native transport reports a successful publish state.

For the first release, keep the app in the foreground while streaming and warn before leaving the screen. Background continuation, screen lock behavior, phone calls, audio-route changes, and OS foreground/background service requirements need device-specific testing and a separate product decision.

## Expo and native build approach

The repository currently uses Expo `~58.1.2`. A native RTMP/camera pipeline is not an Expo Go-only feature. Implement it as either a verified native library with the needed support or a local Expo Module exposing Swift and Kotlin code.

Use Expo's config-plugin and Continuous Native Generation approach for permissions and native configuration. Do not hand-edit generated `ios/` or `android/` directories. Changes involving native code/configuration require a development build and a rebuild; OTA JavaScript updates cannot add native encoder capabilities to an installed binary.

Before selecting a third-party encoder library, run a small Android and iOS spike to verify:

- compatibility with this Expo SDK / React Native version and the New Architecture;
- support for camera + microphone input, the required RTMP/RTMPS modes, reconnection, and native preview;
- supported device codecs, license obligations, maintenance health, and production distribution terms;
- performance and thermal behavior on real lower- and mid-range phones.

Do not choose a package or license in advance of this spike. Avoid hand-writing the RTMP protocol or a codec pipeline for the MVP unless no maintained library meets the requirements.

## Implementation phases

1. **Feasibility spike:** test a candidate native encoder on physical iOS and Android devices against a local RTMP test receiver, then an unlisted YouTube stream. Measure start time, latency, dropped frames, heat, battery use, and reconnect behavior. Decide the initial platform/quality target.
2. **Native session skeleton:** add the Expo module and config plugin, permissions, preview, explicit session states, typed events, and deterministic resource cleanup. No public credentials in this phase.
3. **Direct RTMP publish:** add YouTube/manual custom destination configuration, secure key storage, connection validation, native encode/mux/publish, start/stop, and status reporting.
4. **Overlay composition:** feed `OverlaySnapshot` updates into the native renderer; add the match/team/sponsor graphics and verify all six layouts, logo loading, and score changes.
5. **Hardening:** add bandwidth presets, backoff/reconnect, network changes, audio routing, orientation handling, error guidance, privacy checks, and device compatibility tests.
6. **Release readiness:** test unlisted/private events first, confirm store disclosures and native permissions, review third-party licenses, and document supported devices and destinations.

## Test and acceptance checklist

- Unit-test destination URL validation, secret redaction, state transitions, and configuration persistence rules.
- Native integration-test preview, camera/mic permissions, stop/cleanup, reconnect, orientation, and encoder errors on real devices.
- Verify that the score/branding layer uses the latest snapshot and remains visible through network loss to the score backend.
- Stream a private/unlisted test to YouTube and inspect platform stream health, audio/video sync, resolution, keyframe cadence, and bitrate.
- Test Wi-Fi/cellular transitions, low upload bandwidth, incoming calls, app backgrounding, device heat, and low battery.
- Confirm saved keys never appear in AsyncStorage, backend files, overlay URLs, logs, or crash output.
- Confirm mobile streaming works with no OBS/PRISM installation, Browser Source, or overlay-server availability.
- Keep any desktop encoder workflow independent; it must not be a prerequisite for the mobile app.

## Known risks and open decisions

- Select and license the native encoder only after the feasibility spike.
- Confirm whether the initial release must ship on both iOS and Android or can launch on one platform first.
- Decide whether streaming must continue with the screen locked or the app backgrounded; the proposal defaults to foreground-only.
- Define supported quality presets and minimum upload headroom per platform and target service.
- Decide whether non-YouTube destinations use a generic RTMP form only or need provider-specific profiles.
- A standalone desktop encoder is not covered by the mobile native pipeline. Desktop can continue using a separate encoder workflow; it must not be coupled to mobile broadcast implementation.

## Existing project wiring

- Score and branding model: [`src/services/overlay.ts`](../src/services/overlay.ts)
- Existing external encoder controls and overlay-session lifecycle: [`src/screens/BroadcastControlScreen.tsx`](../src/screens/BroadcastControlScreen.tsx)
- Existing OBS WebSocket remote-control client: [`src/services/obsRemote.ts`](../src/services/obsRemote.ts)
- Existing overlay Browser Source: [`apps/overlay/index.html`](../apps/overlay/index.html)
- Local overlay session and asset API: [`server/server.mjs`](../server/server.mjs)

## References

- [Expo SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/)
- [Expo development builds](https://docs.expo.dev/develop/development-builds/introduction.md)
- [Expo config plugins](https://docs.expo.dev/config-plugins/introduction.md)
- [Expo Modules API](https://docs.expo.dev/modules/overview.md)
- [YouTube: Create a live stream with an encoder](https://support.google.com/youtube/answer/2907883?hl=en)
- [YouTube: Live encoder settings, bitrates, and resolutions](https://support.google.com/youtube/answer/2853702?hl=en)
