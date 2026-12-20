import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { adminUpsertContent } from "@/lib/secure-api";
import { Alert } from "../ui/alert";
import { Skeleton } from "../ui/skeleton";

interface PrivacyFieldConfig {
  readonly key: string;
  readonly label: string;
  readonly type: "text" | "number" | "date";
  readonly placeholder: string;
  readonly helper: string;
}

const everydayFields: ReadonlyArray<PrivacyFieldConfig> = [
  {
    key: "sessionInactivityHours",
    label: "Student Session Timeout (Hours)",
    type: "number",
    placeholder: "e.g., 24",
    helper: "Automatically ends inactive student practice sessions after this many hours.",
  },
  {
    key: "studyClosedAt",
    label: "End-of-Term Closure Date (Optional)",
    type: "date",
    placeholder: "",
    helper: "Optional reference date marking when the study or term ends.",
  },
];

const advancedPolicyFields: ReadonlyArray<PrivacyFieldConfig> = [
  {
    key: "currentConsentVersion",
    label: "Active Consent Policy ID",
    type: "text",
    placeholder: "e.g., privacy-2026-07-18-gemini-v1",
    helper: "Must match an active privacy policy document in the system.",
  },
  {
    key: "policyEvidenceReference",
    label: "Policy Evidence Reference",
    type: "text",
    placeholder: "Optional approval or policy reference",
    helper: "Optional traceability note for the active consent notice.",
  },
  {
    key: "aiLogRetentionDays",
    label: "Legacy AI Log Retention (Days)",
    type: "number",
    placeholder: "e.g., 30",
    helper: "Recorded retention guideline in days.",
  },
  {
    key: "identifiableRetentionMonths",
    label: "Student Record Retention (Months)",
    type: "number",
    placeholder: "e.g., 12",
    helper: "Recorded retention guideline for identifiable student records.",
  },
];

const allFields = [...everydayFields, ...advancedPolicyFields];

/**
 * Typed editor for administrator-controlled privacy, consent, and inactivity settings.
 * Separates everyday session controls from advanced internal policy IDs and retention rules.
 */
export function AdminPrivacySettings() {
  const [values, setValues] = useState<Record<string, string>>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    db ? null : "Database configuration is unavailable.",
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!db) return;
    getDoc(doc(db, "system_settings", "privacy"))
      .then((snapshot) => {
        const data = snapshot.data() ?? {};
        const closed =
          data.studyClosedAt?.toDate?.() ??
          (data.studyClosedAt ? new Date(data.studyClosedAt) : null);
        setValues(
          Object.fromEntries(
            allFields.map(({ key }) => [
              key,
              key === "studyClosedAt"
                ? closed && !Number.isNaN(closed.getTime())
                  ? new Date(closed.getTime() + 8 * 3600000)
                      .toISOString()
                      .slice(0, 10)
                  : ""
                : String(data[key] ?? ""),
            ]),
          ),
        );
        setLoaded(true);
      })
      .catch((cause) =>
        setErrorMessage(
          cause instanceof Error ? cause.message : "Settings could not be loaded.",
        ),
      );
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!loaded || busy) return;
    if (!values.currentConsentVersion?.trim()) {
      setAdvancedOpen(true);
      const msg = "Active Consent Policy ID is required before saving.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const value: Record<string, unknown> = {
        currentConsentVersion: values.currentConsentVersion?.trim(),
        studyClosedAt: values.studyClosedAt
          ? Date.parse(`${values.studyClosedAt}T00:00:00+08:00`)
          : null,
      };
      for (const { key, type } of allFields) {
        if (key === "currentConsentVersion" || key === "studyClosedAt" || !values[key]?.trim())
          continue;
        value[key] = type === "number" ? Number(values[key]) : values[key].trim();
      }
      await adminUpsertContent({ collection: "system_settings", id: "privacy", value });
      const msg = "Settings saved.";
      setStatusMessage(msg);
      toast.success(msg);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Settings could not be saved.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  function renderField({ key, label, type, placeholder, helper }: PrivacyFieldConfig) {
    return (
      <div key={key} className="grid gap-1.5">
        <label className="grid gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
          <span>{label}</span>
          <input
            type={type}
            disabled={!loaded || busy}
            value={values[key] ?? ""}
            placeholder={placeholder}
            onChange={(event) =>
              setValues((previous) => ({ ...previous, [key]: event.target.value }))
            }
            min={
              type === "number"
                ? key === "identifiableRetentionMonths"
                  ? 0
                  : 1
                : undefined
            }
            max={
              key === "sessionInactivityHours"
                ? 720
                : key === "aiLogRetentionDays"
                  ? 3650
                  : key === "identifiableRetentionMonths"
                    ? 120
                    : undefined
            }
            step={
              type === "number"
                ? key === "identifiableRetentionMonths"
                  ? "any"
                  : 1
                : undefined
            }
            className="min-h-11 rounded-xl border border-slate-300 bg-white p-3 font-normal text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </label>
        <p className="text-xs font-normal text-slate-500 dark:text-slate-400">{helper}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMessage && (
        <Alert tone="error" onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </Alert>
      )}
      {statusMessage && (
        <Alert tone="success" onDismiss={() => setStatusMessage(null)}>
          {statusMessage}
        </Alert>
      )}
      {!loaded && !errorMessage && (
        <div role="status" aria-label="Loading settings" className="max-w-2xl space-y-3">
          <span className="sr-only">Loading settings…</span>
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      )}

      <form onSubmit={(event) => void save(event)} className="mt-4 grid max-w-2xl gap-5">
        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
          {everydayFields.map(renderField)}
        </div>

        <details
          open={advancedOpen}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <summary
            onClick={(event) => {
              event.preventDefault();
              setAdvancedOpen((previous) => !previous);
            }}
            className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-100"
          >
            <span>Advanced System Policies</span>
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 text-slate-500 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
            />
          </summary>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Internal policy identifiers and retention timelines. Leave blank to keep defaults.
          </p>
          <div className="mt-4 grid gap-4">{advancedPolicyFields.map(renderField)}</div>
        </details>

        <button
          type="submit"
          disabled={!loaded || busy}
          className="inline-flex min-h-11 w-fit items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
        >
          {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          <span>{busy ? "Saving settings..." : "Save Settings"}</span>
        </button>
      </form>
    </div>
  );
}
