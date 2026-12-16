import { describe, expect, it } from 'vitest';
import { tickPlayers } from '../src/core/player.ts';
import type { World } from '../src/core/object.ts';

function world(left: number): World {
  return { players: [{ lives: 0, grace: 0, hits: 0, startLives: 3 }], credits: { left }, run: { continued: false } } as unknown as World;
}

describe('continues (FUN_00483970 / FUN_004114f0)', () => {
  it('a continue costs one credit, refills the lives and marks the run continued', () => {
    const w = world(2);
    tickPlayers(w);
    expect(w.players![0]!.state).toBe('continue');
    expect(w.players![0]!.countdown).toBe(0x9fff);
    w.enter = true;
    tickPlayers(w);
    expect(w.players![0]!.state).toBe('playing');
    expect(w.players![0]!.lives).toBe(3);
    expect(w.credits!.left).toBe(1);
    expect(w.run!.continued).toBe(true);
  });

  it('with no continue left the countdown ends at once: game over', () => {
    const w = world(0);
    tickPlayers(w);
    expect(w.players![0]!.countdown).toBe(1);
    tickPlayers(w);
    expect(w.players![0]!.state).toBe('over');
  });

  it('Free Play never runs out', () => {
    const w = world(Infinity);
    tickPlayers(w);
    w.enter = true;
    tickPlayers(w);
    expect(w.players![0]!.state).toBe('playing');
    expect(w.credits!.left).toBe(Infinity);
  });
});
