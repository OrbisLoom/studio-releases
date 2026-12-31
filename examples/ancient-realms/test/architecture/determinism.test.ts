import { describe, expect, it } from 'vitest';
import { createGame } from '@orbisloom/vertecs';
import { ANCIENT_REALMS_STATE, createAncientRealmsDomainPlugin } from '../../src/domain';

function runReplay(seed: number) {
    const game = createGame({
        timestep: 'fixed',
        fixedDt: 1 / 60,
        plugins: [createAncientRealmsDomainPlugin({ seed, autostart: true })],
    });
    game.commands.dispatch({
        source: 'replay',
        op: 'realms.applyBrush',
        args: { brush: 'rain', x: 3.5, z: -1.2, dt: 0.2 },
    });
    for (let i = 0; i < 120; i++) {
        if (i === 25) {
            game.commands.dispatch({ source: 'replay', op: 'realms.switchCiv', args: { civ: 'greece' } });
        }
        if (i === 50) {
            game.commands.dispatch({
                source: 'replay',
                op: 'realms.applyBrush',
                args: { brush: 'bolt', x: -7.5, z: -1.8, dt: 0.14 },
            });
        }
        if (i === 85) {
            game.commands.dispatch({ source: 'replay', op: 'realms.summonHero', args: {} });
        }
        game.step(1 / 60);
    }
    const s = game.require(ANCIENT_REALMS_STATE);
    let waterSum = 0;
    for (let i = 0; i < s.W.length; i += 7) waterSum += Math.round(s.W[i] * 1000);
    return {
        tick: s.tick,
        activeCiv: s.activeCiv,
        faithPower: Math.round(s.faithPower * 1000),
        prosperity: Math.round(s.prosperity * 1000),
        waterSum,
        pop: s.citizens.length,
        c0: { x: s.citizens[0].x, z: s.citizens[0].z, task: s.citizens[0].taskState },
    };
}

describe('AncientRealms G5 dual-world determinism', () => {
    it('produces bit-identical snapshots across independent runs', () => {
        expect(runReplay(0x20261231)).toEqual(runReplay(0x20261231));
    });
});
