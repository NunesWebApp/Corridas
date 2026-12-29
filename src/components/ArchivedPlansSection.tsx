/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeAppLanguage } from '../i18n';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Eye,
  RotateCcw,
  Trash2,
  Target,
  CheckCircle2,
  SkipForward,
  Calendar,
} from 'lucide-react';
import {
  formatArchiveDate,
  type ArchivedTrainingPlan,
} from '../utils/planArchive';

interface ArchivedPlansSectionProps {
  archivedPlans: ArchivedTrainingPlan[];
  hasActivePlan: boolean;
  onRestore: (archivedId: string) => void;
  onDelete: (archivedId: string) => void;
}

const WORKOUT_TYPE_STYLES: Record<string, string> = {
  Treino: 'bg-blue-50 text-blue-700 border-blue-200',
  Leve: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Longão: 'bg-amber-50 text-amber-700 border-amber-200',
  Intervalado: 'bg-rose-50 text-rose-700 border-rose-200',
  Ritmo: 'bg-purple-50 text-purple-700 border-purple-200',
  Prova: 'bg-amber-100 text-amber-900 border-amber-300',
};

export default function ArchivedPlansSection({
  archivedPlans,
  hasActivePlan,
  onRestore,
  onDelete,
}: ArchivedPlansSectionProps) {
  const { t, i18n } = useTranslation();
  const currentLang = normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
  const [isExpanded, setIsExpanded] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  if (archivedPlans.length === 0) return null;

  return (
    <section className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setIsExpanded(prev => !prev)}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer"
        aria-expanded={isExpanded}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
            <Archive className="w-4.5 h-4.5" />
          </div>
          <div className="text-left min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <span className="truncate">{t('archived.title')}</span>
              <span className="text-[10px] font-black bg-slate-900 text-white px-1.5 py-0.5 rounded-full leading-none shrink-0">
                {archivedPlans.length}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 truncate">
              {t('archived.subtitle')}
            </p>
          </div>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        )}
      </button>

      {isExpanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3 animate-in fade-in">
          {archivedPlans.map(item => {
            const isViewing = viewingId === item.id;
            const isConfirmingDelete = pendingDeleteId === item.id;
            const pct =
              item.totalCount > 0
                ? Math.min(100, Math.round((item.completedCount / item.totalCount) * 100))
                : 0;

            return (
              <div
                key={item.id}
                className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3.5 space-y-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs font-extrabold text-slate-900 leading-snug">
                      {item.plan.title}
                    </h4>
                    <span className="text-[10px] font-semibold text-slate-500 whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {formatArchiveDate(item.archivedAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.goal && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                        <Target className="w-2.5 h-2.5" />
                        {item.goal}
                      </span>
                    )}
                    {item.duration && (
                      <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                        {item.duration === 'monthly' ? t('archived.monthly') : t('archived.weekly')}
                      </span>
                    )}
                    {item.level && (
                      <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                        {item.level}
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                    <span>
                      {t('archived.completedCount', { done: item.completedCount, total: item.totalCount })}
                    </span>
                    <span className="text-slate-700 tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setViewingId(prev => (prev === item.id ? null : item.id))}
                    className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      isViewing
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isViewing ? t('archived.hide') : t('archived.view')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRestore(item.id);
                      setViewingId(null);
                      setPendingDeleteId(null);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors cursor-pointer"
                    title={
                      hasActivePlan
                        ? t('archived.restoreTitleReplace')
                        : t('archived.restoreTitleEmpty')
                    }
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('archived.restore')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isConfirmingDelete) {
                        setPendingDeleteId(item.id);
                        return;
                      }
                      onDelete(item.id);
                      setPendingDeleteId(null);
                      if (viewingId === item.id) setViewingId(null);
                    }}
                    onBlur={() => setPendingDeleteId(null)}
                    className={`inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer shrink-0 ${
                      isConfirmingDelete
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-50'
                    }`}
                    title={isConfirmingDelete ? t('archived.deleteConfirmTitle') : t('archived.deleteTitle')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isConfirmingDelete && <span>{t('archived.confirm')}</span>}
                  </button>
                </div>

                {/* Read-only Workout Preview */}
                {isViewing && (
                  <div className="pt-2 border-t border-slate-200/80 space-y-2 animate-in fade-in">
                    {item.plan.summary && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {item.plan.summary}
                      </p>
                    )}
                    <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
                      {item.plan.workouts.map((w, idx) => {
                        const badgeClass =
                          WORKOUT_TYPE_STYLES[w.type] || 'bg-slate-100 text-slate-700 border-slate-200';
                        return (
                          <div
                            key={w.id || idx}
                            className="bg-white rounded-xl p-2.5 border border-slate-200/70 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[11px] font-extrabold text-slate-800 truncate">
                                  {w.day}
                                </span>
                                <span
                                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass}`}
                                >
                                  {t(`feed.workoutTypes.${w.type}`, { defaultValue: w.type })}
                                </span>
                                {w.completed && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                )}
                                {w.skipped && (
                                  <SkipForward className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                )}
                              </div>
                              <span className="text-[11px] font-extrabold text-slate-900 shrink-0">
                                {Number(w.distance).toLocaleString(currentLang, {
                                  minimumFractionDigits: w.distance % 1 === 0 ? 0 : 1,
                                  maximumFractionDigits: w.distance % 1 === 0 ? 0 : 1,
                                })} km
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 leading-snug">
                              {w.targetPace ? (
                                <strong className="text-blue-600 mr-1.5">{w.targetPace}</strong>
                              ) : null}
                              {w.description}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
