/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { CookieOptions, Request } from 'express';
import { dbQuery, isDbConfigured } from './db.ts';

const STATE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const STATE_COOKIE_NAME = 'strava_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'corridas_strava_session';

function isCrossSitePreviewHost(req: Request): boolean {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  if (secFetchDest === 'iframe') return true;
  if (host.includes('.run.app') || origin.includes('.run.app')) return true;
  return false;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '').toLowerCase();
  if (proto.includes('https')) return true;
  const appUrl = getAppUrl();
  if (appUrl.startsWith('https://')) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
    if (!host.startsWith('localhost') && !host.startsWith('127.0.0.1')) return true;
  }
  return false;
}

/**
 * Uses SameSite=Lax on normal/mobile HTTPS origins (fixes iOS Safari ITP & PWA cookie drops),
 * and SameSite=None; Secure inside cross-site preview iframes (AI Studio).
 */
export function getCookieOptions(req: Request, maxAge?: number): CookieOptions {
  const crossSite = isCrossSitePreviewHost(req);
  const secure = crossSite ? true : isSecureRequest(req);
  return {
    httpOnly: true,
    secure,
    sameSite: crossSite ? 'none' : 'lax',
    path: '/',
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  };
}

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
}

function isPlaceholderHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower) return true;
  if (
    lower === 'my_app_url' ||
    lower === 'your_app_url' ||
    lower === 'app_url' ||
    lower === 'example.com' ||
    lower === 'your-domain.com' ||
    lower.includes('<') ||
    lower.includes('>') ||
    lower.includes(' ')
  ) {
    return true;
  }
  if (!isLocalHostname(lower) && !lower.includes('.')) {
    return true;
  }
  return false;
}

function parseSanitizedUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  const cleaned = stripWrappingQuotes(raw).replace(/\/+$/, '');
  if (!cleaned) return null;

  const withProtocol = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `${/^localhost(:\d+)?(\/|$)|^127\.0\.0\.1(:\d+)?(\/|$)/i.test(cleaned) ? 'http' : 'https'}://${cleaned}`;

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isPlaceholderHost(parsed.hostname)) return null;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname.endsWith('.run.app') || parsed.hostname.endsWith('.ai.studio'))
    ) {
      parsed.protocol = 'https:';
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getAppUrl(): string {
  const parsed = parseSanitizedUrl(process.env['APP_URL']);
  if (parsed) {
    return parsed.origin;
  }
  return 'http://localhost:3000';
}

function formatCallbackUri(parsed: URL): string {
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (!cleanPath || cleanPath === '/') {
    return `${parsed.origin}/api/strava/callback`;
  }
  return `${parsed.origin}${cleanPath}`;
}

function getRequestHostCandidates(req?: Request): string[] {
  if (!req) return [];
  const hosts: string[] = [];
  for (const headerVal of [req.headers.origin, req.headers.referer]) {
    if (typeof headerVal === 'string' && headerVal.trim()) {
      try {
        hosts.push(new URL(headerVal).hostname.toLowerCase());
      } catch {
        // Ignore malformed header
      }
    }
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (forwardedHost) hosts.push(forwardedHost);
  const directHost = String(req.headers.host || '')
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (directHost) hosts.push(directHost);
  return hosts;
}

export function getStravaRedirectUri(req?: Request): string {
  const appUrl = getAppUrl();
  const appParsed = parseSanitizedUrl(appUrl);
  const explicitParsed = parseSanitizedUrl(process.env['STRAVA_REDIRECT_URI']);

  const appCallbackUri = `${appUrl}/api/strava/callback`;
  let explicitCallbackUri: string | null = null;
  if (explicitParsed) {
    const explicitIsLocal = isLocalHostname(explicitParsed.hostname);
    const appIsPublicHttps = Boolean(
      appParsed && appParsed.protocol === 'https:' && !isLocalHostname(appParsed.hostname)
    );
    if (!explicitIsLocal || !appIsPublicHttps) {
      explicitCallbackUri = formatCallbackUri(explicitParsed);
    }
  }

  // Match strictly against server-configured origins (APP_URL or STRAVA_REDIRECT_URI)
  const requestHosts = getRequestHostCandidates(req);
  if (requestHosts.length > 0) {
    const appHostname = appParsed?.hostname.toLowerCase();
    const explicitHostname = explicitParsed?.hostname.toLowerCase();
    if (explicitCallbackUri && explicitHostname && requestHosts.includes(explicitHostname)) {
      return explicitCallbackUri;
    }
    if (appHostname && requestHosts.includes(appHostname)) {
      return appCallbackUri;
    }
  }

  return explicitCallbackUri || appCallbackUri;
}

export function getStravaCallbackDomain(req?: Request): string {
  try {
    return new URL(getStravaRedirectUri(req)).hostname;
  } catch {
    return 'localhost';
  }
}

export function getExplicitStravaCallbackDomain(): string | null {
  const explicitParsed = parseSanitizedUrl(process.env['STRAVA_REDIRECT_URI']);
  if (!explicitParsed || isLocalHostname(explicitParsed.hostname)) return null;
  return explicitParsed.hostname;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  req?: Request
): boolean {
  if (!originHeader) return false;
  let originParsed: URL;
  try {
    originParsed = new URL(originHeader);
  } catch {
    return false;
  }

  const allowed = new Set<string>();
  for (const raw of [
    getAppUrl(),
    process.env['APP_URL'],
    process.env['STRAVA_REDIRECT_URI'],
  ]) {
    const parsed = parseSanitizedUrl(raw);
    if (parsed) allowed.add(parsed.origin);
  }
  if (allowed.has(originParsed.origin)) return true;

  if (req) {
    const originHost = originParsed.host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    if (originHost && (originHost === forwardedHost || originHost === host)) {
      return true;
    }
  }

  return false;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export async function createOAuthState(
  userId?: string | null
): Promise<{ state: string; nonce: string }> {
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const stateHash = sha256Hex(state);
  const nonceHash = sha256Hex(nonce);
  const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString();

  await dbQuery('DELETE FROM oauth_states WHERE expires_at <= NOW()');
  await dbQuery(
    'INSERT INTO oauth_states (state_hash, nonce_hash, user_id, expires_at) VALUES ($1, $2, $3, $4)',
    [stateHash, nonceHash, userId || null, expiresAt]
  );

  return { state, nonce };
}

export async function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): Promise<{ valid: boolean; userId: string | null }> {
  if (!incomingState || !cookieNonce || !isDbConfigured()) {
    return { valid: false, userId: null };
  }
  const stateHash = sha256Hex(incomingState);

  const deleted = await dbQuery<{ nonce_hash: string; user_id: string | null; expired: boolean }>(
    `DELETE FROM oauth_states
     WHERE state_hash = $1
     RETURNING nonce_hash, user_id, (expires_at <= NOW()) AS expired`,
    [stateHash]
  );

  const row = deleted.rows[0];
  if (!row || row.expired) return { valid: false, userId: null };
  const valid = timingSafeEqualStr(row.nonce_hash, sha256Hex(cookieNonce));
  return { valid, userId: valid ? row.user_id || null : null };
}

export async function createDbSession(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await dbQuery('DELETE FROM sessions WHERE expires_at <= NOW()');
  await dbQuery(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, userId, expiresAt]
  );
  return rawToken;
}

export async function getSessionUserId(rawToken: string | undefined): Promise<string | null> {
  if (!rawToken || !isDbConfigured()) return null;
  const tokenHash = sha256Hex(rawToken);
  const result = await dbQuery<{ user_id: string }>(
    'SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1',
    [tokenHash]
  );
  return result.rows[0]?.user_id || null;
}

export async function deleteDbSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken || !isDbConfigured()) return;
  const tokenHash = sha256Hex(rawToken);
  await dbQuery('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
  reasonCode?: 'denied' | 'state' | 'config' | 'db' | 'token' | 'auth' | 'conflict'
): string {
  const payload = success
    ? { type: 'STRAVA_OAUTH_SUCCESS' }
    : { type: 'STRAVA_OAUTH_ERROR', error: errorMessage || 'Falha na autenticação com o Strava' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const title = success ? 'Strava conectado' : 'Erro na conexão com o Strava';
  const statusText = success
    ? 'Conta Strava conectada! Redirecionando para o app...'
    : 'Não foi possível conectar sua conta do Strava. Voltando ao app...';
  const safeReason = reasonCode && /^[a-z]+$/.test(reasonCode) ? `&reason=${reasonCode}` : '';
  const fallbackUrl = success ? '/?strava=connected' : `/?strava=error${safeReason}`;

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;padding:24px;text-align:center;">
    <div>
      <p style="font-size:15px;font-weight:700;margin:0 0 8px;">${title}</p>
      <p style="font-size:13px;color:#475569;margin:0;">${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          try {
            window.opener.postMessage(msg, window.location.origin);
            window.close();
            return;
          } catch (e) {}
        }
        window.location.replace('${fallbackUrl}');
      })();
    </script>
  </body>
</html>`;
}
