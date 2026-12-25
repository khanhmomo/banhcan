import 'server-only';

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getServerEnv } from '@/lib/env';

export const SESSION_COOKIE = 'bc_session';
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

type SessionPayload = {
  exp: number;
  device: string;
  nonce: string;
};

function sign(value: string, secret: string) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function createSessionToken(device: string, secret: string) {
  const payload: SessionPayload = {
    exp: Date.now() + SESSION_MS,
    device: device.trim().slice(0, 60) || 'shared device',
    nonce: randomBytes(16).toString('base64url'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${sign(encoded, secret)}`;
}

export function verifySessionToken(token: string, secret: string): SessionPayload | undefined {
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return undefined;
  const encoded = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expected = sign(encoded, secret);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (signatureBuffer.length !== expectedBuffer.length) return undefined;
  if (!timingSafeEqual(signatureBuffer, expectedBuffer)) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as SessionPayload;
    if (!payload.exp || payload.exp < Date.now() || typeof payload.device !== 'string') {
      return undefined;
    }
    return payload;
  } catch {
    return undefined;
  }
}

/** Passcode comparison that does not leak length or content through timing. */
export function passcodeMatches(input: string, expected: string) {
  const secret = getServerEnv().SESSION_SECRET ?? 'length-normalizing-key';
  const inputDigest = createHmac('sha256', secret).update(input).digest();
  const expectedDigest = createHmac('sha256', secret).update(expected).digest();
  return timingSafeEqual(inputDigest, expectedDigest);
}

export type Session = { device: string };

/**
 * Returns the current session, or undefined. Fails closed: when SESSION_SECRET or
 * ACCESS_PASSCODE are missing, no session can ever be established.
 */
export async function getSession(): Promise<Session | undefined> {
  const env = getServerEnv();
  if (!env.SESSION_SECRET || !env.ACCESS_PASSCODE) return undefined;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return undefined;
  const payload = verifySessionToken(token, env.SESSION_SECRET);
  if (!payload) return undefined;
  return { device: payload.device };
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return session;
}

export async function establishSession(device: string) {
  const env = getServerEnv();
  if (!env.SESSION_SECRET || !env.ACCESS_PASSCODE) {
    throw new Error('Access control is not configured');
  }
  const store = await cookies();
  store.set(SESSION_COOKIE, createSessionToken(device, env.SESSION_SECRET), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function clearSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
