/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { cloudRuns, users } from './schema.ts';

export class CpfConflictError extends Error {
  constructor() {
    super('Este CPF já está cadastrado em outra conta.');
    this.name = 'CpfConflictError';
  }
}

export interface UserProfileRecord {
  name: string;
  fullName: string;
  birthDate: string;
  cpf: string;
  email: string;
}

export interface UserProfileUpdate {
  name?: string | null;
  fullName?: string | null;
  birthDate?: string | null;
  cpf?: string | null;
  email?: string | null;
}

export interface CloudRunPayload {
  id: string;
  date: string;
  startTime?: string | null;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: string;
  notes?: string | null;
  elevationGain?: number | null;
  temperature?: number | null;
  weather?: string | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgCadence?: number | null;
  maxCadence?: number | null;
  avgWatts?: number | null;
  gapPaceSeconds?: number | null;
  laps?: unknown;
  warmup?: unknown;
  cooldown?: unknown;
  shoeId?: string | null;
  planWorkoutId?: string | null;
  stravaActivityId?: string | null;
  stravaUrl?: string | null;
  summaryPolyline?: string | null;
  source?: string | null;
}

export async function getOrCreateFirebaseUser(
  uid: string,
  email: string | null,
  name?: string | null,
  profilePicture?: string | null,
  options?: { emailVerified?: boolean; stravaSessionUserId?: string | null }
) {
  try {
    // 1. Check if Firebase UID already exists
    const existingByUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    if (existingByUid[0]) {
      const updated = await db
        .update(users)
        .set({
          email: sql`COALESCE(NULLIF(${users.email}, ''), ${email ?? null})`,
          name: sql`COALESCE(NULLIF(${users.name}, ''), ${name ?? null})`,
          ...(profilePicture
            ? { profilePicture: sql`COALESCE(NULLIF(${users.profilePicture}, ''), ${profilePicture})` }
            : {}),
        })
        .where(eq(users.id, existingByUid[0].id))
        .returning();
      return updated[0] ?? existingByUid[0];
    }

    // 2. If user holds an active Strava session cookie whose row has no Firebase UID yet, link it cleanly
    if (options?.stravaSessionUserId) {
      const linked = await db
        .update(users)
        .set({
          uid,
          email: sql`COALESCE(NULLIF(${users.email}, ''), ${email ?? null})`,
          name: sql`COALESCE(NULLIF(${users.name}, ''), ${name ?? null})`,
          ...(profilePicture ? { profilePicture: sql`COALESCE(NULLIF(${users.profilePicture}, ''), ${profilePicture})` } : {}),
        })
        .where(and(eq(users.id, options.stravaSessionUserId), sql`${users.uid} IS NULL`))
        .returning();
      if (linked[0]) return linked[0];
    }

    // 3. If Firebase email is verified, link to an existing Strava-only row with the same email (uid IS NULL)
    const normalizedEmail = email?.trim().toLowerCase() || null;
    if (options?.emailVerified && normalizedEmail) {
      const linkedByEmail = await db
        .update(users)
        .set({
          uid,
          name: sql`COALESCE(NULLIF(${users.name}, ''), ${name ?? null})`,
          ...(profilePicture ? { profilePicture: sql`COALESCE(NULLIF(${users.profilePicture}, ''), ${profilePicture})` } : {}),
        })
        .where(and(sql`LOWER(${users.email}) = ${normalizedEmail}`, sql`${users.uid} IS NULL`))
        .returning();
      if (linkedByEmail[0]) return linkedByEmail[0];
    }

    // 4. Otherwise create new Firebase user row
    const newId = crypto.randomUUID();
    const result = await db
      .insert(users)
      .values({
        id: newId,
        uid,
        email: normalizedEmail,
        name: name ?? null,
        profilePicture: profilePicture ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: sql`COALESCE(NULLIF(${users.email}, ''), ${normalizedEmail})`,
          name: sql`COALESCE(NULLIF(${users.name}, ''), ${name ?? null})`,
          ...(profilePicture
            ? { profilePicture: sql`COALESCE(NULLIF(${users.profilePicture}, ''), ${profilePicture})` }
            : {}),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed');
    throw new Error('Falha ao consultar a conta no banco de dados.', { cause: error });
  }
}

export async function getUserProfileById(userId: string): Promise<UserProfileRecord | null> {
  try {
    const rows = await db
      .select({
        name: users.name,
        fullName: users.fullName,
        birthDate: users.birthDate,
        cpf: users.cpf,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      name: row.name ?? '',
      fullName: row.fullName ?? '',
      birthDate: row.birthDate ?? '',
      cpf: row.cpf ?? '',
      email: row.email ?? '',
    };
  } catch (error) {
    console.error('Database profile fetch failed');
    throw new Error('Falha ao carregar o perfil do atleta.', { cause: error });
  }
}

export async function updateUserProfileById(
  userId: string,
  payload: UserProfileUpdate
): Promise<UserProfileRecord | null> {
  try {
    const rows = await db
      .update(users)
      .set({
        name: payload.name ?? null,
        fullName: payload.fullName ?? null,
        birthDate: payload.birthDate || null,
        cpf: payload.cpf || null,
        email: payload.email || null,
      })
      .where(eq(users.id, userId))
      .returning({
        name: users.name,
        fullName: users.fullName,
        birthDate: users.birthDate,
        cpf: users.cpf,
        email: users.email,
      });

    const row = rows[0];
    if (!row) return null;
    return {
      name: row.name ?? '',
      fullName: row.fullName ?? '',
      birthDate: row.birthDate ?? '',
      cpf: row.cpf ?? '',
      email: row.email ?? '',
    };
  } catch (error: any) {
    const pgCode = error?.code ?? error?.cause?.code;
    const constraint = String(error?.constraint ?? error?.cause?.constraint ?? '');
    if (pgCode === '23505' && constraint.includes('cpf')) {
      throw new CpfConflictError();
    }
    console.error('Database profile update failed');
    throw new Error('Falha ao salvar o perfil do atleta.', { cause: error });
  }
}

export async function getUserProfileByUid(uid: string): Promise<UserProfileRecord | null> {
  try {
    const rows = await db
      .select({
        name: users.name,
        fullName: users.fullName,
        birthDate: users.birthDate,
        cpf: users.cpf,
        email: users.email,
      })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      name: row.name ?? '',
      fullName: row.fullName ?? '',
      birthDate: row.birthDate ?? '',
      cpf: row.cpf ?? '',
      email: row.email ?? '',
    };
  } catch (error) {
    console.error('Database profile fetch failed');
    throw new Error('Falha ao carregar o perfil do atleta.', { cause: error });
  }
}

export async function updateUserProfileByUid(
  uid: string,
  payload: UserProfileUpdate
): Promise<UserProfileRecord | null> {
  try {
    const rows = await db
      .update(users)
      .set({
        name: payload.name ?? null,
        fullName: payload.fullName ?? null,
        birthDate: payload.birthDate || null,
        cpf: payload.cpf || null,
        email: payload.email || null,
      })
      .where(eq(users.uid, uid))
      .returning({
        name: users.name,
        fullName: users.fullName,
        birthDate: users.birthDate,
        cpf: users.cpf,
        email: users.email,
      });

    const row = rows[0];
    if (!row) return null;
    return {
      name: row.name ?? '',
      fullName: row.fullName ?? '',
      birthDate: row.birthDate ?? '',
      cpf: row.cpf ?? '',
      email: row.email ?? '',
    };
  } catch (error: any) {
    const pgCode = error?.code ?? error?.cause?.code;
    const constraint = String(error?.constraint ?? error?.cause?.constraint ?? '');
    if (pgCode === '23505' && constraint.includes('cpf')) {
      throw new CpfConflictError();
    }
    console.error('Database profile update failed');
    throw new Error('Falha ao salvar o perfil do atleta.', { cause: error });
  }
}

export async function getCloudRunsForFirebaseUid(uid: string) {
  try {
    return await db
      .select({
        id: cloudRuns.id,
        date: cloudRuns.date,
        startTime: cloudRuns.startTime,
        distance: cloudRuns.distance,
        timeSeconds: cloudRuns.timeSeconds,
        paceSeconds: cloudRuns.paceSeconds,
        type: cloudRuns.type,
        notes: cloudRuns.notes,
        elevationGain: cloudRuns.elevationGain,
        temperature: cloudRuns.temperature,
        weather: cloudRuns.weather,
        avgHr: cloudRuns.avgHr,
        maxHr: cloudRuns.maxHr,
        avgCadence: cloudRuns.avgCadence,
        maxCadence: cloudRuns.maxCadence,
        avgWatts: cloudRuns.avgWatts,
        gapPaceSeconds: cloudRuns.gapPaceSeconds,
        laps: cloudRuns.laps,
        warmup: cloudRuns.warmup,
        cooldown: cloudRuns.cooldown,
        shoeId: cloudRuns.shoeId,
        planWorkoutId: cloudRuns.planWorkoutId,
        stravaActivityId: cloudRuns.stravaActivityId,
        stravaUrl: cloudRuns.stravaUrl,
        summaryPolyline: cloudRuns.summaryPolyline,
        source: cloudRuns.source,
      })
      .from(cloudRuns)
      .innerJoin(users, eq(cloudRuns.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(cloudRuns.date));
  } catch (error) {
    console.error('Database cloud runs fetch failed:', error);
    throw new Error('Falha ao carregar suas corridas na nuvem.', { cause: error });
  }
}

export async function upsertCloudRunsForUser(userId: string, items: CloudRunPayload[]) {
  try {
    if (items.length === 0) return 0;
    const now = new Date();
    for (const item of items) {
      await db
        .insert(cloudRuns)
        .values({
          userId,
          id: item.id,
          date: item.date,
          startTime: item.startTime ?? null,
          distance: item.distance,
          timeSeconds: item.timeSeconds,
          paceSeconds: item.paceSeconds,
          type: item.type,
          notes: item.notes ?? null,
          elevationGain: item.elevationGain ?? null,
          temperature: item.temperature ?? null,
          weather: item.weather ?? null,
          avgHr: item.avgHr ?? null,
          maxHr: item.maxHr ?? null,
          avgCadence: item.avgCadence ?? null,
          maxCadence: item.maxCadence ?? null,
          avgWatts: item.avgWatts ?? null,
          gapPaceSeconds: item.gapPaceSeconds ?? null,
          laps: item.laps ?? null,
          warmup: item.warmup ?? null,
          cooldown: item.cooldown ?? null,
          shoeId: item.shoeId ?? null,
          planWorkoutId: item.planWorkoutId ?? null,
          stravaActivityId: item.stravaActivityId ?? null,
          stravaUrl: item.stravaUrl ?? null,
          summaryPolyline: item.summaryPolyline ?? null,
          source: item.source ?? null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [cloudRuns.userId, cloudRuns.id],
          set: {
            date: item.date,
            startTime: item.startTime ?? null,
            distance: item.distance,
            timeSeconds: item.timeSeconds,
            paceSeconds: item.paceSeconds,
            type: item.type,
            notes: item.notes ?? null,
            elevationGain: item.elevationGain ?? null,
            temperature: item.temperature ?? null,
            weather: item.weather ?? null,
            avgHr: item.avgHr ?? null,
            maxHr: item.maxHr ?? null,
            avgCadence: item.avgCadence ?? null,
            maxCadence: item.maxCadence ?? null,
            avgWatts: item.avgWatts ?? null,
            gapPaceSeconds: item.gapPaceSeconds ?? null,
            laps: item.laps ?? null,
            warmup: item.warmup ?? null,
            cooldown: item.cooldown ?? null,
            shoeId: item.shoeId ?? null,
            planWorkoutId: item.planWorkoutId ?? null,
            stravaActivityId: item.stravaActivityId ?? null,
            stravaUrl: item.stravaUrl ?? null,
            summaryPolyline: item.summaryPolyline ?? null,
            source: item.source ?? null,
            updatedAt: now,
          },
        });
    }
    return items.length;
  } catch (error) {
    console.error('Database cloud runs upsert failed:', error);
    throw new Error('Falha ao salvar suas corridas na nuvem.', { cause: error });
  }
}

export async function deleteCloudRunForUser(userId: string, runId: string) {
  try {
    await db
      .delete(cloudRuns)
      .where(and(eq(cloudRuns.userId, userId), eq(cloudRuns.id, runId)));
  } catch (error) {
    console.error('Database cloud run delete failed:', error);
    throw new Error('Falha ao remover a corrida na nuvem.', { cause: error });
  }
}
