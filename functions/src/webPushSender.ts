import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';

/**
 * Web Push request builder (pure, unit-testable).
 *
 * Implements the two cryptographic pieces of RFC 8030 delivery:
 *  • VAPID (RFC 8292): an ES256 JWT identifying this deployment.
 *  • Message encryption (RFC 8291, aes128gcm content coding): ECDH with the
 *    subscription's p256dh key, HKDF-SHA256 key derivation and AES-128-GCM.
 *
 * Key material only ever comes from the environment (VAPID_PUBLIC_KEY /
 * VAPID_PRIVATE_KEY) and is never logged or stored. Actual network delivery is
 * a separate, runtime concern (`pushQueue.ts`).
 */

export interface PushKeys {
  p256dh: string;
  auth: string;
}

export interface PushRequest {
  endpoint: string;
  headers: Record<string, string>;
  body: Buffer;
}

const RECORD_SIZE = 4096;

export function base64UrlDecode(value: string): Buffer {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function base64UrlEncode(value: Buffer): string {
  return value.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function privateKeyObject(raw: string): KeyObject {
  const trimmed = raw.trim();
  if (trimmed.includes('BEGIN')) return createPrivateKey(trimmed.replace(/\\n/g, '\n'));
  const bytes = base64UrlDecode(trimmed);
  if (bytes.length !== 32) throw new Error('VAPID private key must be a 32-byte base64url value or a PEM key.');
  // Node's JWK import validates x/y as well, so derive the public point from d.
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(bytes);
  const publicPoint = ecdh.getPublicKey();
  return createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: base64UrlEncode(bytes),
      x: base64UrlEncode(publicPoint.subarray(1, 33)),
      y: base64UrlEncode(publicPoint.subarray(33, 65)),
    },
    format: 'jwk',
  });
}

export interface VapidInput {
  endpoint: string;
  subject: string;
  publicKey: string;
  privateKey: string;
  /** Unix seconds; defaults to 12 hours from now (the maximum is 24h). */
  expiresAt?: number;
}

/**
 * `Authorization: vapid t=<ES256 JWT>, k=<public key>`.
 * The JWT is signed over the raw r||s signature (JOSE), not DER.
 */
export function vapidAuthorization(input: VapidInput): string {
  const audience = new URL(input.endpoint).origin;
  const expiresAt = input.expiresAt ?? Math.floor(Date.now() / 1000) + 12 * 3600;
  const header = base64UrlEncode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = base64UrlEncode(Buffer.from(JSON.stringify({ aud: audience, exp: expiresAt, sub: input.subject })));
  const signingInput = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(signingInput), {
    key: privateKeyObject(input.privateKey),
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${input.publicKey}`;
}

export interface EncryptedPayload {
  body: Buffer;
  headers: Record<string, string>;
}

/**
 * Encrypts one push message for one subscription (RFC 8291).
 * Body: salt(16) | recordSize(4) | keyIdLength(1) | senderPublicKey(65) | ciphertext.
 */
export function encryptPushPayload(payload: Buffer, keys: PushKeys): EncryptedPayload {
  const receiverPublic = base64UrlDecode(keys.p256dh);
  const authSecret = base64UrlDecode(keys.auth);
  if (receiverPublic.length !== 65 || authSecret.length < 16) {
    throw new Error('Invalid push subscription keys.');
  }

  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const senderPublic = ecdh.getPublicKey();
  const sharedSecret = ecdh.computeSecret(receiverPublic);
  const salt = randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiverPublic, senderPublic]);
  const prk = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  // 0x02 marks the final record (no further padding after the payload).
  const plaintext = Buffer.concat([payload, Buffer.from([2])]);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(RECORD_SIZE);
  const header = Buffer.concat([salt, recordSize, Buffer.from([senderPublic.length]), senderPublic]);

  return {
    body: Buffer.concat([header, ciphertext]),
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '3600',
      Urgency: 'normal',
    },
  };
}

export interface BuildPushRequestInput {
  endpoint: string;
  keys: PushKeys;
  /** Already redacted/short message JSON (see webPush.buildPushMessage). */
  payload: Buffer;
  vapid: { subject: string; publicKey: string; privateKey: string };
  expiresAt?: number;
}

/** Full HTTP request for one subscription: encrypted body + VAPID authorization. */
export function buildPushRequest(input: BuildPushRequestInput): PushRequest {
  const encrypted = encryptPushPayload(input.payload, input.keys);
  return {
    endpoint: input.endpoint,
    headers: {
      ...encrypted.headers,
      Authorization: vapidAuthorization({
        endpoint: input.endpoint,
        subject: input.vapid.subject,
        publicKey: input.vapid.publicKey,
        privateKey: input.vapid.privateKey,
        expiresAt: input.expiresAt,
      }),
    },
    body: encrypted.body,
  };
}
