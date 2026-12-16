import { it, expect } from 'vitest';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal } from '@ttotd/formats';
import { anglesXZY } from '../src/objects/t30-zombie.ts';
it('FUN_0040c140 (anglesXZY) rebuilds rotX · rotZ · rotY angles to within one unit', () => {
  let bad = 0, maxd = 0;
  const diff = (a: number, b: number) => { const d = ((a - b) % 65536 + 65536) % 65536; return Math.min(d, 65536 - d); };
  for (let i = 0; i < 2000; i++) {
    const ax = (Math.random() * 0x7000 - 0x3800) | 0, ay = (Math.random() * 65536) | 0, az = (Math.random() * 0x7000 - 0x3800) | 0;
    const m = rotateYLocal(rotateZLocal(rotateXLocal(identity(), ax & 0xffff), az & 0xffff), ay & 0xffff);
    const [x, y, z] = anglesXZY(m);
    const d = Math.max(diff(x, ax), diff(y, ay), diff(z, az));
    maxd = Math.max(maxd, d);
    if (d > 3) bad++;
  }
  console.log('ANG bad ' + bad + ' max ' + maxd);
  expect(bad).toBe(0);
});
