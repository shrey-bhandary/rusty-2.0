# Verification record

## Executed successfully

- `npm test`: 14/14 Node tests passed. Covers hardcoded phrase matching, exact requested hi greeting, JavaScript module MIME types, private pairing, unauthorized commands, bounds, sanitized state, reconnect ownership, expiration, Origin enforcement, payload limits, and pairing throttling.
- `npm audit --omit=dev`: zero known vulnerabilities reported.
- `node --check` passed for server.mjs, public/app.mjs, public/brain.mjs, public/sw.js.
- `BASE_URL=https://douglas-petroleum-geological-month.trycloudflare.com npm run test:browser`: passed in Chromium and WebKit. Two separate browser pages paired through the actual public HTTPS/WSS relay. Phone commands changed angry/sad expressions, requested a spoken hi reply, and changed volume. Recognition callbacks selected the love response. The real app timer emitted the bored reminder after an accelerated five minutes. Repeated quiet sessions did not exhaust microphone retries.
- PWA manifest and every install icon fetched successfully; service worker controlled the page and an offline reload rendered the app shell.
- Tablet 1180x820 and phone 390x844 layouts rendered in Chromium and WebKit without JavaScript errors or horizontal overflow. Face and phone screenshots were visually reviewed.
- Public `/`, `/control`, `/health`, `/app.mjs`, `/manifest.webmanifest`, `/sw.js`, and Apple icon all returned HTTP 200 with appropriate content types.

## Testing scope

The browser integration harness substitutes deterministic speech-recognition and speech-synthesis objects. This proves command flow, phrase selection, speech scheduling and retry logic, NOT acoustic recognition accuracy or audible speaker output. The live relay and actual browser UI are not mocked. Browser WebKit on Windows is not an iPad/iPadOS 17.5.1 emulator.

Still requires physical iPad verification:

- Microphone permission and service availability.
- Actual English speech recognition and voice output.
- Remote-requested speech after iPadOS user-activation rules.
- Safari Add to Home Screen and standalone launch.
- Wake lock behavior and all-day stability on iPadOS 17.5.1.
- Acoustic feedback in the actual enclosure.

## Reproduce

Start the app on port 4178, then run:

    npx playwright install chromium webkit
    npm test
    npm run test:browser
    BASE_URL=http://127.0.0.1:4178 npm run test:visual

`BASE_URL` can be the public HTTPS origin instead. Screenshots go to `artifacts/`.

## Microphone troubleshooting update

A user reported no responses despite the recognizer-started message in iPad Safari. That report does not yet identify whether actual audio or transcript events are arriving. Two independently reproduced lifecycle flaws were corrected: Start previously delayed the initial microphone request until after speech/timers, and Retry could return without restarting an already-active recognizer. Start now requests recognition directly from the tap; Restart replaces the old session directly from its tap. These changes are not proof that the original physical-device failure is resolved.

Local-only diagnostics now show browser audio/speech events, partial/final recognized words and raw recognition errors. Interim results are requested but only final results trigger replies. The service-worker cache version was bumped so installed clients can receive the fix. Regression checks in qa/microphone.mjs use a simulated recognizer and explicitly verify tap timing and active-session restart. Physical iPad retest remains required.

## Preview lifetime

https://douglas-petroleum-geological-month.trycloudflare.com

This is a temporary Cloudflare tunnel to a persistent local Node process on port 4178, not a permanent deployment. The PC, server, tunnel and internet connection must remain on. The permanent hosting route is described in README.md. No production hosting account/resource has been provisioned.
