import { describe, expect, it } from 'vitest';
import { buildMappingPrompt, parseMappingNodes, parseParkingNumbers } from '../../functions/src/threeDMapping';

describe('3D mapping input validation', () => {
  it('parses and de-duplicates node metadata', () => {
    const nodes = parseMappingNodes([
      { name: 'A-101', x: 1, y: 2, z: 3, meshCount: 2, vertexCount: 120 },
      { name: 'A-101', x: 9, y: 9, z: 9 },
      { name: 'A-102' },
    ]);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toMatchObject({ name: 'A-101', x: 1, y: 2, z: 3, meshCount: 2, vertexCount: 120 });
    expect(nodes[1]).toEqual({ name: 'A-102' });
  });

  it('rejects malformed, empty or oversized node lists', () => {
    expect(() => parseMappingNodes('nope')).toThrow(/must be a list/i);
    expect(() => parseMappingNodes([])).toThrow(/Load the 3D model/i);
    expect(() => parseMappingNodes([{ name: '' }])).toThrow(/Node name/i);
    expect(() => parseMappingNodes([{ name: 'A', x: 'not-a-number' }])).toThrow(/finite number/i);
    expect(() => parseMappingNodes(Array.from({ length: 501 }, (_, index) => ({ name: `N-${index}` })))).toThrow(/at most 500/i);
  });

  it('parses parking numbers with bounds', () => {
    expect(parseParkingNumbers(['A-101', 'A-101', 'A-102'])).toEqual(['A-101', 'A-102']);
    expect(() => parseParkingNumbers('A-101')).toThrow(/must be a list/i);
    expect(() => parseParkingNumbers([1])).toThrow(/Parking number/i);
  });
});

describe('Gemini mapping prompt', () => {
  it('includes parking numbers, node metadata and strict output rules', () => {
    const prompt = buildMappingPrompt(['A-101', 'A-102'], [
      { name: 'node-a', x: 1, y: 2, z: 3, meshCount: 1, vertexCount: 42 },
      { name: 'node-b' },
    ]);
    expect(prompt).toContain('"A-101"');
    expect(prompt).toContain('"node-a"');
    expect(prompt).toContain('"vertexCount":42');
    expect(prompt).toContain('{"matches"');
    expect(prompt).toContain('Never invent names');
    expect(prompt).not.toContain('undefined');
  });
});
