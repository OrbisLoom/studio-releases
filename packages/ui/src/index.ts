// Theme & Utilities
export * from './theme';
export { cn } from './utils/cn';
export {
  detectPlatform,
  formatShortcut,
  isMacPlatform,
  setPlatformOverride,
  type DesktopPlatform,
} from './utils/platform';
export { useAsyncAction, usePendingKeys } from './utils/useAsyncAction';

// Base Primitives
export { Badge, badgeVariants, type BadgeProps, type BadgeVariants } from './components/Badge';
export { Button, buttonVariants, type ButtonProps, type ButtonVariants } from './components/Button';
export { Checkbox, type CheckboxProps } from './components/Checkbox';
export { Collapsible, CollapsibleContent, CollapsibleTrigger } from './components/Collapsible';
export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  type DialogContentProps,
} from './components/Dialog';
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type DropdownMenuItemProps,
} from './components/DropdownMenu';
export { EmptyState, Kbd, type EmptyStateProps } from './components/EmptyState';
export { IconButton, iconButtonVariants, type IconButtonProps, type IconButtonVariants } from './components/IconButton';
export { Input, inputWrapperVariants, type InputProps, type InputWrapperVariants } from './components/Input';
export { NumberScrubInput, type NumberScrubInputProps } from './components/NumberScrubInput';
export { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger, type PopoverContentProps } from './components/Popover';
export {
  SegmentedControl,
  segmentedItemVariants,
  segmentedTrackVariants,
  type SegmentedControlProps,
  type SegmentedOption,
  type SegmentedTrackVariants,
} from './components/SegmentedControl';
export { Select, type SelectOption, type SelectProps } from './components/Select';
export { Slider, type SliderProps } from './components/Slider';
export {
  Skeleton,
  Spinner,
  TopActivityBar,
  type SkeletonProps,
  type SpinnerProps,
  type TopActivityBarProps,
} from './components/Spinner';
export { Switch, type SwitchProps } from './components/Switch';
export { Tabs, TabsContent, TabsList, TabsTrigger, type TabsListProps, type TabsTriggerProps } from './components/Tabs';
export { Textarea, type TextareaProps } from './components/Textarea';
export { toast, ToastProvider, useToast, type ToastItem, type ToastTone } from './components/Toast';
export { Tooltip, TooltipProvider, type TooltipProps } from './components/Tooltip';

// Studio Composite Components
export {
  AspectRatioSelect,
  DEFAULT_ASPECT_RATIOS,
  type AspectRatioOption,
  type AspectRatioSelectProps,
} from './studio/AspectRatioSelect';
export { AssetMediaCard, type AssetMediaCardProps } from './studio/AssetMediaCard';
export { ColorField, type ColorFieldProps } from './studio/ColorField';
export { CommandPalette, type CommandPaletteItem, type CommandPaletteProps } from './studio/CommandPalette';
export {
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelFooter,
  FloatingPanelHeader,
  type FloatingPanelHeaderProps,
  type FloatingPanelProps,
} from './studio/FloatingPanel';
export { FloatingToolbar, ToolbarDivider, type FloatingToolbarProps } from './studio/FloatingToolbar';
export {
  InspectorSection,
  PropertyRow,
  type InspectorSectionProps,
  type PropertyRowProps,
} from './studio/InspectorSection';
export { LiveStatusPill, type LiveStatusPillProps } from './studio/LiveStatusPill';
export { ModelPicker, type ModelPickerItem, type ModelPickerProps } from './studio/ModelPicker';
export { PromptComposer, type PromptComposerProps } from './studio/PromptComposer';
export { ThemeToggle, type ThemeToggleProps } from './studio/ThemeToggle';
export { Vec3Field, type Vec3FieldProps, type Vec3Tuple } from './studio/Vec3Field';
export {
  DesktopWindowFrame,
  WindowControls,
  type DesktopWindowFrameProps,
  type WindowControlsProps,
} from './studio/WindowControls';
