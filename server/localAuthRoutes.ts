/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Express, Request, Response } from 'express';
import { isValidCPF, unformatCPF } from '../src/utils/cpf.ts';
import { dbQuery, isDbConfigured } from './db.ts';
import {
  createDbSession,
  deleteDbSession,
  getCookieOptions,
  isAllowedRequestOrigin,
  SESSION_COOKIE_NAME,
} from './oauthHelpers.ts';
import { resolveSessionUser } from './sessionAuth.ts';

const scryptAsync = promisify(crypto.scrypt);
const SESSION_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const AUTH_RATE_MAX_ATTEMPTS = 15;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

// Dummy salt+hash used to equalize timing when CPF is not found during login
const DUMMY_SALT = '00000000000000000000000000000000';

const authAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(req: Request): boolean {
  const now = Date.now();
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const key = forwarded || req.ip || 'unknown';
  const entry = authAttemptBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttemptBuckets.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= AUTH_RATE_MAX_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function isTrustedAuthOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  return isAllowedRequestOrigin(origin, req);
}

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

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    await scryptAsync(password, DUMMY_SALT, 64);
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || !parts[1] || !parts[2]) {
    await scryptAsync(password, DUMMY_SALT, 64);
    return false;
  }
  const [, salt, expectedHex] = parts;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function registerLocalAuthRoutes(app: Express): void {
  // Direct in-app registration (no Google/E-mail or Strava required — uses CPF + password)
  app.post('/api/auth/direct/register', async (req: Request, res: Response) => {
    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      if (!checkAuthRateLimit(req)) {
        return res
          .status(429)
          .json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
      }
      if (!isDbConfigured()) {
        return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const birthDate = typeof body.birthDate === 'string' ? body.birthDate.trim() : '';
      const rawCpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!name || name.length > 30) {
        return res.status(400).json({ error: 'Informe seu Nome ou Apelido (máx. 30 caracteres).' });
      }
      if (!fullName || fullName.length > 80) {
        return res.status(400).json({ error: 'Informe seu Nome Completo (máx. 80 caracteres).' });
      }
      if (!isValidBirthDate(birthDate)) {
        return res.status(400).json({ error: 'Informe uma Data de Nascimento válida.' });
      }

      const cleanCpf = unformatCPF(rawCpf);
      if (!isValidCPF(cleanCpf)) {
        return res.status(400).json({ error: 'CPF inválido. Verifique os dígitos informados.' });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({ error: 'A senha deve ter entre 6 e 128 caracteres.' });
      }
      if (rawEmail && (rawEmail.length > 160 || !EMAIL_REGEX.test(rawEmail))) {
        return res.status(400).json({ error: 'E-mail inválido.' });
      }

      const existingRes = await dbQuery<{
        id: string;
        has_password: boolean;
        has_firebase: boolean;
        has_strava: boolean;
      }>(
        `SELECT id,
                (password_hash IS NOT NULL) AS has_password,
                (uid IS NOT NULL) AS has_firebase,
                (strava_athlete_id IS NOT NULL) AS has_strava
           FROM users
          WHERE cpf = $1
          LIMIT 1`,
        [cleanCpf]
      );

      const passwordHash = await hashPassword(password);
      let userId: string;

      if (existingRes.rows[0]) {
        const existing = existingRes.rows[0];
        if (existing.has_password) {
          return res.status(409).json({
            error: 'Este CPF já possui cadastro direto no app. Use a aba "Entrar" com seu CPF e senha.',
            code: 'CPF_ALREADY_REGISTERED',
            existingProvider: 'local',
          });
        }

        // Only allow attaching a direct password to an existing CPF row if the caller is already authenticated as that exact user
        const currentSession = await resolveSessionUser(req);
        if (!currentSession || currentSession.id !== existing.id) {
          const existingProvider = existing.has_strava
            ? 'strava'
            : existing.has_firebase
              ? 'firebase'
              : 'other';
          const hintMsg =
            existingProvider === 'strava'
              ? 'Este CPF já está cadastrado em uma conta conectada ao Strava. Conecte o Strava ou entre com sua conta original.'
              : existingProvider === 'firebase'
                ? 'Este CPF já está cadastrado em uma conta Google / E-mail. Clique em "Entrar" ou "Entrar com Google" para acessar seu cadastro.'
                : 'Este CPF já está vinculado a outra conta.';
          return res.status(409).json({
            error: hintMsg,
            code: 'CPF_CONFLICT',
            existingProvider,
          });
        }

        userId = existing.id;
        await dbQuery(
          `UPDATE users
             SET name = $1,
                 full_name = $2,
                 birth_date = $3,
                 email = COALESCE(NULLIF($4, ''), email),
                 password_hash = $5
           WHERE id = $6`,
          [name, fullName, birthDate, rawEmail, passwordHash, userId]
        );
      } else {
        userId = crypto.randomUUID();
        await dbQuery(
          `INSERT INTO users (id, name, full_name, birth_date, cpf, email, password_hash)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [userId, name, fullName, birthDate, cleanCpf, rawEmail || null, passwordHash]
        );
      }

      const sessionToken = await createDbSession(userId);
      res.cookie(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(req, SESSION_COOKIE_MAX_AGE_MS));
      res.setHeader('Cache-Control', 'no-store');

      return res.status(201).json({
        authenticated: true,
        userId,
        provider: 'local',
        hasPassword: true,
        profile: {
          name,
          fullName,
          birthDate,
          cpf: cleanCpf,
          email: rawEmail,
        },
      });
    } catch (error: unknown) {
      const errObj = error as { code?: string; cause?: { code?: string } };
      const pgCode = errObj?.code ?? errObj?.cause?.code;
      if (pgCode === '23505') {
        return res.status(409).json({
          error: 'Este CPF já está cadastrado em outra conta.',
          code: 'CPF_CONFLICT',
        });
      }
      console.error('Direct registration failed');
      return res.status(500).json({ error: 'Não foi possível concluir seu cadastro direto agora.' });
    }
  });

  // Direct in-app login with CPF + password
  app.post('/api/auth/direct/login', async (req: Request, res: Response) => {
    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      if (!checkAuthRateLimit(req)) {
        return res
          .status(429)
          .json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
      }
      if (!isDbConfigured()) {
        return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawCpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const cleanCpf = unformatCPF(rawCpf);

      if (!isValidCPF(cleanCpf) || password.length < 6 || password.length > 128) {
        await verifyPassword(password || 'dummy-check', null);
        return res.status(401).json({ error: 'CPF ou senha incorretos.' });
      }

      const result = await dbQuery<{
        id: string;
        name: string | null;
        full_name: string | null;
        birth_date: string | null;
        cpf: string | null;
        email: string | null;
        password_hash: string | null;
      }>(
        `SELECT id, name, full_name, birth_date::text AS birth_date, cpf, email, password_hash
           FROM users
          WHERE cpf = $1
          LIMIT 1`,
        [cleanCpf]
      );

      const user = result.rows[0];
      const valid = await verifyPassword(password, user?.password_hash ?? null);
      if (!user || !valid) {
        return res.status(401).json({ error: 'CPF ou senha incorretos.' });
      }

      const sessionToken = await createDbSession(user.id);
      res.cookie(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(req, SESSION_COOKIE_MAX_AGE_MS));
      res.setHeader('Cache-Control', 'no-store');

      return res.json({
        authenticated: true,
        userId: user.id,
        provider: 'local',
        hasPassword: true,
        profile: {
          name: user.name ?? '',
          fullName: user.full_name ?? '',
          birthDate: user.birth_date ?? '',
          cpf: user.cpf ?? cleanCpf,
          email: user.email ?? '',
        },
      });
    } catch {
      console.error('Direct login failed');
      return res.status(500).json({ error: 'Não foi possível entrar na sua conta agora.' });
    }
  });

  // Logout direct session
  app.post('/api/auth/direct/logout', async (req: Request, res: Response) => {
    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      if (sid) {
        await deleteDbSession(sid);
      }
      res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(req));
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Não foi possível sair da sessão.' });
    }
  });
}
