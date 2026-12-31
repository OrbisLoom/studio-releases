import { CastIcon, ForgeIcon, PlusIcon } from '@orbisloom/icons';
import { Badge, Button } from '@orbisloom/ui';
import { memo } from 'react';

export interface ForgeCastWorkspaceProps {
  mode: 'forge' | 'cast';
  creating?: boolean;
  onCreateSample: () => Promise<void>;
}

export const ForgeCastWorkspace = memo(function ForgeCastWorkspace({
  mode,
  creating = false,
  onCreateSample,
}: ForgeCastWorkspaceProps) {
  const isForge = mode === 'forge';

  return (
    <div className="h-full overflow-auto flex items-center justify-center p-6">
      <div className="max-w-xl w-full rounded-ol-16 border border-ol-border-l2 bg-ol-bg-float p-6 space-y-4 shadow-ol-300">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-ol-10 bg-ol-bg-overlay border border-ol-border-l1 flex items-center justify-center text-ol-text-highlight">
              {isForge ? <ForgeIcon size={18} /> : <CastIcon size={18} />}
            </div>
            <div>
              <h2 className="text-ol-heading-md m-0">
                {isForge ? 'Forge 3D Procedural Workbench' : 'Cast Character, Motion & Voice'}
              </h2>
              <div className="text-ol-body-xs text-ol-text-tertiary font-mono">
                {isForge ? '@orbisloom/vertecs-forge' : '@orbisloom/vertecs-cast'}
              </div>
            </div>
          </div>
          <Badge tone="highlight">Integration Slot</Badge>
        </div>

        <p className="text-ol-body-sm text-ol-text-secondary m-0 leading-relaxed">
          {isForge
            ? '20 zero-floating procedural primitives, <2ms 6-point topological QA, terrain sculpting, GPU grass, and direct .glb export into this project’s forge/ & CAS assets/blobs/.'
            : 'ActorAuthoringSession, procedural rig, stylized acoustic voice synth & foley, exporting pure ActorAsset manifests into cast/.'}
        </p>

        <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-4 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-ol-body-sm-strong text-ol-text-default">
              {isForge ? 'Quick Blueprint Authoring' : 'Quick Actor Authoring'}
            </div>
            <div className="text-ol-body-xs text-ol-text-tertiary">
              {isForge
                ? 'Write forge/lantern_post_v1.blueprint.json and spawn a live proxy in World.'
                : 'Write cast/navigator_cat.actor.json and place an actor proxy in World.'}
            </div>
          </div>
          <Button variant="invert" size="sm" loading={creating} leadIcon={<PlusIcon />} onClick={onCreateSample}>
            {isForge ? 'Create Blueprint' : 'Create Actor'}
          </Button>
        </div>
      </div>
    </div>
  );
});
