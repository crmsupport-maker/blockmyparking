// Firestore JSON codec for snapshot exports. No Firebase import so it is unit-testable.
export function encodeValue(value) {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return value;
  if (Array.isArray(value)) return value.map(encodeValue);
  if (Buffer.isBuffer(value)) return { __type: 'bytes', base64: value.toString('base64') };
  if (value && typeof value.toMillis === 'function' && typeof value.seconds === 'number' && typeof value.nanoseconds === 'number') {
    return { __type: 'timestamp', iso: new Date(value.toMillis()).toISOString() };
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, encodeValue(entry)]));
  }
  return null;
}

export function decodeValue(value) {
  if (Array.isArray(value)) return value.map(decodeValue);
  if (value && typeof value === 'object') {
    if (value.__type === 'timestamp') return new Date(value.iso);
    if (value.__type === 'bytes') return Buffer.from(value.base64, 'base64');
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decodeValue(entry)]));
  }
  return value;
}
