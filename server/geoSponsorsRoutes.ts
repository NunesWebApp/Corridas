/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, initDatabase, isDbConfigured } from './db.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import {
  requireSessionUser,
  type SessionAuthRequest,
} from './sessionAuth.ts';
import { isAdminSessionUser } from './sponsorMetricsRoutes.ts';

export interface GeoSponsorRow {
  id: number;
  nome: string;
  logo_url: string | null;
  lat: number;
  lng: number;
  raio_metros: number;
  titulo_oferta: string;
  descricao_oferta: string;
  link_acao: string | null;
  ativo: boolean;
}

export interface GeoSponsorDTO {
  id: number;
  nome: string;
  logoUrl: string | null;
  lat: number;
  lng: number;
  raioMetros: number;
  tituloOferta: string;
  descricaoOferta: string;
  linkAcao: string | null;
  ativo: boolean;
}

const MAX_SPONSORS_RETURNED = 100;
const EARTH_RADIUS_M = 6371000;

function haversineMetersServer(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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

function parseFiniteNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function isValidLat(lat: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

function isValidLng(lng: number): boolean {
  return Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function sanitizeSafeLogoUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return undefined;
  // Allow app-local relative asset paths or strict https URLs only (blocks javascript: and data:)
  if (/^\/[a-zA-Z0-9/_\-.]+$/.test(trimmed) && !trimmed.startsWith('//') && !trimmed.includes('..')) {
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

function sanitizeSafeActionUrl(raw: unknown): string | null | undefined {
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

function sanitizeText(raw: unknown, minLen: number, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (cleaned.length < minLen || cleaned.length > maxLen) return null;
  return cleaned;
}

function toDto(row: GeoSponsorRow): GeoSponsorDTO {
  return {
    id: Number(row.id),
    nome: row.nome,
    logoUrl: row.logo_url,
    lat: Number(row.lat),
    lng: Number(row.lng),
    raioMetros: Number(row.raio_metros),
    tituloOferta: row.titulo_oferta,
    descricaoOferta: row.descricao_oferta,
    linkAcao: row.link_acao,
    ativo: Boolean(row.ativo),
  };
}

export function registerGeoSponsorsRoutes(app: Express): void {
  /**
   * Public read-only listing of ACTIVE geolocated sponsors.
   * Supports optional bounding box (`minLat`, `maxLat`, `minLng`, `maxLng`, optional `paddingMeters`)
   * OR coordinate radius filter (`lat`, `lng`, optional `radiusMeters`).
   */
  app.get('/api/sponsors/geo', async (req: Request, res: Response) => {
    const hasAnyBbox =
      req.query['minLat'] !== undefined ||
      req.query['maxLat'] !== undefined ||
      req.query['minLng'] !== undefined ||
      req.query['maxLng'] !== undefined;

    const hasAnyCoord =
      req.query['lat'] !== undefined || req.query['lng'] !== undefined;

    let minLat: number | null = null;
    let maxLat: number | null = null;
    let minLng: number | null = null;
    let maxLng: number | null = null;
    let centerLat: number | null = null;
    let centerLng: number | null = null;
    let queryRadiusMeters: number | null = null;

    if (hasAnyBbox) {
      const parsedMinLat = parseFiniteNumber(req.query['minLat']);
      const parsedMaxLat = parseFiniteNumber(req.query['maxLat']);
      const parsedMinLng = parseFiniteNumber(req.query['minLng']);
      const parsedMaxLng = parseFiniteNumber(req.query['maxLng']);

      if (
        parsedMinLat === null ||
        parsedMaxLat === null ||
        parsedMinLng === null ||
        parsedMaxLng === null ||
        !isValidLat(parsedMinLat) ||
        !isValidLat(parsedMaxLat) ||
        !isValidLng(parsedMinLng) ||
        !isValidLng(parsedMaxLng) ||
        parsedMinLat > parsedMaxLat ||
        parsedMinLng > parsedMaxLng
      ) {
        res.status(400).json({ ok: false, error: 'Parâmetros de bounding box inválidos.' });
        return;
      }

      const rawPadding = parseFiniteNumber(req.query['paddingMeters']);
      if (req.query['paddingMeters'] !== undefined && (rawPadding === null || rawPadding < 0 || rawPadding > 25000)) {
        res.status(400).json({ ok: false, error: 'paddingMeters deve estar entre 0 e 25000.' });
        return;
      }
      const paddingMeters = rawPadding ?? 2000;
      const latPad = paddingMeters / 111320;
      const midLatRad = (((parsedMinLat + parsedMaxLat) / 2) * Math.PI) / 180;
      const lngPad = paddingMeters / (111320 * Math.max(0.15, Math.cos(midLatRad)));

      minLat = Math.max(-90, parsedMinLat - latPad);
      maxLat = Math.min(90, parsedMaxLat + latPad);
      minLng = Math.max(-180, parsedMinLng - lngPad);
      maxLng = Math.min(180, parsedMaxLng + lngPad);
    } else if (hasAnyCoord) {
      const parsedLat = parseFiniteNumber(req.query['lat']);
      const parsedLng = parseFiniteNumber(req.query['lng']);
      const parsedRadius = parseFiniteNumber(req.query['radiusMeters']);

      if (
        parsedLat === null ||
        parsedLng === null ||
        !isValidLat(parsedLat) ||
        !isValidLng(parsedLng)
      ) {
        res.status(400).json({ ok: false, error: 'Parâmetros lat/lng inválidos.' });
        return;
      }

      if (
        req.query['radiusMeters'] !== undefined &&
        (parsedRadius === null || parsedRadius < 50 || parsedRadius > 50000)
      ) {
        res.status(400).json({ ok: false, error: 'radiusMeters deve estar entre 50 e 50000.' });
        return;
      }

      centerLat = parsedLat;
      centerLng = parsedLng;
      queryRadiusMeters = parsedRadius ?? 5000;

      const latDelta = queryRadiusMeters / 111320;
      const lngDelta =
        queryRadiusMeters / (111320 * Math.max(0.15, Math.cos((parsedLat * Math.PI) / 180)));
      minLat = Math.max(-90, parsedLat - latDelta);
      maxLat = Math.min(90, parsedLat + latDelta);
      minLng = Math.max(-180, parsedLng - lngDelta);
      maxLng = Math.min(180, parsedLng + lngDelta);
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

      let rows: GeoSponsorRow[];
      if (minLat !== null && maxLat !== null && minLng !== null && maxLng !== null) {
        const result = await dbQuery<GeoSponsorRow>(
          `SELECT id, nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo
             FROM geo_sponsors
            WHERE ativo = TRUE
              AND lat >= $1
              AND lat <= $2
              AND lng >= $3
              AND lng <= $4
            ORDER BY id ASC
            LIMIT $5`,
          [minLat, maxLat, minLng, maxLng, MAX_SPONSORS_RETURNED]
        );
        rows = result.rows;
      } else {
        const result = await dbQuery<GeoSponsorRow>(
          `SELECT id, nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo
             FROM geo_sponsors
            WHERE ativo = TRUE
            ORDER BY id ASC
            LIMIT $1`,
          [MAX_SPONSORS_RETURNED]
        );
        rows = result.rows;
      }

      let sponsors = rows.map(toDto);

      if (centerLat !== null && centerLng !== null && queryRadiusMeters !== null) {
        sponsors = sponsors.filter((s) => {
          const dist = haversineMetersServer(centerLat!, centerLng!, s.lat, s.lng);
          return dist <= queryRadiusMeters!;
        });
      }

      res.json({ ok: true, sponsors });
    } catch (err) {
      console.error('Failed to query geo_sponsors:', err);
      res.status(500).json({ ok: false, error: 'Erro ao carregar patrocinadores próximos.' });
    }
  });

  // ---------------- ADMIN-ONLY CRUD ROUTES ----------------

  app.get(
    '/api/admin/sponsors/geo',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isAdminSessionUser(req.sessionUser)) {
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
        const result = await dbQuery<GeoSponsorRow>(
          `SELECT id, nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo
             FROM geo_sponsors
            ORDER BY id DESC
            LIMIT 250`
        );
        res.json({ ok: true, sponsors: result.rows.map(toDto) });
      } catch (err) {
        console.error('Admin geo_sponsors list failed:', err);
        res.status(500).json({ error: 'Erro ao listar patrocinadores.' });
      }
    }
  );

  app.post(
    '/api/admin/sponsors/geo',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminSessionUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }
      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }

      const nome = sanitizeText(req.body?.nome, 2, 80);
      const tituloOferta = sanitizeText(req.body?.tituloOferta, 2, 120);
      const descricaoOferta = sanitizeText(req.body?.descricaoOferta, 2, 400);
      const lat = parseFiniteNumber(req.body?.lat);
      const lng = parseFiniteNumber(req.body?.lng);
      const rawRaio = parseFiniteNumber(req.body?.raioMetros);
      const raioMetros = rawRaio !== null ? Math.round(rawRaio) : 500;
      const logoUrl = sanitizeSafeLogoUrl(req.body?.logoUrl);
      const linkAcao = sanitizeSafeActionUrl(req.body?.linkAcao);
      const ativo = typeof req.body?.ativo === 'boolean' ? req.body.ativo : true;

      if (!nome || !tituloOferta || !descricaoOferta) {
        res.status(400).json({ error: 'Campos nome, tituloOferta e descricaoOferta são obrigatórios.' });
        return;
      }
      if (lat === null || lng === null || !isValidLat(lat) || !isValidLng(lng)) {
        res.status(400).json({ error: 'Coordenadas lat/lng inválidas.' });
        return;
      }
      if (!Number.isInteger(raioMetros) || raioMetros < 50 || raioMetros > 50000) {
        res.status(400).json({ error: 'raioMetros deve ser um inteiro entre 50 e 50000.' });
        return;
      }
      if (req.body?.logoUrl !== undefined && req.body?.logoUrl !== null && req.body?.logoUrl !== '' && logoUrl === undefined) {
        res.status(400).json({ error: 'logoUrl inválido. Use caminho local /assets/... ou URL https://.' });
        return;
      }
      if (req.body?.linkAcao !== undefined && req.body?.linkAcao !== null && req.body?.linkAcao !== '' && linkAcao === undefined) {
        res.status(400).json({ error: 'linkAcao inválido. Use https://, http://, mailto: ou tel:.' });
        return;
      }

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }
        const inserted = await dbQuery<GeoSponsorRow>(
          `INSERT INTO geo_sponsors (
             nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
           RETURNING id, nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo`,
          [nome, logoUrl ?? null, lat, lng, raioMetros, tituloOferta, descricaoOferta, linkAcao ?? null, ativo]
        );
        res.status(201).json({ ok: true, sponsor: toDto(inserted.rows[0]) });
      } catch (err) {
        console.error('Admin geo_sponsors create failed:', err);
        res.status(500).json({ error: 'Erro ao cadastrar patrocinador.' });
      }
    }
  );

  app.patch(
    '/api/admin/sponsors/geo/:id',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminSessionUser(req.sessionUser)) {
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

      const updates: string[] = [];
      const values: unknown[] = [];

      if (req.body?.nome !== undefined) {
        const nome = sanitizeText(req.body.nome, 2, 80);
        if (!nome) {
          res.status(400).json({ error: 'nome inválido.' });
          return;
        }
        values.push(nome);
        updates.push(`nome = $${values.length}`);
      }
      if (req.body?.logoUrl !== undefined) {
        const logoUrl = sanitizeSafeLogoUrl(req.body.logoUrl);
        if (req.body.logoUrl !== null && req.body.logoUrl !== '' && logoUrl === undefined) {
          res.status(400).json({ error: 'logoUrl inválido.' });
          return;
        }
        values.push(logoUrl ?? null);
        updates.push(`logo_url = $${values.length}`);
      }
      if (req.body?.lat !== undefined) {
        const lat = parseFiniteNumber(req.body.lat);
        if (lat === null || !isValidLat(lat)) {
          res.status(400).json({ error: 'lat inválido.' });
          return;
        }
        values.push(lat);
        updates.push(`lat = $${values.length}`);
      }
      if (req.body?.lng !== undefined) {
        const lng = parseFiniteNumber(req.body.lng);
        if (lng === null || !isValidLng(lng)) {
          res.status(400).json({ error: 'lng inválido.' });
          return;
        }
        values.push(lng);
        updates.push(`lng = $${values.length}`);
      }
      if (req.body?.raioMetros !== undefined) {
        const rawRaio = parseFiniteNumber(req.body.raioMetros);
        const raio = rawRaio !== null ? Math.round(rawRaio) : NaN;
        if (!Number.isInteger(raio) || raio < 50 || raio > 50000) {
          res.status(400).json({ error: 'raioMetros inválido.' });
          return;
        }
        values.push(raio);
        updates.push(`raio_metros = $${values.length}`);
      }
      if (req.body?.tituloOferta !== undefined) {
        const tituloOferta = sanitizeText(req.body.tituloOferta, 2, 120);
        if (!tituloOferta) {
          res.status(400).json({ error: 'tituloOferta inválido.' });
          return;
        }
        values.push(tituloOferta);
        updates.push(`titulo_oferta = $${values.length}`);
      }
      if (req.body?.descricaoOferta !== undefined) {
        const descricaoOferta = sanitizeText(req.body.descricaoOferta, 2, 400);
        if (!descricaoOferta) {
          res.status(400).json({ error: 'descricaoOferta inválido.' });
          return;
        }
        values.push(descricaoOferta);
        updates.push(`descricao_oferta = $${values.length}`);
      }
      if (req.body?.linkAcao !== undefined) {
        const linkAcao = sanitizeSafeActionUrl(req.body.linkAcao);
        if (req.body.linkAcao !== null && req.body.linkAcao !== '' && linkAcao === undefined) {
          res.status(400).json({ error: 'linkAcao inválido.' });
          return;
        }
        values.push(linkAcao ?? null);
        updates.push(`link_acao = $${values.length}`);
      }
      if (req.body?.ativo !== undefined) {
        if (typeof req.body.ativo !== 'boolean') {
          res.status(400).json({ error: 'ativo deve ser booleano.' });
          return;
        }
        values.push(req.body.ativo);
        updates.push(`ativo = $${values.length}`);
      }

      if (updates.length === 0) {
        res.status(400).json({ error: 'Nenhum campo válido informado para atualização.' });
        return;
      }

      updates.push('updated_at = NOW()');
      values.push(id);

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }
        const updated = await dbQuery<GeoSponsorRow>(
          `UPDATE geo_sponsors
              SET ${updates.join(', ')}
            WHERE id = $${values.length}
            RETURNING id, nome, logo_url, lat, lng, raio_metros, titulo_oferta, descricao_oferta, link_acao, ativo`,
          values
        );
        if (updated.rows.length === 0) {
          res.status(404).json({ error: 'Patrocinador não encontrado.' });
          return;
        }
        res.json({ ok: true, sponsor: toDto(updated.rows[0]) });
      } catch (err) {
        console.error('Admin geo_sponsors update failed:', err);
        res.status(500).json({ error: 'Erro ao atualizar patrocinador.' });
      }
    }
  );

  app.delete(
    '/api/admin/sponsors/geo/:id',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Origem não autorizada.' });
        return;
      }
      if (!isAdminSessionUser(req.sessionUser)) {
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
        const deleted = await dbQuery<{ id: number }>(
          `DELETE FROM geo_sponsors WHERE id = $1 RETURNING id`,
          [id]
        );
        if (deleted.rows.length === 0) {
          res.status(404).json({ error: 'Patrocinador não encontrado.' });
          return;
        }
        res.json({ ok: true, deletedId: deleted.rows[0].id });
      } catch (err) {
        console.error('Admin geo_sponsors delete failed:', err);
        res.status(500).json({ error: 'Erro ao remover patrocinador.' });
      }
    }
  );
}
