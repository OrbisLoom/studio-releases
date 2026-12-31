import { describe, expect, it } from 'vitest';
import type { SceneDoc } from '@orbisloom/studio-protocol';
import { StudioWorldState } from '../src/kernel/studioWorldState';

function makeScene(): SceneDoc {
  return {
    version: 1,
    name: 'Collab Undo World',
    style: 'obsidian',
    ambientColor: '#1e293b',
    fogColor: '#070b14',
    camera: { position: [5, 4, 5], target: [0, 0, 0], fov: 45 },
    entities: [
      {
        id: 'hut',
        name: 'Thatched Hut',
        kind: 'primitive',
        primitive: 'box',
        position: [0, 0.5, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: '#8b5a2b',
        visible: true,
      },
    ],
  };
}

describe('StudioWorldState Per-Actor & Per-Transaction Isolated Undo', () => {
  it('Alice Ctrl+Z only reverts Alice edits without touching background AGY agent edits', () => {
    const state = new StudioWorldState({ onSceneChanged: () => {} });
    state.loadScene(makeScene(), []);

    // 1. Alice moves the hut
    const moveRes = state.execCommand(
      'world.updateEntity',
      { id: 'hut', position: [4, 0.5, 2] },
      'user:alice',
    );
    expect(moveRes.ok).toBe(true);

    // 2. Background AGY agent spawns a Lighthouse and repaints the hut in turn 'turn-agy-1'
    const spawnRes = state.execCommand(
      'world.spawnEntity',
      { id: 'lighthouse', name: 'Harbor Lighthouse', primitive: 'cylinder', position: [-3, 1, -2] },
      'agent:agy',
      'turn-agy-1',
    );
    expect(spawnRes.ok).toBe(true);

    const matRes = state.execCommand(
      'world.setMaterial',
      { id: 'hut', color: '#cbd5e1' },
      'agent:agy',
      'turn-agy-1',
    );
    expect(matRes.ok).toBe(true);

    // 3. Alice presses Ctrl+Z -> ONLY Alice's hut move reverts to [0, 0.5, 0],
    //    AND world.undo returns concrete `undoneCommands` ready for peer WS broadcast!
    // AGY's Lighthouse and stone hut color remain 100% intact!
    const undoAlice = state.execCommand('world.undo', { source: 'user:alice' }, 'user:alice');
    expect(undoAlice.ok).toBe(true);
    const aliceUndone = (undoAlice.data as { undoneCommands?: Array<{ op: string; args: Record<string, unknown> }> })
      ?.undoneCommands;
    expect(aliceUndone).toBeDefined();
    expect(aliceUndone!.length).toBe(1);
    expect(aliceUndone![0].op).toBe('world.updateEntity');
    expect(aliceUndone![0].args.id).toBe('hut');

    const sceneAfterAliceUndo = state.getScene();
    const hut = sceneAfterAliceUndo.entities.find((e) => e.id === 'hut')!;
    const lighthouse = sceneAfterAliceUndo.entities.find((e) => e.id === 'lighthouse');
    expect(hut.position).toEqual([0, 0.5, 0]);
    expect(hut.color).toBe('#cbd5e1');
    expect(lighthouse).toBeTruthy();

    // 4. Producer clicks "Rollback AGY Turn 1" -> BOTH Lighthouse and stone color revert cleanly
    //    and return exact inverse commands for peer replication!
    const rollbackAgy = state.execCommand('world.undo', { txId: 'turn-agy-1' }, 'user:alice');
    expect(rollbackAgy.ok).toBe(true);
    const agyUndone = (rollbackAgy.data as { undoneCommands?: Array<{ op: string; args: Record<string, unknown> }> })
      ?.undoneCommands;
    expect(agyUndone?.map((c) => c.op)).toContain('world.deleteEntity');

    const sceneAfterAgyRollback = state.getScene();
    expect(sceneAfterAgyRollback.entities.find((e) => e.id === 'lighthouse')).toBeUndefined();
    expect(sceneAfterAgyRollback.entities.find((e) => e.id === 'hut')?.color).toBe('#8b5a2b');
  });
});
