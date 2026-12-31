/**
 * `@orbisloom/studio-protocol/gameplayLoop`
 *
 * Re-exports the zero-dependency deterministic Gameplay Loop AST & simulator from
 * `@orbisloom/open-game-protocol/gameplay-loop` and provides starter loop presets for Canvas authoring.
 */
import {
  evaluateLoopExpr,
  formatLoopFormula,
  GameplayLoopSimulator,
  normalizeGameplayLoopSpec,
  parseLoopFormula,
  type GameplayEffectSpec,
  type GameplayGoldenTrace,
  type GameplayGoldenTraceStep,
  type GameplayLoopSpec,
  type GameplayNodeDef,
  type GameplayPoolDef,
  type GameplaySystemModuleDef,
  type GameplayWeightedBranch,
  type LoopExpr,
} from '@orbisloom/open-game-protocol/gameplay-loop';

export {
  evaluateLoopExpr,
  formatLoopFormula,
  GameplayLoopSimulator,
  normalizeGameplayLoopSpec,
  parseLoopFormula,
  type GameplayEffectSpec,
  type GameplayGoldenTrace,
  type GameplayGoldenTraceStep,
  type GameplayLoopSpec,
  type GameplayNodeDef,
  type GameplayPoolDef,
  type GameplaySystemModuleDef,
  type GameplayWeightedBranch,
  type LoopExpr,
};

export function createStarterGameplayLoopSpec(loopId = 'core_loop_1', title = '核心玩法循环沙盘'): GameplayLoopSpec {
  return normalizeGameplayLoopSpec({
    schema: 'open-game.gameplay-loop/v1',
    loopId,
    title,
    pools: [
      { id: 'stamina', label: '体力', valueMode: 'int32', initial: 30, min: 0, max: 30, starvationThreshold: 0 },
      { id: 'catch_bag', label: '收获箱', valueMode: 'int32', initial: 0, min: 0, max: 12 },
      { id: 'coins', label: '金币', valueMode: 'int32', initial: 0, min: 0 },
    ],
    modules: [
      {
        id: 'core',
        title: '核心采集与交易闭环',
        stage: 'core_loop',
        enabledInSim: true,
        engineContract: {
          commands: [
            { name: 'gameplay.gather', linkedActionId: 'act_gather' },
            { name: 'gameplay.trade', linkedActionId: 'act_trade' },
            { name: 'gameplay.rest', linkedActionId: 'act_rest' },
          ],
          events: ['gathered', 'traded', 'rested'],
          invariants: ['stamina within [0, 30]', 'coins >= 0'],
        },
      },
      {
        id: 'upgrade_exp',
        title: '装备强化拓展系统',
        stage: 'expansion',
        enabledInSim: false,
        engineContract: {
          commands: [{ name: 'gameplay.bonusTick' }],
          events: ['bonus_yield'],
          invariants: ['passive yield never exceeds bag cap'],
        },
      },
    ],
    nodes: [
      {
        id: 'act_gather',
        kind: 'action',
        moduleId: 'core',
        priority: 20,
        label: '出海采集 (-10体力, +2收获)',
        trigger: { mode: 'manual' },
        guard: parseLoopFormula('stamina >= 10 && catch_bag <= 10'),
        cooldownTicks: 0,
        effects: [
          { poolId: 'stamina', mode: 'sub', amount: { op: 'const', value: 10 } },
          { poolId: 'catch_bag', mode: 'add', amount: { op: 'const', value: 2 } },
        ],
        emitsEvent: 'gathered',
      },
      {
        id: 'act_trade',
        kind: 'action',
        moduleId: 'core',
        priority: 15,
        label: '市集出售 (按收获整除换金币)',
        trigger: { mode: 'manual' },
        guard: parseLoopFormula('catch_bag >= 2'),
        cooldownTicks: 0,
        effects: [
          { poolId: 'coins', mode: 'add', amount: parseLoopFormula('idiv(catch_bag, 2) * 15') },
          { poolId: 'catch_bag', mode: 'set', amount: { op: 'const', value: 0 } },
        ],
        emitsEvent: 'traded',
      },
      {
        id: 'act_rest',
        kind: 'action',
        moduleId: 'core',
        priority: 10,
        label: '营地休整 (+20体力)',
        trigger: { mode: 'manual' },
        guard: parseLoopFormula('stamina < 20'),
        cooldownTicks: 0,
        effects: [{ poolId: 'stamina', mode: 'add', amount: { op: 'const', value: 20 } }],
        emitsEvent: 'rested',
      },
      {
        id: 'rule_upgrade_yield',
        kind: 'rule',
        moduleId: 'upgrade_exp',
        priority: 5,
        label: '自动渔网每 3 步额外 +1 收获',
        trigger: { mode: 'every_ticks', intervalTicks: 3 },
        guard: parseLoopFormula('catch_bag < 12'),
        cooldownTicks: 0,
        effects: [{ poolId: 'catch_bag', mode: 'add', amount: { op: 'const', value: 1 } }],
      },
    ],
    extensions: {},
  });
}
