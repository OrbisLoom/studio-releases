import { describe, expect, it } from 'vitest';
import { createGame, definePlugin, memoryStore, SAVE, SaveRegistry } from '@orbisloom/vertecs';
import {
    ANCIENT_REALMS_STATE,
    createAncientRealmsDomainPlugin,
    type AncientRealmsHandoffPayload,
} from '../../src/domain';
import { GOD_POWERS, REALM_BALANCE } from '../../src/domains/realms/defs';

describe('AncientRealms headless domain', () => {
    it('executes commands, summons Chosen Hero, and persists via SaveRegistry v1', () => {
        const mem = memoryStore();
        const mkGame = (handoff?: AncientRealmsHandoffPayload | null) =>
            createGame({
                timestep: 'fixed',
                fixedDt: 1 / 60,
                plugins: [
                    definePlugin('ancient-realms.save.mem', (ctx) => {
                        ctx.provide(SAVE, new SaveRegistry('ancient-realms.test', mem, 10));
                    }),
                    createAncientRealmsDomainPlugin({ seed: 12345, initialHandoff: handoff }),
                ],
            });

        const g1 = mkGame();
        const s1 = g1.require(ANCIENT_REALMS_STATE);
        expect(s1.activeCiv).toBe('huaxia');
        expect(s1.citizens.length).toBeGreaterThanOrEqual(16);

        expect(g1.commands.dispatch({ source: 'test', op: 'realms.switchCiv', args: { civ: 'egypt' } }).ok).toBe(true);
        expect(g1.commands.dispatch({ source: 'test', op: 'realms.configHeroDraft', args: { lineage: 'guardian' } }).ok).toBe(true);
        expect(g1.commands.dispatch({ source: 'test', op: 'realms.summonHero', args: {} }).ok).toBe(true);
        expect(
            g1.commands.dispatch({
                source: 'test',
                op: 'realms.applyBrush',
                args: { brush: 'raise', x: -4.0, z: 1.5, dt: 0.25 },
            }).ok,
        ).toBe(true);

        for (let i = 0; i < 60; i++) g1.step(1 / 60);
        expect(s1.activeCiv).toBe('egypt');
        expect(s1.citizens.some((c) => c.isChosenHero && c.heroLineage === 'guardian')).toBe(true);
        g1.require(SAVE).save();

        // Reload in a fresh game instance from SaveRegistry
        const g2 = mkGame();
        const s2 = g2.require(ANCIENT_REALMS_STATE);
        expect(s2.activeCiv).toBe('egypt');
        expect(s2.citizens.length).toBe(s1.citizens.length);

        // Verify Homepage -> Full Game `?handoff=` overrides older save cleanly
        const g3 = mkGame({
            v: 1,
            c: 'babylon',
            t: 'night',
            wp: 76,
            pr: 68,
            hb: 0b011111,
            pop: 24,
            ed: [[28, 22, 2, 0]],
        });
        const s3 = g3.require(ANCIENT_REALMS_STATE);
        expect(s3.activeCiv).toBe('babylon');
        expect(s3.timeOfDay).toBe('night');
        expect(s3.handoffImported).toBe(true);
        expect(s3.buildings.find((b) => b.kind === 0)?.progress).toBe(76);

        // Verify OrbisLoom Studio Domain Atlas live balance table mutation takes effect immediately
        const prevGain = GOD_POWERS.bloomProsperityGain;
        const beforeProsperity = s3.prosperity;
        try {
            GOD_POWERS.bloomProsperityGain = 10;
            g3.commands.dispatch({
                source: 'studio-devtools',
                op: 'realms.applyBrush',
                args: { brush: 'bloom', x: -5.0, z: 2.0, dt: 0.1 },
            });
            expect(s3.prosperity).toBeGreaterThanOrEqual(Math.min(100, beforeProsperity + 9.9));
        } finally {
            GOD_POWERS.bloomProsperityGain = prevGain;
        }
        expect(REALM_BALANCE.wonderProgressPerTrip).toBeGreaterThan(0);
    });
});
