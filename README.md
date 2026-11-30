# Robot Face

An installable iPad-first robot face with hardcoded English speech and a paired phone control center. No AI API keys or accounts.

## Run

Requires Node.js 22 or newer.

    npm install
    npm test
    npm start

Open http://localhost:3000 on the computer for local testing. The robot is at `/`; the phone controller is at `/control`.

For an iPad, use HTTPS. A plain LAN HTTP address does not provide the secure context needed for reliable browser microphone access and service-worker installation.

Temporary HTTPS preview (keep both processes running). Use port 4178 if port 3000 is occupied. In Git Bash:

    PORT=4178 npm start
    cloudflared tunnel --url http://127.0.0.1:4178 --no-autoupdate

Open the returned HTTPS address on the iPad and the same address with `/control` on the phone. This can work across different networks. The random pairing code is a secret: only share it with trusted controllers. The tunnel URL is temporary, not permanent hosting. Your computer must stay awake and connected.

## iPad setup

1. Open the HTTPS robot URL in Safari.
2. Share → Add to Home Screen; launch the installed icon.
3. Keep the iPad landscape, powered and the app visible.
4. Tap Start robot and allow microphone access. Sound and microphone need a real local tap on the iPad; the phone cannot grant permission remotely.
5. Open settings on the face to see its pairing code. Open `/control` on a phone and enter the code.
6. If the screen sleeps despite the wake-lock request, use Settings → Display & Brightness → Auto-Lock → Never where available. Avoid covering the microphone with the robot enclosure.

## Important limits and privacy

- iPadOS Safari speech recognition is best-effort, not guaranteed 24/7. Screen locking, backgrounding, OS interruptions, permissions, networking and recognizer time limits can stop it.
- Recovery controls are provided, but an interrupted microphone may require another tap on the iPad.
- Speech recognition may depend on Apple's/browser provider's remote service. Hardcoded replies do NOT mean all speech recognition is offline. Check the device's speech/Siri settings if recognition is unavailable.
- No application audio uploads, recordings or transcript database are implemented. The relay carries control commands and robot status; the browser's recognition service has its own processing/privacy behavior.
- Speech output uses installed system voices. Availability and pronunciation vary by device.
- The face and cached app shell can work offline after an initial successful load. Remote control needs the relay connection; speech recognition may need internet access.
- Listening is paused during speech to reduce self-triggering; this is turn-taking, not simultaneous full-duplex conversation.
- Use this only with the knowledge and consent of people within microphone range. Keep the on-device listening indicator visible or readily accessible.

## Production hosting

The backend is a persistent Node.js WebSocket process with ephemeral pairing state. Use a Node-capable host behind HTTPS/WSS (for example a container/VPS or a suitable managed Node service). Configure WebSocket upgrade support and forward the original Host/Origin consistently. A server restart clears rooms, so re-pair controllers afterward.

Do NOT deploy this server unchanged to Vercel Functions, GitHub Pages or static-only hosting. Multi-instance hosting requires a shared state/pubsub backend or sticky routing; process memory does not coordinate instances. A permanent hosting account/resource is not provisioned by this source project.

Never place robot owner tokens in shareable links. Private pairing is lightweight access control, not a replacement for a hardened enterprise identity system. The code is a bearer secret.

## Testing

    npm test

For browser regression tests (speech APIs are deterministic test doubles):

    npx playwright install chromium webkit
    npm run test:browser

The default browser test target is `http://127.0.0.1:4178`. Start the server there, or set `BASE_URL` to the origin you want to test. To regenerate tablet and phone screenshots:

    BASE_URL=http://127.0.0.1:4178 npm run test:visual

See VERIFICATION.md for the executed checks and the physical-device testing gaps.

Node tests cover hardcoded response matching and relay behavior. Desktop browser emulation does not prove physical iPad microphone, Apple voice output, Home Screen wake lock or all-day stability. These require testing on the actual iPad (10th generation, iPadOS 17.5.1).
