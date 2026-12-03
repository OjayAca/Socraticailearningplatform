import type { AvatarColorId, AvatarIconId, UserAvatar } from "@/types";

export const DEFAULT_USER_AVATAR: UserAvatar = {
  icon: "initials",
  color: "indigo",
};

interface AvatarIconOption {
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
