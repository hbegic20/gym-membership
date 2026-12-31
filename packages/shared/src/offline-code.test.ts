import { describe, expect, it } from 'vitest';
import { offlineCodeHash } from './offline-code';

const GYM_ID = '019b1a2c-3d4e-7f00-8a00-00000000000a';

describe('offlineCodeHash', () => {
  it('hashes a card or tag code with the gym id as SHA-256 hex', async () => {
    expect(await offlineCodeHash(GYM_ID, { kind: 'static', code: 'CARD-0001' })).toBe(
      '9e3c3479f7082d4db02eb9d7752df501cf93295251cd5854bafcc2116a554c26',
    );
  });

  it('hashes a QR handle', async () => {
    expect(await offlineCodeHash(GYM_ID, { kind: 'qr', handle: '12345678901' })).toBe(
      'f1dd4672d3e19d8166b19c17239a61fc4028c1dff01078a891f21d299f390f48',
    );
  });

  it('keeps a card code apart from a QR handle with the same digits', async () => {
    expect(await offlineCodeHash(GYM_ID, { kind: 'static', code: '12345678901' })).toBe(
      'bc3094faca242542fc12111def211bca3d0d3d10a98787e81cb74fd5e310a42e',
    );
  });

  it('gives another gym another hash for the same code', async () => {
    const otherGym = '019b1a2c-3d4e-7f00-8a00-00000000000b';

    expect(await offlineCodeHash(otherGym, { kind: 'static', code: 'CARD-0001' })).not.toBe(
      await offlineCodeHash(GYM_ID, { kind: 'static', code: 'CARD-0001' }),
    );
  });
});
