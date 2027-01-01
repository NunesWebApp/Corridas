/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import nodemailer from 'nodemailer';

export interface TransactionalEmailResult {
  sent: boolean;
  provider: 'resend' | 'smtp' | 'none';
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSenderAddress(): string {
  const configured = process.env['EMAIL_FROM']?.trim();
  if (configured) return configured;
  const smtpUser = process.env['SMTP_USER']?.trim();
  if (smtpUser && smtpUser.includes('@')) {
    return `Corridas de Rua <${smtpUser}>`;
  }
  return 'Corridas de Rua <no-reply@corridas-de-rua.app>';
}

/**
 * Sends a transactional password-recovery email using Resend (RESEND_API_KEY)
 * or SMTP via Nodemailer (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS).
 * Logs a clear warning without crashing if no provider is configured.
 */
export async function sendTemporaryPasswordEmail(params: {
  to: string;
  recipientName?: string | null;
  tempPassword: string;
  expiresInMinutes: number;
}): Promise<TransactionalEmailResult> {
  const to = params.to.trim().toLowerCase();
  const safeName = escapeHtml((params.recipientName || 'Atleta').trim().slice(0, 80));
  const safePassword = escapeHtml(params.tempPassword);
  const mins = Math.max(1, Math.round(params.expiresInMinutes));
  const from = getSenderAddress();

  const subject = 'Sua senha temporária — Corridas de Rua';
  const textBody = [
    `Olá, ${(params.recipientName || 'Atleta').trim()}!`,
    '',
    'Recebemos uma solicitação de recuperação de senha para a sua conta no Corridas de Rua.',
    '',
    `Sua senha temporária: ${params.tempPassword}`,
    '',
    `IMPORTANTE: Esta senha temporária expira em ${mins} minutos.`,
    'Ao entrar no aplicativo com esta senha, você deverá definir imediatamente uma nova senha pessoal.',
    '',
    'Se você não solicitou esta recuperação, ignore este e-mail.',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 16px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #38bdf8;">Corridas de Rua</h2>
      <p style="margin: 0 0 12px; font-size: 14px; color: #e2e8f0; line-height: 1.5;">
        Olá, <strong>${safeName}</strong>! Recebemos uma solicitação de recuperação de senha para a sua conta.
      </p>
      <div style="margin: 20px 0; padding: 16px; background: #1e293b; border: 1px solid #334155; border-radius: 12px; text-align: center;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #94a3b8; margin-bottom: 6px;">
          Senha temporária
        </div>
        <div style="font-family: monospace; font-size: 26px; font-weight: 800; letter-spacing: 0.14em; color: #fbbf24;">
          ${safePassword}
        </div>
      </div>
      <p style="margin: 0 0 10px; font-size: 13px; color: #fca5a5; line-height: 1.5;">
        <strong>Atenção:</strong> esta senha temporária expira em <strong>${mins} minutos</strong>.
      </p>
      <p style="margin: 0 0 16px; font-size: 13px; color: #cbd5e1; line-height: 1.5;">
        Assim que fizer login no app com ela, você deverá definir imediatamente uma nova senha definitiva.
      </p>
      <p style="margin: 0; font-size: 11px; color: #64748b;">
        Caso não tenha solicitado a troca de senha, você pode ignorar esta mensagem com segurança.
      </p>
    </div>
  `.trim();

  const resendApiKey = process.env['RESEND_API_KEY']?.trim();
  if (resendApiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        console.warn(`[EmailService] Resend retornou status ${resp.status}: ${errText.slice(0, 200)}`);
        return { sent: false, provider: 'resend', error: `Resend status ${resp.status}` };
      }
      return { sent: true, provider: 'resend' };
    } catch (err) {
      console.warn('[EmailService] Falha ao enviar e-mail via Resend:', err instanceof Error ? err.message : err);
      return { sent: false, provider: 'resend', error: 'Resend request failed' };
    }
  }

  const smtpHost = process.env['SMTP_HOST']?.trim();
  const smtpPortRaw = process.env['SMTP_PORT']?.trim();
  const smtpUser = process.env['SMTP_USER']?.trim();
  const smtpPass = process.env['SMTP_PASS']?.trim();

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const smtpPort = Number(smtpPortRaw) || 587;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from,
        to,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      console.warn('[EmailService] Falha ao enviar e-mail via SMTP:', err instanceof Error ? err.message : err);
      return { sent: false, provider: 'smtp', error: 'SMTP delivery failed' };
    }
  }

  console.warn(
    '[EmailService] Nenhuma credencial de e-mail transacional configurada (RESEND_API_KEY ou SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS). E-mail de recuperação não enviado.'
  );
  return { sent: false, provider: 'none' };
}
