/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Express, Request, Response } from 'express';
import { isValidCPF, unformatCPF } from '../src/utils/cpf.ts';
import { dbQuery, isDbConfigured } from './db.ts';
import { sendTemporaryPasswordEmail } from './emailService.ts';
import {
  createDbSession,
  deleteDbSession,
  getCookieOptions,
  isAllowedRequestOrigin,
  SESSION_COOKIE_NAME,
} from './oauthHelpers.ts';
import { requireSessionUser, resolveSessionUser, type SessionAuthRequest } from './sessionAuth.ts';

const scryptAsync = promisify(crypto.scrypt);
const SESSION_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const AUTH_RATE_MAX_ATTEMPTS = 15;
const TEMP_PASSWORD_TTL_MINUTES = 20;
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

// Dummy salt used to equalize timing when identifier is not found during login
const DUMMY_SALT = '00000000000000000000000000000000';

const authAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(req: Request, scope = 'auth'): boolean {
  const now = Date.now();
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const key = `${scope}:${forwarded || req.ip || 'unknown'}`;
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

function generateTempPassword(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += TEMP_PASSWORD_ALPHABET[crypto.randomInt(0, TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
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

interface LoginUserRow {
  id: string;
  name: string | null;
  full_name: string | null;
  birth_date: string | null;
  cpf: string | null;
  email: string | null;
  password_hash: string | null;
  must_change_password: boolean;
  temp_password_expires_at: string | Date | null;
}

async function handleNativePasswordLogin(req: Request, res: Response) {
  try {
    if (!isTrustedAuthOrigin(req)) {
      return res.status(403).json({ error: 'Origem da requisição não permitida.' });
    }
    if (!checkAuthRateLimit(req, 'login')) {
      return res
        .status(429)
        .json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawCpf = typeof body.cpf === 'string' ? body.cpf.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const cleanCpf = rawCpf ? unformatCPF(rawCpf) : '';
    const useEmail = Boolean(rawEmail && EMAIL_REGEX.test(rawEmail));
    const useCpf = Boolean(!useEmail && cleanCpf && isValidCPF(cleanCpf));

    if ((!useEmail && !useCpf) || password.length < 6 || password.length > 128) {
      await verifyPassword(password || 'dummy-check', null);
      return res.status(401).json({
        error: useCpf ? 'CPF ou senha incorretos.' : 'E-mail ou senha incorretos.',
      });
    }

    const result = useEmail
      ? await dbQuery<LoginUserRow>(
          `SELECT id, name, full_name, birth_date::text AS birth_date, cpf, email, password_hash,
                  must_change_password, temp_password_expires_at
             FROM users
            WHERE LOWER(email) = $1
            ORDER BY (password_hash IS NOT NULL) DESC, created_at ASC
            LIMIT 1`,
          [rawEmail]
        )
      : await dbQuery<LoginUserRow>(
          `SELECT id, name, full_name, birth_date::text AS birth_date, cpf, email, password_hash,
                  must_change_password, temp_password_expires_at
             FROM users
            WHERE cpf = $1
            LIMIT 1`,
          [cleanCpf]
        );

    const user = result.rows[0];
    const valid = await verifyPassword(password, user?.password_hash ?? null);
    if (!user || !valid) {
      return res.status(401).json({
        error: useCpf ? 'CPF ou senha incorretos.' : 'E-mail ou senha incorretos.',
      });
    }

    if (user.must_change_password) {
      const expiresAtMs = user.temp_password_expires_at
        ? new Date(user.temp_password_expires_at).getTime()
        : 0;
      if (!expiresAtMs || !Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
        return res.status(401).json({
          error:
            'Sua senha temporária expirou (validade de 20 minutos). Solicite uma nova recuperação de senha.',
          code: 'TEMP_PASSWORD_EXPIRED',
        });
      }
    }

    const sessionToken = await createDbSession(user.id);
    res.cookie(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(req, SESSION_COOKIE_MAX_AGE_MS));
    res.setHeader('Cache-Control', 'no-store');

    return res.json({
      authenticated: true,
      requirePasswordReset: Boolean(user.must_change_password),
      userId: user.id,
      provider: 'local',
      hasPassword: true,
      profile: {
        name: user.name ?? '',
        fullName: user.full_name ?? '',
        birthDate: user.birth_date ?? '',
        cpf: user.cpf ?? cleanCpf,
        email: user.email ?? rawEmail,
      },
    });
  } catch {
    console.error('Native login failed');
    return res.status(500).json({ error: 'Não foi possível entrar na sua conta agora.' });
  }
}

export function registerLocalAuthRoutes(app: Express): void {
  // Direct in-app registration (no Google/E-mail or Strava required — uses CPF + password)
  app.post('/api/auth/direct/register', async (req: Request, res: Response) => {
    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      if (!checkAuthRateLimit(req, 'register')) {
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
                  password_hash = $5,
                  must_change_password = FALSE,
                  temp_password_expires_at = NULL
            WHERE id = $6`,
          [name, fullName, birthDate, rawEmail, passwordHash, userId]
        );
      } else {
        userId = crypto.randomUUID();
        await dbQuery(
          `INSERT INTO users (id, name, full_name, birth_date, cpf, email, password_hash, must_change_password, temp_password_expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, NULL)`,
          [userId, name, fullName, birthDate, cleanCpf, rawEmail || null, passwordHash]
        );
      }

      const sessionToken = await createDbSession(userId);
      res.cookie(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(req, SESSION_COOKIE_MAX_AGE_MS));
      res.setHeader('Cache-Control', 'no-store');

      return res.status(201).json({
        authenticated: true,
        requirePasswordReset: false,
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

  // Native password recovery with 8-char temporary password (expires in 20 minutes)
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const genericSuccessResponse = {
      ok: true,
      message:
        'Se o e-mail informado estiver cadastrado, enviamos uma senha temporária válida por 20 minutos.',
    };

    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      if (!checkAuthRateLimit(req, 'forgot')) {
        return res
          .status(429)
          .json({ error: 'Muitas tentativas. Aguarde alguns minutos antes de solicitar novamente.' });
      }
      if (!isDbConfigured()) {
        return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!email || email.length > 160 || !EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
      }

      const foundRes = await dbQuery<{
        id: string;
        name: string | null;
        full_name: string | null;
        email: string;
      }>(
        `SELECT id, name, full_name, email
           FROM users
          WHERE LOWER(email) = $1
          ORDER BY (password_hash IS NOT NULL) DESC, created_at ASC
          LIMIT 1`,
        [email]
      );

      const user = foundRes.rows[0];
      if (user) {
        const tempPassword = generateTempPassword(8);
        const passwordHash = await hashPassword(tempPassword);
        const expiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MINUTES * 60 * 1000);

        await dbQuery(
          `UPDATE users
              SET password_hash = $1,
                  must_change_password = TRUE,
                  temp_password_expires_at = $2
            WHERE id = $3`,
          [passwordHash, expiresAt.toISOString(), user.id]
        );

        await sendTemporaryPasswordEmail({
          to: user.email,
          recipientName: user.name || user.full_name,
          tempPassword,
          expiresInMinutes: TEMP_PASSWORD_TTL_MINUTES,
        });
      }

      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(genericSuccessResponse);
    } catch (err) {
      console.error('Forgot password error:', err instanceof Error ? err.message : err);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(genericSuccessResponse);
    }
  });

  // Native login (accepts email OR CPF + password, validates temp password expiry & returns requirePasswordReset)
  app.post('/api/auth/login', handleNativePasswordLogin);

  // Direct in-app login alias (CPF or email + password)
  app.post('/api/auth/direct/login', handleNativePasswordLogin);

  // Change password (requires active session, clears must_change_password & temp_password_expires_at)
  app.post('/api/auth/change-password', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    try {
      if (!isTrustedAuthOrigin(req)) {
        return res.status(403).json({ error: 'Origem da requisição não permitida.' });
      }
      if (!checkAuthRateLimit(req, 'change_password')) {
        return res
          .status(429)
          .json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
      }
      const user = req.sessionUser;
      if (!user) {
        return res.status(401).json({ error: 'Sessão inválida. Faça login novamente.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const newPassword =
        typeof body.newPassword === 'string'
          ? body.newPassword
          : typeof body.password === 'string'
            ? body.password
            : '';

      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });
      }

      const passwordHash = await hashPassword(newPassword);
      await dbQuery(
        `UPDATE users
            SET password_hash = $1,
                must_change_password = FALSE,
                temp_password_expires_at = NULL
          WHERE id = $2`,
        [passwordHash, user.id]
      );

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        authenticated: true,
        requirePasswordReset: false,
      });
    } catch {
      console.error('Change password failed');
      return res.status(500).json({ error: 'Não foi possível atualizar sua senha agora.' });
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
