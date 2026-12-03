import { Award, Flame, Footprints, Star } from "lucide-react";
import type { AchievementId } from "@mindguide/contracts";

export const ACHIEVEMENT_CATALOG: ReadonlyArray<{
  id: AchievementId;
  title: string;
  description: string;
  Icon: typeof Award;
}> = [
  { id: "first_step", title: "First Step", description: "Complete your first learning session.", Icon: Footprints },
  { id: "dedicated_learner", title: "Dedicated Learner", description: "Complete five learning sessions.", Icon: Award },
  { id: "three_day_streak", title: "Three-Day Streak", description: "Learn on three consecutive days.", Icon: Flame },
  { id: "strong_reasoner", title: "Strong Reasoner", description: "Earn a scorecard total of 80 or higher.", Icon: Star },
];
