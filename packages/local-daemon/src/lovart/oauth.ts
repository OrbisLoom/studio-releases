import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { LovartAuthMode } from '@orbisloom/studio-protocol';

export const DEFAULT_OC_GATEWAY_BASE = 'https://design.optimisticat.top';
export const DEFAULT_LOVART_AUTHORIZE_URL = `${DEFAULT_OC_GATEWAY_BASE}/api/v2/gateway-oauth/start`;
export const DEFAULT_LOVART_TOKEN_URL = `${DEFAULT_OC_GATEWAY_BASE}/api/v2/gateway-oauth/callback`;
export const DEFAULT_LOVART_MCP_URL = `${DEFAULT_OC_GATEWAY_BASE}/api/v2/mcp`;
export const DEFAULT_LOVART_CLIENT_ID = 'codex-lovart';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface PersistedLovartCredentials {
  authMode: LovartAuthMode;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number; // Unix seconds
  accessKey?: string;
  secretKey?: string;
  projectId?: string;
  updatedAt?: string;
}

interface PendingPkceTx {
  codeVerifier: string;
  redirectUri: string;
  expiresAt: number;
}

function randBase64Url(nBytes: number): string {
  return crypto.randomBytes(nBytes).toString('base64url');
}

function pkceS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier, 'utf8').digest('base64url');
}

/**
 * Local Lovart OAuth 2.1 PKCE + AK:SK credential manager.
 * Stores user credentials strictly on local disk (~/.orbisloom/lovart-credentials.json)
 * with single-flight refresh_token locking to prevent rotation races.
 */
export class LovartAuthManager {
  private readonly credFile: string;
  private readonly authorizeUrl: string;
  private readonly tokenUrl: string;
  private readonly clientId: string;
  private readonly resource: string;

  private readonly pending = new Map<string, PendingPkceTx>();
  private cached: PersistedLovartCredentials | null = null;
  private refreshInFlight: Promise<PersistedLovartCredentials> | null = null;

  constructor(opts: {
    credFile: string;
    authorizeUrl?: string;
    tokenUrl?: string;
    clientId?: string;
    resource?: string;
  }) {
    this.credFile = opts.credFile;
    this.authorizeUrl = opts.authorizeUrl ?? DEFAULT_LOVART_AUTHORIZE_URL;
    this.tokenUrl = opts.tokenUrl ?? DEFAULT_LOVART_TOKEN_URL;
    this.clientId = opts.clientId ?? DEFAULT_LOVART_CLIENT_ID;
    this.resource = opts.resource ?? DEFAULT_LOVART_MCP_URL;
  }

  async load(): Promise<PersistedLovartCredentials> {
    if (this.cached) return this.cached;
    try {
      const raw = await fsp.readFile(this.credFile, 'utf8');
      const parsed = JSON.parse(raw) as PersistedLovartCredentials;
      this.cached = parsed;
      return parsed;
    } catch {
      const empty: PersistedLovartCredentials = { authMode: 'none' };
      this.cached = empty;
      return empty;
    }
  }

  async save(creds: PersistedLovartCredentials): Promise<void> {
    const next: PersistedLovartCredentials = {
      ...creds,
      updatedAt: new Date().toISOString(),
    };
    await fsp.mkdir(path.dirname(this.credFile), { recursive: true });
    const tmp = `${this.credFile}.tmp-${process.pid}-${Date.now()}`;
    await fsp.writeFile(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(tmp, this.credFile);
    this.cached = next;
  }

  async setAkSk(accessKey: string, secretKey: string, projectId?: string): Promise<PersistedLovartCredentials> {
    const prev = await this.load();
    const next: PersistedLovartCredentials = {
      authMode: 'aksk',
      accessKey: accessKey.trim(),
      secretKey: secretKey.trim(),
      projectId: projectId?.trim() || prev.projectId,
    };
    await this.save(next);
    return next;
  }

  async setProjectId(projectId: string): Promise<void> {
    const prev = await this.load();
    if (!projectId || prev.projectId === projectId) return;
    await this.save({ ...prev, projectId });
  }

  async disconnect(): Promise<void> {
    await this.save({ authMode: 'none' });
  }

  startOAuth(redirectUri: string): { authorizeUrl: string; state: string } {
    const now = Date.now();
    for (const [k, tx] of this.pending.entries()) {
      if (now > tx.expiresAt) this.pending.delete(k);
    }

    const codeVerifier = randBase64Url(32);
    const state = randBase64Url(24);
    this.pending.set(state, {
      codeVerifier,
      redirectUri,
      expiresAt: now + OAUTH_STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      code_challenge: pkceS256(codeVerifier),
      code_challenge_method: 'S256',
      state,
      resource: this.resource,
    });

    return {
      authorizeUrl: `${this.authorizeUrl}?${params.toString()}`,
      state,
    };
  }

  async exchangeCode(state: string, code: string): Promise<PersistedLovartCredentials> {
    const tx = this.pending.get(state);
    this.pending.delete(state);
    if (!tx || Date.now() > tx.expiresAt) {
      throw new Error('Lovart OAuth state is invalid or expired');
    }

    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: this.clientId,
      code,
      redirect_uri: tx.redirectUri,
      code_verifier: tx.codeVerifier,
      resource: this.resource,
    });

    const tokenResp = await this.postTokenForm(form);
    const prev = await this.load();
    const next: PersistedLovartCredentials = {
      authMode: 'oauth',
      accessToken: tokenResp.access_token,
      refreshToken: tokenResp.refresh_token || prev.refreshToken,
      expiresAt: Math.floor(Date.now() / 1000) + (tokenResp.expires_in ?? 3600),
      projectId: prev.projectId,
    };
    await this.save(next);
    return next;
  }

  async getBearerToken(forceRefresh = false): Promise<{ bearer: string; projectId?: string }> {
    const creds = await this.load();
    if (creds.authMode === 'aksk' && creds.accessKey && creds.secretKey) {
      return {
        bearer: `${creds.accessKey}:${creds.secretKey}`,
        projectId: creds.projectId,
      };
    }
    if (creds.authMode === 'oauth' && creds.accessToken) {
      const nowSec = Math.floor(Date.now() / 1000);
      const expiringSoon = creds.expiresAt ? creds.expiresAt - nowSec < 90 : false;
      if ((forceRefresh || expiringSoon) && creds.refreshToken) {
        const refreshed = await this.refreshSingleFlight();
        return {
          bearer: refreshed.accessToken!,
          projectId: refreshed.projectId,
        };
      }
      return {
        bearer: creds.accessToken,
        projectId: creds.projectId,
      };
    }

    // Prefer self-hosted OC Gateway API Key (cak_...) or OC_JWT
    const envOcKey = process.env.OC_API_KEY || process.env.OC_JWT;
    if (envOcKey) {
      return { bearer: envOcKey.trim(), projectId: creds.projectId };
    }

    // Optional env fallback for CI/local dev
    const envAk = process.env.LOVART_ACCESS_KEY || process.env.GEN2_ACCESS_KEY;
    const envSk = process.env.LOVART_SECRET_KEY || process.env.GEN2_SECRET_KEY;
    if (envAk && envSk) {
      return { bearer: `${envAk}:${envSk}`, projectId: creds.projectId };
    }

    throw new Error('OptimistiCAT Gateway (/api/v2/*) is not connected. Configure OC_API_KEY (cak_...) in Studio or .secrets.env.');
  }

  private async refreshSingleFlight(): Promise<PersistedLovartCredentials> {
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      const current = await this.load();
      if (!current.refreshToken) {
        throw new Error('Lovart OAuth refresh_token missing; please reconnect');
      }
      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.clientId,
        refresh_token: current.refreshToken,
        resource: this.resource,
      });
      const tokenResp = await this.postTokenForm(form);
      const next: PersistedLovartCredentials = {
        ...current,
        authMode: 'oauth',
        accessToken: tokenResp.access_token,
        refreshToken: tokenResp.refresh_token || current.refreshToken,
        expiresAt: Math.floor(Date.now() / 1000) + (tokenResp.expires_in ?? 3600),
      };
      await this.save(next);
      return next;
    })().finally(() => {
      this.refreshInFlight = null;
    });

    return this.refreshInFlight;
  }

  private async postTokenForm(form: URLSearchParams): Promise<{
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  }> {
    const res = await fetch(this.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Lovart OAuth token error (${res.status}): ${text.slice(0, 240)}`);
    }
    const data = JSON.parse(text) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(`Lovart OAuth rejected: ${data.error_description || data.error || text}`);
    }
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in,
    };
  }
}
