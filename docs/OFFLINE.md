# Test offline on a LAN

QuestRelay can run on one laptop with no internet at runtime. The laptop runs the relay and web containers through Docker Compose, a router provides Wi-Fi, and a Quest runs the debug companion app. This is a local test setup, not a production deployment.

```text
Quest (debug app) --ws://LAPTOP_IP:8788/ws/relay--> laptop relay
Laptop browser --http://localhost:8080--> Caddy --> relay
Laptop browser <--WebRTC UDP/TCP 44444, announced LAPTOP_IP--> relay
```

The laptop, router and Quest must be on the same LAN. Both containers run on the laptop.

## Before you start

- Docker Engine with Compose v2 (Docker Desktop on Windows or macOS), installed and able to start.
- Node.js 22+ for the helper script, or use the manual Compose commands below.
- The debug Quest APK built from this branch (or later) and installed once over ADB:

  ```bash
  gradle -p quest/app :app:testDebugUnitTest :app:assembleDebug
  adb install -r quest/app/app/build/outputs/apk/debug/app-debug.apk
  ```

  Debug builds accept `ws://` relay URLs on `localhost` and private LAN IPv4 addresses. Release builds remain `wss://`-only.
- The laptop and Quest on the same router subnet. Turn off AP/client isolation on the router if it is enabled. If the Quest warns that the Wi-Fi has no internet, keep the connection active.
- The **first** build needs internet access to pull base images, npm packages and Rust crates. Once the local images are built and the containers exist, running the stack needs no internet. The web app does not load external CDN assets at runtime.

## Start the stack

From the repository root:

```bash
node tools/scripts/offline.mjs up
```

The helper:

- detects the laptop's LAN IPv4 address (preferring real 192.168/10/172.16–31 interfaces) and writes `.env.offline` (ignored by Git, mode `0600`) with three random keys;
- builds the local `questrelay-offline-relay` and `questrelay-offline-web` images on first run, then starts `relay` and `web`;
- prints the viewer/admin URLs, Quest relay URL, publisher key and admin key.

If the wrong interface was detected, pass `--lan-ip 192.168.1.50`. If port 8080 is busy, pass `--port 8090`.

To run Compose directly instead:

```bash
cp tools/config/.env.offline.example .env.offline
# fill QUESTRELAY_LAN_IP and the three keys (openssl rand -hex 32)
docker compose -f tools/config/compose.offline.yaml --project-directory . --env-file .env.offline up -d --build --wait
```

## Configure the room and connect the Quest

1. On the laptop open `http://localhost:8080/admin` and sign in with the admin key printed by the helper.
2. Open the settings gear, choose **Room defaults**, set **Who can watch** to **Anyone with the link** (or set a 10–64 character access code for a private room), and save. Copy the room link, for example `http://localhost:8080/livestream/<id>`.
3. On the Quest debug app open **Settings** and set:
   - **Relay URL**: `ws://LAPTOP_IP:8788/ws/relay`
   - **Publisher key**: the key printed by the helper
   - **Headset name**: any name (for example `quest-3`)

   Tap **Save settings** and **Test relay**; it should report the relay is healthy. On **Live** tap **Start sharing** and approve the Quest's audio and screen capture prompts.
4. On the laptop open the room link, click **Watch all** (or the headset's **Watch stream**), then click **Sound on** because browsers require a click before playing audio. The admin **Headsets** panel should list the Quest as packets start arriving.

### Firewall

Allow these inbound ports on the laptop's private/home network:

- TCP 8080 — web UI and API/WebSocket proxy
- TCP 8788 — Quest signalling and health check
- UDP and TCP 44444 — WebRTC media from relay to browser

On Windows, allow Docker Desktop or these ports through Windows Defender Firewall for private networks.

The primary viewer path is the laptop browser on `http://localhost:8080` (`localhost` counts as a secure context for browser APIs). Opening `http://LAPTOP_IP:8080` from another device is not a secure context; clipboard and some other browser features may be unavailable.

## Stop, restart and reset

- Stop while keeping room state: `node tools/scripts/offline.mjs down`. State stays in the `questrelay-offline_relay_data` volume.
- Stop and remove room state: `node tools/scripts/offline.mjs down --volumes`.
- Restart later without internet: start Docker, then run `node tools/scripts/offline.mjs up`. If the images already exist the helper does not rebuild; pass `--lan-ip` if the laptop's IP changed.
- Inspect logs:

  ```bash
  docker compose -f tools/config/compose.offline.yaml --project-directory . --env-file .env.offline logs -f relay
  ```

## Alternative: USB ADB with an existing debug APK

An existing debug APK (without the LAN `ws://` change) accepts `ws://127.0.0.1:8788/ws/relay` through `adb reverse`. The offline stack still works for the laptop viewer:

```bash
adb reverse tcp:8788 tcp:8788
```

Set the Quest relay URL to `ws://127.0.0.1:8788/ws/relay` and use the same publisher key. This needs the USB/ADB connection kept active, but avoids rebuilding the Quest app.

## Limits and security

- This mode has no TLS. The admin/publisher keys, API/signalling traffic and media control travel in cleartext over the LAN. Use it only on a trusted, isolated Wi-Fi network, never a shared or public network. Release deployments keep HTTPS/WSS.
- Passkeys are disabled because the stack is served over plain HTTP; sign in with the admin key.
- There is no internet viewer path and no TURN service. For remote or restrictive networks use the [deployment guide](DEPLOY.md).
- The stack still has one relay worker and local JSON state. The configured headset/viewer limits are admission limits, not tested capacity. Audible game audio, sync, multiple headsets and glass-to-glass latency still need real-device validation, as described in the [architecture notes](ARCHITECTURE.md).
