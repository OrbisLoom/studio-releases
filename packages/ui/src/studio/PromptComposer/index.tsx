import { CameraIcon, SparklesIcon } from '@orbisloom/icons';
import { memo } from 'react';

import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Textarea } from '../../components/Textarea';
import { cn } from '../../utils/cn';
import { AspectRatioSelect } from '../AspectRatioSelect';
import { ModelPicker, type ModelPickerItem } from '../ModelPicker';

export interface PromptComposerProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  kind: 'image' | 'video';
  onKindChange: (kind: 'image' | 'video') => void;
  models: readonly ModelPickerItem[];
  modelId: string;
  onModelChange: (modelId: string) => void;
  aspectRatio: string;
  onAspectRatioChange: (ratio: string) => void;
  useViewportRef: boolean;
  onUseViewportRefChange: (checked: boolean) => void;
  onSubmit: () => void;
  submitting?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Lovart-inspired AI Generation Composer.
 * Combines prompt textarea, searchable model selector, aspect ratio picker, viewport reference toggle, and AI CTA.
 */
export const PromptComposer = memo(function PromptComposer({
  prompt,
  onPromptChange,
  kind,
  onKindChange,
  models,
  modelId,
  onModelChange,
  aspectRatio,
  onAspectRatioChange,
  useViewportRef,
  onUseViewportRefChange,
  onSubmit,
  submitting = false,
  disabled = false,
  className,
}: PromptComposerProps) {
  const selectedModel = models.find((m) => m.id === modelId);

  return (
    <div
      className={cn(
        'rounded-ol-12 border border-ol-border-l2 bg-ol-bg-float p-2.5 space-y-2.5 shadow-ol-100',
        className,
      )}
    >
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0">
          <ModelPicker
            models={models}
            value={modelId}
            kind={kind}
            onKindChange={onKindChange}
            onChange={onModelChange}
            disabled={disabled}
          />
        </div>
        <AspectRatioSelect
          value={aspectRatio}
          onChange={onAspectRatioChange}
          disabled={disabled}
        />
      </div>

      {selectedModel?.description && (
        <p className="text-ol-body-xs text-ol-text-tertiary m-0 leading-snug line-clamp-2">
          {selectedModel.description}
        </p>
      )}

      <Textarea
        value={prompt}
        disabled={disabled}
        onChange={(e) => onPromptChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && prompt.trim() && !disabled && !submitting) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder={
          kind === 'video'
            ? 'Describe camera motion and atmosphere (Ctrl+Enter to generate)...'
            : 'Describe texture or concept art (Ctrl+Enter to generate)...'
        }
        className="min-h-[78px]"
      />

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <Checkbox
          checked={useViewportRef}
          disabled={disabled}
          onChange={(e) => onUseViewportRefChange(e.target.checked)}
          label={
            <span className="inline-flex items-center gap-1 text-ol-body-xs text-ol-text-secondary">
              <CameraIcon size={12} />
              <span>{kind === 'video' ? '3D First Frame' : '3D Viewport Ref'}</span>
            </span>
          }
        />
        <Button
          variant="ai"
          size="sm"
          loading={submitting}
          disabled={disabled || !prompt.trim()}
          leadIcon={<SparklesIcon />}
          onClick={onSubmit}
        >
          {kind === 'video' ? 'Generate Video' : 'Generate'}
        </Button>
      </div>
    </div>
  );
});
