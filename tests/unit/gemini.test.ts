import { describe, expect, it } from 'vitest';
import { parseGeminiJson } from '../../functions/src/gemini';

describe('Gemini response parsing', () => {
  it('parses plain JSON', () => {
    expect(parseGeminiJson<{ matches: string[] }>('{"matches":["A-101"]}')).toEqual({ matches: ['A-101'] });
  });

  it('tolerates markdown code fences', () => {
    expect(parseGeminiJson<{ ok: boolean }>('```json\n{"ok":true}\n```')).toEqual({ ok: true });
  });

  it('throws a meaningful error for invalid JSON', () => {
    expect(() => parseGeminiJson('not json')).toThrow(/not valid JSON/i);
  });
});
