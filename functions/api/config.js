import { json, withCors } from '../../lib/cf-api.js';

export async function onRequestGet(context) {
  return withCors(json({ ok: true, googleClientId: String(context.env.GOOGLE_CLIENT_ID || '').trim() }), context.request, context.env);
}
