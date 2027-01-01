/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Lock, Eye, EyeOff, ShieldAlert, CheckCircle2, Loader2 } from 'lucide-react';
import { changeNativePassword } from '../utils/athleteProfile';

interface ForcePasswordResetModalProps {
  isOpen: boolean;
  onSuccess: () => void;
}

/**
 * Blocking modal displayed immediately whenever a user signs in with a temporary
 * recovery password (`requirePasswordReset: true`). Cannot be dismissed by clicking
 * outside, pressing Escape, or navigating away until a new password is saved.
 */
export default function ForcePasswordResetModal({
  isOpen,
  onSuccess,
}: ForcePasswordResetModalProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Block Escape key and background scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 6) {
      setError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword.length > 128) {
      setError('A nova senha deve ter no máximo 128 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('A confirmação de senha não confere. Digite a mesma senha nos dois campos.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await changeNativePassword(newPassword);
      if (!result.ok) {
        setError(result.error || 'Não foi possível atualizar sua senha.');
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      onSuccess();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-password-reset-title"
    >
      <div className="w-full max-w-md bg-[#0f172a] border border-amber-400/30 rounded-3xl shadow-2xl overflow-hidden text-white">
        <div className="p-5 bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-slate-900 border-b border-white/10 flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/35 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
              Ação obrigatória de segurança
            </span>
            <h2 id="force-password-reset-title" className="text-base font-black text-white leading-tight mt-0.5">
              Defina sua nova senha
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-snug">
              Você entrou com uma senha temporária. Para continuar usando o Corridas de Rua, crie agora sua senha definitiva.
            </p>
          </div>
        </div>

        <form onSubmit={e => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="force-new-password" className="text-xs font-bold text-slate-200 block">
              Nova senha <span className="text-amber-400">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="force-new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                autoFocus
                required
                minLength={6}
                maxLength={128}
                placeholder="Mínimo de 6 caracteres"
                value={newPassword}
                onChange={e => {
                  setNewPassword(e.target.value);
                  if (error) setError('');
                }}
                className="w-full bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl pl-10 pr-11 py-3 text-sm text-white placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(prev => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="force-confirm-password" className="text-xs font-bold text-slate-200 block">
              Confirmar nova senha <span className="text-amber-400">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="force-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                maxLength={128}
                placeholder="Repita sua nova senha"
                value={confirmPassword}
                onChange={e => {
                  setConfirmPassword(e.target.value);
                  if (error) setError('');
                }}
                className="w-full bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="bg-rose-500/15 border border-rose-400/40 text-rose-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-lg cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Salvando nova senha...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Salvar nova senha e continuar</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
