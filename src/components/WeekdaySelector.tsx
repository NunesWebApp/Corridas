/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const ALL_WEEKDAYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const DEFAULT_WEEKDAYS_BY_COUNT: Record<number, WeekdayKey[]> = {
  1: ['sat'],
  2: ['tue', 'sat'],
  3: ['tue', 'thu', 'sat'],
  4: ['tue', 'thu', 'sat', 'sun'],
  5: ['mon', 'tue', 'thu', 'sat', 'sun'],
  6: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'],
  7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
};

const SHORT_LABELS: Record<'pt-BR' | 'en' | 'es', Record<WeekdayKey, string>> = {
  'pt-BR': {
    mon: 'Seg',
    tue: 'Ter',
    wed: 'Qua',
    thu: 'Qui',
    fri: 'Sex',
    sat: 'Sáb',
    sun: 'Dom',
  },
  en: {
    mon: 'Mon',
    tue: 'Tue',
    wed: 'Wed',
    thu: 'Thu',
    fri: 'Fri',
    sat: 'Sat',
    sun: 'Sun',
  },
  es: {
    mon: 'Lun',
    tue: 'Mar',
    wed: 'Mié',
    thu: 'Jue',
    fri: 'Vie',
    sat: 'Sáb',
    sun: 'Dom',
  },
};

const FULL_LABELS: Record<'pt-BR' | 'en' | 'es', Record<WeekdayKey, string>> = {
  'pt-BR': {
    mon: 'Segunda-feira',
    tue: 'Terça-feira',
    wed: 'Quarta-feira',
    thu: 'Quinta-feira',
    fri: 'Sexta-feira',
    sat: 'Sábado',
    sun: 'Domingo',
  },
  en: {
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
    sun: 'Sunday',
  },
  es: {
    mon: 'Lunes',
    tue: 'Martes',
    wed: 'Miércoles',
    thu: 'Jueves',
    fri: 'Viernes',
    sat: 'Sábado',
    sun: 'Domingo',
  },
};

function resolveLang(lang?: string): 'pt-BR' | 'en' | 'es' {
  const lower = (lang || 'pt-BR').toLowerCase();
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('es')) return 'es';
  return 'pt-BR';
}

export function normalizeAvailableDays(
  raw: unknown,
  fallbackCount?: string | number
): WeekdayKey[] {
  const validSet = new Set<string>(ALL_WEEKDAYS);
  if (Array.isArray(raw)) {
    const picked = new Set<WeekdayKey>();
    for (const item of raw) {
      if (typeof item === 'string' && validSet.has(item)) {
        picked.add(item as WeekdayKey);
      }
    }
    if (picked.size > 0) {
      return ALL_WEEKDAYS.filter(d => picked.has(d));
    }
  }
  const n = Math.min(7, Math.max(1, Math.round(Number(fallbackCount) || 4)));
  return [...(DEFAULT_WEEKDAYS_BY_COUNT[n] || DEFAULT_WEEKDAYS_BY_COUNT[4])];
}

export function formatWeekdaysSummary(days: WeekdayKey[], lang?: string): string {
  const labels = SHORT_LABELS[resolveLang(lang)];
  return ALL_WEEKDAYS.filter(d => days.includes(d))
    .map(d => labels[d])
    .join(', ');
}

interface WeekdaySelectorProps {
  value: WeekdayKey[];
  onChange: (nextDays: WeekdayKey[]) => void;
  label?: string;
  accent?: 'blue' | 'amber';
  minDays?: number;
}

export default function WeekdaySelector({
  value,
  onChange,
  label,
  accent = 'blue',
  minDays = 1,
}: WeekdaySelectorProps) {
  const { i18n, t } = useTranslation();
  const langKey = resolveLang(i18n.language);
  const shortLabels = SHORT_LABELS[langKey];
  const fullLabels = FULL_LABELS[langKey];
  const selectedDays = normalizeAvailableDays(value);
  const selectedSet = new Set<WeekdayKey>(selectedDays);

  const toggleDay = (day: WeekdayKey) => {
    const isSelected = selectedSet.has(day);
    if (isSelected) {
      if (selectedDays.length <= minDays) return;
      onChange(selectedDays.filter(d => d !== day));
    } else {
      const next = new Set<WeekdayKey>(selectedDays);
      next.add(day);
      onChange(ALL_WEEKDAYS.filter(d => next.has(d)));
    }
  };

  const activeBtnClass =
    accent === 'amber'
      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
      : 'bg-blue-600 text-white border-blue-600 shadow-xs';

  const inactiveBtnClass =
    accent === 'amber'
      ? 'bg-stone-50 text-stone-600 border-stone-200 hover:border-amber-300 hover:text-stone-900'
      : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300 hover:text-slate-900';

  const badgeClass =
    accent === 'amber'
      ? 'text-amber-800 bg-amber-50 border-amber-200'
      : 'text-blue-700 bg-blue-50 border-blue-200';

  const countText =
    selectedDays.length === 1
      ? t('coach.dayCountOne', { defaultValue: '1 dia' })
      : t('coach.dayCountOther', {
          count: selectedDays.length,
          defaultValue: `${selectedDays.length} dias`,
        });

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <CalendarDays
            className={`w-3.5 h-3.5 shrink-0 ${accent === 'amber' ? 'text-amber-600' : 'text-blue-600'}`}
          />
          <span>
            {label ||
              t('coach.availableDaysLabel', {
                defaultValue: 'Dias da semana disponíveis para treino',
              })}
          </span>
        </label>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badgeClass}`}
        >
          {countText}
        </span>
      </div>

      <div
        className="grid grid-cols-7 gap-1"
        role="group"
        aria-label={
          label ||
          t('coach.availableDaysLabel', {
            defaultValue: 'Dias da semana disponíveis para treino',
          })
        }
      >
        {ALL_WEEKDAYS.map(day => {
          const isSelected = selectedSet.has(day);
          const isLocked = isSelected && selectedDays.length <= minDays;
          return (
            <button
              key={day}
              type="button"
              onClick={() => toggleDay(day)}
              aria-pressed={isSelected}
              aria-label={fullLabels[day]}
              title={
                isLocked
                  ? t('coach.availableDaysMinHint', {
                      defaultValue: 'Mantenha ao menos 1 dia selecionado',
                    })
                  : fullLabels[day]
              }
              className={`py-2 px-0.5 rounded-xl border text-[10.5px] font-extrabold transition-all text-center cursor-pointer active:scale-95 ${
                isSelected ? activeBtnClass : inactiveBtnClass
              }`}
            >
              {shortLabels[day]}
            </button>
          );
        })}
      </div>

      <p className="text-[10.5px] text-slate-500 leading-snug">
        {t('coach.availableDaysHint', {
          days: formatWeekdaysSummary(selectedDays, i18n.language),
          defaultValue: `Treinos livres em: ${formatWeekdaysSummary(selectedDays, i18n.language)}`,
        })}
      </p>
    </div>
  );
}
