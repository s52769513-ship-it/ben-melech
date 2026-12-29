"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { GraduationCap, Link2, Search, Unlink } from "lucide-react";
import EditModal from "@/components/EditModal";
import { useSettings } from "@/lib/settings-context";
import { linkStudents, unlinkStudent } from "@/app/(app)/coordinators/actions";

type StudentRow = {
  id: string;
  first_name: string;
  last_name: string;
  city: string | null;
  yeshiva: string | null;
  track: string | null;
  group_id: string | null;
};

// A bochur who can be linked, with the משפיע he would be moved from, if any.
type Candidate = {
  id: string;
  first_name: string;
  last_name: string;
  city: string | null;
  group_id: string | null;
  linked: boolean;
  coordinator_name: string | null;
};

const fullName = (s: { first_name: string; last_name: string }) =>
  `${s.first_name} ${s.last_name}`.trim() || "ללא שם";

export default function CoordinatorStudents({
  coordinatorId,
  coordinatorName,
  students,
  candidates,
  canEdit,
}: {
  coordinatorId: string;
  coordinatorName: string;
  students: StudentRow[];
  candidates: Candidate[];
  canEdit: boolean;
}) {
  const { isStudentVisible } = useSettings();
  const [isPending, startTransition] = useTransition();
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [pickError, setPickError] = useState("");

  const rows = students.filter((s) => isStudentVisible({ group_id: s.group_id }));

  // Bochurim without a משפיע come first — they are the usual ones to link.
  const matches = useMemo(() => {
    const term = search.trim();
    return candidates
      .filter((s) => isStudentVisible({ group_id: s.group_id }) && fullName(s).includes(term))
      .sort((a, b) => Number(a.linked) - Number(b.linked));
  }, [candidates, search, isStudentVisible]);

  function openPicker() {
    setSearch("");
    setSelected(new Set());
    setPickError("");
    setPicking(true);
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleLink() {
    if (selected.size === 0) {
      setPickError("יש לבחור לפחות בחור אחד");
      return;
    }
    setPickError("");
    startTransition(async () => {
      try {
        const result = await linkStudents([...selected], coordinatorId);
        if (result.error) setPickError(result.error);
        else setPicking(false);
      } catch {
        setPickError("הקישור נכשל, אפשר לנסות שוב");
      }
    });
  }

  function handleUnlink(student: StudentRow) {
    if (!window.confirm(`לבטל את הקישור של ${fullName(student)} למשפיע ${coordinatorName}?`)) return;
    setError("");
    setUnlinkingId(student.id);
    startTransition(async () => {
      try {
        const result = await unlinkStudent(student.id);
        if (result.error) setError(result.error);
      } catch {
        setError("ביטול הקישור נכשל, אפשר לנסות שוב");
      }
      setUnlinkingId(null);
    });
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-[#1e3a5f] flex items-center gap-2">
          <GraduationCap size={18} />
          בחורים ({rows.length})
        </h2>
        {canEdit && (
          <button
            onClick={openPicker}
            className="flex items-center gap-1.5 text-sm px-4 py-2 bg-[#1e3a5f] text-white rounded-lg hover:bg-[#2d4f7f] transition-colors"
          >
            <Link2 size={15} />
            קישור בחורים
          </button>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}

      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                <th className="text-right px-3 py-2 font-medium text-gray-500">שם</th>
                <th className="text-right px-3 py-2 font-medium text-gray-500">עיר</th>
                <th className="text-right px-3 py-2 font-medium text-gray-500">ישיבה</th>
                <th className="text-right px-3 py-2 font-medium text-gray-500">מסלול</th>
                {canEdit && <th className="px-3 py-2"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((student) => (
                <tr key={student.id} className="hover:bg-gray-50">
                  <td className="px-3 py-2.5 font-medium">
                    <Link href={`/students/${student.id}`} className="text-blue-600 hover:underline">
                      {fullName(student)}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-gray-500">{student.city ?? "—"}</td>
                  <td className="px-3 py-2.5 text-gray-500">{student.yeshiva ?? "—"}</td>
                  <td className="px-3 py-2.5 text-gray-500">{student.track ?? "—"}</td>
                  {canEdit && (
                    <td className="px-3 py-2.5 text-left">
                      <button
                        onClick={() => handleUnlink(student)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-800 whitespace-nowrap disabled:opacity-50"
                      >
                        <Unlink size={13} />
                        {unlinkingId === student.id ? "מבטל…" : "ביטול קישור"}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-gray-400 text-sm text-center py-6">אין בחורים משויכים למשפיע זה</p>
      )}

      {picking && (
        <EditModal
          title={`קישור בחורים ל${coordinatorName}`}
          onClose={() => setPicking(false)}
          onSave={handleLink}
          isSaving={isPending}
        >
          <div className="relative">
            <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="חיפוש שם..."
              aria-label="חיפוש שם"
              autoFocus
              className="w-full text-sm border border-gray-200 rounded-lg pr-9 pl-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
            />
          </div>
          <ul className="max-h-72 overflow-y-auto border border-gray-100 rounded-lg divide-y divide-gray-50">
            {matches.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                  <span className="font-medium text-gray-800">{fullName(s)}</span>
                  {s.city && <span className="text-xs text-gray-400">{s.city}</span>}
                  <span className={`mr-auto text-xs ${s.linked ? "text-orange-600" : "text-gray-400"}`}>
                    {s.linked ? `כרגע אצל ${s.coordinator_name || "משפיע ללא שם"}` : "ללא משפיע"}
                  </span>
                </label>
              </li>
            ))}
            {matches.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-gray-400">לא נמצאו בחורים</li>
            )}
          </ul>
          <p className="text-xs text-gray-500">
            נבחרו {selected.size}. בחור שמקושר למשפיע אחר יעבור לכאן.
          </p>
          {pickError && <p role="alert" className="text-sm text-red-600">{pickError}</p>}
        </EditModal>
      )}
    </div>
  );
}
