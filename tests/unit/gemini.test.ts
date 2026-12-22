import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  geminiBackoffMs,
  geminiGenerateJson,
  geminiGenerateJsonParts,
  isRetryableGeminiStatus,
  parseGeminiJson,
} from '../../functions/src/gemini';

const ok = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const status = (code: number) => new Response('error', { status: code });

const ENV_KEYS = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_FALLBACK_MODEL'];
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_MODEL = 'primary-model';
  delete process.env.GEMINI_FALLBACK_MODEL;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const noSleep = async () => undefined;

describe('Gemini retry policy', () => {
  it('classifies transient and permanent statuses', () => {
    for (const code of [0, 429, 500, 502, 503, 504]) expect(isRetryableGeminiStatus(code), String(code)).toBe(true);
    for (const code of [400, 401, 403, 404]) expect(isRetryableGeminiStatus(code), String(code)).toBe(false);
  });

  it('applies exponential backoff with jitter inside bounds', () => {
    expect(geminiBackoffMs(0, 600, () => 0.5)).toBe(450);
    expect(geminiBackoffMs(1, 600, () => 0.5)).toBe(900);
    expect(geminiBackoffMs(2, 600, () => 0.5)).toBe(1800);
    expect(geminiBackoffMs(10, 600, () => 1)).toBe(8000);
    expect(geminiBackoffMs(0, 600, () => 0)).toBe(300);
  });

  it('retries a transient 503 and succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(status(503)).mockResolvedValueOnce(ok('{"labels":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await geminiGenerateJsonParts([{ text: 'prompt' }], { sleep: noSleep, random: () => 0.5 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.model).toBe('primary-model');
    expect(result.text).toBe('{"labels":[]}');
  });

  it('retries 429 and network failures', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(status(429))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(ok('{"matches":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await geminiGenerateJson('prompt', { sleep: noSleep });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.text).toBe('{"matches":[]}');
  });

  it('gives up after three retries with a retryable error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(503));
    vi.stubGlobal('fetch', fetchMock);
    const sleeps: number[] = [];
    await expect(
      geminiGenerateJson('prompt', {
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        random: () => 0.5,
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(fetchMock).toHaveBeenCalledTimes(4); // 1 attempt + 3 retries
    expect(sleeps).toEqual([450, 900, 1800]);
  });

  it('does not retry permanent client errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(400));
    vi.stubGlobal('fetch', fetchMock);
    await expect(geminiGenerateJson('prompt', { sleep: noSleep })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry auth errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(403));
    vi.stubGlobal('fetch', fetchMock);
    await expect(geminiGenerateJson('prompt', { sleep: noSleep })).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the configured fallback model after exhausting the primary', async () => {
    process.env.GEMINI_FALLBACK_MODEL = 'fallback-model';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(status(503))
      .mockResolvedValueOnce(status(503))
      .mockResolvedValueOnce(status(503))
      .mockResolvedValueOnce(status(503))
      .mockResolvedValueOnce(ok('{"levels":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await geminiGenerateJson('prompt', { sleep: noSleep });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(result.model).toBe('fallback-model');
    expect(result.text).toBe('{"levels":[]}');
  });

  it('keeps validation downstream: a 200 response with invalid JSON is still rejected', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok('this is not json')));
    const result = await geminiGenerateJson('prompt', { sleep: noSleep });
    expect(() => parseGeminiJson(result.text)).toThrow(/not valid JSON/);
  });
});
