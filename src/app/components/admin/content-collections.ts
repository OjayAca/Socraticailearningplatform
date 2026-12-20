/** Firestore collections managed through the administrator content library and editor. */
export const CONTENT_COLLECTIONS = [
  "subjects",
  "topics",
  "problems",
  "formula_theorem_references",
  "socratic_prompt_bank",
  "misconception_categories",
  "difficulty_policies",
] as const;

/** Valid managed content collection identifier. */
export type ContentCollection = (typeof CONTENT_COLLECTIONS)[number];
