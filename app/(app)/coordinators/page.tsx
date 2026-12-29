import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Users } from "lucide-react";
import CoordinatorsTable from "@/components/tables/CoordinatorsTable";
import { TableSkeleton } from "@/components/Skeletons";
import { getCoordinators, getStudents, getInquiries } from "@/lib/airtable/db";
import { getSession } from "@/lib/auth";

export default function CoordinatorsPage() {
  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-[#1e3a5f] flex items-center gap-2">
          <Users size={28} />
          משפיעים
        </h1>
        <p className="text-gray-500 mt-1">פרטי המשפיעים והבחורים המשויכים אליהם</p>
      </div>

      <Suspense fallback={<TableSkeleton rows={8} columns={5} />}>
        <CoordinatorsContent />
      </Suspense>
    </div>
  );
}

async function CoordinatorsContent() {
  if ((await getSession()) !== "ADMIN") redirect("/");

  const [coordinators, students, openInquiries] = await Promise.all([
    getCoordinators(),
    getStudents(),
    getInquiries("פתוח"),
  ]);

  const inquiryCountMap: Record<string, number> = {};
  openInquiries.forEach((i) => {
    if (i.coordinator_id) {
      inquiryCountMap[i.coordinator_id] = (inquiryCountMap[i.coordinator_id] ?? 0) + 1;
    }
  });

  return (
    <CoordinatorsTable
      coordinators={coordinators}
      students={students.map((s) => ({
        coordinator_id: s.coordinator_id,
        group_id: s.group_id,
        total_exams: s.total_exams,
        total_sedarim: s.total_sedarim,
      }))}
      inquiryCountMap={inquiryCountMap}
    />
  );
}
