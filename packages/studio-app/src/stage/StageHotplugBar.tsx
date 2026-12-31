import { ChevronDownIcon, ChevronRightIcon, FocusIcon, PackageIcon, ScaleIcon, SparklesIcon } from '@orbisloom/icons';
import type { OrbisCanvasNode, StageLookPreset } from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FloatingToolbar,
  SegmentedControl,
  ToolbarDivider,
  Tooltip,
} from '@orbisloom/ui';

export interface StageHotplugBarProps {
  node: OrbisCanvasNode;
  look: StageLookPreset;
  showHumanScale: boolean;
  onReturnToCanvas: () => void;
  onChangeLook: (look: StageLookPreset) => void;
  onToggleHumanScale: () => void;
  onMentionStage: () => void;
  onPublishNode: (route: 'shared_vault' | 'game_local') => void;
}

export function StageHotplugBar({
  node,
  look,
  showHumanScale,
  onReturnToCanvas,
  onChangeLook,
  onToggleHumanScale,
  onMentionStage,
  onPublishNode,
}: StageHotplugBarProps) {
  const cands = node.candidates ?? [];
  const adoptedSha = node.contentRef?.sha256;
  const adopted =
    (adoptedSha ? cands.find((c) => c.artifactRef.sha256 === adoptedSha) : undefined) ??
    (node.status === 'adopted' ? cands[0] : undefined);
  const hasDeliverable = Boolean(adopted || adoptedSha);
  const delivery = node.extensions?.['orbisloom.delivery'];

  return (
    <FloatingToolbar
      data-testid="stage-hotplug-bar"
      className="justify-self-center pointer-events-auto ol-app-no-drag max-w-[calc(100vw-380px)] overflow-x-auto"
    >
      <Button size="sm" variant="subtle" onClick={onReturnToCanvas}>
        ← 返回画布
      </Button>

      <div className="flex items-center gap-1.5 px-1 text-ol-body-sm text-ol-text-secondary shrink-0">
        <ChevronRightIcon size={13} className="text-ol-text-tertiary" />
        <span className="font-semibold text-ol-text-default max-w-[180px] truncate">{node.title}</span>
        {adopted && (
          <Badge tone="ai" size="sm">
            {adopted.label}
          </Badge>
        )}
        {delivery && (
          <Badge tone="success" size="sm">
            {delivery.deliveryRoute === 'shared_vault' ? '已入共享仓' : '已入游戏仓'}
          </Badge>
        )}
      </div>

      <ToolbarDivider />

      <SegmentedControl<StageLookPreset>
        size="sm"
        value={look}
        onChange={onChangeLook}
        options={[
          { value: 'clay', label: '粘土' },
          { value: 'ink', label: '墨线' },
          { value: 'whitebox', label: '白盒' },
          { value: 'value3', label: '明度' },
        ]}
      />

      <Tooltip content="显示 1.60m 标准角色比例参照">
        <Button
          size="sm"
          variant={showHumanScale ? 'subtle' : 'ghost'}
          leadIcon={<ScaleIcon size={14} />}
          onClick={onToggleHumanScale}
        >
          1.60m 角色尺
        </Button>
      </Tooltip>

      <Tooltip content="截取当前视口并生成 @ 批注令牌">
        <Button size="sm" variant="outline" leadIcon={<FocusIcon size={14} />} onClick={onMentionStage}>
          @ 批注视口
        </Button>
      </Tooltip>

      {hasDeliverable && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="invert" trailingIcon={<ChevronDownIcon size={13} />}>
              发布资产
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[220px]">
            <DropdownMenuItem icon={<SparklesIcon />} onSelect={() => onPublishNode('shared_vault')}>
              发布到共享资产仓 (L3)
            </DropdownMenuItem>
            <DropdownMenuItem icon={<PackageIcon />} onSelect={() => onPublishNode('game_local')}>
              发布到当前游戏仓 (L4)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </FloatingToolbar>
  );
}
