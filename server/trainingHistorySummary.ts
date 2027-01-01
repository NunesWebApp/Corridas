/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface CalibrationRunInput {
  id?: string;
  date: string;
  startTime?: string;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: string;
  elevationGain?: number;
  avgHr?: number;
  maxHr?: number;
  notes?: string;
  source?: string;
}

export interface RecentHistoryCalibration {
  runs30d: number;
  km30d: number;
  weeklyAvgKm30d: number;
  dPlus30d: number;
  avgPace30dSec: number;
  runs60d: number;
  km60d: number;
  weeklyAvgKm60d: number;
  dPlus60d: number;
  avgPace60dSec: number;
  trailRuns60d: number;
  recent10: CalibrationRunInput[];
  promptBlock: string;
}

export function formatPaceMinKmSimple(paceSec: number): string {
  if (!Number.isFinite(paceSec) || paceSec <= 0) return '-';
  const rounded = Math.round(paceSec);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')} min/km`;
}

export function formatDurationSimple(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0:00';
  const rounded = Math.round(totalSec);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) {
    return `${h}h${m.toString().padStart(2, '0')}m${s.toString().padStart(2, '0')}s`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function parseDateUtcMs(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Computes a structured 30-day and 60-day calibration summary of the athlete's
 * unified Modo Diário history (Run + Trail + Strava + manual + GPS) to calibrate
 * Gemini AI training load and prevent injury.
 */
export function buildRecentHistoryCalibration(
  sortedRuns: CalibrationRunInput[],
  referenceDateMs = Date.now()
): RecentHistoryCalibration {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const cutoff30 = referenceDateMs - 30 * DAY_MS;
  const cutoff60 = referenceDateMs - 60 * DAY_MS;

  const last30: CalibrationRunInput[] = [];
  const last60: CalibrationRunInput[] = [];

  for (const run of sortedRuns) {
    const ts = parseDateUtcMs(run.date);
    if (ts === null) continue;
    if (ts >= cutoff60 && ts <= referenceDateMs + DAY_MS) {
      last60.push(run);
      if (ts >= cutoff30) {
        last30.push(run);
      }
    }
  }

  const aggregate = (list: CalibrationRunInput[], weeksDivisor: number) => {
    const km = Math.round(list.reduce((s, r) => s + r.distance, 0) * 10) / 10;
    const sec = list.reduce((s, r) => s + r.timeSeconds, 0);
    const dPlus = Math.round(list.reduce((s, r) => s + (r.elevationGain || 0), 0));
    const avgPace = km > 0 ? sec / km : 0;
    const weeklyAvg = Math.round((km / weeksDivisor) * 10) / 10;
    return { count: list.length, km, weeklyAvg, dPlus, avgPace };
  };

  const agg30 = aggregate(last30, 30 / 7);
  const agg60 = aggregate(last60, 60 / 7);
  const trailRuns60d = last60.filter(r => r.type === 'Trail' || (r.elevationGain || 0) >= 40).length;
  const recent10 = sortedRuns.slice(0, 10);

  let promptBlock = '';
  if (sortedRuns.length === 0) {
    promptBlock =
      'CALIBRAÇÃO DE CARGA (30–60 DIAS UNIFICADOS): Nenhum treino registrado nos últimos 60 dias. Adote progressão conservadora para prevenir lesões.';
  } else {
    const lines = [
      'CALIBRAÇÃO DE CARGA — HISTÓRICO UNIFICADO DO MODO DIÁRIO (30 E 60 DIAS):',
      `- Últimos 30 dias: ${agg30.count} treinos | Volume total: ${agg30.km} km | Média semanal: ${agg30.weeklyAvg} km/sem | Pace médio: ${formatPaceMinKmSimple(agg30.avgPace)} | Altimetria acumulada D+: ${agg30.dPlus} m`,
      `- Últimos 60 dias: ${agg60.count} treinos | Volume total: ${agg60.km} km | Média semanal: ${agg60.weeklyAvg} km/sem | Pace médio: ${formatPaceMinKmSimple(agg60.avgPace)} | Altimetria acumulada D+: ${agg60.dPlus} m (${trailRuns60d} treinos Trail/com D+ >= 40m)`,
      '- 10 treinos mais recentes:',
      ...recent10.map(
        r =>
          `  • ${r.date}${r.startTime ? ` ${r.startTime}` : ''} | ${r.distance.toFixed(2)} km | Tempo: ${formatDurationSimple(r.timeSeconds)} | Pace: ${formatPaceMinKmSimple(r.paceSeconds)} | Categoria: ${r.type}${
            r.elevationGain ? ` | D+: +${Math.round(r.elevationGain)}m` : ''
          }${r.avgHr ? ` | FC méd: ${Math.round(r.avgHr)} bpm` : ''}${
            r.notes ? ` | Obs: ${r.notes.slice(0, 100)}` : ''
          }`
      ),
      'REGRA DE PREVENÇÃO DE LESÕES: Nunca aumente o volume semanal ou D+ em mais de 10% a 15% acima da média real dos últimos 30–60 dias acima.',
    ];
    promptBlock = lines.join('\n');
  }

  return {
    runs30d: agg30.count,
    km30d: agg30.km,
    weeklyAvgKm30d: agg30.weeklyAvg,
    dPlus30d: agg30.dPlus,
    avgPace30dSec: agg30.avgPace,
    runs60d: agg60.count,
    km60d: agg60.km,
    weeklyAvgKm60d: agg60.weeklyAvg,
    dPlus60d: agg60.dPlus,
    avgPace60dSec: agg60.avgPace,
    trailRuns60d,
    recent10,
    promptBlock,
  };
}
