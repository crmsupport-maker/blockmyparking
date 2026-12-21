import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertSafeObjectKey,
  buildR2ObjectKey,
  isR2Configured,
  r2ConfigFromEnv,
  r2PresignDownload,
  r2PresignUpload,
  r2PublicUrl,
} from '../../functions/src/r2Storage';

const previous = { ...process.env };

beforeAll(() => {
  process.env.R2_ACCOUNT_ID = 'test-account';
  process.env.R2_ACCESS_KEY_ID = 'test-access-key';
  process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';
  process.env.R2_BUCKET_NAME = 'bmp-documents';
  delete process.env.R2_ENDPOINT;
  delete process.env.R2_PUBLIC_BASE_URL;
});

afterAll(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('R2_')) delete process.env[key];
  }
  Object.assign(process.env, previous);
});

describe('R2 configuration', () => {
  it('lists missing variables without leaking values', () => {
    expect(() => r2ConfigFromEnv({ R2_SECRET_ACCESS_KEY: 'super-secret' })).toThrow(/R2_ACCESS_KEY_ID/);
    try {
      r2ConfigFromEnv({ R2_SECRET_ACCESS_KEY: 'super-secret' });
    } catch (error) {
      expect(String(error)).not.toContain('super-secret');
    }
  });

  it('derives the account endpoint and honours an explicit one', () => {
    expect(r2ConfigFromEnv({ R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 'b', R2_BUCKET_NAME: 'c' }).endpoint).toBe(
      'https://acc.r2.cloudflarestorage.com',
    );
    expect(
      r2ConfigFromEnv({
        R2_ACCOUNT_ID: 'acc',
        R2_ACCESS_KEY_ID: 'a',
        R2_SECRET_ACCESS_KEY: 'b',
        R2_BUCKET_NAME: 'c',
        R2_ENDPOINT: 'https://custom.example',
      }).endpoint,
    ).toBe('https://custom.example');
  });

  it('reports whether R2 is configured', () => {
    expect(isR2Configured()).toBe(true);
    expect(isR2Configured({})).toBe(false);
  });
});

describe('object keys', () => {
  it('accepts normal keys and rejects traversal or malformed keys', () => {
    expect(assertSafeObjectKey('documents/uid/booking/letter.pdf')).toBe('documents/uid/booking/letter.pdf');
    for (const bad of ['', '/abs/path', '../secret', 'a/../b', 'a//b', 'a\\b', 'a b', 'x/']) {
      expect(() => assertSafeObjectKey(bad), bad).toThrow(/Invalid object key/);
    }
  });

  it('generates unique, unpredictable keys that keep only the extension', () => {
    const first = buildR2ObjectKey('customerDocuments/uid', 'KYC Aadhaar.PDF', 1000);
    const second = buildR2ObjectKey('customerDocuments/uid', 'KYC Aadhaar.PDF', 1000);
    expect(first).toMatch(/^customerDocuments\/uid\/1000-[0-9a-f-]{36}\.pdf$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain('KYC');
  });
});

describe('presigned URLs', () => {
  it('creates short-lived upload and download URLs offline', async () => {
    const upload = await r2PresignUpload('documents/uid/test.pdf', 'application/pdf', 600);
    expect(upload).toContain('X-Amz-Signature');
    expect(upload).toContain('documents/uid/test.pdf');
    expect(upload).toContain('X-Amz-Expires=600');

    const download = await r2PresignDownload('documents/uid/test.pdf', 120);
    expect(download).toContain('X-Amz-Signature');
    expect(download).toContain('X-Amz-Expires=120');
  });

  it('has no public URL unless a public base URL is configured', () => {
    expect(() => r2PublicUrl('documents/uid/test.pdf')).toThrow(/R2_PUBLIC_BASE_URL/);
    process.env.R2_PUBLIC_BASE_URL = 'https://cdn.example';
    expect(r2PublicUrl('assets/logo.png')).toBe('https://cdn.example/assets/logo.png');
    delete process.env.R2_PUBLIC_BASE_URL;
  });
});
