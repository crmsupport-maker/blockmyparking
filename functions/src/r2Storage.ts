import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Cloudflare R2 storage service (S3-compatible API).
 *
 * Credentials are read from the server environment only and never logged,
 * returned or written to Firestore. Error messages name missing variables
 * but never include their values.
 */

export interface R2Config {
  accountId: string | null;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  publicBaseUrl: string | null;
}

export type R2Env = Record<string, string | undefined>;

const MAX_KEY_LENGTH = 512;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function value(env: R2Env, key: string): string {
  return (env[key] ?? '').trim();
}

/** Validates R2 configuration without ever echoing a secret. */
export function r2ConfigFromEnv(env: R2Env = process.env): R2Config {
  const accountId = value(env, 'R2_ACCOUNT_ID');
  const accessKeyId = value(env, 'R2_ACCESS_KEY_ID');
  const secretAccessKey = value(env, 'R2_SECRET_ACCESS_KEY');
  const bucket = value(env, 'R2_BUCKET_NAME');
  const configuredEndpoint = value(env, 'R2_ENDPOINT');
  const publicBaseUrl = value(env, 'R2_PUBLIC_BASE_URL') || null;

  const missing: string[] = [];
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (!bucket) missing.push('R2_BUCKET_NAME');
  if (!accountId && !configuredEndpoint) missing.push('R2_ACCOUNT_ID (or R2_ENDPOINT)');
  if (missing.length > 0) {
    throw new Error(
      `Cloudflare R2 is not configured. Missing environment variable(s): ${missing.join(', ')}. ` +
        'Set them in the server environment (never in the frontend).',
    );
  }

  return {
    accountId: accountId || null,
    accessKeyId,
    secretAccessKey,
    bucket,
    endpoint: configuredEndpoint || `https://${accountId}.r2.cloudflarestorage.com`,
    publicBaseUrl,
  };
}

export function isR2Configured(env: R2Env = process.env): boolean {
  try {
    r2ConfigFromEnv(env);
    return true;
  } catch {
    return false;
  }
}

let cachedClient: { key: string; client: S3Client } | null = null;

function client(config: R2Config): S3Client {
  const key = `${config.endpoint}|${config.bucket}|${config.accessKeyId}`;
  if (!cachedClient || cachedClient.key !== key) {
    cachedClient = {
      key,
      client: new S3Client({
        region: 'auto',
        endpoint: config.endpoint,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
        maxAttempts: 3,
      }),
    };
  }
  return cachedClient.client;
}

/** Rejects path traversal, absolute paths and control characters. */
export function assertSafeObjectKey(key: string): string {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.length > MAX_KEY_LENGTH ||
    !KEY_PATTERN.test(key) ||
    key.includes('..') ||
    key.includes('//') ||
    key.includes('\\') ||
    key.endsWith('/')
  ) {
    throw new Error('Invalid object key.');
  }
  return key;
}

/**
 * Builds an unguessable object key from a trusted prefix and the original
 * filename. Only the extension is retained from user input.
 */
export function buildR2ObjectKey(prefix: string, originalFilename: string, now = Date.now()): string {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
  if (!cleanPrefix) throw new Error('An object key prefix is required.');
  const rawExt = extname(originalFilename || '').toLowerCase();
  const ext = /^\.[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : '';
  return assertSafeObjectKey(`${cleanPrefix}/${now}-${randomUUID()}${ext}`);
}

export interface R2ObjectMetadata {
  key: string;
  contentType: string;
  contentLength: number;
  etag: string | null;
  metadata: Record<string, string>;
  lastModified: Date | null;
}

export async function r2PutObject(
  key: string,
  body: Buffer | Uint8Array,
  options: { contentType: string; metadata?: Record<string, string> },
): Promise<{ key: string; etag: string | null }> {
  const config = r2ConfigFromEnv();
  const safeKey = assertSafeObjectKey(key);
  const result = await client(config).send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: safeKey,
      Body: body,
      ContentType: options.contentType,
      Metadata: options.metadata ?? {},
    }),
  );
  return { key: safeKey, etag: result.ETag ?? null };
}

export async function r2GetObject(key: string): Promise<Buffer> {
  const config = r2ConfigFromEnv();
  const result = await client(config).send(
    new GetObjectCommand({ Bucket: config.bucket, Key: assertSafeObjectKey(key) }),
  );
  if (!result.Body) throw new Error('The stored object has no content.');
  const bytes = await result.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function r2DeleteObject(key: string): Promise<void> {
  const config = r2ConfigFromEnv();
  await client(config).send(new DeleteObjectCommand({ Bucket: config.bucket, Key: assertSafeObjectKey(key) }));
}

/** Returns null when the object does not exist. */
export async function r2HeadObject(key: string): Promise<R2ObjectMetadata | null> {
  const config = r2ConfigFromEnv();
  const safeKey = assertSafeObjectKey(key);
  try {
    const result = await client(config).send(new HeadObjectCommand({ Bucket: config.bucket, Key: safeKey }));
    return {
      key: safeKey,
      contentType: result.ContentType ?? 'application/octet-stream',
      contentLength: result.ContentLength ?? 0,
      etag: result.ETag ?? null,
      metadata: result.Metadata ?? {},
      lastModified: result.LastModified ?? null,
    };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (status === 404 || (error as { name?: string })?.name === 'NotFound') return null;
    throw error;
  }
}

export async function r2PresignUpload(
  key: string,
  contentType: string,
  expiresInSeconds = 600,
): Promise<string> {
  const config = r2ConfigFromEnv();
  return getSignedUrl(
    client(config),
    new PutObjectCommand({ Bucket: config.bucket, Key: assertSafeObjectKey(key), ContentType: contentType }),
    { expiresIn: expiresInSeconds },
  );
}

export async function r2PresignDownload(key: string, expiresInSeconds = 300): Promise<string> {
  const config = r2ConfigFromEnv();
  return getSignedUrl(
    client(config),
    new GetObjectCommand({ Bucket: config.bucket, Key: assertSafeObjectKey(key) }),
    { expiresIn: expiresInSeconds },
  );
}

/**
 * Public URL helper for genuinely public assets only. Private documents must
 * always use a short-lived presigned download URL.
 */
export function r2PublicUrl(key: string): string {
  const config = r2ConfigFromEnv();
  if (!config.publicBaseUrl) {
    throw new Error('R2_PUBLIC_BASE_URL is not configured; private objects have no public URL.');
  }
  return `${config.publicBaseUrl.replace(/\/+$/, '')}/${assertSafeObjectKey(key)}`;
}
