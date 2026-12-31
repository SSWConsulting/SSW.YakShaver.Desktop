import { desc, eq, inArray, sql } from "drizzle-orm";
import { ShaveStatus } from "../../types";
import { getDb } from "../client";
import { type CreateShaveData, type Shave, shaves, type UpdateShaveData } from "../schema";

/**
 * Create a new shave record.
 * Note: better-sqlite3 is synchronous, so no async/await needed.
 */
export function createShave(data: CreateShaveData): Shave {
  const result = getDb().insert(shaves).values(data).returning().get();
  return result;
}

/**
 * Get a shave by ID
 */
export function getShaveById(id: string): Shave | undefined {
  return getDb().select().from(shaves).where(eq(shaves.id, id)).get();
}

/**
 * Get all shaves, ordered by most recent first
 */
export function getAllShaves(): Shave[] {
  return getDb().select().from(shaves).orderBy(desc(shaves.createdAt)).all();
}

/**
 * Find a shave by video embed URL
 */
export function findShaveByVideoUrl(videoEmbedUrl: string): Shave | undefined {
  return getDb().select().from(shaves).where(eq(shaves.videoEmbedUrl, videoEmbedUrl)).get();
}

/**
 * Update a shave record
 */
export function updateShave(id: string, data: UpdateShaveData): Shave | undefined {
  const result = getDb().update(shaves).set(data).where(eq(shaves.id, id)).returning().get();
  return result;
}

/**
 * Update shave status
 */
export function updateShaveStatus(id: string, status: ShaveStatus): Shave | undefined {
  return updateShave(id, { shaveStatus: status });
}

/**
 * Mark every shave that is still pending or processing as failed. For app start, when no run of the
 * previous session can still be going. Keeps the update time, because nothing happened to them now.
 */
export function failUnfinishedShaves(): void {
  getDb()
    .update(shaves)
    .set({ shaveStatus: ShaveStatus.Failed, updatedAt: sql`${shaves.updatedAt}` })
    .where(inArray(shaves.shaveStatus, [ShaveStatus.Pending, ShaveStatus.Processing]))
    .run();
}

/**
 * Delete a shave record
 */
export function deleteShave(id: string): boolean {
  const result = getDb().delete(shaves).where(eq(shaves.id, id)).run();
  return result.changes > 0;
}
