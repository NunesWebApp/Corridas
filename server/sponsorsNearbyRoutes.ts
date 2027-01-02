/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { sponsors } from '../src/db/schema.ts';
import { initDatabase, isDbConfigured } from './db.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import {
  requireSessionUser,
  type SessionAuthRequest,
} from './sessionAuth.ts';

const SPONSOR_KEY_RE = /^[a-z0-9-]{2,64}$/;
const MAX_BBOX_SPAN_DEGREES = 2;
const NEARBY_SPONSORS_LIMIT = 50;

export interface NearbySponsorDTO {
  id: number;
  sponsorKey: string;
  nome: string;
  categoria: string;
  logoUrl: string | null;
  ctaUrl: string | null;
  lat: number;
  lng: number;
  ativo: boolean;
}

function isSameOriginMutation(req: Request): boolean {
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return true;
  }
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return true;
  return isAllowedRequestOrigin(originHeader, req);
}

function parseStrictFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidLat(lat: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

function isValidLng(lng: number): boolean {
  return Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function sanitizeText(raw: unknown, minLen: number, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (cleaned.length < minLen || cleaned.length > maxLen) return null;
  return cleaned;
}

function sanitizeSafeLogoUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return undefined;
  if (
    /^\/[a-zA-Z0-9/_\-.]+$/.test(trimmed) &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('..')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function sanitizeSafeCtaUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function parseSponsorKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return SPONSOR_KEY_RE.test(normalized) ? normalized : null;
}

export function registerSponsorsNearbyRoutes(
  app: Express,
  isAdminUser: (user: SessionAuthRequest['sessionUser']) => boolean
): void {
  /**
   * Public read-only endpoint returning active geolocated sponsors within a validated bounding box.
   * Query params: minLat, maxLat, minLng, maxLng (finite numbers, global bounds, max 2° span).
   */
  app.get('/api/sponsors/nearby', async (req: Request, res: Response) => {
    const minLat = parseStrictFiniteNumber(req.query['minLat']);
    const maxLat = parseStrictFiniteNumber(req.query['maxLat']);
    const minLng = parseStrictFiniteNumber(req.query['minLng']);
    const maxLng = parseStrictFiniteNumber(req.query['maxLng']);

    if (
      minLat === null ||
      maxLat === null ||
      minLng === null ||
      maxLng === null ||
      !Number.isFinite(minLat) ||
      !Number.isFinite(maxLat) ||
      !Number.isFinite(minLng) ||
      !Number.isFinite(maxLng) ||
      !isValidLat(minLat) ||
      !isValidLat(maxLat) ||
      !isValidLng(minLng) ||
      !isValidLng(maxLng) ||
      minLat > maxLat ||
      minLng > maxLng ||
      maxLat - minLat > MAX_BBOX_SPAN_DEGREES ||
      maxLng - minLng > MAX_BBOX_SPAN_DEGREES
    ) {
      res.status(400).json({
        ok: false,
        error:
          'Parâmetros de bounding box inválidos. Informe minLat, maxLat, minLng e maxLng finitos dentro dos limites globais e com amplitude máxima de 2 graus.',
      });
      return;
    }

    if (!isDbConfigured()) {
      res.json({ ok: true, sponsors: [] });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.json({ ok: true, sponsors: [] });
        return;
      }

      const rows = await db
        .select({
          id: sponsors.id,
          sponsorKey: sponsors.sponsorKey,
          nome: sponsors.nome,
          categoria: sponsors.categoria,
          logoUrl: sponsors.logoUrl,
          ctaUrl: sponsors.ctaUrl,
          lat: sponsors.lat,
          lng: sponsors.lng,
          ativo: sponsors.ativo,
        })
        .from(sponsors)
        .where(
          and(
            eq(sponsors.ativo, true),
            gte(sponsors.lat, minLat),
            lte(sponsors.lat, maxLat),
            gte(sponsors.lng, minLng),
            lte(sponsors.lng, maxLng)
          )
        )
        .orderBy(asc(sponsors.id))
        .limit(NEARBY_SPONSORS_LIMIT);

      const list: NearbySponsorDTO[] = rows.map((row) => ({
        id: Number(row.id),
        sponsorKey: row.sponsorKey,
        nome: row.nome,
        categoria: row.categoria,
        logoUrl: row.logoUrl ?? null,
        ctaUrl: row.ctaUrl ?? null,
        lat: Number(row.lat),
        lng: Number(row.lng),
        ativo: Boolean(row.ativo),
      }));

      res.json({ ok: true, sponsors: list });
    } catch (err) {
      console.error('Failed to query nearby sponsors:', err);
      res.status(500).json({ ok: false, error: 'Erro ao buscar patrocinadores próximos.' });
    }
  });

  // ---------------- ADMIN-ONLY CRUD ROUTES FOR `sponsors` ----------------

  app.get(
    '/api/admin/sponsors',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isAdminUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }
      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }
      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }
        const rows = await db
          .select({
            id: sponsors.id,
            sponsorKey: sponsors.sponsorKey,
            nome: sponsors.nome,
            categoria: sponsors.categoria,
            logoUrl: sponsors.logoUrl,
            ctaUrl: sponsors.ctaUrl,
            lat: sponsors.lat,
            lng: sponsors.lng,
            ativo: sponsors.ativo,
            createdAt: sponsors.createdAt,
            updatedAt: sponsors.updatedAt,
          })
          .from(sponsors)
          .orderBy(desc(sponsors.id))
          .limit(200);

        res.json({ ok: true, sponsors: rows });
      } catch (err) {
        console.error('Failed to list admin sponsors:', err);
        res.status(500).json({ error: 'Erro ao listar patrocinadores.' });
      }
    }
  );

  app.post(
    '/api/admin/sponsors',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }
      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }

      const sponsorKey = parseSponsorKey(req.body?.sponsorKey);
      const nome = sanitizeText(req.body?.nome, 2, 120);
      const categoria = sanitizeText(req.body?.categoria, 2, 80);
      const lat = parseStrictFiniteNumber(req.body?.lat);
      const lng = parseStrictFiniteNumber(req.body?.lng);
      const logoUrl = sanitizeSafeLogoUrl(req.body?.logoUrl);
      const ctaUrl = sanitizeSafeCtaUrl(req.body?.ctaUrl);
      const ativo = typeof req.body?.ativo === 'boolean' ? req.body.ativo : true;

      if (!sponsorKey) {
        res.status(400).json({ error: 'sponsorKey inválido (use 2-64 caracteres a-z, 0-9 ou hífen).' });
        return;
      }
      if (!nome || !categoria) {
        res.status(400).json({ error: 'Campos nome e categoria são obrigatórios.' });
        return;
      }
      if (lat === null || lng === null || !isValidLat(lat) || !isValidLng(lng)) {
        res.status(400).json({ error: 'Coordenadas lat/lng inválidas.' });
        return;
      }
      if (
        req.body?.logoUrl !== undefined &&
        req.body?.logoUrl !== null &&
        req.body?.logoUrl !== '' &&
        logoUrl === undefined
      ) {
        res.status(400).json({ error: 'logoUrl inválido. Use caminho local /assets/... ou URL https://.' });
        return;
      }
      if (
        req.body?.ctaUrl !== undefined &&
        req.body?.ctaUrl !== null &&
        req.body?.ctaUrl !== '' &&
        ctaUrl === undefined
      ) {
        res.status(400).json({ error: 'ctaUrl inválido. Use https://, http://, mailto: ou tel:.' });
        return;
      }

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }

        const [created] = await db
          .insert(sponsors)
          .values({
            sponsorKey,
            nome,
            categoria,
            logoUrl: logoUrl ?? null,
            ctaUrl: ctaUrl ?? null,
            lat,
            lng,
            ativo,
            updatedAt: new Date(),
          })
          .returning({
            id: sponsors.id,
            sponsorKey: sponsors.sponsorKey,
            nome: sponsors.nome,
            categoria: sponsors.categoria,
            logoUrl: sponsors.logoUrl,
            ctaUrl: sponsors.ctaUrl,
            lat: sponsors.lat,
            lng: sponsors.lng,
            ativo: sponsors.ativo,
          });

        res.status(201).json({ ok: true, sponsor: created });
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === '23505') {
          res.status(409).json({ error: 'Já existe um patrocinador com esse sponsorKey.' });
          return;
        }
        console.error('Admin sponsors create failed:', err);
        res.status(500).json({ error: 'Erro ao cadastrar patrocinador.' });
      }
    }
  );

  app.put(
    '/api/admin/sponsors/:id',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }

      const patch: Partial<typeof sponsors.$inferInsert> = {};

      if (req.body?.sponsorKey !== undefined) {
        const sponsorKey = parseSponsorKey(req.body.sponsorKey);
        if (!sponsorKey) {
          res.status(400).json({ error: 'sponsorKey inválido.' });
          return;
        }
        patch.sponsorKey = sponsorKey;
      }
      if (req.body?.nome !== undefined) {
        const nome = sanitizeText(req.body.nome, 2, 120);
        if (!nome) {
          res.status(400).json({ error: 'nome inválido.' });
          return;
        }
        patch.nome = nome;
      }
      if (req.body?.categoria !== undefined) {
        const categoria = sanitizeText(req.body.categoria, 2, 80);
        if (!categoria) {
          res.status(400).json({ error: 'categoria inválida.' });
          return;
        }
        patch.categoria = categoria;
      }
      if (req.body?.logoUrl !== undefined) {
        const logoUrl = sanitizeSafeLogoUrl(req.body.logoUrl);
        if (req.body.logoUrl !== null && req.body.logoUrl !== '' && logoUrl === undefined) {
          res.status(400).json({ error: 'logoUrl inválido.' });
          return;
        }
        patch.logoUrl = logoUrl ?? null;
      }
      if (req.body?.ctaUrl !== undefined) {
        const ctaUrl = sanitizeSafeCtaUrl(req.body.ctaUrl);
        if (req.body.ctaUrl !== null && req.body.ctaUrl !== '' && ctaUrl === undefined) {
          res.status(400).json({ error: 'ctaUrl inválido.' });
          return;
        }
        patch.ctaUrl = ctaUrl ?? null;
      }
      if (req.body?.lat !== undefined) {
        const lat = parseStrictFiniteNumber(req.body.lat);
        if (lat === null || !isValidLat(lat)) {
          res.status(400).json({ error: 'lat inválido.' });
          return;
        }
        patch.lat = lat;
      }
      if (req.body?.lng !== undefined) {
        const lng = parseStrictFiniteNumber(req.body.lng);
        if (lng === null || !isValidLng(lng)) {
          res.status(400).json({ error: 'lng inválido.' });
          return;
        }
        patch.lng = lng;
      }
      if (req.body?.ativo !== undefined) {
        if (typeof req.body.ativo !== 'boolean') {
          res.status(400).json({ error: 'ativo deve ser booleano.' });
          return;
        }
        patch.ativo = req.body.ativo;
      }

      if (Object.keys(patch).length === 0) {
        res.status(400).json({ error: 'Nenhum campo válido informado para atualização.' });
        return;
      }

      patch.updatedAt = new Date();

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }

        const [updated] = await db
          .update(sponsors)
          .set(patch)
          .where(eq(sponsors.id, id))
          .returning({
            id: sponsors.id,
            sponsorKey: sponsors.sponsorKey,
            nome: sponsors.nome,
            categoria: sponsors.categoria,
            logoUrl: sponsors.logoUrl,
            ctaUrl: sponsors.ctaUrl,
            lat: sponsors.lat,
            lng: sponsors.lng,
            ativo: sponsors.ativo,
          });

        if (!updated) {
          res.status(404).json({ error: 'Patrocinador não encontrado.' });
          return;
        }

        res.json({ ok: true, sponsor: updated });
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === '23505') {
          res.status(409).json({ error: 'Já existe um patrocinador com esse sponsorKey.' });
          return;
        }
        console.error('Admin sponsors update failed:', err);
        res.status(500).json({ error: 'Erro ao atualizar patrocinador.' });
      }
    }
  );

  app.delete(
    '/api/admin/sponsors/:id',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }

        const [deleted] = await db
          .delete(sponsors)
          .where(eq(sponsors.id, id))
          .returning({ id: sponsors.id });

        if (!deleted) {
          res.status(404).json({ error: 'Patrocinador não encontrado.' });
          return;
        }

        res.json({ ok: true, deletedId: deleted.id });
      } catch (err) {
        console.error('Admin sponsors delete failed:', err);
        res.status(500).json({ error: 'Erro ao remover patrocinador.' });
      }
    }
  );
}
