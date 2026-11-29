import { Calculator, Compass, Network, Sparkles } from "lucide-react";
import { isValidProfilePhotoDataUrl } from "@/lib/media/profile-photo";
import type { AvatarColorId, AvatarIconId, UserAvatar } from "@/types";

export const DEFAULT_USER_AVATAR: UserAvatar = {
  icon: "initials",
  color: "indigo",
};

export interface AvatarIconOption {
  readonly id: AvatarIconId;
  readonly label: string;
  readonly glyph?: string;
}

export const AVATAR_ICON_OPTIONS: ReadonlyArray<AvatarIconOption> = [
  { id: "initials", label: "Initials" },
  { id: "sigma", label: "Sigma", glyph: "Σ" },
  { id: "pi", label: "Pi", glyph: "π" },
  { id: "lambda", label: "Lambda", glyph: "λ" },
  { id: "compass", label: "Compass" },
  { id: "network", label: "Graph" },
  { id: "sparkles", label: "Spark" },
  { id: "calculator", label: "Calculator" },
];

export interface AvatarColorOption {
  readonly id: AvatarColorId;
  readonly label: string;
  readonly containerClass: string;
  readonly swatchClass: string;
}

export const AVATAR_COLOR_OPTIONS: ReadonlyArray<AvatarColorOption> = [
  {
    id: "indigo",
    label: "Indigo",
    containerClass:
      "bg-indigo-100 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/30",
    swatchClass: "bg-indigo-600 dark:bg-indigo-400",
  },
  {
    id: "emerald",
    label: "Emerald",
    containerClass:
      "bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/30",
    swatchClass: "bg-emerald-600 dark:bg-emerald-400",
  },
  {
    id: "amber",
    label: "Amber",
    containerClass:
      "bg-amber-100 text-amber-700 ring-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/30",
    swatchClass: "bg-amber-500 dark:bg-amber-400",
  },
  {
    id: "rose",
    label: "Rose",
    containerClass:
      "bg-rose-100 text-rose-700 ring-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:ring-rose-500/30",
    swatchClass: "bg-rose-600 dark:bg-rose-400",
  },
  {
    id: "sky",
    label: "Sky",
    containerClass:
      "bg-sky-100 text-sky-700 ring-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:ring-sky-500/30",
    swatchClass: "bg-sky-600 dark:bg-sky-400",
  },
  {
    id: "violet",
    label: "Violet",
    containerClass:
      "bg-violet-100 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-300 dark:ring-violet-500/30",
    swatchClass: "bg-violet-600 dark:bg-violet-400",
  },
];

const COLOR_MAP: Readonly<Record<AvatarColorId, AvatarColorOption>> = Object.fromEntries(
  AVATAR_COLOR_OPTIONS.map((option) => [option.id, option]),
) as Record<AvatarColorId, AvatarColorOption>;

const SIZE_CLASSES = {
  sm: {
    container: "h-9 w-9 text-xs",
    icon: "h-4 w-4",
    glyph: "text-sm",
  },
  md: {
    container: "h-12 w-12 text-base",
    icon: "h-5 w-5",
    glyph: "text-lg",
  },
  lg: {
    container: "h-28 w-28 sm:h-32 sm:w-32 text-3xl sm:text-4xl",
    icon: "h-11 w-11 sm:h-12 sm:w-12",
    glyph: "text-4xl sm:text-5xl",
  },
} as const;

/**
 * Extracts up to two uppercase initials from a user display name.
 *
 * @param displayName - User display name.
 * @returns One or two uppercase initials (falling back to `"U"`).
 */
export function getInitials(displayName: string): string {
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return initials || "U";
}

export interface UserAvatarBadgeProps {
  displayName: string;
  avatar?: UserAvatar;
  photoDataUrl?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}

function renderPresetIcon(icon: AvatarIconId, displayName: string, size: keyof typeof SIZE_CLASSES) {
  const iconClass = SIZE_CLASSES[size].icon;
  const glyphClass = SIZE_CLASSES[size].glyph;

  switch (icon) {
    case "sigma":
      return <span aria-hidden="true" className={`font-serif font-bold leading-none ${glyphClass}`}>Σ</span>;
    case "pi":
      return <span aria-hidden="true" className={`font-serif font-bold leading-none ${glyphClass}`}>π</span>;
    case "lambda":
      return <span aria-hidden="true" className={`font-serif font-bold leading-none ${glyphClass}`}>λ</span>;
    case "compass":
      return <Compass aria-hidden="true" className={iconClass} />;
    case "network":
      return <Network aria-hidden="true" className={iconClass} />;
    case "sparkles":
      return <Sparkles aria-hidden="true" className={iconClass} />;
    case "calculator":
      return <Calculator aria-hidden="true" className={iconClass} />;
    case "initials":
    default:
      return <span>{getInitials(displayName)}</span>;
  }
}

/**
 * Renders a circular user avatar displaying a validated uploaded photo, preset STEM icon, or initials.
 *
 * @param props - Display name, optional avatar preset, optional photo data URL, and size variant.
 * @returns Circular avatar element.
 */
export function UserAvatarBadge({
  displayName,
  avatar,
  photoDataUrl,
  size = "md",
  className = "",
}: UserAvatarBadgeProps) {
  const resolvedAvatar = avatar ?? DEFAULT_USER_AVATAR;
  const colorOption = COLOR_MAP[resolvedAvatar.color] ?? COLOR_MAP.indigo;
  const sizeStyles = SIZE_CLASSES[size];
  const hasPhoto = isValidProfilePhotoDataUrl(photoDataUrl);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold ring-1 select-none ${sizeStyles.container} ${
        hasPhoto ? "bg-slate-100 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700" : colorOption.containerClass
      } ${className}`.trim()}
    >
      {hasPhoto ? (
        <img
          src={photoDataUrl}
          alt={`${displayName} profile photo`}
          className="h-full w-full object-cover"
        />
      ) : (
        renderPresetIcon(resolvedAvatar.icon, displayName, size)
      )}
    </span>
  );
}
