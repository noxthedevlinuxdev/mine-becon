// Shared helpers for Cloudflare Pages Functions. Runs on Workers, so no Node APIs.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_COOKIE = 'minebeacon_session';
const CSRF_COOKIE = 'minebeacon_csrf';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

let jwksCache = { keys: [], fetchedAt: 0 };

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export function jsonError(status, message) {
  return json({ ok: false, error: message }, status);
}

export function allowedOrigin(request, env) {
  const configured = String(env.SITE_ORIGIN || '').trim().replace(/\/$/, '');
  return configured || new URL(request.url).origin;
}

export function withCors(response, request, env) {
  const origin = request.headers.get('Origin');
  response.headers.set('Vary', 'Origin');
  if (origin && origin === allowedOrigin(request, env)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }
  return response;
}

export function preflight(request, env) {
  const response = new Response(null, { status: 204 });
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
  response.headers.set('Access-Control-Max-Age', '86400');
  return withCors(response, request, env);
}

export function rejectForeignOrigin(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== allowedOrigin(request, env)) return jsonError(403, 'Origin not allowed.');
  return null;
}

export async function readJson(request, maxLength = 16384) {
  const text = await request.text();
  if (text.length > maxLength) throw new Error('Request body is too large.');
  return text ? JSON.parse(text) : {};
}

export function normalizeAddress(input) {
  const value = String(input || '').trim().toLowerCase();
  if (value.length > 253 || /[\s/<>@?#]/.test(value)) return '';
  const match = value.match(/^([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?$/);
  if (!match || match[1].includes('..') || match[1].split('.').some(label => !label || label.startsWith('-') || label.endsWith('-'))) return '';
  const port = match[2] ? Number(match[2]) : null;
  if (port !== null && (port < 1 || port > 65535)) return '';
  return port ? `${match[1]}:${port}` : match[1];
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function addressKey(address) {
  return sha256Hex(normalizeAddress(address));
}

function base64urlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(value) {
  const base64 = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function cookieSettings(request, env, httpOnly) {
  const apiOrigin = new URL(request.url).origin;
  const crossSite = allowedOrigin(request, env) !== apiOrigin;
  const secure = crossSite || new URL(request.url).protocol === 'https:';
  const attributes = [`Path=/`, `Max-Age=${SESSION_TTL_SECONDS}`, `SameSite=${crossSite ? 'None' : 'Lax'}`, secure ? 'Secure' : '', httpOnly ? 'HttpOnly' : ''].filter(Boolean);
  return attributes.join('; ');
}

export function sessionCookieHeaders(request, env, token, csrf) {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieSettings(request, env, true)}`,
    `${CSRF_COOKIE}=${encodeURIComponent(csrf)}; ${cookieSettings(request, env, false)}`
  ];
}

export function clearedCookieHeaders(request, env) {
  return [
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`,
    `${CSRF_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
  ];
}

export async function issueSession(env, userId) {
  const secret = String(env.SESSION_SECRET || '');
  if (secret.length < 16) throw new Error('SESSION_SECRET is not configured on the API host.');
  const payload = { sub: String(userId), exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  const body = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const signature = base64urlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body))));
  const csrf = base64urlEncode(crypto.getRandomValues(new Uint8Array(24)));
  return { token: `${body}.${signature}`, csrf };
}

export async function sessionUserId(request, env) {
  const secret = String(env.SESSION_SECRET || '');
  if (secret.length < 16) return null;
  const token = parseCookies(request.headers.get('Cookie'))[SESSION_COOKIE];
  if (!token) return null;
  const [body, signature] = String(token).split('.');
  if (!body || !signature) return null;
  try {
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify('HMAC', key, base64urlDecode(signature), encoder.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(base64urlDecode(body)));
    if (!payload.sub || !Number.isFinite(payload.exp) || payload.exp <= Date.now() / 1000) return null;
    return String(payload.sub);
  } catch {
    return null;
  }
}

async function googleKeys(forceRefresh = false) {
  if (!forceRefresh && jwksCache.keys.length && Date.now() - jwksCache.fetchedAt < 60 * 60_000) return jwksCache.keys;
  const response = await fetch(JWKS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Google certificate service returned HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.keys) || !data.keys.length) throw new Error('Google returned no signing certificates.');
  jwksCache = { keys: data.keys, fetchedAt: Date.now() };
  return data.keys;
}

export async function verifyGoogleIdToken(credential, env) {
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) throw new Error('Google sign-in is not configured on the API host.');
  const parts = String(credential || '').split('.');
  if (parts.length !== 3) throw new Error('The Google credential was malformed.');

  let header;
  let payload;
  try {
    header = JSON.parse(decoder.decode(base64urlDecode(parts[0])));
    payload = JSON.parse(decoder.decode(base64urlDecode(parts[1])));
  } catch {
    throw new Error('The Google credential could not be read.');
  }

  const now = Date.now() / 1000;
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported Google credential signature.');
  if (!audiences.includes(clientId)) throw new Error('This Google credential was issued for a different site.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) throw new Error('Unrecognized Google credential issuer.');
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= now) throw new Error('The Google credential has expired.');
  if (!payload.email || (payload.email_verified !== true && payload.email_verified !== 'true')) throw new Error('A verified Google email address is required.');

  const allowedDomains = String(env.ALLOWED_EMAIL_DOMAINS || '').split(',').map(value => value.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  if (allowedDomains.length && !allowedDomains.some(domain => String(payload.email).toLowerCase().endsWith(`@${domain}`))) {
    throw new Error('This Google account is not allowed to submit servers.');
  }

  let keys = await googleKeys();
  let jwk = keys.find(key => key.kid === header.kid);
  if (!jwk) {
    keys = await googleKeys(true);
    jwk = keys.find(key => key.kid === header.kid);
  }
  if (!jwk) throw new Error('Google signing certificate was not found.');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', use: 'sig' },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64urlDecode(parts[2]), encoder.encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error('The Google credential signature is invalid.');

  return {
    sub: String(payload.sub),
    email: String(payload.email).toLowerCase(),
    name: String(payload.name || payload.email.split('@')[0]).slice(0, 120),
    picture: /^https:\/\//.test(String(payload.picture || '')) ? String(payload.picture).slice(0, 500) : ''
  };
}
