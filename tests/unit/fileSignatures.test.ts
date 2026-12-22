import { describe, expect, it } from 'vitest';
import { assertFileSignature, detectFileKind } from '../../functions/src/fileSignatures';

const pdf = Buffer.from('%PDF-1.7\nrest');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

describe('file signature validation', () => {
  it('detects real content', () => {
    expect(detectFileKind(pdf)).toBe('pdf');
    expect(detectFileKind(png)).toBe('png');
    expect(detectFileKind(jpg)).toBe('jpg');
    expect(detectFileKind(webp)).toBe('webp');
    expect(detectFileKind(Buffer.from('plain text'))).toBe(null);
  });

  it('accepts matching declarations', () => {
    expect(assertFileSignature(pdf, 'application/pdf')).toBe('pdf');
    expect(assertFileSignature(png, 'image/png')).toBe('png');
    expect(assertFileSignature(jpg, 'image/jpeg')).toBe('jpg');
    expect(assertFileSignature(webp, 'image/webp')).toBe('webp');
  });

  it('rejects spoofed MIME types', () => {
    expect(() => assertFileSignature(Buffer.from('not really a pdf'), 'application/pdf')).toThrow(/does not match/i);
    expect(() => assertFileSignature(png, 'image/jpeg')).toThrow(/does not match/i);
    expect(() => assertFileSignature(pdf, 'application/x-msdownload')).toThrow(/not supported/i);
  });
});
