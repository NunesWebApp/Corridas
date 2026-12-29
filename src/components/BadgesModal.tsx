/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Award, Trophy, Zap, CloudRain, Flame, Moon, Footprints, CalendarCheck, Medal } from 'lucide-react';
import { Run } from '../App';

export interface BadgeDef {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  check: (runs: Run[]) => boolean;
}

function getMondayTimestamp(dateStr: string): number | null {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function hasFourConsecutiveWeeks(runs: Run[]): boolean {
  if (runs.length < 4) return false;
  const weekSet = new Set<number>();
  for (const r of runs) {
    const mon = getMondayTimestamp(r.date);
    if (mon !== null) weekSet.add(mon);
  }
  const sortedWeeks = Array.from(weekSet).sort((a, b) => a - b);
  if (sortedWeeks.length < 4) return false;
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  let streak = 1;
  for (let i = 1; i < sortedWeeks.length; i++) {
    const diffDays = Math.round((sortedWeeks[i] - sortedWeeks[i - 1]) / (24 * 60 * 60 * 1000));
    if (diffDays === 7 || (sortedWeeks[i] - sortedWeeks[i - 1] >= WEEK_MS - 7200000 && sortedWeeks[i] - sortedWeeks[i - 1] <= WEEK_MS + 7200000)) {
      streak++;
      if (streak >= 4) return true;
    } else if (diffDays > 7) {
      streak = 1;
    }
  }
  return false;
}

function isEarlyOrLateRun(run: Run): boolean {
  if (!run.startTime || !/^\d{2}:\d{2}$/.test(run.startTime)) return false;
  const hour = parseInt(run.startTime.slice(0, 2), 10);
  if (isNaN(hour)) return false;
  return hour < 6 || hour >= 21;
}

export const BADGE_DEFINITIONS: BadgeDef[] = [
  {
    id: 'first_steps',
    title: 'Primeiros Passos',
    description: 'Registre sua primeira corrida no aplicativo.',
    icon: Footprints,
    check: runs => runs.length >= 1,
  },
  {
    id: 'challenger_5k',
    title: 'Desafiante 5k',
    description: 'Complete uma corrida de 5 km ou mais.',
    icon: Trophy,
    check: runs => runs.some(r => r.distance >= 5.0),
  },
  {
    id: 'super_10k',
    title: 'Superação 10k',
    description: 'Complete 10 km em uma única corrida.',
    icon: Flame,
    check: runs => runs.some(r => r.distance >= 10.0),
  },
  {
    id: 'half_marathon',
    title: 'Meia Maratona',
    description: 'Complete 21,1 km em uma única corrida.',
    icon: Medal,
    check: runs => runs.some(r => r.distance >= 21.1),
  },
  {
    id: 'speed_seeker',
    title: 'Buscador de Velocidade',
    description: "Registre um pace abaixo de 5'00\"/km.",
    icon: Zap,
    check: runs => runs.some(r => r.paceSeconds > 0 && r.paceSeconds < 300),
  },
  {
    id: 'early_night',
    title: 'Madrugador / Noturno',
    description: 'Registre um treino antes das 6h ou após as 21h.',
    icon: Moon,
    check: runs => runs.some(isEarlyOrLateRun),
  },
  {
    id: 'weather_warrior',
    title: 'Guerreiro do Clima',
    description: 'Registre uma corrida sob chuva ou vento.',
    icon: CloudRain,
    check: runs => runs.some(r => r.weather === 'Chuva' || r.weather === 'Vento'),
  },
  {
    id: 'centenarian',
    title: 'Centenário',
    description: 'Acumule 100 km totais rodados no aplicativo.',
    icon: Award,
    check: runs => runs.reduce((s, r) => s + r.distance, 0) >= 100,
  },
  {
    id: 'consistency_4w',
    title: 'Constância',
    description: 'Registre corridas em 4 semanas consecutivas.',
    icon: CalendarCheck,
    check: hasFourConsecutiveWeeks,
  },
];

interface BadgesModalProps {
  runs: Run[];
  unlockedDates: Record<string, string>;
  onClose: () => void;
}

export default function BadgesModal({ runs, unlockedDates, onClose }: BadgesModalProps) {
  const { t } = useTranslation();
  const badgeStatus = useMemo(() => {
    return BADGE_DEFINITIONS.map(b => ({
      ...b,
      unlocked: Boolean(unlockedDates[b.id]) || b.check(runs),
      unlockedDate: unlockedDates[b.id] || null,
    }));
  }, [runs, unlockedDates]);

  const unlockedCount = badgeStatus.filter(b => b.unlocked).length;
  const pct = Math.round((unlockedCount / BADGE_DEFINITIONS.length) * 100);

  const formatBrDate = (iso: string) => {
    const parts = iso.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in slide-in-from-bottom-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">{t('badges.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-gradient-to-r from-amber-50 to-orange-50 p-4 rounded-2xl border border-amber-100 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">{t('badges.overallProgress')}</span>
              <div className="text-lg font-black text-amber-900">
                {t('badges.unlockedCount', { unlocked: unlockedCount, total: BADGE_DEFINITIONS.length })}
              </div>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md">
              <Trophy className="w-5 h-5" />
            </div>
          </div>
          <div className="w-full bg-amber-200/60 h-2 rounded-full overflow-hidden">
            <div className="h-full bg-amber-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
          {badgeStatus.map(b => {
            const Icon = b.icon;
            return (
              <div
                key={b.id}
                className={`p-3 rounded-2xl border flex items-center space-x-3 transition-all ${
                  b.unlocked
                    ? 'bg-white border-amber-200 shadow-xs'
                    : 'bg-slate-50 border-slate-200/80 opacity-65'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    b.unlocked ? 'bg-amber-500 text-white shadow-sm' : 'bg-slate-200 text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 truncate">
                      {t(`badges.items.${b.id}.title`, { defaultValue: b.title })}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        b.unlocked
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {b.unlocked ? t('badges.completed') : t('badges.locked')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t(`badges.items.${b.id}.description`, { defaultValue: b.description })}
                  </p>
                  {b.unlocked && b.unlockedDate && (
                    <span className="text-[10px] font-semibold text-emerald-700 mt-0.5 block">
                      {t('badges.earnedOn', { date: formatBrDate(b.unlockedDate) })}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-2xl font-bold text-xs shadow-sm"
        >
          {t('badges.close')}
        </button>
      </div>
    </div>
  );
}
