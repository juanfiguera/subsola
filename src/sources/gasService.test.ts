import { describe, expect, it } from 'vitest';
import { onlyGasService, SD_GAS_SERVICE_TYPE } from './gasService';

describe('onlyGasService', () => {
  it('is true only for a block with no digs whose permits all name gas service', () => {
    const gas = { type: SD_GAS_SERVICE_TYPE };
    const dig = { type: 'Right of way permit' };
    expect(onlyGasService(0, [gas, gas])).toBe(true);
    expect(onlyGasService(1, [dig, gas])).toBe(false);
    expect(onlyGasService(0, [{ type: 'MANHOLE EMBARGO' }])).toBe(false);
    expect(onlyGasService(0, [])).toBe(false);
  });
});
