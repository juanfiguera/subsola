import { describe, expect, it } from 'vitest';
import { gpuClass, summarizeFrames } from './frameSample';

describe('summarizeFrames', () => {
  it('gives the median and 90th percentile draw, and the share of stalled frames', () => {
    const draws = [4, 5, 6, 7, 8, 9, 10, 11, 12, 40];
    const gaps = [16, 16, 17, 16, 80, 16, 16, 16, 120, 16];
    expect(summarizeFrames(draws, gaps)).toEqual({
      draws: 10,
      drawMsMedian: 8,
      drawMsP90: 12,
      stallPct: 20,
    });
  });

  it('says nothing rather than zero when nothing was drawn', () => {
    expect(summarizeFrames([], [])).toEqual({
      draws: 0,
      drawMsMedian: null,
      drawMsP90: null,
      stallPct: null,
    });
  });
});

describe('gpuClass', () => {
  it('keeps the vendor and nothing finer', () => {
    expect(gpuClass('Apple GPU')).toBe('apple');
    expect(gpuClass('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe(
      'apple',
    );
    expect(gpuClass('Adreno (TM) 740')).toBe('adreno');
    expect(gpuClass('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)')).toBe(
      'nvidia',
    );
    expect(gpuClass('AMD Radeon Pro 5500M OpenGL Engine')).toBe('amd');
  });

  it('marks software drawing, which is slow whatever the machine', () => {
    expect(gpuClass('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')).toBe(
      'software',
    );
    expect(gpuClass('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('software');
    expect(gpuClass('Microsoft Basic Render Driver')).toBe('software');
  });

  it('files the rest as other', () => {
    expect(gpuClass('none (no WebGL 2)')).toBe('none');
    expect(gpuClass('Some New GPU')).toBe('other');
  });
});
