import { Pin } from "lucide-react";
import type { AchievementAward, AchievementId } from "@mindguide/contracts";
import { ACHIEVEMENT_CATALOG } from "./achievement-catalog";

export interface AchievementGridProps {
  achievements?: Partial<Record<AchievementId, AchievementAward>>;
  pinnedIds?: AchievementId[];
  onTogglePin?: (id: AchievementId) => void;
  isPinSaving?: boolean;
}

/**
 * Displays earned and locked learner achievements with optional pinning to the hero profile card.
 *
 * @param props - Earned achievements map and optional pinning controls (maximum 3 pinned).
 * @returns Achievements section element.
 */
export function AchievementGrid({
  achievements,
  pinnedIds = [],
  onTogglePin,
  isPinSaving = false,
}: AchievementGridProps) {
  const maxPinnedReached = pinnedIds.length >= 3;

  return (
    <section id="achievements" aria-label="Achievements" className="scroll-mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">Achievements</h2>
        {onTogglePin && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {maxPinnedReached
              ? "Up to 3 badges can be pinned to your profile."
              : `Pin up to 3 earned badges (${pinnedIds.length}/3 pinned).`}
          </p>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ACHIEVEMENT_CATALOG.map(({ id, title, description, Icon }) => {
          const award = achievements?.[id];
          const isPinned = pinnedIds.includes(id);
          const pinDisabled = isPinSaving || (!isPinned && maxPinnedReached);

          return (
            <div key={id} className={`flex flex-col rounded-2xl border p-4 ${award ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30" : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"}`}>
              <div className="flex items-start justify-between gap-2">
                <Icon className={`h-6 w-6 ${award ? "text-amber-600" : "text-slate-400"}`} />
                {award && onTogglePin && (
                  <button
                    type="button"
                    aria-pressed={isPinned}
                    disabled={pinDisabled}
                    onClick={() => onTogglePin(id)}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 ${
                      isPinned
                        ? "bg-indigo-600 text-white hover:bg-indigo-700"
                        : "border border-amber-300 bg-white/80 text-amber-900 hover:bg-white dark:border-amber-800 dark:bg-slate-900/70 dark:text-amber-200"
                    }`}
                  >
                    <Pin aria-hidden="true" className="h-3 w-3" />
                    <span>{isPinned ? "Pinned" : "Pin to profile"}</span>
                  </button>
                )}
              </div>
              <h3 className="mt-3 font-bold text-slate-950 dark:text-white">{title}</h3>
              <p className="mt-1 flex-1 text-xs text-slate-600 dark:text-slate-400">{description}</p>
              <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">{award ? "Earned" : "Not yet earned"}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
