"use server";

import { refresh, revalidateTag, updateTag } from "next/cache";
import {
  createMissingScores,
  createScore,
  getAllScores,
  getExams,
  getStudents,
  updateScore,
  scoreExamTag,
} from "@/lib/airtable/db";
import { getSession } from "@/lib/auth";
import type { SederReport } from "@/lib/seder-report";

type BooleanField = "arrived_on_time" | "attended_seder" | "attended_class" | "weekly_summary";

// Refresh the parasha that changed — a handful of rows — and let the
// whole-table aggregates catch up in the background rather than making the
// click wait on a read of every score in the base.
function afterScoreWrite(examId: string | null) {
  if (examId && examId !== "all") updateTag(scoreExamTag(examId));
  revalidateTag("scores", "max");
  refresh();
}

export async function createScoreWithValue(
  studentId: string,
  examId: string,
  field: BooleanField | "manual_points",
  value: boolean | number | null
) {
  await createScore(studentId, examId, { [field]: value });
  updateTag("students");
  afterScoreWrite(examId);
}

export async function updateScoreBoolean(
  scoreId: string,
  field: BooleanField,
  value: boolean,
  examId: string | null = null
) {
  await updateScore(scoreId, { [field]: value });
  afterScoreWrite(examId);
}

export async function updateScoreNumber(
  scoreId: string,
  field: "manual_points",
  value: number | null,
  examId: string | null = null
) {
  await updateScore(scoreId, { [field]: value });
  afterScoreWrite(examId);
}

// Creates the missing score rows for a parasha; returns how many were added.
export async function createMissingScoresAction(examId: string): Promise<number> {
  const count = await createMissingScores(examId);
  if (count > 0) afterScoreWrite(examId);
  return count;
}

// Seder attendance per bochur across the current zman, for the Excel report.
// A משפיע gets only his own bochurim.
export async function getSederReport(): Promise<SederReport> {
  const session = await getSession();
  if (!session) throw new Error("Not signed in");

  const [exams, scores, students] = await Promise.all([
    getExams(),
    getAllScores(),
    getStudents({ coordinator: session === "ADMIN" ? undefined : session }),
  ]);

  const recorded = new Map<string, Set<string>>();
  const attended = new Map<string, Set<string>>();
  // Parshiyot nobody was marked in yet are left out, so an upcoming or
  // unfilled week doesn't read as an absence for everyone.
  const activeExams = new Set<string>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    const set = map.get(key);
    if (set) set.add(value);
    else map.set(key, new Set([value]));
  };
  for (const score of scores) {
    if (!score.student_id || !score.exam_id) continue;
    add(recorded, score.student_id, score.exam_id);
    if (score.attended_seder || score.attended_seder_old) {
      add(attended, score.student_id, score.exam_id);
      activeExams.add(score.exam_id);
    }
  }

  return {
    exams: exams
      .filter((e) => activeExams.has(e.id))
      .sort((a, b) => (a.exam_date ?? "").localeCompare(b.exam_date ?? ""))
      .map((e) => ({ id: e.id, parasha: e.parasha, exam_date: e.exam_date })),
    students: students
      .filter((s) => recorded.has(s.id))
      .map((s) => ({
        id: s.id,
        first_name: s.first_name,
        last_name: s.last_name,
        city: s.city,
        group_id: s.group_id,
        coordinator: s.coordinator ? { id: s.coordinator.id, name: s.coordinator.name } : null,
        recorded_exam_ids: [...(recorded.get(s.id) ?? [])],
        attended_exam_ids: [...(attended.get(s.id) ?? [])],
      })),
  };
}
