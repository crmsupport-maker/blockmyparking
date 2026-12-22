import { describe, expect, it } from 'vitest';
import { decodeValue, encodeValue } from '../../scripts/lib/firestoreCodec.mjs';

describe('Firestore snapshot codec', () => {
  it('round-trips nested maps, arrays, timestamps and bytes', () => {
    const millis = Date.UTC(2026, 11, 22, 10, 0, 0);
    const timestamp = { seconds: Math.floor(millis / 1000), nanoseconds: 0, toMillis: () => millis };
    const encoded = encodeValue({
      name: 'A-101',
      active: true,
      count: 3,
      nothing: null,
      list: [1, 'two', timestamp],
      nested: { pdf: Buffer.from('%PDF') },
      when: timestamp,
    });

    expect(encoded.when).toEqual({ __type: 'timestamp', iso: new Date(millis).toISOString() });
    expect(encoded.nested.pdf.__type).toBe('bytes');

    const decoded = decodeValue(encoded);
    expect(decoded.when).toBeInstanceOf(Date);
    expect(decoded.when.getTime()).toBe(millis);
    expect(Buffer.isBuffer(decoded.nested.pdf)).toBe(true);
    expect(decoded.list[0]).toBe(1);
    expect(decoded.nothing).toBe(null);
    expect(decoded.active).toBe(true);
  });
});
