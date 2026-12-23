#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const envPath = path.join(root, ".env.offline");
const composeArgs = [
  "compose",
  "-f",
  "tools/config/compose.offline.yaml",
  "--project-directory",
  ".",
  "--env-file",
  ".env.offline",
];
const images = ["questrelay-offline-relay", "questrelay-offline-web"];
const keyNames = [
  "QUESTRELAY_PUBLISH_KEY",
  "QUESTRELAY_VIEW_KEY",
  "QUESTRELAY_ADMIN_KEY",
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function usage() {
  console.log(`Usage: node tools/scripts/offline.mjs <command> [options]

Commands:
  up      Create .env.offline if needed, build local images on first run, start the stack
  down    Stop the stack (room state is kept unless --volumes is passed)

Options:
  --lan-ip <ipv4>  Laptop LAN address reachable by the Quest (default: auto-detect or existing .env.offline)
  --port <port>    Host HTTP port for the web UI (default: 8080 or existing .env.offline)
  --build          Rebuild images even if they already exist (up)
  --volumes        Remove the room/admin state volume (down)
  -h, --help       Show this help`);
}

function parse(argv) {
  const options = {
    lanIp: undefined,
    port: undefined,
    build: false,
    volumes: false,
    help: false,
  };
  const positional = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--lan-ip") {
      const value = argv[++index];
      if (!value) fail("--lan-ip needs an IPv4 address");
      options.lanIp = value;
    } else if (arg === "--port") {
      const value = argv[++index];
      if (!value) fail("--port needs a port number");
      options.port = value;
    } else if (arg === "--build") {
      options.build = true;
    } else if (arg === "--volumes") {
      options.volumes = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("-")) {
      fail(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  const command = positional[0] ?? "up";
  if (positional.length > 1) fail(`Unexpected argument: ${positional[1]}`);
  return { command, options };
}

function readEnv(file) {
  const values = {};
  if (!fs.existsSync(file)) return values;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

function isPrivateLan(ip) {
  const [first, second] = ip.split(".").map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

function detectLanIp() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const entry of addresses ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const ip = entry.address;
      if (ip.startsWith("169.254.")) continue;
      let score = 0;
      if (isPrivateLan(ip)) score += 2;
      if (ip.startsWith("192.168.")) score += 1;
      if (/wi-?fi|wlan|ethernet|eth\d|wlp|en0/i.test(name)) score += 1;
      if (
        /vethernet|wsl|hyper-v|virtualbox|vmware|docker|loopback|tailscale|zerotier/i.test(
          name,
        )
      ) {
        score -= 2;
      }
      candidates.push({ ip, score });
    }
  }
  candidates.sort((left, right) => right.score - left.score);
  return candidates[0]?.ip ?? null;
}

function usableLanIp(ip) {
  return (
    net.isIPv4(ip) &&
    !ip.startsWith("127.") &&
    ip !== "0.0.0.0" &&
    ip !== "255.255.255.255"
  );
}

function newKey(used) {
  let key;
  do {
    key = randomBytes(32).toString("hex");
  } while (used.has(key));
  used.add(key);
  return key;
}

function ensureEnv(options) {
  const existing = readEnv(envPath);
  const localIps = new Set();
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const entry of addresses ?? []) {
      if (entry.family === "IPv4" && !entry.internal)
        localIps.add(entry.address);
    }
  }
  let lanIp = options.lanIp ?? process.env.QUESTRELAY_LAN_IP;
  if (!lanIp) {
    const stored = existing.QUESTRELAY_LAN_IP;
    lanIp = stored && localIps.has(stored) ? stored : detectLanIp();
    if (!lanIp) {
      fail("Could not detect a LAN IPv4 address; pass --lan-ip <laptop-ip>");
    }
  }
  if (!usableLanIp(lanIp)) fail(`Invalid LAN IPv4 address: ${lanIp}`);

  const portValue =
    options.port ??
    process.env.QUESTRELAY_HTTP_PORT ??
    existing.QUESTRELAY_HTTP_PORT ??
    "8080";
  const port = Number(portValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`Invalid HTTP port: ${portValue}`);
  }

  const output = {
    QUESTRELAY_LAN_IP: lanIp,
    QUESTRELAY_HTTP_PORT: String(port),
  };
  const used = new Set();
  for (const name of keyNames) {
    const current = existing[name];
    const valid =
      typeof current === "string" &&
      current.length >= 32 &&
      current.trim() === current &&
      !used.has(current);
    const value = valid ? current : newKey(used);
    used.add(value);
    output[name] = value;
  }
  for (const [name, value] of Object.entries(existing)) {
    if (!(name in output)) output[name] = value;
  }

  const text = `${Object.entries(output)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n")}\n`;
  const changed =
    !fs.existsSync(envPath) || fs.readFileSync(envPath, "utf8") !== text;
  if (changed) {
    fs.writeFileSync(envPath, text, { mode: 0o600 });
    try {
      fs.chmodSync(envPath, 0o600);
    } catch {
      /* Windows ACLs do not use POSIX modes */
    }
  }
  return { ...output };
}

function docker(args) {
  const result = spawnSync("docker", args, { cwd: root, stdio: "inherit" });
  if (result.error) fail(`Could not run Docker: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function imagesExist() {
  return (
    spawnSync("docker", ["image", "inspect", ...images], {
      cwd: root,
      stdio: "ignore",
    }).status === 0
  );
}

function up(options) {
  const env = ensureEnv(options);
  console.log(
    `Using LAN IP ${env.QUESTRELAY_LAN_IP} and HTTP port ${env.QUESTRELAY_HTTP_PORT}`,
  );
  if (options.build || !imagesExist()) {
    console.log(
      "Building local QuestRelay images (the first build needs internet access)...",
    );
    docker([...composeArgs, "build"]);
  }
  docker([...composeArgs, "up", "-d", "--wait"]);

  const port = env.QUESTRELAY_HTTP_PORT;
  const lanIp = env.QUESTRELAY_LAN_IP;
  console.log(`QuestRelay offline stack is running.

Laptop viewer:   http://localhost:${port}/
Laptop admin:    http://localhost:${port}/admin
Quest relay URL: ws://${lanIp}:8788/ws/relay   (debug Quest app)
Health probe:    http://${lanIp}:8788/health

Publisher key:   ${env.QUESTRELAY_PUBLISH_KEY}
Admin key:       ${env.QUESTRELAY_ADMIN_KEY}
Settings file:   ${envPath} (ignored by Git)

First run: open /admin, sign in with the admin key, set an access code or make
the room public, then open the room's /livestream/<id> link on this laptop.
The Quest app must be a debug build for ws:// on the LAN; a release build needs
a trusted wss:// URL.
`);
}

function down(options) {
  if (!fs.existsSync(envPath)) {
    console.log(
      "No .env.offline found; the offline stack has not been started.",
    );
    return;
  }
  docker([...composeArgs, "down", ...(options.volumes ? ["--volumes"] : [])]);
  console.log(
    options.volumes
      ? "Stopped the offline stack and removed its room state."
      : "Stopped the offline stack; room state is kept in the questrelay-offline_relay_data volume.",
  );
}

const { command, options } = parse(process.argv.slice(2));
if (options.help) {
  usage();
} else if (command === "up") {
  up(options);
} else if (command === "down") {
  down(options);
} else {
  usage();
  fail(`Unknown command: ${command}`);
}
