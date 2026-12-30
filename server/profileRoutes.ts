/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Response } from 'express';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  CpfConflictError,
  getOrCreateFirebaseUser,
  getUserProfileByUid,
  updateUserProfileByUid,
} from '../src/db/users.ts';
import { isValidCPF, unformatCPF } from '../src/utils/cpf.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidBirthDate(value: string): boolean {
  const match = DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900) return false;

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return false;
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return parsed.getTime() <= todayUtc;
}

export function registerProfileRoutes(app: Express) {
  app.get('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      await getOrCreateFirebaseUser(
        uid,
        req.user?.email ?? null,
        req.user?.name ?? null,
        req.user?.picture ?? null
      );

      const profile = await getUserProfileByUid(uid);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        profile: profile ?? {
          name: '',
          fullName: '',
          birthDate: '',
          cpf: '',
          email: req.user?.email ?? '',
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar o perfil do atleta.' });
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};

      const rawName = typeof body.name === 'string' ? body.name.trim() : '';
      const rawFullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const rawBirthDate = typeof body.birthDate === 'string' ? body.birthDate.trim() : '';
      const rawCpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
      const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (rawName.length > 40) {
        return res.status(400).json({ error: 'O nome de exibição deve ter no máximo 40 caracteres.' });
      }
      if (rawFullName.length > 120) {
        return res.status(400).json({ error: 'O nome completo deve ter no máximo 120 caracteres.' });
      }
      if (rawBirthDate && !isValidBirthDate(rawBirthDate)) {
        return res.status(400).json({ error: 'Data de nascimento inválida.' });
      }

      let cleanCpf: string | null = null;
      if (rawCpf) {
        cleanCpf = unformatCPF(rawCpf);
        if (!isValidCPF(cleanCpf)) {
          return res.status(400).json({ error: 'CPF inválido. Verifique os dígitos informados.' });
        }
      }

      if (rawEmail && (rawEmail.length > 160 || !EMAIL_REGEX.test(rawEmail))) {
        return res.status(400).json({ error: 'E-mail inválido.' });
      }

      await getOrCreateFirebaseUser(
        uid,
        req.user?.email ?? null,
        req.user?.name ?? null,
        req.user?.picture ?? null
      );

      const updated = await updateUserProfileByUid(uid, {
        name: rawName || null,
        fullName: rawFullName || null,
        birthDate: rawBirthDate || null,
        cpf: cleanCpf,
        email: rawEmail || null,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({ profile: updated });
    } catch (error) {
      if (error instanceof CpfConflictError) {
        return res.status(409).json({ error: error.message });
      }
      return res.status(500).json({ error: 'Não foi possível salvar o perfil do atleta.' });
    }
  });
}
