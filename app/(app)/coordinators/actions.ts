"use server";

import { refresh, updateTag } from "next/cache";
import {
  createCoordinator as createCoordinatorDB,
  updateCoordinator as updateCoordinatorDB,
  reassignCoordinator,
} from "@/lib/airtable/db";
import { getSession } from "@/lib/auth";

type Result = { error?: string };

// משפיע records hold ID, bank and salary details, and moving bochurim changes
// what each משפיע sees — so every write here is for the admin only. Failures
// come back as text, since thrown messages are hidden in production.
async function adminWrite(tag: string, write: () => Promise<unknown>): Promise<Result> {
  if ((await getSession()) !== "ADMIN") return { error: "הפעולה מותרת למנהל בלבד" };
  try {
    await write();
  } catch (e) {
    // A bulk write goes out in batches, so part of it may have been saved.
    updateTag(tag);
    refresh();
    return { error: e instanceof Error ? e.message : "השמירה נכשלה" };
  }
  updateTag(tag);
  refresh();
  return {};
}

export async function createCoordinator(data: Record<string, unknown>): Promise<Result> {
  if (typeof data.name !== "string" || !data.name.trim()) return { error: "יש להזין שם" };
  return adminWrite("coordinators", () => createCoordinatorDB(data));
}

export async function updateCoordinator(
  id: string,
  data: Record<string, unknown>
): Promise<Result> {
  return adminWrite("coordinators", () => updateCoordinatorDB(id, data));
}

export async function linkStudents(studentIds: string[], coordinatorId: string): Promise<Result> {
  return adminWrite("students", () => reassignCoordinator(studentIds, coordinatorId));
}

export async function unlinkStudent(studentId: string): Promise<Result> {
  return adminWrite("students", () => reassignCoordinator([studentId], null));
}
