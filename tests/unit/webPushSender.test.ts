import { createDecipheriv, createECDH, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base64UrlDecode, base64UrlEncode, encryptPushPayload, vapidAuthorization } from '../../functions/src/webPushSender';

describe('web push payload encryption (RFC 8291)', () => {
  it('encrypts a message the receiver can decrypt with its own keys', () => {
    // Receiver (browser) key material.
    const receiver = createECDH('prime256v1');
    receiver.generateKeys();
    const receiverPublic = receiver.getPublicKey();
    const authSecret = randomBytes(16);
    const keys = { p256dh: base64UrlEncode(receiverPublic), auth: base64UrlEncode(authSecret) };

    const payload = Buffer.from(JSON.stringify({ title: 'Parking approved', body: 'Bay A-101' }));
    const { body, headers } = encryptPushPayload(payload, keys);
    expect(headers['Content-Encoding']).toBe('aes128gcm');

    // Parse the aes128gcm header: salt(16) | rs(4) | idlen(1) | keyid(65).
    const salt = body.subarray(0, 16);
    const recordSize = body.readUInt32BE(16);
    const idLength = body[20];
    const senderPublic = body.subarray(21, 21 + idLength);
    const ciphertext = body.subarray(21 + idLength);
    expect(recordSize).toBe(4096);
    expect(idLength).toBe(65);

    // Receiver-side derivation (mirror of the sender).
    const sharedSecret = receiver.computeSecret(senderPublic);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiverPublic, senderPublic]);
    const prk = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
    const cek = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

    const tag = ciphertext.subarray(ciphertext.length - 16);
    const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);

    // 0x02 is the final-record padding delimiter.
    expect(plaintext).toEqual(Buffer.concat([payload, Buffer.from([2])]));
  });

  it('uses a fresh salt and sender key for every message', () => {
    const receiver = createECDH('prime256v1');
    receiver.generateKeys();
    const keys = { p256dh: base64UrlEncode(receiver.getPublicKey()), auth: base64UrlEncode(randomBytes(16)) };
    const first = encryptPushPayload(Buffer.from('same'), keys).body;
    const second = encryptPushPayload(Buffer.from('same'), keys).body;
    expect(first.equals(second)).toBe(false);
  });

  it('rejects malformed subscription keys', () => {
    expect(() => encryptPushPayload(Buffer.from('x'), { p256dh: base64UrlEncode(Buffer.from('short')), auth: base64UrlEncode(randomBytes(16)) })).toThrow(/Invalid push subscription keys/);
    expect(() => encryptPushPayload(Buffer.from('x'), { p256dh: base64UrlEncode(randomBytes(65)), auth: base64UrlEncode(Buffer.from('tiny')) })).toThrow(/Invalid push subscription keys/);
  });
});

describe('VAPID authorization (RFC 8292)', () => {
  it('builds a verifiable ES256 JWT scoped to the endpoint origin', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
    const expiresAt = 1_800_000_000;
    const header = vapidAuthorization({ endpoint, subject: 'mailto:ops@example.com', publicKey: 'test-public', privateKey: pem, expiresAt });

    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, token, key] = match!;
    expect(key).toBe('test-public');

    const [encodedHeader, encodedClaims, encodedSignature] = token.split('.');
    expect(JSON.parse(Buffer.from(base64UrlDecode(encodedHeader)).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(base64UrlDecode(encodedClaims)).toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: expiresAt,
      sub: 'mailto:ops@example.com',
    });
    const valid = verify(
      'sha256',
      Buffer.from(`${encodedHeader}.${encodedClaims}`),
      { key: createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' },
      base64UrlDecode(encodedSignature),
    );
    expect(valid).toBe(true);
  });

  it('accepts a raw 32-byte base64url private key and rejects other lengths', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = privateKey.export({ format: 'jwk' }) as { d: string };
    const header = vapidAuthorization({ endpoint: 'https://example.com/push', subject: 'mailto:ops@example.com', publicKey: 'pub', privateKey: jwk.d });
    expect(header).toMatch(/^vapid t=.+, k=pub$/);
    expect(() =>
      vapidAuthorization({ endpoint: 'https://example.com/push', subject: 'mailto:ops@example.com', publicKey: 'pub', privateKey: base64UrlEncode(randomBytes(12)) }),
    ).toThrow(/32-byte/);
  });
});
