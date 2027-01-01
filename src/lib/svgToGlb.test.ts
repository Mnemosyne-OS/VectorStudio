import { describe, it, expect } from 'vitest';
import { extrudeSvgToGlb } from './svgToGlb';

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect x="10" y="10" width="80" height="80" fill="#4f46e5" />
  <circle cx="50" cy="50" r="22" fill="#f59e0b" />
</svg>`;

describe('extrudeSvgToGlb', () => {
  it('extrudes a valid SVG into a binary glTF 2.0 (.glb) buffer', async () => {
    const res = await extrudeSvgToGlb(SAMPLE_SVG);
    expect(res.meshes).toBe(2);
    expect(res.glb.byteLength).toBeGreaterThan(256);
    const view = new DataView(res.glb);
    // "glTF" magic header (little-endian 0x46546C67) and version 2
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);
  });

  it('rejects empty or non-SVG input', async () => {
    await expect(extrudeSvgToGlb('')).rejects.toThrow('SVG_EMPTY');
    await expect(extrudeSvgToGlb('<div>not svg</div>')).rejects.toThrow('SVG_EMPTY');
  });

  it('rejects an SVG with no filled shapes', async () => {
    await expect(extrudeSvgToGlb('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).rejects.toThrow('SVG_NO_SHAPES');
  });
});
