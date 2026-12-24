import * as XLSX from "xlsx";

export type SederReportExam = { id: string; parasha: string; exam_date: string | null };

export type SederReportStudent = {
  id: string;
  first_name: string;
  last_name: string;
  city: string | null;
  group_id: string | null;
  coordinator: { id: string; name: string } | null;
  // Parshiyot with a score row for the bochur, and the subset he attended.
  recorded_exam_ids: string[];
  attended_exam_ids: string[];
};

export type SederReport = { exams: SederReportExam[]; students: SederReportStudent[] };

function formatDate(date: string | null): string {
  return date ? new Date(date).toLocaleDateString("he-IL") : "";
}

// Two sheets: a bochur × parasha grid with totals, and a flat list with one row
// per week attended, which is easy to filter down to a single bochur.
export function buildSederWorkbook({ exams, students }: SederReport): XLSX.WorkBook {
  const sorted = [...students].sort(
    (a, b) =>
      (a.coordinator?.name ?? "").localeCompare(b.coordinator?.name ?? "", "he") ||
      a.last_name.localeCompare(b.last_name, "he") ||
      a.first_name.localeCompare(b.first_name, "he")
  );

  const grid: (string | number)[][] = [
    [
      "שם",
      "משפיע",
      "השתתף בסדר",
      "מתוך שבועות",
      "אחוז",
      ...exams.map((e) => [e.parasha, formatDate(e.exam_date)].filter(Boolean).join(" ")),
    ],
  ];
  const list: string[][] = [["שם", "משפיע", "פרשה", "תאריך"]];

  for (const s of sorted) {
    const name = `${s.first_name} ${s.last_name}`.trim();
    const coordinator = s.coordinator?.name ?? "ללא משפיע";
    const recorded = new Set(s.recorded_exam_ids);
    const attended = new Set(s.attended_exam_ids);
    const total = exams.filter((e) => recorded.has(e.id)).length;
    const came = exams.filter((e) => attended.has(e.id));

    grid.push([
      name,
      coordinator,
      came.length,
      total,
      total > 0 ? came.length / total : "",
      ...exams.map((e) => (attended.has(e.id) ? "✓" : recorded.has(e.id) ? "✗" : "")),
    ]);
    came.forEach((e) => list.push([name, coordinator, e.parasha, formatDate(e.exam_date)]));
  }

  const gridSheet = XLSX.utils.aoa_to_sheet(grid);
  for (let r = 1; r < grid.length; r++) {
    const cell = gridSheet[XLSX.utils.encode_cell({ r, c: 4 })];
    if (cell?.t === "n") cell.z = "0%";
  }
  gridSheet["!cols"] = [22, 18, 12, 12, 8, ...exams.map(() => 20)].map((wch) => ({ wch }));
  gridSheet["!autofilter"] = { ref: gridSheet["!ref"]! };

  const listSheet = XLSX.utils.aoa_to_sheet(list);
  listSheet["!cols"] = [22, 18, 18, 12].map((wch) => ({ wch }));
  listSheet["!autofilter"] = { ref: listSheet["!ref"]! };

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, gridSheet, "סיכום לפי בחור");
  XLSX.utils.book_append_sheet(wb, listSheet, "פירוט שבועות");
  return wb;
}
