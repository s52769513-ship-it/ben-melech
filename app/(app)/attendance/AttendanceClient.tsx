"use client";

import { useRouter } from "next/navigation";
import {
  useTransition,
  useState,
  useMemo,
  useRef,
  useEffect,
  useSyncExternalStore,
  Fragment,
  type ReactNode,
} from "react";
import {
  createMissingScoresAction,
  createScoreWithValue,
  getSederReport,
  updateScoreBoolean,
  updateScoreNumber,
} from "./actions";

// A bochur with no score row yet for this parasha: shown with this id until
// his first mark creates the row.
const NEW_SCORE_PREFIX = "new:";

// "א, ב וג" — up to five names, then "ועוד N".
function joinNames(names: string[]): string {
  if (names.length > 5) return `${names.slice(0, 4).join(", ")} ועוד ${names.length - 4}`;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} ו${names[names.length - 1]}`;
}

function createdText(n: number): string {
  return n === 0 ? "אין רשומות חסרות" : n === 1 ? "נוצרה רשומה אחת" : `נוצרו ${n} רשומות`;
}
import {
  AlertTriangle,
  Download,
  FileText,
  Printer,
  X,
  Search,
  Filter,
  Columns3,
  Lock,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  UserPlus,
  Check,
} from "lucide-react";
import { useSettings } from "@/lib/settings-context";
import { usePendingEdits } from "@/lib/use-pending-edits";
import { buildSederWorkbook } from "@/lib/seder-report";
import * as XLSX from "xlsx";

type Exam = { id: string; parasha: string; exam_date: string | null };

type StudentInfo = {
  id: string;
  first_name: string;
  last_name: string;
  city: string | null;
  coordinator_id?: string | null;
  group_id?: string | null;
  coordinator: { id: string; name: string } | null;
  // Airtable keeps these per bochur, so the overall rate costs no extra read.
  attendance_rate: number | null;
};

// Rows arrive flat, with one entry per bochur alongside them. Nesting the
// bochur in every row re-serialized his details once per parasha, which is what
// made the full-year view so heavy.
type ScoreRow = {
  id: string;
  student_id: string;
  exam_id: string;
  arrived_on_time: boolean;
  attended_seder: boolean;
  attended_class: boolean;
  weekly_summary: boolean;
  paid: boolean;
  chassidut_score: number | null;
  halacha_score: number | null;
  tefila_score: number | null;
  manual_points: number | null;
};

type Score = ScoreRow & { student: StudentInfo | null };

function getAttendanceBg(rate: number) {
  if (rate >= 80) return "bg-green-100 text-green-800";
  if (rate >= 60) return "bg-green-50 text-green-700";
  if (rate >= 40) return "bg-yellow-50 text-yellow-700";
  if (rate >= 20) return "bg-orange-50 text-orange-700";
  return "bg-red-50 text-red-700";
}

type BoolField = "arrived_on_time" | "attended_seder" | "attended_class" | "weekly_summary";

function CheckboxCell({
  scoreId,
  field,
  value,
  onToggle,
}: {
  scoreId: string;
  field: BoolField;
  value: boolean;
  onToggle: (scoreId: string, field: BoolField, value: boolean) => void;
}) {
  return (
    <button
      onClick={() => onToggle(scoreId, field, !value)}
      className={`mx-auto w-8 h-8 rounded-lg border-2 flex items-center justify-center text-lg transition-all ${
        value
          ? "bg-[#1e3a5f] border-[#1e3a5f] text-white"
          : "border-gray-300 text-transparent hover:border-gray-400"
      }`}
    >
      ✓
    </button>
  );
}

// Editable manual points cell — writes "הוספת נקודות ידני". The summer-zman
// points next to it are a formula in Airtable and cannot be written to.
function ManualPointsCell({
  scoreId,
  value,
  onSave,
}: {
  scoreId: string;
  value: number | null;
  onSave: (scoreId: string, value: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  // Escape removes the focused input, which fires blur on the way out. Without
  // this flag the cancel would save the very value it was meant to discard.
  const cancelled = useRef(false);

  if (editing) {
    return (
      <input
        type="number"
        min="0"
        defaultValue={value ?? ""}
        autoFocus
        className="w-16 text-center text-sm border border-blue-300 rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
        onBlur={(e) => {
          setEditing(false);
          if (cancelled.current) {
            cancelled.current = false;
            return;
          }
          const raw = e.target.value.trim();
          const next = raw === "" ? null : Number(raw);
          // A number field reports "" for anything it can't parse; saving that
          // as null would wipe the points the user meant to keep.
          if (next !== null && !Number.isFinite(next)) return;
          if (next !== value) onSave(scoreId, next);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            setEditing(false);
          }
        }}
      />
    );
  }
  return (
    <span
      onClick={() => setEditing(true)}
      className="cursor-pointer hover:bg-blue-50 rounded px-2 py-0.5 min-w-[2.5rem] inline-block text-center transition-colors"
      title="לחץ לעריכה"
    >
      {value ?? <span className="text-gray-300">—</span>}
    </span>
  );
}

function pointsOf(s: ScoreRow) {
  return (
    (s.arrived_on_time ? 1 : 0) +
    (s.attended_seder ? 1 : 0) +
    (s.attended_class ? 1 : 0) +
    (s.weekly_summary ? 1 : 0)
  );
}

// ─── Columns of the single-parasha table ─────────────────────────────────────
// One definition drives the header, the cells, Excel and print/PDF, so the
// order and visibility the user picks apply everywhere. "שם" is not listed: it
// is always shown and always first.

type ColumnKey = BoolField | "points" | "manual_points";

type CellHandlers = {
  onToggle: (scoreId: string, field: BoolField, value: boolean) => void;
  onManualPoints: (scoreId: string, value: number | null) => void;
};

type ColumnDef = {
  key: ColumnKey;
  label: string;
  headerClass?: string;
  cell: (s: Score, h: CellHandlers) => ReactNode;
  text: (s: Score) => string; // Excel
  html: (s: Score) => string; // print / PDF, a full <td>
};

const yesNoHtml = (v: boolean) => `<span class="${v ? "yes" : "no"}">${v ? "✓" : "✗"}</span>`;

function boolColumn(key: BoolField, label: string): ColumnDef {
  return {
    key,
    label,
    cell: (s, h) => <CheckboxCell scoreId={s.id} field={key} value={s[key]} onToggle={h.onToggle} />,
    text: (s) => (s[key] ? "כן" : "לא"),
    html: (s) => `<td>${yesNoHtml(s[key])}</td>`,
  };
}

const COLUMNS: ColumnDef[] = [
  boolColumn("arrived_on_time", "הגעה 5 דקות"),
  boolColumn("attended_seder", "השתתף בסדר"),
  boolColumn("attended_class", "השתתף בשיעור"),
  boolColumn("weekly_summary", "סיכום שבועי"),
  {
    key: "points",
    label: "נקודות",
    cell: (s) => {
      const points = pointsOf(s);
      return (
        <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold ${
          points === 4 ? "bg-green-100 text-green-700" :
          points >= 2 ? "bg-yellow-50 text-yellow-700" :
          points === 0 ? "bg-red-50 text-red-500" :
          "bg-gray-100 text-gray-600"
        }`}>
          {points}
        </span>
      );
    },
    text: (s) => String(pointsOf(s)),
    html: (s) => `<td class="pts">${pointsOf(s)}</td>`,
  },
  {
    key: "manual_points",
    label: "נקודות ידני",
    headerClass: "text-orange-600",
    cell: (s, h) => <ManualPointsCell scoreId={s.id} value={s.manual_points} onSave={h.onManualPoints} />,
    text: (s) => (s.manual_points == null ? "" : String(s.manual_points)),
    html: (s) => `<td>${s.manual_points ?? "—"}</td>`,
  },
];

const COLUMN_BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c])) as Record<ColumnKey, ColumnDef>;
const DEFAULT_ORDER = COLUMNS.map((c) => c.key);

type ColumnLayout = { order: ColumnKey[]; hidden: ColumnKey[] };
const DEFAULT_LAYOUT: ColumnLayout = { order: DEFAULT_ORDER, hidden: [] };

// The layout lives in localStorage, read through useSyncExternalStore so the
// server render and the first client render agree (both use the default) and
// the saved layout takes over right after hydration. A memory copy keeps the
// menu working when storage is blocked; the "storage" event syncs other tabs.
const COLUMNS_STORAGE_KEY = "attendance-columns";
const columnListeners = new Set<() => void>();
let columnsCache: string | null | undefined;

function readColumns(): string | null {
  if (columnsCache === undefined) {
    try {
      columnsCache = localStorage.getItem(COLUMNS_STORAGE_KEY);
    } catch {
      columnsCache = null;
    }
  }
  return columnsCache;
}

function writeColumns(raw: string | null) {
  columnsCache = raw;
  try {
    if (raw === null) localStorage.removeItem(COLUMNS_STORAGE_KEY);
    else localStorage.setItem(COLUMNS_STORAGE_KEY, raw);
  } catch { /* storage blocked — the memory copy still holds it */ }
  columnListeners.forEach((l) => l());
}

function subscribeColumns(callback: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== COLUMNS_STORAGE_KEY) return;
    columnsCache = undefined;
    callback();
  };
  columnListeners.add(callback);
  window.addEventListener("storage", onStorage);
  return () => {
    columnListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function parseLayout(raw: string | null): ColumnLayout {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const parsed = JSON.parse(raw);
    const known = new Set<string>(DEFAULT_ORDER);
    const order = Array.from(
      new Set<ColumnKey>(Array.isArray(parsed.order) ? parsed.order.filter((k: string) => known.has(k)) : [])
    );
    // Columns added after the layout was saved show up at the end, visible.
    DEFAULT_ORDER.forEach((k) => {
      if (!order.includes(k)) order.push(k);
    });
    const hidden: ColumnKey[] = Array.isArray(parsed.hidden)
      ? parsed.hidden.filter((k: string) => known.has(k))
      : [];
    return { order, hidden };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function isDefaultLayout(layout: ColumnLayout) {
  return layout.hidden.length === 0 && layout.order.every((k, i) => k === DEFAULT_ORDER[i]);
}

// "עמודות" button and its menu. A popover under the button on desktop, a
// bottom sheet on phones. Each row has a show/hide checkbox and up/down arrows;
// the row that just moved glows for a moment so the eye can follow it.
function ColumnsMenu({
  layout,
  onChange,
  onReset,
}: {
  layout: ColumnLayout;
  onChange: (next: ColumnLayout) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<{ key: ColumnKey; n: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | null>(null);

  const total = COLUMNS.length + 1; // + שם
  const shown = total - layout.hidden.length;
  const customized = !isDefaultLayout(layout);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  // Outside click and Escape close the menu; focus moves into it on open.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLInputElement>("input[type=checkbox]")?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Keep the keyboard on the arrow that was pressed after its row moves; when
  // the row hits the edge that arrow is disabled, so hand focus to its twin.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || !panelRef.current) return;
    pendingFocus.current = null;
    const [key, dir] = target.split(":");
    const pick = (d: string) =>
      panelRef.current!.querySelector<HTMLButtonElement>(`[data-move="${key}:${d}"]`);
    const btn = pick(dir);
    (btn && !btn.disabled ? btn : pick(dir === "up" ? "down" : "up"))?.focus();
  }, [layout.order]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 700);
    return () => clearTimeout(t);
  }, [flash]);

  function toggle(key: ColumnKey) {
    const isHidden = layout.hidden.includes(key);
    onChange({
      ...layout,
      hidden: isHidden ? layout.hidden.filter((k) => k !== key) : [...layout.hidden, key],
    });
    setAnnouncement(`${COLUMN_BY_KEY[key].label} ${isHidden ? "מוצגת" : "מוסתרת"}`);
  }

  function move(key: ColumnKey, dir: -1 | 1) {
    const order = [...layout.order];
    const i = order.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    pendingFocus.current = `${key}:${dir < 0 ? "up" : "down"}`;
    onChange({ ...layout, order });
    setFlash((f) => ({ key, n: (f?.n ?? 0) + 1 }));
    setAnnouncement(`${COLUMN_BY_KEY[key].label} במקום ${j + 2} מתוך ${total}`);
  }

  const arrowClass =
    "w-11 h-11 sm:w-8 sm:h-8 shrink-0 rounded-lg flex items-center justify-center text-gray-500 transition-colors hover:bg-white hover:text-[#1e3a5f] hover:shadow-sm active:scale-95 disabled:text-gray-200 disabled:hover:bg-transparent disabled:hover:shadow-none disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 motion-reduce:transition-none motion-reduce:active:scale-100";

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="attendance-columns-menu"
        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
          open
            ? "bg-[#1e3a5f] text-white border-[#1e3a5f]"
            : "bg-white text-[#1e3a5f] border-gray-200 hover:bg-gray-50"
        }`}
      >
        <Columns3 size={15} /> עמודות
        {layout.hidden.length > 0 && (
          <span
            className={`text-[11px] leading-none px-1.5 py-1 rounded-md tabular-nums ${
              open ? "bg-white/15 text-white" : "bg-[#1e3a5f]/10 text-[#1e3a5f]"
            }`}
            aria-label={`${shown} מתוך ${total} מוצגות`}
          >
            {shown}/{total}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Phone backdrop — the sheet covers the bottom of the screen */}
          <div className="fixed inset-0 z-40 bg-black/30 sm:hidden" onClick={close} aria-hidden="true" />

          <div
            ref={panelRef}
            id="attendance-columns-menu"
            role="dialog"
            aria-label="עמודות בטבלה"
            className="fixed inset-x-0 bottom-0 z-50 bg-white rounded-t-2xl shadow-[0_-8px_30px_rgba(15,23,42,0.12)] pb-[env(safe-area-inset-bottom)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80 sm:rounded-xl sm:border sm:border-gray-200 sm:shadow-lg sm:pb-0"
          >
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-gray-200 sm:hidden" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2">
              <div>
                <p className="text-sm font-bold text-gray-800">עמודות בטבלה</p>
                <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                  מה שמסומן מוצג, בסדר הזה. גם Excel, PDF והדפסה.
                </p>
              </div>
              <button
                onClick={close}
                aria-label="סגירה"
                className="w-11 h-11 sm:w-8 sm:h-8 -mt-1 -ml-2 shrink-0 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                <X size={16} />
              </button>
            </div>

            <ul className="px-2 pb-2 max-h-[60vh] overflow-y-auto">
              <li className="flex items-center gap-3 px-2 min-h-11 text-sm">
                <span className="w-5 h-5 rounded-md bg-gray-100 text-gray-400 flex items-center justify-center" aria-hidden="true">
                  <Lock size={11} />
                </span>
                <span className="flex-1 font-medium text-gray-700">שם</span>
                <span className="text-xs text-gray-400 pe-2">תמיד ראשונה</span>
              </li>

              {layout.order.map((key, i) => {
                const col = COLUMN_BY_KEY[key];
                const visible = !layout.hidden.includes(key);
                const glowing = flash?.key === key;
                return (
                  <li
                    key={key}
                    className={`flex items-center gap-0.5 rounded-lg pe-1 transition-colors duration-300 motion-reduce:transition-none ${
                      glowing ? "bg-amber-50 ring-1 ring-amber-200" : "hover:bg-gray-50"
                    }`}
                  >
                    <label className="flex flex-1 items-center gap-3 px-2 min-h-11 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggle(key)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 rounded-md border-2 flex items-center justify-center text-[11px] font-bold transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300 peer-focus-visible:ring-offset-1 ${
                          visible
                            ? "bg-[#1e3a5f] border-[#1e3a5f] text-white"
                            : "border-gray-300 text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      <span className={`text-sm transition-colors ${visible ? "text-gray-800 font-medium" : "text-gray-400"}`}>
                        {col.label}
                      </span>
                    </label>
                    <button
                      type="button"
                      data-move={`${key}:up`}
                      onClick={() => move(key, -1)}
                      disabled={i === 0}
                      aria-label={`הזזת ${col.label} למעלה`}
                      className={arrowClass}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      data-move={`${key}:down`}
                      onClick={() => move(key, 1)}
                      disabled={i === layout.order.length - 1}
                      aria-label={`הזזת ${col.label} למטה`}
                      className={arrowClass}
                    >
                      <ArrowDown size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-gray-100 bg-gray-50/60 sm:rounded-b-xl">
              <button
                onClick={() => {
                  onReset();
                  setAnnouncement("העמודות חזרו לברירת המחדל");
                }}
                disabled={!customized}
                className="flex items-center gap-1.5 -mr-2 px-2 min-h-11 sm:min-h-9 rounded-lg text-sm text-gray-600 hover:text-[#1e3a5f] hover:bg-white disabled:text-gray-300 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                <RotateCcw size={14} /> איפוס לברירת מחדל
              </button>
              <span className="text-xs text-gray-400 tabular-nums">
                {shown} מתוך {total} מוצגות
              </span>
            </div>

            <p className="sr-only" aria-live="polite">{announcement}</p>
          </div>
        </>
      )}
    </div>
  );
}

export default function AttendanceClient({
  exams,
  scores,
  students,
  selectedExamId,
}: {
  exams: Exam[];
  scores: ScoreRow[];
  students: Record<string, StudentInfo>;
  selectedExamId: string | null;
}) {
  const router = useRouter();
  const { isStudentVisible, settings } = useSettings();
  const [, startTransition] = useTransition();
  const initialScores = useMemo<Score[]>(
    () => scores.map((s) => ({ ...s, student: students[s.student_id] ?? null })),
    [scores, students]
  );
  const [optimisticScores, applyEdit] = usePendingEdits(initialScores);

  const isAll = selectedExamId === "all";

  const [coordinatorFilter, setCoordinatorFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [nameSearch, setNameSearch] = useState("");
  const [showZeroOnly, setShowZeroOnly] = useState(false);
  const [showMissingModal, setShowMissingModal] = useState(false);
  const [creatingMissing, startCreatingMissing] = useTransition();
  const [rechecking, startRechecking] = useTransition();
  const [loadingReport, startReport] = useTransition();
  const [reportError, setReportError] = useState<string | null>(null);
  const [missingResult, setMissingResult] = useState<
    { examId: string; kind: "ok"; n: number } | { examId: string; kind: "error" } | null
  >(null);
  const [recheckText, setRecheckText] = useState<string | null>(null);
  const [flashStudents, setFlashStudents] = useState<Set<string>>(() => new Set());

  const selectedExam = exams.find((e) => e.id === selectedExamId);

  const columnsRaw = useSyncExternalStore(subscribeColumns, readColumns, () => null);
  const columnLayout = useMemo(() => parseLayout(columnsRaw), [columnsRaw]);
  const visibleColumns = useMemo(
    () => columnLayout.order.filter((k) => !columnLayout.hidden.includes(k)).map((k) => COLUMN_BY_KEY[k]),
    [columnLayout]
  );
  const tableColSpan = visibleColumns.length + 1; // + שם
  const cellHandlers: CellHandlers = { onToggle: handleToggle, onManualPoints: handleManualPoints };

  function handleExamChange(examId: string) {
    router.push(`/attendance?exam=${examId}`);
  }

  // Success strip folds away after a few seconds; an error stays until retried.
  useEffect(() => {
    if (missingResult?.kind !== "ok") return;
    const t = setTimeout(() => setMissingResult(null), 5000);
    return () => clearTimeout(t);
  }, [missingResult]);

  useEffect(() => {
    if (!recheckText) return;
    const t = setTimeout(() => setRecheckText(null), 3000);
    return () => clearTimeout(t);
  }, [recheckText]);

  useEffect(() => {
    if (flashStudents.size === 0) return;
    const t = setTimeout(() => setFlashStudents(new Set()), 2200);
    return () => clearTimeout(t);
  }, [flashStudents]);

  function handleCreateMissing() {
    const examId = selectedExamId;
    if (!examId || examId === "all") return;
    const newIds = new Set(missingRows.map((s) => s.student_id));
    setMissingResult(null);
    startCreatingMissing(async () => {
      try {
        const n = await createMissingScoresAction(examId);
        setMissingResult({ examId, kind: "ok", n });
        if (n > 0) setFlashStudents(newIds);
      } catch {
        setMissingResult({ examId, kind: "error" });
      }
    });
  }

  // Server-side check: may find bochurim this user can't see.
  function handleRecheck() {
    const examId = selectedExamId;
    if (!examId || examId === "all") return;
    setRecheckText(null);
    startRechecking(async () => {
      try {
        setRecheckText(createdText(await createMissingScoresAction(examId)));
      } catch {
        setRecheckText("הבדיקה נכשלה");
      }
    });
  }

  function handleToggle(scoreId: string, field: BoolField, value: boolean) {
    applyEdit(scoreId, { [field]: value } as Partial<Score>);
    startTransition(async () => {
      if (scoreId.startsWith(NEW_SCORE_PREFIX) && selectedExamId) {
        await createScoreWithValue(scoreId.slice(NEW_SCORE_PREFIX.length), selectedExamId, field, value);
        return;
      }
      await updateScoreBoolean(scoreId, field, value, selectedExamId);
    });
  }

  function handleManualPoints(scoreId: string, value: number | null) {
    applyEdit(scoreId, { manual_points: value });
    startTransition(async () => {
      if (scoreId.startsWith(NEW_SCORE_PREFIX) && selectedExamId) {
        await createScoreWithValue(scoreId.slice(NEW_SCORE_PREFIX.length), selectedExamId, "manual_points", value);
        return;
      }
      await updateScoreNumber(scoreId, "manual_points", value, selectedExamId);
    });
  }

  // Scores visible per control-panel settings (hidden coordinators / groups)
  const visibleScores = useMemo(() => {
    return optimisticScores.filter((s) =>
      isStudentVisible({ coordinator_id: s.student?.coordinator_id, group_id: s.student?.group_id })
    );
  }, [optimisticScores, isStudentVisible, settings.hiddenCoordinators, settings.hiddenGroups]);

  // Bochurim added after the parasha's rows were created — still placeholders
  const missingRows = useMemo(
    () => (isAll ? [] : visibleScores.filter((s) => s.id.startsWith(NEW_SCORE_PREFIX))),
    [visibleScores, isAll]
  );
  const result = missingResult?.examId === selectedExamId ? missingResult : null;
  const showStrip = !isAll && !!selectedExam && (missingRows.length > 0 || result !== null || creatingMissing);

  // Unique coordinators and cities for filters — only from visible students
  const coordinators = useMemo(() => {
    const set = new Set<string>();
    visibleScores.forEach((s) => {
      if (s.student?.coordinator?.name) set.add(s.student.coordinator.name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "he"));
  }, [visibleScores]);

  const cities = useMemo(() => {
    const set = new Set<string>();
    visibleScores.forEach((s) => {
      if (s.student?.city) set.add(s.student.city);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "he"));
  }, [visibleScores]);

  // Filtered scores
  const filteredScores = useMemo(() => {
    return visibleScores.filter((s) => {
      const coord = s.student?.coordinator?.name ?? "";
      const city = s.student?.city ?? "";
      const name = `${s.student?.first_name ?? ""} ${s.student?.last_name ?? ""}`;
      const points =
        (s.arrived_on_time ? 1 : 0) +
        (s.attended_seder ? 1 : 0) +
        (s.attended_class ? 1 : 0) +
        (s.weekly_summary ? 1 : 0);

      if (coordinatorFilter && coord !== coordinatorFilter) return false;
      if (cityFilter && city !== cityFilter) return false;
      if (nameSearch && !name.includes(nameSearch)) return false;
      if (showZeroOnly && points !== 0) return false;
      return true;
    });
  }, [visibleScores, coordinatorFilter, cityFilter, nameSearch, showZeroOnly]);

  // Grouped by coordinator, students sorted alphabetically within each group
  const grouped = useMemo(() => {
    const map = new Map<string, Score[]>();
    filteredScores.forEach((s) => {
      const key = s.student?.coordinator?.name ?? "ללא משפיע";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], "he"))
      .map(([coord, records]) => [
        coord,
        [...records].sort(
          (a, b) =>
            (a.student?.last_name ?? "").localeCompare(b.student?.last_name ?? "", "he") ||
            (a.student?.first_name ?? "").localeCompare(b.student?.first_name ?? "", "he")
        ),
      ] as [string, Score[]]);
  }, [filteredScores]);

  // "כל הפרשיות" aggregate — total points per student across all parshiyot, grouped by coordinator
  const aggregateGroups = useMemo(() => {
    if (!isAll) return [];
    type Agg = { id: string; name: string; coordName: string; totalPoints: number; count: number };
    const byStudent = new Map<string, Agg>();
    filteredScores.forEach((s) => {
      if (!s.student) return;
      const id = s.student_id;
      if (!byStudent.has(id)) {
        byStudent.set(id, {
          id,
          name: `${s.student.first_name ?? ""} ${s.student.last_name ?? ""}`.trim(),
          coordName: s.student.coordinator?.name ?? "ללא משפיע",
          totalPoints: 0,
          count: 0,
        });
      }
      const agg = byStudent.get(id)!;
      agg.totalPoints +=
        (s.arrived_on_time ? 1 : 0) +
        (s.attended_seder ? 1 : 0) +
        (s.attended_class ? 1 : 0) +
        (s.weekly_summary ? 1 : 0);
      agg.count += 1;
    });
    const byCoord = new Map<string, Agg[]>();
    byStudent.forEach((agg) => {
      if (!byCoord.has(agg.coordName)) byCoord.set(agg.coordName, []);
      byCoord.get(agg.coordName)!.push(agg);
    });
    return Array.from(byCoord.entries())
      .map(([coord, list]) =>
        [coord, list.sort((a, b) => a.name.localeCompare(b.name, "he"))] as const
      )
      .sort((a, b) => a[0].localeCompare(b[0], "he"));
  }, [isAll, filteredScores]);

  // Progress stats
  const progressStats = useMemo(() => {
    const total = filteredScores.length;
    const participated = filteredScores.filter((s) => s.attended_seder).length;
    return { total, participated, pct: total > 0 ? Math.round((participated / total) * 100) : 0 };
  }, [filteredScores]);

  // Coordinators with no data this exam
  const missingCoordinators = useMemo(() => {
    const withActivity = new Set<string>();
    optimisticScores.forEach((s) => {
      if (
        s.arrived_on_time || s.attended_seder || s.attended_class || s.weekly_summary
      ) {
        if (s.student?.coordinator?.name) withActivity.add(s.student.coordinator.name);
      }
    });
    return coordinators.filter((c) => !withActivity.has(c));
  }, [optimisticScores, coordinators]);

  // Export Excel
  function downloadExcel() {
    const title = isAll ? "כל הפרשיות" : (selectedExam?.parasha ?? "נוכחות");
    const headers = ["משפיע", "שם", ...visibleColumns.map((c) => c.label)];
    const rows: string[][] = [];
    grouped.forEach(([coordName, records]) => {
      records.forEach((s) => {
        const name = `${s.student?.first_name ?? ""} ${s.student?.last_name ?? ""}`.trim();
        rows.push([coordName, name, ...visibleColumns.map((c) => c.text(s))]);
      });
    });
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "נוכחות");
    XLSX.writeFile(wb, `${title}_נוכחות.xlsx`);
  }

  // Per-bochur Excel: which weeks of the zman he attended the seder. Covers
  // every parasha whichever one is open, under the same filters as the table
  // (except "רק 0 נקודות", which is about a single parasha).
  function downloadSederReport() {
    setReportError(null);
    startReport(async () => {
      try {
        const report = await getSederReport();
        const rows = report.students.filter(
          (s) =>
            isStudentVisible({ coordinator_id: s.coordinator?.id, group_id: s.group_id }) &&
            (!coordinatorFilter || s.coordinator?.name === coordinatorFilter) &&
            (!cityFilter || s.city === cityFilter) &&
            (!nameSearch || `${s.first_name} ${s.last_name}`.includes(nameSearch))
        );
        if (rows.length === 0) {
          setReportError("אין בחורים להורדה לפי הסינון הנוכחי");
          return;
        }
        XLSX.writeFile(buildSederWorkbook({ exams: report.exams, students: rows }), "השתתפות-בסדר-לפי-בחור.xlsx");
      } catch {
        setReportError("הורדת הדוח נכשלה, אפשר לנסות שוב");
      }
    });
  }

  // Build clean table-only HTML shared by print + PDF export
  function buildTableHtml() {
    if (!isAll && !selectedExam) return "";
    const title = isAll ? "כל הפרשיות" : selectedExam!.parasha;
    const head = `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="UTF-8">
    <title>${title}</title>
    <style>
      body{font-family:Arial,sans-serif;padding:24px;direction:rtl}
      h1{text-align:center;color:#1e3a5f;margin-bottom:4px}
      .subtitle{text-align:center;color:#666;font-size:14px;margin-bottom:24px}
      h2{background:#e8f0fe;padding:8px 12px;border-radius:6px;color:#1e3a5f;font-size:15px;margin:20px 0 8px}
      table{width:100%;border-collapse:collapse;margin-bottom:8px;font-size:13px}
      th,td{border:1px solid #e0e0e0;padding:7px 10px;text-align:center}
      th{background:#f5f7fa;font-weight:600}
      td.name{text-align:right}
      .yes{color:#16a34a;font-weight:700}
      .no{color:#d1d5db}
      .pts{background:#fefce8;font-weight:700;color:#854d0e}
      @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
    </style></head><body>
    <h1>${title}</h1>`;

    let body = "";
    if (isAll) {
      const totalBoys = aggregateGroups.reduce((acc, [, rows]) => acc + rows.length, 0);
      body += `<div class="subtitle">סה"כ ${totalBoys} בחורים | ${aggregateGroups.length} משפיעים | סיכום נקודות על פני כל הפרשיות</div>`;
      aggregateGroups.forEach(([coordName, rows]) => {
        body += `<h2>${coordName} — ${rows.length} בחורים</h2>
        <table><thead><tr><th>שם</th><th>מס׳ פרשיות</th><th>סה"כ נקודות</th></tr></thead><tbody>`;
        rows.forEach((row) => {
          body += `<tr><td class="name">${row.name || "—"}</td><td>${row.count}</td><td class="pts">${row.totalPoints}</td></tr>`;
        });
        body += `</tbody></table>`;
      });
    } else {
      body += `<div class="subtitle">סה"כ ${filteredScores.length} בחורים | ${grouped.length} משפיעים | ${progressStats.participated} השתתפו בסדר (${progressStats.pct}%)</div>`;
      grouped.forEach(([coordName, records]) => {
        body += `<h2>${coordName} — ${records.length} בחורים</h2>
        <table><thead><tr><th>שם</th>${visibleColumns.map((c) => `<th>${c.label}</th>`).join("")}</tr></thead><tbody>`;
        records.forEach((s) => {
          const name = `${s.student?.first_name ?? ""} ${s.student?.last_name ?? ""}`.trim();
          body += `<tr><td class="name">${name}</td>${visibleColumns.map((c) => c.html(s)).join("")}</tr>`;
        });
        body += `</tbody></table>`;
      });
    }

    return `${head}${body}</body></html>`;
  }

  // Print — only the table, not the whole page
  function handlePrint() {
    const html = buildTableHtml();
    if (!html) return;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); w.onload = () => w.print(); }
  }

  // Export PDF
  function downloadPDF() {
    const html = buildTableHtml();
    if (!html) return;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); w.onload = () => w.print(); }
  }

  return (
    <div>
      {/* Filters bar */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-5 flex flex-wrap gap-3 items-end">
        {/* Exam selector */}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-500">פרשה / מבחן</label>
          <select
            value={selectedExamId ?? ""}
            onChange={(e) => handleExamChange(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 min-w-[160px]"
          >
            <option value="all">כל הפרשיות</option>
            {exams.map((e) => (
              <option key={e.id} value={e.id}>
                {e.parasha}
                {e.exam_date ? ` — ${new Date(e.exam_date).toLocaleDateString("he-IL")}` : ""}
              </option>
            ))}
          </select>
        </div>

        {/* Coordinator filter */}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-500 flex items-center gap-1">
            <Filter size={11} /> משפיע
          </label>
          <select
            value={coordinatorFilter}
            onChange={(e) => setCoordinatorFilter(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
          >
            <option value="">הכל</option>
            {coordinators.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        {/* City filter */}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-500">עיר</label>
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
          >
            <option value="">הכל</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        {/* Name search */}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-500 flex items-center gap-1">
            <Search size={11} /> חיפוש שם
          </label>
          <input
            value={nameSearch}
            onChange={(e) => setNameSearch(e.target.value)}
            placeholder="הקלד שם..."
            className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 w-36"
          />
        </div>

        {/* Zero points toggle */}
        <button
          onClick={() => setShowZeroOnly(!showZeroOnly)}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors self-end ${
            showZeroOnly ? "bg-[#1e3a5f] text-white" : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
          }`}
        >
          רק 0 נקודות
        </button>

        <div className="flex flex-wrap gap-2 self-end mr-auto">
          {!isAll && (
            <ColumnsMenu
              layout={columnLayout}
              onChange={(next) => writeColumns(JSON.stringify(next))}
              onReset={() => writeColumns(null)}
            />
          )}
          <button
            onClick={downloadExcel}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 transition-colors"
          >
            <Download size={15} /> Excel
          </button>
          <button
            onClick={downloadSederReport}
            disabled={loadingReport}
            title="באילו שבועות כל בחור השתתף בסדר, בכל פרשיות הזמן"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 transition-colors disabled:opacity-60 disabled:cursor-progress"
          >
            <Download size={15} /> {loadingReport ? "מכין דוח…" : "Excel לפי בחור"}
          </button>
          <button
            onClick={downloadPDF}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-colors"
          >
            <FileText size={15} /> PDF
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100 transition-colors"
          >
            <Printer size={15} /> הדפסה
          </button>
        </div>
        {reportError && (
          <p role="alert" className="basis-full text-sm text-red-700">{reportError}</p>
        )}
      </div>

      {/* Exam header + progress */}
      {selectedExam && (
        <div className="mb-5 flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-xl font-bold text-[#1e3a5f]">{selectedExam.parasha}</h2>
            {selectedExam.exam_date && (
              <span className="text-sm text-gray-500">
                {new Date(selectedExam.exam_date).toLocaleDateString("he-IL", { year: "numeric", month: "long", day: "numeric" })}
              </span>
            )}
            <button
              onClick={() => setShowMissingModal(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                missingCoordinators.length > 0
                  ? "bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"
                  : "bg-green-50 text-green-700 border border-green-200"
              }`}
            >
              <AlertTriangle size={14} />
              {missingCoordinators.length} משפיעים ללא נתונים
            </button>
            {!showStrip && (
              <button
                type="button"
                onClick={handleRecheck}
                disabled={rechecking}
                className="min-h-8 text-[12.5px] text-gray-500 underline underline-offset-[3px] hover:text-gray-700 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 disabled:cursor-progress"
              >
                {rechecking ? "בודק…" : recheckText ?? "בדוק רשומות חסרות"}
              </button>
            )}
          </div>

          {/* Progress bar */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-gray-700">השתתפות בסדר</span>
              <span className="text-sm text-gray-500">
                {progressStats.participated} / {progressStats.total} ({progressStats.pct}%)
              </span>
            </div>
            <div className="relative h-3 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="absolute inset-y-0 right-0 bg-gradient-to-l from-green-500 to-green-400 rounded-full transition-all duration-500"
                style={{ width: `${progressStats.pct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Reminder strip — bochurim with no score row in this parasha */}
      {showStrip && selectedExam && (
        <div
          className={`bg-white border border-gray-200 border-s-[3px] rounded-[10px] px-4 py-3 mb-3 flex flex-wrap items-center gap-3.5 ${
            result?.kind === "ok" ? "border-s-green-500" : result?.kind === "error" ? "border-s-red-500" : "border-s-[#1e3a5f]"
          }`}
        >
          <div className="flex-1 min-w-[220px] leading-normal">
            {result?.kind === "ok" ? (
              <>
                <b className="flex items-center gap-1.5 font-bold text-green-700">
                  <Check size={15} strokeWidth={2.4} /> {createdText(result.n)}
                </b>
                <small className="block text-[12.5px] text-gray-500">
                  {result.n > 0 ? "הבחורים החדשים מסומנים עכשיו בטבלה." : "לכל הבחורים כבר יש רשומה בפרשה."}
                </small>
              </>
            ) : result?.kind === "error" ? (
              <>
                <b className="font-bold text-red-700">היצירה נכשלה</b>
                <small className="block text-[12.5px] text-gray-500">שום רשומה לא נמחקה. אפשר לנסות שוב.</small>
              </>
            ) : (
              <>
                <b className="font-bold text-[#1e3a5f]">
                  {missingRows.length === 1
                    ? "בחור אחד נוסף אחרי שהפרשה נפתחה"
                    : `${missingRows.length} בחורים נוספו אחרי שהפרשה נפתחה`}
                </b>
                <small className="block text-[12.5px] text-gray-500">
                  {joinNames(
                    missingRows.map(
                      (s) => `${s.student?.first_name ?? ""} ${s.student?.last_name ?? ""}`.trim() || "—"
                    )
                  )}
                  . עדיין אין {missingRows.length === 1 ? "לו" : "להם"} רשומה ב{selectedExam.parasha}.
                </small>
              </>
            )}
          </div>
          {result?.kind !== "ok" && (
            <button
              type="button"
              onClick={handleCreateMissing}
              disabled={creatingMissing}
              aria-busy={creatingMissing}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg text-sm font-semibold bg-[#1e3a5f] text-white border border-[#1e3a5f] hover:bg-[#1b3354] active:translate-y-px transition-[background-color,transform] duration-150 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-blue-300 disabled:opacity-80 disabled:cursor-progress max-sm:basis-full max-sm:justify-center max-sm:min-h-11"
            >
              {creatingMissing ? (
                <>
                  <span
                    aria-hidden
                    className="size-3.5 rounded-full border-2 border-current border-e-transparent motion-safe:animate-spin"
                  />
                  יוצר…
                </>
              ) : result?.kind === "error" ? (
                "לנסות שוב"
              ) : (
                <>
                  <UserPlus size={15} /> צור רשומות חסרות
                </>
              )}
            </button>
          )}
        </div>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {result?.kind === "ok" ? createdText(result.n) : result?.kind === "error" ? "היצירה נכשלה" : ""}
      </p>

      {/* Missing coordinators modal */}
      {showMissingModal && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-50"
          onClick={() => setShowMissingModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-gray-800">משפיעים ללא נתונים השבוע</h3>
              <button
                onClick={() => setShowMissingModal(false)}
                className="p-1 hover:bg-gray-100 rounded-lg"
              >
                <X size={18} className="text-gray-500" />
              </button>
            </div>
            {missingCoordinators.length === 0 ? (
              <p className="text-green-600 text-center py-4 font-medium">כל המשפיעים הזינו נתונים ✓</p>
            ) : (
              <ul className="space-y-1.5 max-h-64 overflow-y-auto">
                {missingCoordinators.map((name) => (
                  <li key={name} className="px-3 py-2 bg-orange-50 rounded-lg text-sm text-gray-800 border border-orange-100">
                    {name}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs text-gray-400 text-center">סה"כ: {missingCoordinators.length} משפיעים</p>
          </div>
        </div>
      )}

      {/* Aggregate table — "כל הפרשיות" */}
      {isAll ? (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-right px-5 py-3.5 font-semibold text-gray-600">שם</th>
                  <th className="text-center px-4 py-3.5 font-semibold text-gray-600 whitespace-nowrap">מס׳ פרשיות</th>
                  <th className="text-center px-4 py-3.5 font-semibold text-gray-600">סה"כ נקודות</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {aggregateGroups.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-16 text-center text-gray-400">
                      אין רשומות להצגה
                    </td>
                  </tr>
                ) : (
                  aggregateGroups.map(([coordName, rows]) => (
                    <Fragment key={`agg-${coordName}`}>
                      <tr className="bg-blue-50 border-y border-blue-100">
                        <td colSpan={3} className="px-5 py-2 text-sm font-semibold text-[#1e3a5f]">
                          {coordName}
                          <span className="font-normal text-gray-500 mr-2">({rows.length} בחורים)</span>
                        </td>
                      </tr>
                      {rows.map((row, idx) => (
                        <tr
                          key={row.id}
                          className={`hover:bg-gray-50 transition-colors ${idx % 2 === 1 ? "bg-gray-50/50" : ""}`}
                        >
                          <td className="px-5 py-3 font-medium text-gray-900">{row.name || "—"}</td>
                          <td className="px-4 py-3 text-center text-gray-600">{row.count}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex items-center justify-center min-w-8 h-8 px-2 rounded-full text-sm font-bold bg-blue-100 text-blue-700">
                              {row.totalPoints}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 bg-gray-50 border-t border-gray-200 text-xs text-gray-500 flex gap-4">
            <span>סה"כ: {aggregateGroups.reduce((acc, [, rows]) => acc + rows.length, 0)} בחורים</span>
            <span>{aggregateGroups.length} משפיעים</span>
            <span className="text-gray-400">סיכום נקודות על פני כל הפרשיות</span>
          </div>
        </div>
      ) : (
      /* Table */
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-right px-5 py-3.5 font-semibold text-gray-600">שם</th>
                {visibleColumns.map((col) => (
                  <th
                    key={col.key}
                    className={`text-center px-4 py-3.5 font-semibold whitespace-nowrap ${col.headerClass ?? "text-gray-600"}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredScores.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="px-6 py-16 text-center text-gray-400">
                    אין רשומות להצגה
                  </td>
                </tr>
              ) : (
                grouped.map(([coordName, records]) => (
                  <Fragment key={`header-${coordName}`}>
                    {/* Coordinator group header */}
                    <tr className="bg-blue-50 border-y border-blue-100">
                      <td colSpan={tableColSpan} className="px-5 py-2 text-sm font-semibold text-[#1e3a5f]">
                        {coordName}
                        <span className="font-normal text-gray-500 mr-2">({records.length} בחורים)</span>
                      </td>
                    </tr>

                    {/* Student rows */}
                    {records.map((score, idx) => {
                      const rate = students[score.student_id]?.attendance_rate ?? 0;
                      const nameBg = getAttendanceBg(rate);
                      const name = `${score.student?.first_name ?? ""} ${score.student?.last_name ?? ""}`.trim();

                      return (
                        <tr
                          key={score.id}
                          className={`transition-colors duration-500 ${
                            flashStudents.has(score.student_id)
                              ? "bg-yellow-100"
                              : `hover:bg-gray-50 ${idx % 2 === 1 ? "bg-gray-50/50" : ""}`
                          }`}
                        >
                          <td
                            className={`px-5 py-3 ${
                              flashStudents.has(score.student_id) ? "shadow-[inset_-3px_0_0_#eab308]" : ""
                            }`}
                          >
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium ${nameBg}`}
                              title={`נוכחות כללית: ${rate}%`}
                            >
                              {name || "—"}
                            </span>
                          </td>
                          {visibleColumns.map((col) => (
                            <td key={col.key} className="px-4 py-3 text-center">
                              {col.cell(score, cellHandlers)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 bg-gray-50 border-t border-gray-200 text-xs text-gray-500 flex gap-4">
          <span>סה"כ: {filteredScores.length} בחורים</span>
          <span>{grouped.length} משפיעים</span>
          <span className="flex items-center gap-1.5 mr-2 text-gray-400">
            <span className="w-3 h-3 rounded-sm bg-green-100 inline-block" /> 80%+ נוכחות
            <span className="w-3 h-3 rounded-sm bg-yellow-50 inline-block mr-1" /> 40-79%
            <span className="w-3 h-3 rounded-sm bg-red-50 inline-block mr-1" /> מתחת 40%
          </span>
        </div>
      </div>
      )}
    </div>
  );
}
