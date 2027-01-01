/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Footprints,
  List,
  Mountain,
  X,
} from 'lucide-react';
import type { Run } from '../App';
import {
  getCurrentLocalYearMonth,
  getMonthLabel,
  getWeekdayLabels,
  groupRunsByMonth,
  shiftYearMonth,
} from '../utils/dateGrouping';

interface RunCalendarFilterProps {
  runs: Run[];
  onSelectRun: (run: Run) => void;
  onGenerateWorkoutPlan?: (run: Run, focusMode: 'trail' | 'run') => void;
  renderRunList: (visibleRuns: Run[]) => React.ReactNode;
}

const DAY_PILL_COLORS: Record<Run['type'], string> = {
  Treino: 'bg-blue-100 text-blue-800 border-blue-200',
  Leve: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Longão: 'bg-amber-100 text-amber-800 border-amber-300',
  Intervalado: 'bg-rose-100 text-rose-800 border-rose-200',
  Ritmo: 'bg-purple-100 text-purple-800 border-purple-200',
  Prova: 'bg-amber-200 text-amber-950 border-amber-400',
  Trail: 'bg-emerald-200 text-emerald-950 border-emerald-400 font-bold',
};

const LEGEND_DOT_COLORS: Record<Run['type'], string> = {
  Treino: 'bg-blue-500',
  Leve: 'bg-emerald-500',
  Longão: 'bg-amber-500',
  Intervalado: 'bg-rose-500',
  Ritmo: 'bg-purple-500',
  Prova: 'bg-amber-700',
  Trail: 'bg-emerald-700',
};

function formatPaceShort(secondsPerKm: number): string {
  if (!secondsPerKm || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '-';
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function formatKmCompact(km: number, locale: string): string {
  const sep = locale.toLowerCase().startsWith('en') ? '.' : ',';
  return km.toFixed(1).replace(/\.0$/, '').replace('.', sep);
}

function formatKmFull(km: number, locale: string): string {
  const sep = locale.toLowerCase().startsWith('en') ? '.' : ',';
  return km.toFixed(2).replace('.', sep);
}

function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const RunCalendarFilter: React.FC<RunCalendarFilterProps> = ({
  runs,
  onSelectRun,
  onGenerateWorkoutPlan,
  renderRunList,
}) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || 'pt-BR';

  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('calendar');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [calendarMonth, setCalendarMonth] = useState<string>(() => getCurrentLocalYearMonth());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const hasAnchoredInitialMonthRef = useRef(false);

  const monthGroups = useMemo(() => groupRunsByMonth(runs, locale), [runs, locale]);
  const monthGroupsMap = useMemo(
    () => new Map(monthGroups.map(g => [g.yearMonth, g])),
    [monthGroups]
  );

  // Anchor the initial calendar view once to the latest month with runs if current month is empty
  useEffect(() => {
    if (hasAnchoredInitialMonthRef.current || monthGroups.length === 0) return;
    hasAnchoredInitialMonthRef.current = true;
    if (!monthGroupsMap.has(calendarMonth)) {
      setCalendarMonth(monthGroups[0].yearMonth);
    }
  }, [monthGroups, monthGroupsMap, calendarMonth]);

  // If the selected month disappears after filtering, fall back cleanly to 'all'
  useEffect(() => {
    if (selectedMonth !== 'all' && !monthGroupsMap.has(selectedMonth)) {
      setSelectedMonth('all');
    }
  }, [selectedMonth, monthGroupsMap]);

  // Keep calendar anchored to a relevant month when switching into calendar view
  const handleSwitchMode = (mode: 'list' | 'calendar') => {
    setSelectedDayKey(null);
    if (mode === 'calendar') {
      if (selectedMonth !== 'all') {
        setCalendarMonth(selectedMonth);
      } else if (monthGroups.length > 0 && !monthGroupsMap.has(calendarMonth)) {
        setCalendarMonth(monthGroups[0].yearMonth);
      }
    }
    setViewMode(mode);
  };

  const handleSelectMonthPill = (ym: string) => {
    setSelectedMonth(ym);
    setSelectedDayKey(null);
    if (ym !== 'all') {
      setCalendarMonth(ym);
    }
  };

  const handleStepCalendarMonth = (delta: number) => {
    setSelectedDayKey(null);
    const nextYm = shiftYearMonth(calendarMonth, delta);
    setCalendarMonth(nextYm);
    if (selectedMonth !== 'all') {
      setSelectedMonth(monthGroupsMap.has(nextYm) ? nextYm : 'all');
    }
  };

  const activeListGroup = selectedMonth !== 'all' ? monthGroupsMap.get(selectedMonth) : undefined;
  const visibleListRuns = activeListGroup ? activeListGroup.runs : runs;

  const activeCalendarGroup = monthGroupsMap.get(calendarMonth);
  const runsByDay = useMemo(() => {
    const map = new Map<string, Run[]>();
    if (!activeCalendarGroup) return map;
    for (const r of activeCalendarGroup.runs) {
      const list = map.get(r.date) || [];
      list.push(r);
      map.set(r.date, list);
    }
    return map;
  }, [activeCalendarGroup]);

  const calendarCells = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = parseInt(yStr, 10);
    const monthIndex = parseInt(mStr, 10) - 1;
    if (!Number.isFinite(year) || !Number.isFinite(monthIndex)) return [];

    const firstDay = new Date(year, monthIndex, 1);
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ dateKey: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateKey: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dayStr = String(d).padStart(2, '0');
      cells.push({ dateKey: `${calendarMonth}-${dayStr}`, day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateKey: null, day: null });
    }
    return cells;
  }, [calendarMonth]);

  const weekdayLabels = useMemo(() => getWeekdayLabels(locale), [locale]);
  const todayStr = getTodayStr();
  const activeSummaryGroup = viewMode === 'calendar' ? activeCalendarGroup : activeListGroup;
  const multiRunDayList = selectedDayKey ? runsByDay.get(selectedDayKey) || [] : [];

  const handleDayClick = (dateKey: string, dayRuns: Run[]) => {
    if (dayRuns.length === 0) return;
    if (dayRuns.length === 1) {
      setSelectedDayKey(null);
      onSelectRun(dayRuns[0]);
      return;
    }
    setSelectedDayKey(prev => (prev === dateKey ? null : dateKey));
  };

  return (
    <div className="space-y-3">
      {/* Mode Toggle + Month Selector Pills */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="truncate">
              {t('calendar.periodTitle', 'Período & Calendário')}
            </span>
          </div>

          <div
            className="inline-flex items-center bg-slate-100 rounded-xl p-0.5 shrink-0"
            role="tablist"
            aria-label={t('calendar.viewModeAria', 'Alternar visualização')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              onClick={() => handleSwitchMode('list')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{t('calendar.modeList', 'Lista')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => handleSwitchMode('calendar')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{t('calendar.modeCalendar', 'Calendário')}</span>
            </button>
          </div>
        </div>

        {/* Horizontal Month Selector Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
          {viewMode === 'list' && (
            <button
              type="button"
              onClick={() => handleSelectMonthPill('all')}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                selectedMonth === 'all'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-700'
              }`}
            >
              <span>{t('calendar.allMonths', 'Todos')}</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                  selectedMonth === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {runs.length}
              </span>
            </button>
          )}
          {monthGroups.map(group => {
            const isActive =
              viewMode === 'calendar'
                ? calendarMonth === group.yearMonth
                : selectedMonth === group.yearMonth;
            return (
              <button
                key={group.yearMonth}
                type="button"
                onClick={() => handleSelectMonthPill(group.yearMonth)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                }`}
              >
                <span>{group.shortLabel}</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {group.runCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Month Summary Card (Unified Run + Trail) */}
      {activeSummaryGroup && (
        <div className="bg-gradient-to-br from-blue-50/90 via-white to-emerald-50/50 rounded-2xl border border-blue-200/70 shadow-xs p-3.5 animate-in fade-in">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <BarChart3 className="w-4 h-4 text-blue-600 shrink-0" />
              <h3 className="text-xs font-extrabold text-slate-900 truncate">
                {activeSummaryGroup.label}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeSummaryGroup.trailRunsCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <Mountain className="w-2.5 h-2.5" />
                  {activeSummaryGroup.trailRunsCount} Trail
                </span>
              )}
              <span className="text-[10px] font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-full">
                {t('calendar.monthSummaryBadge', 'Resumo do mês')}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="bg-white/90 rounded-xl border border-slate-200/70 px-2.5 py-2">
              <span className="text-[10px] font-semibold text-slate-500 block">
                {t('calendar.totalDistance', 'Volume')}
              </span>
              <span className="text-sm font-black text-slate-900">
                {formatKmFull(activeSummaryGroup.totalKm, locale)}{' '}
                <span className="text-[10px] font-bold text-slate-400">km</span>
              </span>
              {activeSummaryGroup.totalElevationGain > 0 && (
                <span
                  className="block text-[9.5px] font-bold text-emerald-700 mt-0.5"
                  title="Quilometragem equivalente ajustada (Naismith: Km + D+/100)"
                >
                  Eq. {formatKmCompact(activeSummaryGroup.equivalentKm, locale)} km
                </span>
              )}
            </div>
            <div className="bg-white/90 rounded-xl border border-slate-200/70 px-2.5 py-2">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                <Footprints className="w-3 h-3 text-blue-500" />
                {t('calendar.runsDone', 'Corridas')}
              </span>
              <span className="text-sm font-black text-slate-900">
                {activeSummaryGroup.runCount}
              </span>
              {activeSummaryGroup.trailRunsCount > 0 && (
                <span className="block text-[9.5px] font-semibold text-slate-500 mt-0.5">
                  {activeSummaryGroup.roadRunsCount} Run · {activeSummaryGroup.trailRunsCount} Trail
                </span>
              )}
            </div>
            <div className="bg-white/90 rounded-xl border border-slate-200/70 px-2.5 py-2">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3 text-emerald-500" />
                {t('metrics.avgPace', 'Pace Médio')}
              </span>
              <span className="text-sm font-black text-slate-900">
                {formatPaceShort(activeSummaryGroup.avgPaceSeconds)}{' '}
                <span className="text-[10px] font-bold text-slate-400">/km</span>
              </span>
            </div>
            <div className="bg-white/90 rounded-xl border border-slate-200/70 px-2.5 py-2">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                <Mountain className="w-3 h-3 text-emerald-600" />
                {t('metrics.elevation', 'Altimetria D+')}
              </span>
              <span className="text-sm font-black text-slate-900">
                {activeSummaryGroup.totalElevationGain > 0
                  ? `${activeSummaryGroup.totalElevationGain}`
                  : '0'}{' '}
                <span className="text-[10px] font-bold text-slate-400">m</span>
              </span>
              {activeSummaryGroup.totalElevationGain > 0 && activeSummaryGroup.totalKm > 0 && (
                <span className="block text-[9.5px] font-semibold text-slate-500 mt-0.5">
                  {Math.round(activeSummaryGroup.totalElevationGain / activeSummaryGroup.totalKm)} m/km
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mode Content */}
      {viewMode === 'list' ? (
        renderRunList(visibleListRuns)
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3.5 space-y-3 animate-in fade-in">
          {/* Calendar Header */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleStepCalendarMonth(-1)}
              aria-label={t('calendar.prevMonth', 'Mês anterior')}
              className="p-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-center">
              <h3 className="text-sm font-extrabold text-slate-900">
                {getMonthLabel(calendarMonth, locale)}
              </h3>
              {activeCalendarGroup ? (
                <p className="text-[10px] font-semibold text-slate-500">
                  {t('calendar.tapDayHint', 'Toque em um dia com treino para ver as parciais')}
                </p>
              ) : (
                <p className="text-[10px] font-semibold text-slate-400">
                  {t('calendar.noRunsInMonth', 'Nenhuma corrida registrada neste mês')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleStepCalendarMonth(1)}
              aria-label={t('calendar.nextMonth', 'Próximo mês')}
              className="p-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayLabels.map((label, idx) => (
              <div
                key={idx}
                className="text-[10px] font-bold uppercase tracking-wider text-slate-400 py-1"
              >
                {label}
              </div>
            ))}
          </div>

          {/* Month Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.dateKey || cell.day === null) {
                return <div key={`empty-${idx}`} className="min-h-[58px] rounded-xl bg-slate-50/40" />;
              }

              const dayRuns = runsByDay.get(cell.dateKey) || [];
              const hasRuns = dayRuns.length > 0;
              const isToday = cell.dateKey === todayStr;
              const isSelected = cell.dateKey === selectedDayKey;
              const primaryRun = dayRuns.find(r => r.type === 'Trail') || dayRuns[0];
              const totalDayKm = dayRuns.reduce((sum, r) => sum + r.distance, 0);
              const totalDayElevation = Math.round(
                dayRuns.reduce((sum, r) => sum + (r.elevationGain || 0), 0)
              );
              const hasTrailOrElevation =
                dayRuns.some(r => r.type === 'Trail') || totalDayElevation >= 40;
              const pillClass = primaryRun
                ? DAY_PILL_COLORS[primaryRun.type] || DAY_PILL_COLORS.Treino
                : '';

              if (hasRuns) {
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleDayClick(cell.dateKey!, dayRuns)}
                    title={dayRuns
                      .map(
                        r =>
                          `${t(`workoutTypes.${r.type}`, r.type)} • ${formatKmFull(r.distance, locale)} km${
                            r.elevationGain && r.elevationGain > 0 ? ` • +${r.elevationGain}m D+` : ''
                          }`
                      )
                      .join('\n')}
                    className={`min-h-[60px] rounded-xl p-1 border flex flex-col items-center justify-between transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-500/20'
                        : isToday
                          ? 'bg-blue-50/40 border-blue-400 hover:border-blue-500'
                          : primaryRun?.type === 'Trail'
                            ? 'bg-emerald-50/50 border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50'
                            : 'bg-slate-50/60 border-slate-200 hover:border-blue-300 hover:bg-blue-50/30'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between px-0.5">
                      <span
                        className={`text-[10px] font-extrabold leading-none ${
                          isToday ? 'text-blue-700' : 'text-slate-700'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {hasTrailOrElevation && (
                        <Mountain
                          className={`w-2.5 h-2.5 shrink-0 ${
                            primaryRun?.type === 'Trail' ? 'text-emerald-700' : 'text-indigo-500'
                          }`}
                        />
                      )}
                    </div>

                    <div className="w-full flex flex-col items-center gap-0.5 mt-1">
                      <span
                        className={`w-full text-center text-[9px] font-extrabold px-0.5 py-0.5 rounded-md border leading-tight truncate ${pillClass}`}
                      >
                        {formatKmCompact(totalDayKm, locale)}k
                      </span>
                      <span className="text-[8px] font-bold text-slate-500 leading-none truncate max-w-full">
                        {dayRuns.length > 1
                          ? `${dayRuns.length}x`
                          : totalDayElevation >= 40
                            ? `+${totalDayElevation}m`
                            : t(`workoutTypes.${primaryRun.type}`, primaryRun.type).slice(0, 6)}
                      </span>
                    </div>
                  </button>
                );
              }

              return (
                <div
                  key={cell.dateKey}
                  className={`min-h-[58px] rounded-xl p-1 border flex flex-col items-center justify-start ${
                    isToday
                      ? 'bg-blue-50/30 border-blue-300'
                      : 'bg-white border-slate-100'
                  }`}
                >
                  <span
                    className={`text-[10px] font-semibold leading-none ${
                      isToday ? 'text-blue-700 font-extrabold' : 'text-slate-400'
                    }`}
                  >
                    {cell.day}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Multi-run Day Picker (only shown when tapping a day with 2+ runs) */}
          {selectedDayKey && multiRunDayList.length > 1 && (
            <div className="pt-2.5 border-t border-slate-100 space-y-2 animate-in fade-in">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold text-slate-800">
                  {selectedDayKey.split('-').reverse().join('/')} · {multiRunDayList.length}{' '}
                  {t('calendar.runsDone', 'corridas').toLowerCase()}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDayKey(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  aria-label={t('buttons.close', 'Fechar')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {multiRunDayList.map(run => (
                  <div
                    key={run.id}
                    className="rounded-xl bg-slate-50 border border-slate-200 hover:border-blue-300 transition-colors overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRun(run)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-blue-50/70 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            LEGEND_DOT_COLORS[run.type] || LEGEND_DOT_COLORS.Treino
                          }`}
                        />
                        <span className="text-xs font-extrabold text-slate-800 truncate">
                          {t(`workoutTypes.${run.type}`, run.type)}
                        </span>
                        {(run.type === 'Trail' || (run.elevationGain && run.elevationGain >= 40)) &&
                          run.elevationGain !== undefined &&
                          run.elevationGain > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded-full shrink-0">
                              <Mountain className="w-2.5 h-2.5" />+{run.elevationGain}m
                            </span>
                          )}
                        {run.startTime && (
                          <span className="text-[10px] font-semibold text-slate-400">
                            {run.startTime}
                          </span>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-black text-blue-700">
                          {formatKmFull(run.distance, locale)} km
                        </span>
                        <span className="block text-[10px] font-semibold text-slate-500">
                          {formatPaceShort(run.paceSeconds)} /km
                        </span>
                      </div>
                    </button>
                    {onGenerateWorkoutPlan && (
                      <div className="px-2.5 pb-2 pt-1 flex items-center gap-1.5 border-t border-slate-200/70 bg-white/60">
                        <button
                          type="button"
                          onClick={() => onGenerateWorkoutPlan(run, 'trail')}
                          className="flex-1 text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors cursor-pointer truncate"
                          title="Gerar Planilha/Instrução Trail para este treino"
                        >
                          ⛰️ Planilha Trail
                        </button>
                        <button
                          type="button"
                          onClick={() => onGenerateWorkoutPlan(run, 'run')}
                          className="flex-1 text-[10px] font-bold px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors cursor-pointer truncate"
                          title="Gerar Planilha/Instrução Run para este treino"
                        >
                          🏃 Planilha Run
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Workout Type Legend */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1">
            {(['Treino', 'Leve', 'Longão', 'Intervalado', 'Ritmo', 'Prova', 'Trail'] as Run['type'][]).map(
              type => (
                <span
                  key={type}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500"
                >
                  <span className={`w-2 h-2 rounded-full ${LEGEND_DOT_COLORS[type]}`} />
                  {t(`workoutTypes.${type}`, type)}
                </span>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default RunCalendarFilter;
