"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Phone, MapPin, Pencil, Plus, Search } from "lucide-react";
import EditModal from "@/components/EditModal";
import { useSettings } from "@/lib/settings-context";
import { createCoordinator, updateCoordinator } from "@/app/(app)/coordinators/actions";

type Coordinator = {
  id: string;
  name: string;
  city: string | null;
  phone: string | null;
  email: string | null;
  id_number: number | null;
  bank: string | null;
  branch_number: number | null;
  account_number: number | null;
  monthly_salary: number;
  notes: string | null;
};

type FormState = {
  name: string;
  phone: string;
  city: string;
  email: string;
  id_number: string;
  bank: string;
  branch_number: string;
  account_number: string;
  monthly_salary: string;
  notes: string;
};

interface Props {
  coordinators: Coordinator[];
  students: {
    coordinator_id: string | null;
    group_id: string | null;
    total_exams: number | null;
    total_sedarim: number | null;
  }[];
  inquiryCountMap: Record<string, number>;
}

function toForm(c: Coordinator): FormState {
  return {
    name: c.name ?? "",
    phone: c.phone ?? "",
    city: c.city ?? "",
    email: c.email ?? "",
    id_number: c.id_number?.toString() ?? "",
    bank: c.bank ?? "",
    branch_number: c.branch_number?.toString() ?? "",
    account_number: c.account_number?.toString() ?? "",
    monthly_salary: c.monthly_salary?.toString() ?? "",
    notes: c.notes ?? "",
  };
}

const EMPTY_FORM: FormState = {
  name: "",
  phone: "",
  city: "",
  email: "",
  id_number: "",
  bank: "",
  branch_number: "",
  account_number: "",
  monthly_salary: "",
  notes: "",
};

export default function CoordinatorsTable({ coordinators, students, inquiryCountMap }: Props) {
  const router = useRouter();
  const { settings, isStudentVisible } = useSettings();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  // The משפיע being edited, or "new" while adding one.
  const [editing, setEditing] = useState<Coordinator | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState("");

  const stats = useMemo(() => {
    const map = new Map<string, { count: number; exams: number; sedarim: number }>();
    students.forEach((s) => {
      if (!s.coordinator_id || !isStudentVisible({ group_id: s.group_id })) return;
      const entry = map.get(s.coordinator_id) ?? { count: 0, exams: 0, sedarim: 0 };
      entry.count += 1;
      entry.exams += s.total_exams ?? 0;
      entry.sedarim += s.total_sedarim ?? 0;
      map.set(s.coordinator_id, entry);
    });
    return map;
  }, [students, isStudentVisible]);

  const rows = coordinators.filter(
    (c) => !settings.hiddenCoordinators.includes(c.id) && c.name.includes(search.trim())
  );

  function openForm(target: Coordinator | "new") {
    setEditing(target);
    setForm(target === "new" ? EMPTY_FORM : toForm(target));
    setError("");
  }

  function set(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function handleSave() {
    if (!editing) return;
    if (editing === "new" && !form.name.trim()) {
      setError("יש להזין שם");
      return;
    }
    const target = editing;
    const data = {
      name: form.name.trim() || null,
      phone: form.phone || null,
      city: form.city || null,
      email: form.email || null,
      id_number: form.id_number ? Number(form.id_number) : null,
      bank: form.bank || null,
      branch_number: form.branch_number ? Number(form.branch_number) : null,
      account_number: form.account_number ? Number(form.account_number) : null,
      monthly_salary: form.monthly_salary ? Number(form.monthly_salary) : target === "new" ? null : 0,
      notes: form.notes || null,
    };
    setError("");
    // The form stays open until the save succeeds, so nothing typed is lost.
    startTransition(async () => {
      try {
        const result =
          target === "new" ? await createCoordinator(data) : await updateCoordinator(target.id, data);
        if (result.error) setError(result.error);
        else setEditing(null);
      } catch {
        setError("השמירה נכשלה, אפשר לנסות שוב");
      }
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <button
          onClick={() => openForm("new")}
          className="flex items-center gap-1.5 text-sm px-4 py-2 bg-[#1e3a5f] text-white rounded-lg hover:bg-[#2d4f7f] transition-colors"
        >
          <Plus size={15} />
          הוספת משפיע
        </button>
        <div className="relative">
          <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="חיפוש שם..."
            aria-label="חיפוש שם"
            className="text-sm border border-gray-200 rounded-lg pr-9 pl-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 w-48"
          />
        </div>
        <span className="mr-auto text-sm text-gray-500">{rows.length} משפיעים</span>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">שם</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">עיר</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">טלפון</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">אימייל</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">בחורים</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">נוכחות בסדר</th>
              <th className="text-right px-6 py-4 font-semibold text-gray-600">פניות פתוחות</th>
              <th className="px-6 py-4"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length > 0 ? (
              rows.map((coordinator) => {
                const stat = stats.get(coordinator.id);
                return (
                <tr
                  key={coordinator.id}
                  className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                  onClick={() => router.push(`/coordinators/${coordinator.id}`)}
                >
                  <td className="px-6 py-4 font-medium text-gray-900">
                    <Link
                      href={`/coordinators/${coordinator.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:underline"
                    >
                      {coordinator.name || <span className="text-gray-400">ללא שם</span>}
                    </Link>
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {coordinator.city ? (
                      <span className="flex items-center gap-1">
                        <MapPin size={13} className="text-gray-400" />
                        {coordinator.city}
                      </span>
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {coordinator.phone ? (
                      <span className="flex items-center gap-1">
                        <Phone size={13} className="text-gray-400" />
                        {coordinator.phone}
                      </span>
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {coordinator.email ?? <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-6 py-4">
                    <span className="bg-blue-50 text-blue-700 font-semibold text-xs px-2.5 py-1 rounded-full">
                      {stat?.count ?? 0}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {stat && stat.exams > 0 ? (
                      `${Math.round((stat.sedarim / stat.exams) * 100)}%`
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {(inquiryCountMap[coordinator.id] ?? 0) > 0 ? (
                      <span className="bg-orange-50 text-orange-700 font-semibold text-xs px-2.5 py-1 rounded-full">
                        {inquiryCountMap[coordinator.id]}
                      </span>
                    ) : (
                      <span className="text-gray-300 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => openForm(coordinator)}
                      className="flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium text-xs"
                    >
                      <Pencil size={13} />
                      עריכה
                    </button>
                  </td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={8} className="px-6 py-16 text-center text-gray-400">
                  אין משפיעים להצגה
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <EditModal
          title={editing === "new" ? "הוספת משפיע" : `עריכת ${editing.name}`}
          onClose={() => setEditing(null)}
          onSave={handleSave}
          isSaving={isPending}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 col-span-2">
              <label className="text-xs font-medium text-gray-500">שם</label>
              <input
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">טלפון</label>
              <input
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">עיר</label>
              <input
                value={form.city}
                onChange={(e) => set("city", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="flex flex-col gap-1 col-span-2">
              <label className="text-xs font-medium text-gray-500">אימייל</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">ת.ז</label>
              <input
                type="number"
                value={form.id_number}
                onChange={(e) => set("id_number", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">משכורת חודשית (₪)</label>
              <input
                type="number"
                value={form.monthly_salary}
                onChange={(e) => set("monthly_salary", e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
            <div className="col-span-2 border-t border-gray-100 pt-3">
              <p className="text-xs font-semibold text-gray-500 mb-3">פרטי בנק</p>
              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500">בנק</label>
                  <input
                    value={form.bank}
                    onChange={(e) => set("bank", e.target.value)}
                    className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500">סניף</label>
                  <input
                    type="number"
                    value={form.branch_number}
                    onChange={(e) => set("branch_number", e.target.value)}
                    className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500">חשבון</label>
                  <input
                    type="number"
                    value={form.account_number}
                    onChange={(e) => set("account_number", e.target.value)}
                    className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1 col-span-2">
              <label className="text-xs font-medium text-gray-500">הערות</label>
              <textarea
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
                rows={3}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none"
              />
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </EditModal>
      )}
    </>
  );
}
