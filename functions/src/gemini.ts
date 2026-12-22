import { logger } from 'firebase-functions';
import { badRequest, failedPrecondition, internalError, resourceExhausted, unavailable } from './errors';

/**
 * Minimal server-side Gemini client (REST, no SDK).
 * The API key comes from GEMINI_API_KEY and is never logged or returned.
 *
 * Transient failures (429/500/502/503/504 and network errors) are retried with
 * exponential backoff + jitter. Permanent failures are returned immediately.
 * The same parts/prompt are reused for every attempt - retries never change the
 * mode or extraction method.
 */

export interface GeminiResult {
  text: string;
  model: string;
}

export interface GeminiOptions {
  temperature?: number;
  timeoutMs?: number;
  /** Number of retries after the first attempt (default 3). */
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Overrides GEMINI_FALLBACK_MODEL when provided. */
  fallbackModel?: string | null;
  /** Total time budget for all attempts and models (default 45s). */
  deadlineMs?: number;
}

export function geminiModel(): string {
  const model = process.env.GEMINI_MODEL;
  if (!model) {
    throw failedPrecondition('GEMINI_MODEL is not configured. Set it to a supported Gemini model.');
  }
  return model;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** 429 and 5xx (plus network failures, status 0) are transient. */
export function isRetryableGeminiStatus(status: number): boolean {
  return status === 0 || status === 429 || [500, 502, 503, 504].includes(status);
}

/** Exponential backoff with half-to-full jitter, capped at 8 seconds. */
export function geminiBackoffMs(attempt: number, baseDelayMs = 600, random: () => number = Math.random): number {
  const exponential = Math.min(baseDelayMs * 2 ** attempt, 8000);
  return Math.round(exponential * (0.5 + random() * 0.5));
}

function geminiHttpError(status: number): Error {
  if (status === 429) {
    return resourceExhausted('The AI service is busy right now. Please retry in a minute.');
  }
  if (status === 0 || [500, 502, 503, 504].includes(status)) {
    return unavailable('The AI service is temporarily unavailable. Please try again in a moment.');
  }
  if (status === 400) return badRequest('The AI service rejected the request.');
  if (status === 401 || status === 403) {
    return failedPrecondition('The AI service is not authorized. Please contact the administrator.');
  }
  if (status === 404) {
    return failedPrecondition('The configured AI model is not available. Please contact the administrator.');
  }
  return internalError('The AI service returned an unexpected error.');
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface AttemptOutcome {
  ok: boolean;
  status: number;
  text?: string;
  retryable: boolean;
}

async function attemptModel(
  model: string,
  parts: GeminiPart[],
  options: GeminiOptions,
  deadline: number,
): Promise<AttemptOutcome> {
  const apiKey = process.env.GEMINI_API_KEY as string;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelay = options.baseDelayMs ?? 600;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 1500) return { ok: false, status: 0, retryable: true };
    const startedAt = Date.now();
    let status = 0;
    let text = '';
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: options.temperature ?? 0.2,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(Math.max(1000, Math.min(options.timeoutMs ?? 25_000, remaining))),
      });
      status = response.status;
      text = await response.text();
      const durationMs = Date.now() - startedAt;
      logger.info('[gemini] attempt finished', { model, attempt: attempt + 1, status, durationMs });
      if (response.ok) return { ok: true, status, text, retryable: false };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      logger.warn('[gemini] attempt failed', {
        model,
        attempt: attempt + 1,
        status: 0,
        durationMs,
        reason: error instanceof Error ? error.name : 'unknown',
      });
    }

    const retryable = isRetryableGeminiStatus(status);
    if (!retryable || attempt === maxRetries) {
      return { ok: false, status, retryable };
    }
    const delay = Math.min(geminiBackoffMs(attempt, baseDelay, random), Math.max(0, deadline - Date.now() - 1000));
    if (delay <= 0) return { ok: false, status, retryable: true };
    await sleep(delay);
  }
  return { ok: false, status: 0, retryable: true };
}

export interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export async function geminiGenerateJson(prompt: string, options: GeminiOptions = {}): Promise<GeminiResult> {
  return geminiGenerateJsonParts([{ text: prompt }], options);
}

/** Multimodal variant used for PDF / image drawing recognition and labels. */
export async function geminiGenerateJsonParts(parts: GeminiPart[], options: GeminiOptions = {}): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw failedPrecondition('AI assistance is not configured. Add GEMINI_API_KEY to the server environment.');
  }
  const primary = geminiModel();
  const fallback = options.fallbackModel ?? process.env.GEMINI_FALLBACK_MODEL ?? null;
  const models = [primary, ...(fallback && fallback !== primary ? [fallback] : [])];

  let last: AttemptOutcome = { ok: false, status: 0, retryable: true };
  const deadline = Date.now() + (options.deadlineMs ?? 45_000);
  for (const model of models) {
    last = await attemptModel(model, parts, options, deadline);
    if (last.ok) {
      return { text: parseGeminiPayload(last.text ?? ''), model };
    }
    if (!last.retryable) {
      // Permanent error - do not try the fallback model.
      throw geminiHttpError(last.status);
    }
    if (model !== models[models.length - 1]) {
      logger.warn('[gemini] primary model exhausted, trying the fallback model', { primary: model, fallback: models[models.length - 1] });
    }
  }
  throw geminiHttpError(last.status);
}

/** Extracts the candidate text from a Gemini REST response. */
export function parseGeminiPayload(raw: string): string {
  let payload: { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    throw internalError('The AI service returned an unreadable response.');
  }
  const text = (payload.candidates ?? [])
    .flatMap((candidate) => candidate.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!text) throw internalError('The AI service returned an empty response.');
  return text;
}

/** Parses a JSON response, tolerating markdown code fences. */
export function parseGeminiJson<T>(text: string): T {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw internalError('The AI response was not valid JSON. Please retry.');
  }
}
