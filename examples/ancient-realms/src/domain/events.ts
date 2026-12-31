import { createEvents, event } from '@orbisloom/vertecs/core/EventBus';
import type { CivId, HeroLineageId } from './state';

export const ancientRealmsEvents = createEvents({
    sfx: event<{ kind: 'rain' | 'sculpt' | 'bolt' | 'wind' | 'bloom' | 'chime' | 'splash'; x?: number; z?: number }>(),
    lightningStrike: event<{ x: number; y: number; z: number; breachedDam: boolean }>(),
    cultureSwapped: event<{ civ: CivId }>(),
    heroBorn: event<{ uid: number; name: string; lineage: HeroLineageId; x: number; z: number }>(),
    wonderCompleted: event<{ civ: CivId; prosperityScore: number }>(),
    muteChanged: event<{ muted: boolean }>(),
});
