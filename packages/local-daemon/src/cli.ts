#!/usr/bin/env node
import { startLocalDaemon } from './server.js';

const args = new Set(process.argv.slice(2));
const lanMode = args.has('--lan') || process.env.ORBIS_STUDIO_LAN === '1';
const bindHost = lanMode ? '0.0.0.0' : (process.env.ORBIS_STUDIO_HOST || '127.0.0.1');
const port = Number(process.env.ORBIS_STUDIO_PORT ?? 18420);
const token = process.env.ORBIS_STUDIO_TOKEN || 'orbis-dev-local-token';

const handle = await startLocalDaemon({ port, bindHost, sessionToken: token });
console.log(`[OrbisLoom Studio Daemon] Listening on ${handle.baseUrl} (bind=${bindHost})`);
console.log(`[OrbisLoom Studio Daemon] MCP HTTP Endpoint: ${handle.mcpHttpUrl}`);
console.log(`[OrbisLoom Studio Daemon] Session Token: ${handle.sessionToken}`);
if (lanMode) {
  const room = handle.collab.enableLanInvite();
  console.log(`[OrbisLoom Studio Daemon] LAN Room Active: ${room.lanUrls.join(', ')}`);
  console.log(`[OrbisLoom Studio Daemon] LAN Invite Token: ${room.inviteToken}`);
}

const shutdown = async () => {
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
