# Run QuestRelay offline on a LAN

QuestRelay can run on one laptop with no internet at runtime. The laptop runs the relay and web containers through Docker Compose, a router provides Wi-Fi, and a Quest runs the debug companion app. This is a local test setup, not a production deployment.

```text
Quest (debug app) --ws://LAPTOP_IP:8788/ws/relay--> laptop relay
Laptop browser --http://localhost:8080--> Caddy --> relay
Laptop browser <--WebRTC UDP/TCP 44444, announced LAPTOP_IP--> relay
```

The laptop, router and Quest must be on the same LAN. Both containers run on the laptop.

## Quick start

All commands below run from the repository root. The `node` helper works in PowerShell, Windows Terminal, macOS and Linux shells.

### 1. Get the branch

```bash
git clone https://github.com/uqrealitylabs/questrelay.git
cd questrelay
git checkout feat/offline-local-compose
```

If the repository is already cloned, run `git fetch` and `git checkout feat/offline-local-compose` inside it.

### 2. Install the prerequisites once while online

- Docker Engine with Compose v2, or Docker Desktop on Windows/macOS. Start it once and make sure `docker compose version` works.
- Node.js 22 or newer for the helper script.
- To build the Quest debug APK: JDK 17, Gradle 9.6, Android SDK platform 35, Android build-tools 36.0.0, and ADB. On the Quest, enable **Developer Mode** and USB debugging.

### 3. Prepare images and the Quest app once while online

The first build downloads base images, npm packages and Rust crates. Do this while the laptop still has internet:

```bash
node tools/scripts/offline.mjs up
```

This builds the local images and starts the stack once so you can confirm it works. You can stop it again with `node tools/scripts/offline.mjs down`; the images and state volume stay on the laptop.

Build and install the debug Quest app once over USB (the release app cannot connect over plain LAN `ws://`):

```bash
gradle -p quest/app :app:testDebugUnitTest :app:assembleDebug
adb install -r quest/app/app/build/outputs/apk/debug/app-debug.apk
```

After this preparation, running the stack needs no internet. If the images are already built, `node tools/scripts/offline.mjs up` does not rebuild them. The web app does not load external CDN assets at runtime.

### 4. Start the offline stack

1. Connect the laptop and Quest to the same router network. The router may have no internet connection.
2. Start Docker (Docker Desktop or Docker Engine).
3. From the repository root run:

   ```bash
   node tools/scripts/offline.mjs up
   ```

The helper detects the laptop's LAN IPv4 address, writes `.env.offline` (ignored by Git, mode `0600`) with three random keys, starts `relay` and `web`, and prints:

- the laptop viewer URL (`http://localhost:8080/`)
- the admin URL (`http://localhost:8080/admin`)
- the Quest relay URL (`ws://LAPTOP_IP:8788/ws/relay`)
- the publisher key and admin key

If it chose the wrong interface, pass the laptop's Wi-Fi/Ethernet IPv4 address explicitly:

```bash
node tools/scripts/offline.mjs up --lan-ip 192.168.1.50
```

If port 8080 is already in use:

```bash
node tools/scripts/offline.mjs up --port 8090
```

The helper reuses the existing keys in `.env.offline`. If the saved LAN IP is no longer assigned to this laptop, it picks the current LAN address automatically; pass `--lan-ip` to override it.

### 5. Configure the room and connect the Quest

1. On the laptop open `http://localhost:8080/admin` and sign in with the admin key printed by the helper. Passkeys are disabled on plain HTTP, so use the admin key.
2. Open the settings gear, choose **Room defaults**, set **Who can watch** to **Anyone with the link** (or set a 10–64 character access code for a private room), and save. Copy the room link, for example `http://localhost:8080/livestream/<id>`.
3. On the Quest debug app open **Settings** and set:
   - **Relay URL**: `ws://LAPTOP_IP:8788/ws/relay`
   - **Publisher key**: the key printed by the helper
   - **Headset name**: any name (for example `quest-3`)

   Tap **Save settings** and **Test relay**; it should report the relay is healthy. On **Live** tap **Start sharing** and approve the Quest's audio and screen capture prompts.
4. On the laptop open the room link, click **Watch all** (or the headset's **Watch stream**), then click **Sound on** because browsers require a click before playing audio. The admin **Headsets** panel should list the Quest as packets start arriving.

### 6. Stop, restart and reset

- Stop while keeping room state: `node tools/scripts/offline.mjs down`. State stays in the `questrelay-offline_relay_data` volume.
- Stop and remove room state: `node tools/scripts/offline.mjs down --volumes`.
- Restart later without internet: start Docker, then run `node tools/scripts/offline.mjs up`. Existing images are reused, so no internet is needed.
- Follow logs:

  ```bash
  docker compose -f tools/config/compose.offline.yaml --project-directory . --env-file .env.offline logs -f relay
  ```

## Firewall

Allow these inbound ports on the laptop's private/home network:

- TCP 8080 — web UI and API/WebSocket proxy
- TCP 8788 — Quest signalling and health check
- UDP and TCP 44444 — WebRTC media from relay to browser

On Windows, allow Docker Desktop or these ports through Windows Defender Firewall for private networks, for example from an elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "QuestRelay offline TCP" -Direction Inbound -Profile Private -Protocol TCP -LocalPort 8080,8788,44444 -Action Allow
New-NetFirewallRule -DisplayName "QuestRelay offline UDP" -Direction Inbound -Profile Private -Protocol UDP -LocalPort 44444 -Action Allow
```

On the router, turn off AP/client isolation if it is enabled so the Quest can reach the laptop. If the Quest warns that the Wi-Fi has no internet, keep the connection active.

The primary viewer path is the laptop browser on `http://localhost:8080` (`localhost` counts as a secure context for browser APIs). Opening `http://LAPTOP_IP:8080` from another device is not a secure context; clipboard and some other browser features may be unavailable.

## Manual Compose commands

If you prefer not to use the Node helper, create the environment file manually:

```bash
cp tools/config/.env.offline.example .env.offline
```

Edit `.env.offline` and set `QUESTRELAY_LAN_IP` to the laptop's LAN IPv4 address plus three different keys of at least 32 characters (for example `openssl rand -hex 32` for each). Then start the stack:

```bash
docker compose -f tools/config/compose.offline.yaml --project-directory . --env-file .env.offline up -d --build --wait
```

Use `--build` for the first build; on later offline runs omit it and use `up -d --wait`.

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
