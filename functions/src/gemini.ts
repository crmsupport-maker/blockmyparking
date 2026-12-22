import { failedPrecondition, internalError, resourceExhausted } from './errors';

/**
 * Minimal server-side Gemini client (REST, no SDK).
 * The API key comes from GEMINI_API_KEY and is never logged or returned.
 */

export interface GeminiResult {
  text: string;
  model: string;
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

export interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export async function geminiGenerateJson(
  prompt: string,
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<GeminiResult> {
  return geminiGenerateJsonParts([{ text: prompt }], options);
}

/** Multimodal variant used for PDF / image drawing recognition. */
export async function geminiGenerateJsonParts(
  parts: GeminiPart[],
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw failedPrecondition('AI assistance is not configured. Add GEMINI_API_KEY to the server environment.');
  }
  const model = geminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 25_000),
    });
  } catch {
    throw internalError('Could not reach the AI service. Please try again.');
  }

  const raw = await response.text();
  const safe = raw.split(apiKey).join('[redacted]');
  if (!response.ok) {
    if (response.status === 429) throw resourceExhausted('The AI service is busy. Please try again in a minute.');
    if (response.status === 404) {
      throw failedPrecondition('The configured AI model is not available. Set GEMINI_MODEL to a supported model.');
    }
    throw internalError(`The AI service returned an error (${response.status}). ${safe.slice(0, 200)}`);
  }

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
  return { text, model };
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
