/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Mountain,
  Activity,
  Sparkles,
  CheckCircle2,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';

export interface WorkoutFocusPlan {
  title: string;
  focusMode: 'trail' | 'run';
  summary: string;
  calibrationNote: string;
  keyMetrics: Array<{ label: string; value: string }>;
  technicalInstructions: string[];
  microcycle: Array<{
    day: string;
    title: string;
    target: string;
    durationOrDistance: string;
    notes: string;
  }>;
  generatedAt: string;
  source: 'gemini' | 'local';
}

interface WorkoutFocusPlanModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  focusMode: 'trail' | 'run';
  plan: WorkoutFocusPlan | null;
  onClose: () => void;
  onRetry?: () => void;
}

export default function WorkoutFocusPlanModal({
  isOpen,
  loading,
  error,
  focusMode,
  plan,
  onClose,
  onRetry,
}: WorkoutFocusPlanModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const isTrail = (plan?.focusMode || focusMode) === 'trail';

  const handleCopy = async () => {
    if (!plan) return;
    const text = [
      plan.title,
      '',
      plan.summary,
      '',
      'Instruções Técnicas:',
      ...plan.technicalInstructions.map((i, idx) => `${idx + 1}. ${i}`),
      '',
      'Microciclo Sugerido:',
      ...plan.microcycle.map(
        m => `- ${m.day}: ${m.title} (${m.durationOrDistance} · ${m.target})\n  ${m.notes}`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`p-5 text-white flex items-start justify-between gap-3 ${
            isTrail
              ? 'bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800'
              : 'bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              {isTrail ? <Mountain className="w-5 h-5" /> : <Activity className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-white/85">
                <Sparkles className="w-3 h-3" />
                <span>{isTrail ? 'Instrução Específica Trail' : 'Instrução Específica Run'}</span>
              </div>
              <h2 className="text-base font-black leading-snug mt-0.5">
                {loading
                  ? isTrail
                    ? 'Calibrando planilha Trail para este treino...'
                    : 'Calibrando planilha Run para este treino...'
                  : plan?.title || (isTrail ? 'Planilha Trail do Treino' : 'Planilha Run do Treino')}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2
                className={`w-8 h-8 animate-spin ${isTrail ? 'text-emerald-600' : 'text-blue-600'}`}
              />
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-slate-800">
                  Analisando este treino + histórico de 30–60 dias...
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  {isTrail
                    ? 'Calculando D+, cadência de subida, descida técnica e tempo sob tensão.'
                    : 'Calculando zonas Z1–Z5, parciais e microciclo de evolução segura.'}
                </p>
              </div>
            </div>
          ) : error ? (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3 text-center">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <p className="text-xs font-semibold text-rose-800">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Tentar novamente
                </button>
              )}
            </div>
          ) : plan ? (
            <>
              {plan.summary && (
                <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5">
                  {plan.summary}
                </p>
              )}

              {plan.calibrationNote && (
                <div
                  className={`flex items-start gap-2 rounded-2xl p-3 border text-[11px] font-medium ${
                    isTrail
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      : 'bg-blue-50/70 border-blue-200 text-blue-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{plan.calibrationNote}</span>
                </div>
              )}

              {plan.keyMetrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {plan.keyMetrics.map((m, idx) => (
                    <div
                      key={`${m.label}-${idx}`}
                      className="rounded-2xl bg-slate-50 border border-slate-200/80 p-2.5 text-center"
                    >
                      <span className="block text-[9.5px] font-bold uppercase text-slate-400 truncate">
                        {m.label}
                      </span>
                      <span className="block text-xs font-black text-slate-900 mt-0.5 truncate">
                        {m.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {plan.technicalInstructions.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Diretrizes Técnicas
                  </h3>
                  <ul className="space-y-1.5">
                    {plan.technicalInstructions.map((inst, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs text-slate-700 bg-white border border-slate-200/80 rounded-xl p-2.5"
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            isTrail ? 'text-emerald-600' : 'text-blue-600'
                          }`}
                        />
                        <span className="leading-snug">{inst}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {plan.microcycle.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Microciclo Recomendado
                  </h3>
                  <div className="space-y-2">
                    {plan.microcycle.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-extrabold uppercase tracking-wide ${
                              isTrail ? 'text-emerald-700' : 'text-blue-700'
                            }`}
                          >
                            {item.day}
                          </span>
                          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                            {item.durationOrDistance}
                          </span>
                        </div>
                        <div className="text-xs font-extrabold text-slate-900">{item.title}</div>
                        {item.target && (
                          <div className="text-[11px] font-bold text-slate-600">{item.target}</div>
                        )}
                        {item.notes && (
                          <p className="text-[11px] text-slate-600 leading-snug pt-0.5">
                            {item.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copiado!' : 'Copiar instruções'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className={`flex-1 py-2.5 px-4 rounded-xl text-white text-xs font-bold transition-colors cursor-pointer ${
                    isTrail
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  Fechar
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
