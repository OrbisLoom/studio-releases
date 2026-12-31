#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP proxy for OrbisLoom Studio.
 * Works out of the box with Antigravity (agy), Claude Code, and Codex CLI.
 * Automatically discovers the running local Studio daemon via ~/.orbisloom/daemon.json
 * (or ORBIS_DAEMON_URL) and forwards JSON-RPC 2.0 requests to /mcp.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

function discoverMcpUrl(): string {
  if (process.env.ORBIS_DAEMON_URL) {
    return `${process.env.ORBIS_DAEMON_URL.replace(/\/$/, '')}/mcp`;
  }
  const infoPath = path.join(os.homedir(), '.orbisloom', 'daemon.json');
  try {
    const raw = JSON.parse(fs.readFileSync(infoPath, 'utf8')) as { mcpHttpUrl?: string; port?: number };
    if (raw.mcpHttpUrl) return raw.mcpHttpUrl;
    if (raw.port) return `http://127.0.0.1:${raw.port}/mcp`;
  } catch {
    // fallback default port
  }
  return 'http://127.0.0.1:18420/mcp';
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req: { id?: string | number | null; method?: string };
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const mcpUrl = discoverMcpUrl();
  try {
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: trimmed,
    });
    if (res.status === 204) return;
    const text = await res.text();
    if (text.trim()) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err: unknown) {
    if (req.id === undefined) return;
    const msg = err instanceof Error ? err.message : String(err);
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: req.id ?? null,
        error: {
          code: -32000,
          message: `OrbisLoom Studio local daemon unreachable at ${mcpUrl} (${msg}). Launch OrbisLoom Studio Desktop or run "pnpm dev:daemon".`,
        },
      })}\n`,
    );
  }
});
