/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface HeartRateZone {
  zone: string;
  label: string;
  minBpm: number;
  maxBpm: number;
  pctRange: string;
}

export interface PaceZone {
  zone: string;
  label: string;
  minPaceSec: number;
  maxPaceSec: number;
  rangeFormatted: string;
}

export function formatZonePace(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '--:--';
  const rounded = Math.round(secs);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Standard 5-zone Heart Rate model:
 * Z1 Recuperação 50–60%, Z2 Aeróbico/Leve 60–70%, Z3 Ritmo 70–80%,
 * Z4 Limiar 80–90%, Z5 Anaeróbico/VO2 máx 90–100%.
 */
export function computeHeartRateZones(maxHr: number): HeartRateZone[] {
  const safeMax = Math.max(120, Math.min(240, Math.round(maxHr)));
  return [
    { zone: 'Z1', label: 'Recuperação', minBpm: Math.round(safeMax * 0.5), maxBpm: Math.round(safeMax * 0.6), pctRange: '50–60%' },
    { zone: 'Z2', label: 'Aeróbico / Leve', minBpm: Math.round(safeMax * 0.6), maxBpm: Math.round(safeMax * 0.7), pctRange: '60–70%' },
    { zone: 'Z3', label: 'Ritmo', minBpm: Math.round(safeMax * 0.7), maxBpm: Math.round(safeMax * 0.8), pctRange: '70–80%' },
    { zone: 'Z4', label: 'Limiar', minBpm: Math.round(safeMax * 0.8), maxBpm: Math.round(safeMax * 0.9), pctRange: '80–90%' },
    { zone: 'Z5', label: 'VO₂ máx.', minBpm: Math.round(safeMax * 0.9), maxBpm: safeMax, pctRange: '90–100%' },
  ];
}

/**
 * Pace zones derived relative to a base pace (seconds/km):
 * Z1–Z2 Leve: Base +45s a +90s (ideal para trote/caminhada)
 * Z3 Moderado: Base -5s a +15s (centrado no Pace Base)
 * Z4 Ritmado/Limiar: Base -30s a -15s
 * Z5 Tiro/VO2 máx: Base -60s a -45s
 */
export function computePaceZones(basePaceSec: number): PaceZone[] {
  const safeBase = Math.max(180, Math.min(900, Math.round(basePaceSec)));
  const clampPace = (s: number) => Math.max(150, Math.min(1200, Math.round(s)));

  const z12Min = clampPace(safeBase + 45);
  const z12Max = clampPace(safeBase + 90);
  const z3Min = clampPace(safeBase - 5);
  const z3Max = clampPace(safeBase + 15);
  const z4Min = clampPace(safeBase - 30);
  const z4Max = clampPace(safeBase - 15);
  const z5Min = clampPace(safeBase - 60);
  const z5Max = clampPace(safeBase - 45);

  return [
    {
      zone: 'Z1–Z2',
      label: 'Leve / Trote',
      minPaceSec: z12Min,
      maxPaceSec: z12Max,
      rangeFormatted: `${formatZonePace(z12Min)}–${formatZonePace(z12Max)}`,
    },
    {
      zone: 'Z3',
      label: 'Moderado',
      minPaceSec: z3Min,
      maxPaceSec: z3Max,
      rangeFormatted: `${formatZonePace(safeBase)} (${formatZonePace(z3Min)}–${formatZonePace(z3Max)})`,
    },
    {
      zone: 'Z4',
      label: 'Ritmado',
      minPaceSec: z4Min,
      maxPaceSec: z4Max,
      rangeFormatted: `${formatZonePace(z4Min)}–${formatZonePace(z4Max)}`,
    },
    {
      zone: 'Z5',
      label: 'Tiro',
      minPaceSec: z5Min,
      maxPaceSec: z5Max,
      rangeFormatted: `${formatZonePace(z5Min)}–${formatZonePace(z5Max)}`,
    },
  ];
}

export function getHrZoneIndexForBpm(bpm: number, maxHr: number): number {
  const pct = bpm / Math.max(120, maxHr);
  if (pct < 0.6) return 0;
  if (pct < 0.7) return 1;
  if (pct < 0.8) return 2;
  if (pct < 0.9) return 3;
  return 4;
}
