import { CodeIcon, FolderIcon, PlusIcon, SaveIcon } from '@orbisloom/icons';
import { Badge, Button, cn, Input, Kbd, Spinner } from '@orbisloom/ui';
import { memo, useState } from 'react';

export interface CodeWorkspaceProps {
  scriptPath: string;
  entryScriptPath?: string;
  scriptFiles?: string[];
  scriptCode: string;
  compileMessage: string;
  compiling?: boolean;
  onSelectFile?: (path: string) => void;
  onCreateFile?: (path: string) => void;
  onChangeCode: (code: string) => void;
  onCompileAndSwap: () => void;
}

export const CodeWorkspace = memo(function CodeWorkspace({
  scriptPath,
  entryScriptPath = 'scripts/worldPlugin.ts',
  scriptFiles = [],
  scriptCode,
  compileMessage,
  compiling = false,
  onSelectFile,
  onCreateFile,
  onChangeCode,
  onCompileAndSwap,
}: CodeWorkspaceProps) {
  const isError = compileMessage.toLowerCase().includes('error');
  const [creating, setCreating] = useState(false);
  const [newFilePath, setNewFilePath] = useState('scripts/domains/newSystem.ts');

  const files = scriptFiles.length > 0 ? scriptFiles : [scriptPath];

  const handleCreate = () => {
    let clean = newFilePath.trim().replace(/\\/g, '/');
    if (!clean) return;
    if (!clean.startsWith('scripts/')) clean = `scripts/${clean}`;
    if (!/\.(ts|tsx|js)$/.test(clean)) clean += '.ts';
    onCreateFile?.(clean);
    setCreating(false);
    setNewFilePath('scripts/domains/newSystem.ts');
  };

  return (
    <div className="h-full flex min-h-0">
      {/* Multi-file Project Script Tree */}
      <aside className="w-[228px] shrink-0 border-r border-ol-border-l1 bg-ol-bg-base/70 flex flex-col min-h-0">
        <div className="px-3 py-2.5 border-b border-ol-border-l1 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-ol-body-xs font-semibold text-ol-text-secondary">
            <FolderIcon size={13} className="text-ol-text-highlight" />
            <span>scripts/ ({files.length})</span>
          </span>
          {onCreateFile && (
            <Button
              size="xs"
              variant="ghost"
              leadIcon={<PlusIcon size={11} />}
              onClick={() => setCreating((v) => !v)}
            >
              新建
            </Button>
          )}
        </div>

        {creating && (
          <div className="p-2 border-b border-ol-border-l1 bg-ol-bg-overlay/50 space-y-1.5">
            <Input
              size="sm"
              autoFocus
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') setCreating(false);
              }}
              className="font-mono text-ol-body-sm"
            />
            <div className="flex items-center justify-end gap-1">
              <Button size="xs" variant="ghost" onClick={() => setCreating(false)}>
                取消
              </Button>
              <Button size="xs" variant="invert" onClick={handleCreate}>
                创建
              </Button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
          {files.map((rel) => {
            const active = rel === scriptPath;
            const isEntry = rel === entryScriptPath;
            const short = rel.replace(/^scripts\//, '');
            return (
              <button
                key={rel}
                type="button"
                onClick={() => onSelectFile?.(rel)}
                className={cn(
                  'w-full text-left px-2 py-1.5 rounded-ol-6 text-ol-body-xs font-mono flex items-center justify-between gap-1.5 border cursor-pointer transition-colors',
                  active
                    ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-default font-medium'
                    : 'bg-transparent border-transparent text-ol-text-secondary hover:bg-ol-bg-overlay hover:text-ol-text-default',
                )}
              >
                <span className="truncate">{short}</span>
                {isEntry && (
                  <Badge size="sm" tone="ai">
                    entry
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Script Editor */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-ol-border-l1 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CodeIcon size={15} className="text-ol-text-highlight shrink-0" />
            <span className="font-mono text-ol-mono-sm font-medium text-ol-text-default truncate">
              {scriptPath}
            </span>
            <Badge tone={compiling ? 'ai' : isError ? 'danger' : 'neutral'} size="sm">
              {compiling && <Spinner size="xs" />}
              {compiling ? 'Compiling & hot-swapping…' : compileMessage}
            </Badge>
          </div>
          <Button
            size="sm"
            variant="invert"
            loading={compiling}
            leadIcon={<SaveIcon />}
            caption={<Kbd>Ctrl+S</Kbd>}
            onClick={onCompileAndSwap}
          >
            Save &amp; Hot-Swap
          </Button>
        </div>
        <textarea
          value={scriptCode}
          spellCheck={false}
          onChange={(e) => onChangeCode(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
              e.preventDefault();
              onCompileAndSwap();
            }
          }}
          className="flex-1 w-full p-4 bg-ol-bg-canvas text-ol-text-default font-mono text-[13px] leading-relaxed border-0 outline-none resize-none"
        />
      </div>
    </div>
  );
});
