import FitParser from 'fit-file-parser';
import { encodePolyline } from './gpsTracker';

export type StravaWorkoutType = 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';

export interface ImportedLap {
  distanceKm: number;
  timeSeconds: number;
  paceSeconds: number;
}

export interface ImportedRun {
  id: string;
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:MM
  distance: number; // km
  timeSeconds: number;
  paceSeconds: number;
  type: StravaWorkoutType;
  notes?: string;
  elevationGain?: number; // meters climbed
  temperature?: number; // Celsius
  avgHr?: number; // bpm
  maxHr?: number; // bpm
  avgCadence?: number; // spm
  maxCadence?: number; // spm
  avgWatts?: number; // W
  laps?: ImportedLap[];
  summaryPolyline?: string;
  source?: 'strava_file';
}

export interface StravaImportResult {
  runs: ImportedRun[];
  skippedNonRun: number;
  skippedInvalid: number;
  format: 'gpx' | 'csv' | 'fit' | 'tcx';
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  fev: 2,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  mai: 5,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  set: 9,
  sep: 9,
  out: 10,
  oct: 10,
  nov: 11,
  dez: 12,
  dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getLocalToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function inferWorkoutType(
  title: string,
  description: string,
  distanceKm: number,
  sportType?: string
): StravaWorkoutType {
  if (sportType === 'TrailRun' || /\b(trailrun|trail\s*run)\b/i.test(sportType || '')) {
    return 'Trail';
  }

  const combined = normalizeText(`${title} ${description}`);
  if (/\b(trail|trilha|montanha|serra|morro|skyrun|mountain)\b/.test(combined)) {
    return 'Trail';
  }
  if (/\b(prova|race|maratona|meia\s*maratona|corrida\s+de\s+rua|desafio|5k|10k|21k|42k)\b/.test(combined) && /prova|race|oficial/.test(combined)) {
    return 'Prova';
  }
  if (/\b(intervalado|interval|tiro|tiros|fartlek|vo2|repeticao|repeticoes|pista|track|sprints?)\b/.test(combined)) {
    return 'Intervalado';
  }
  if (/\b(ritmo|tempo\s*run|limiar|threshold|progressivo|pace\s+alvo)\b/.test(combined)) {
    return 'Ritmo';
  }
  if (/\b(longao|long\s*run|longo|long\b)\b/.test(combined) || distanceKm >= 14) {
    return 'Longão';
  }
  if (/\b(leve|easy|regenerativo|recovery|soltura|trote|jog)\b/.test(combined)) {
    return 'Leve';
  }
  return 'Treino';
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatDateFromObj(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseStravaDate(raw: string): string | null {
  if (!raw) return null;
  const str = raw.trim();

  // ISO: 2026-12-15 or 2026-12-15T06:30:00Z
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // Brazilian: 15/12/2026 or 15/12/2026 06:30:00
  const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brMatch) {
    const day = parseInt(brMatch[1], 10);
    const month = parseInt(brMatch[2], 10);
    const year = parseInt(brMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // Strava PT: "15 de dez. de 2026 06:30:00"
  const ptMonthMatch = normalizeText(str).match(/(\d{1,2})\s+de\s+([a-z]{3})[a-z.]*\s+de\s+(\d{4})/);
  if (ptMonthMatch) {
    const day = parseInt(ptMonthMatch[1], 10);
    const month = MONTH_MAP[ptMonthMatch[2]];
    const year = parseInt(ptMonthMatch[3], 10);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // Strava EN: "Dec 15, 2026, 6:30:00 AM"
  const enMonthMatch = normalizeText(str).match(/([a-z]{3})[a-z.]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (enMonthMatch) {
    const month = MONTH_MAP[enMonthMatch[1]];
    const day = parseInt(enMonthMatch[2], 10);
    const year = parseInt(enMonthMatch[3], 10);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const fallback = new Date(str);
  if (!isNaN(fallback.getTime())) {
    return formatDateFromObj(fallback);
  }
  return null;
}

function parseFlexibleNumber(raw: string): number {
  if (!raw) return NaN;
  const cleaned = raw.trim().replace(/[^\d.,-]/g, '');
  if (!cleaned) return NaN;

  // Both comma and dot present: assume the last one is the decimal separator
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return parseFloat(cleaned.replace(/,/g, ''));
  }

  if (cleaned.includes(',')) {
    return parseFloat(cleaned.replace(',', '.'));
  }

  return parseFloat(cleaned);
}

function parseDurationToSeconds(raw: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const parts = trimmed.split(':').map(Number);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return parts[0] * 60 + parts[1];
  }
  const num = parseFlexibleNumber(trimmed);
  if (!isNaN(num) && num > 0) {
    return Math.round(num);
  }
  return 0;
}

function parseCsvRows(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  // Auto-detect delimiter from first non-empty line
  const firstLine = cleanText.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function isRunningActivityType(rawType: string): boolean {
  const norm = normalizeText(rawType);
  if (!norm) return false;
  return /\b(run|running|corrida|trail\s*run|virtual\s*run|treadmill|esteira|trilha|9)\b/.test(norm);
}

export function parseStravaCsv(csvText: string): StravaImportResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { runs: [], skippedNonRun: 0, skippedInvalid: 0, format: 'csv' };
  }

  const headers = rows[0].map((h) => normalizeText(h));
  const findAllIndices = (candidates: string[]): number[] => {
    const indices: number[] = [];
    headers.forEach((h, idx) => {
      if (candidates.some((c) => h === c)) {
        indices.push(idx);
      }
    });
    return indices;
  };

  const idIdx = findAllIndices(['activity id', 'id da atividade', 'id'])[0] ?? -1;
  const dateIdx = findAllIndices(['activity date', 'data da atividade', 'date', 'data'])[0] ?? -1;
  const nameIdx = findAllIndices(['activity name', 'nome da atividade', 'name', 'nome'])[0] ?? -1;
  const typeIdx = findAllIndices(['activity type', 'tipo de atividade', 'type', 'tipo'])[0] ?? -1;
  const descIdx = findAllIndices(['activity description', 'descricao da atividade', 'description', 'descricao', 'notes'])[0] ?? -1;
  const movingTimeIndices = findAllIndices(['moving time', 'tempo em movimento', 'tempo de movimento']);
  const elapsedTimeIndices = findAllIndices(['elapsed time', 'tempo decorrido', 'tempo']);
  const distanceIndices = findAllIndices(['distance', 'distancia', 'distancia (km)']);
  const elevationIndices = findAllIndices([
    'elevation gain',
    'ganho de elevacao',
    'elevacao',
    'elev gain',
    'total elevation gain',
  ]);
  const avgHrIndices = findAllIndices([
    'average heart rate',
    'frequencia cardiaca media',
    'avg heart rate',
    'avg hr',
    'fc media',
  ]);
  const maxHrIndices = findAllIndices([
    'max heart rate',
    'frequencia cardiaca maxima',
    'maximum heart rate',
    'max hr',
    'fc maxima',
  ]);
  const avgCadenceIndices = findAllIndices([
    'average cadence',
    'cadencia media',
    'avg cadence',
    'cadence',
    'cadencia',
  ]);
  const maxCadenceIndices = findAllIndices([
    'max cadence',
    'cadencia maxima',
    'maximum cadence',
  ]);
  const avgWattsIndices = findAllIndices([
    'average watts',
    'potencia media',
    'avg watts',
    'average power',
    'avg power',
    'watts',
    'potencia',
  ]);

  const runs: ImportedRun[] = [];
  let skippedNonRun = 0;
  let skippedInvalid = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];

    // If type column exists, filter to running activities
    const activityType = typeIdx >= 0 ? row[typeIdx] || '' : '';
    if (typeIdx >= 0) {
      if (activityType && !isRunningActivityType(activityType)) {
        skippedNonRun++;
        continue;
      }
    }

    const dateStr = dateIdx >= 0 ? parseStravaDate(row[dateIdx] || '') : null;
    if (!dateStr) {
      skippedInvalid++;
      continue;
    }

    // Parse distance (Strava sometimes puts formatted km first and raw meters second)
    let distanceKm = 0;
    for (const idx of distanceIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val > 0) {
        // Values > 200 in Strava's raw Distance column are in meters
        const km = val > 200 ? val / 1000 : val;
        if (km > 0.2 && km <= 250) {
          distanceKm = km;
          break;
        }
      }
    }
    distanceKm = Math.round(distanceKm * 100) / 100;

    // Parse time (prefer moving time, fall back to elapsed time)
    let timeSeconds = 0;
    for (const idx of [...movingTimeIndices, ...elapsedTimeIndices]) {
      const secs = parseDurationToSeconds(row[idx] || '');
      if (secs > 0) {
        timeSeconds = secs;
        break;
      }
    }

    if (distanceKm <= 0 || timeSeconds <= 0) {
      skippedInvalid++;
      continue;
    }

    const paceSeconds = timeSeconds / distanceKm;
    if (paceSeconds < 120 || paceSeconds > 1800) {
      skippedInvalid++;
      continue;
    }

    const title = nameIdx >= 0 ? (row[nameIdx] || '').trim() : '';
    const desc = descIdx >= 0 ? (row[descIdx] || '').trim() : '';
    const notesParts = [title, desc].filter(Boolean);
    const notes = notesParts.length > 0 ? notesParts.join(' — ') : 'Importado do Strava';

    const activityId = idIdx >= 0 ? (row[idIdx] || '').trim() : '';
    const id = activityId
      ? `strava-${activityId}`
      : `strava-csv-${dateStr}-${Math.round(distanceKm * 100)}-${Math.round(timeSeconds)}`;

    let elevationGain: number | undefined;
    for (const idx of elevationIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val > 0 && val <= 15000) {
        elevationGain = Math.round(val);
        break;
      }
    }

    let avgHr: number | undefined;
    for (const idx of avgHrIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val >= 70 && val <= 230) {
        avgHr = Math.round(val);
        break;
      }
    }

    let maxHr: number | undefined;
    for (const idx of maxHrIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val >= 80 && val <= 240) {
        maxHr = Math.round(val);
        break;
      }
    }
    if (avgHr !== undefined && maxHr !== undefined && maxHr < avgHr) {
      maxHr = avgHr;
    }

    let avgCadence: number | undefined;
    for (const idx of avgCadenceIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val >= 50 && val <= 260) {
        const spm = val < 130 ? val * 2 : val;
        if (spm >= 80 && spm <= 260) {
          avgCadence = Math.round(spm);
          break;
        }
      }
    }

    let maxCadence: number | undefined;
    for (const idx of maxCadenceIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val >= 50 && val <= 280) {
        const spm = val < 130 ? val * 2 : val;
        if (spm >= 80 && spm <= 280) {
          maxCadence = Math.round(spm);
          break;
        }
      }
    }
    if (avgCadence !== undefined && maxCadence !== undefined && maxCadence < avgCadence) {
      maxCadence = avgCadence;
    }

    let avgWatts: number | undefined;
    for (const idx of avgWattsIndices) {
      const val = parseFlexibleNumber(row[idx] || '');
      if (!isNaN(val) && val >= 40 && val <= 1000) {
        avgWatts = Math.round(val);
        break;
      }
    }

    runs.push({
      id,
      date: dateStr,
      distance: distanceKm,
      timeSeconds,
      paceSeconds,
      type: inferWorkoutType(title, desc, distanceKm, activityType),
      notes,
      ...(elevationGain !== undefined ? { elevationGain } : {}),
      ...(avgHr !== undefined ? { avgHr } : {}),
      ...(maxHr !== undefined ? { maxHr } : {}),
      ...(avgCadence !== undefined ? { avgCadence } : {}),
      ...(maxCadence !== undefined ? { maxCadence } : {}),
      ...(avgWatts !== undefined ? { avgWatts } : {}),
    });
  }

  return { runs, skippedNonRun, skippedInvalid, format: 'csv' };
}

export function parseStravaGpx(xmlText: string, fileName = ''): StravaImportResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  if (doc.querySelector('parsererror')) {
    return { runs: [], skippedNonRun: 0, skippedInvalid: 1, format: 'gpx' };
  }

  const trks = Array.from(doc.getElementsByTagName('trk'));
  const runs: ImportedRun[] = [];
  let skippedNonRun = 0;
  let skippedInvalid = 0;

  for (const trk of trks) {
    const nameEl = trk.getElementsByTagName('name')[0];
    const typeEl = trk.getElementsByTagName('type')[0];
    const descEl = trk.getElementsByTagName('desc')[0];

    const title = nameEl?.textContent?.trim() || fileName.replace(/\.gpx$/i, '').trim() || 'Corrida Strava';
    const rawType = typeEl?.textContent?.trim() || '';
    const desc = descEl?.textContent?.trim() || '';

    // Only skip if GPX explicitly marks a non-running activity
    if (rawType && /\b(cycl|ride|bike|bik|swim|natacao|pedal|walk|caminh|hike|row|kayak|yoga|weight|1\b)\b/i.test(normalizeText(rawType))) {
      skippedNonRun++;
      continue;
    }

    const trkpts = Array.from(trk.getElementsByTagName('trkpt'));
    if (trkpts.length < 2) {
      skippedInvalid++;
      continue;
    }

    let totalDistanceM = 0;
    let movingSeconds = 0;
    let elapsedSeconds = 0;
    let firstTimeMs: number | null = null;
    let lastLat: number | null = null;
    let lastLon: number | null = null;
    let lastTimeMs: number | null = null;
    let elevationGainM = 0;
    let refEleM: number | null = null;
    let hrSum = 0;
    let hrCount = 0;
    let hrMax = 0;
    let cadSum = 0;
    let cadCount = 0;
    let cadMax = 0;
    let wattsSum = 0;
    let wattsCount = 0;

    for (const pt of trkpts) {
      const lat = parseFloat(pt.getAttribute('lat') || '');
      const lon = parseFloat(pt.getAttribute('lon') || '');
      if (isNaN(lat) || isNaN(lon)) continue;

      const hrEl = pt.getElementsByTagName('gpxtpx:hr')[0] || pt.getElementsByTagName('hr')[0];
      const hrVal = hrEl?.textContent ? parseFloat(hrEl.textContent.trim()) : NaN;
      if (!isNaN(hrVal) && hrVal >= 60 && hrVal <= 240) {
        hrSum += hrVal;
        hrCount++;
        if (hrVal > hrMax) hrMax = hrVal;
      }

      const cadEl = pt.getElementsByTagName('gpxtpx:cad')[0] || pt.getElementsByTagName('cad')[0];
      const rawCadVal = cadEl?.textContent ? parseFloat(cadEl.textContent.trim()) : NaN;
      if (!isNaN(rawCadVal) && rawCadVal >= 50 && rawCadVal <= 260) {
        const spm = rawCadVal < 130 ? rawCadVal * 2 : rawCadVal;
        if (spm >= 80 && spm <= 260) {
          cadSum += spm;
          cadCount++;
          if (spm > cadMax) cadMax = spm;
        }
      }

      const powerEl =
        pt.getElementsByTagName('power')[0] ||
        pt.getElementsByTagName('gpxtpx:power')[0] ||
        pt.getElementsByTagName('watts')[0];
      const powerVal = powerEl?.textContent ? parseFloat(powerEl.textContent.trim()) : NaN;
      if (!isNaN(powerVal) && powerVal >= 40 && powerVal <= 1000) {
        wattsSum += powerVal;
        wattsCount++;
      }

      const eleStr = pt.getElementsByTagName('ele')[0]?.textContent?.trim();
      const eleM = eleStr ? parseFloat(eleStr) : NaN;
      if (!isNaN(eleM) && eleM > -500 && eleM < 9000) {
        if (refEleM === null) {
          refEleM = eleM;
        } else {
          const diff = eleM - refEleM;
          if (diff >= 2) {
            elevationGainM += diff;
            refEleM = eleM;
          } else if (diff <= -2) {
            refEleM = eleM;
          }
        }
      }

      const timeStr = pt.getElementsByTagName('time')[0]?.textContent?.trim();
      const timeMs = timeStr ? Date.parse(timeStr) : NaN;

      if (!isNaN(timeMs) && firstTimeMs === null) {
        firstTimeMs = timeMs;
      }

      if (lastLat !== null && lastLon !== null) {
        const segDistM = haversineMeters(lastLat, lastLon, lat, lon);
        const dtSec = !isNaN(timeMs) && lastTimeMs !== null ? (timeMs - lastTimeMs) / 1000 : 0;

        if (dtSec > 0) {
          elapsedSeconds += dtSec;
        }

        // Ignore obvious GPS jumps (> 12 m/s) when dt is short
        const isSpike = dtSec > 0 && dtSec < 30 && segDistM / dtSec > 12;
        if (!isSpike) {
          totalDistanceM += segDistM;
          // Approximate moving time by excluding long stationary pauses
          if (dtSec > 0 && dtSec <= 60 && segDistM / dtSec >= 0.45) {
            movingSeconds += dtSec;
          }
        }
      }

      lastLat = lat;
      lastLon = lon;
      if (!isNaN(timeMs)) lastTimeMs = timeMs;
    }

    const distanceKm = Math.round((totalDistanceM / 1000) * 100) / 100;
    const timeSeconds = Math.round(movingSeconds > 0 ? movingSeconds : elapsedSeconds);

    if (distanceKm <= 0.1 || timeSeconds <= 0) {
      skippedInvalid++;
      continue;
    }

    const paceSeconds = timeSeconds / distanceKm;
    if (paceSeconds < 120 || paceSeconds > 1800) {
      skippedInvalid++;
      continue;
    }

    const dateStr = firstTimeMs !== null ? formatDateFromObj(new Date(firstTimeMs)) : getLocalToday();
    const notesParts = [title, desc].filter(Boolean);
    const notes = notesParts.length > 0 ? notesParts.join(' — ') : 'Importado via GPX (Strava)';

    const id = `strava-gpx-${dateStr}-${Math.round(distanceKm * 100)}-${timeSeconds}`;

    const roundedEle = Math.round(elevationGainM);
    const avgHr = hrCount > 0 ? Math.round(hrSum / hrCount) : undefined;
    const maxHr = hrMax > 0 ? Math.round(hrMax) : undefined;
    const avgCadence = cadCount > 0 ? Math.round(cadSum / cadCount) : undefined;
    const maxCadence = cadMax > 0 ? Math.round(cadMax) : undefined;
    const avgWatts = wattsCount > 0 ? Math.round(wattsSum / wattsCount) : undefined;

    runs.push({
      id,
      date: dateStr,
      distance: distanceKm,
      timeSeconds,
      paceSeconds,
      type: inferWorkoutType(title, desc, distanceKm, rawType),
      notes,
      ...(roundedEle > 0 && roundedEle <= 15000 ? { elevationGain: roundedEle } : {}),
      ...(avgHr !== undefined ? { avgHr } : {}),
      ...(maxHr !== undefined ? { maxHr } : {}),
      ...(avgCadence !== undefined ? { avgCadence } : {}),
      ...(maxCadence !== undefined ? { maxCadence } : {}),
      ...(avgWatts !== undefined ? { avgWatts } : {}),
    });
  }

  return { runs, skippedNonRun, skippedInvalid, format: 'gpx' };
}

function normalizeSpm(raw: number): number | undefined {
  if (!Number.isFinite(raw) || raw < 45 || raw > 280) return undefined;
  const spm = raw < 130 ? raw * 2 : raw;
  return spm >= 80 && spm <= 280 ? Math.round(spm) : undefined;
}

function extractLocalClockTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function isRunningFitSport(sport?: string, subSport?: string): boolean {
  const s = normalizeText(`${sport || ''} ${subSport || ''}`);
  if (!s) return true; // Generic / missing sport defaults to accepting
  if (/\b(run|running|corrida|trail|treadmill|track|virtual_activity|street|indoor_running)\b/.test(s)) {
    return true;
  }
  if (/\b(cycl|bike|bik|swim|walk|hik|row|kayak|yoga|strength|fitness|golf|ski|snowboard|tennis|padel|soccer)\b/.test(s)) {
    return false;
  }
  return true;
}

function inferGarminWorkoutType(
  title: string,
  subSport: string,
  distanceKm: number,
  lapCount: number
): StravaWorkoutType {
  const combined = normalizeText(`${title} ${subSport}`);
  if (/\b(trail|trilha|montanha|serra|morro|skyrun|mountain)\b/.test(combined)) return 'Trail';
  if (/\b(prova|race|maratona|oficial)\b/.test(combined)) return 'Prova';
  if (/\b(interval|tiro|track|pista|fartlek|hiit)\b/.test(combined) || (lapCount >= 6 && distanceKm < 14)) {
    return 'Intervalado';
  }
  if (/\b(tempo|threshold|limiar|ritmo|progression)\b/.test(combined)) return 'Ritmo';
  if (distanceKm >= 15) return 'Longão';
  if (/\b(easy|recovery|leve|regenerat|trote|jog)\b/.test(combined)) return 'Leve';
  return 'Treino';
}

function readNum(obj: Record<string, unknown>, key: string): number {
  const v = Number(obj[key]);
  return Number.isFinite(v) ? v : NaN;
}

export async function parseGarminFit(
  buffer: ArrayBuffer,
  fileName = ''
): Promise<StravaImportResult> {
  const parser = new FitParser({
    force: true,
    mode: 'list',
    lengthUnit: 'm',
    speedUnit: 'm/s',
    temperatureUnit: 'celsius',
  });

  const parsed = (await parser.parseAsync(buffer)) as unknown as Record<string, unknown>;
  const sessions = Array.isArray(parsed['sessions'])
    ? (parsed['sessions'] as Array<Record<string, unknown>>)
    : [];
  const allLaps = Array.isArray(parsed['laps'])
    ? (parsed['laps'] as Array<Record<string, unknown>>)
    : [];
  const records = Array.isArray(parsed['records'])
    ? (parsed['records'] as Array<Record<string, unknown>>)
    : [];

  const runs: ImportedRun[] = [];
  let skippedNonRun = 0;
  let skippedInvalid = 0;

  // Build route points from records once (filtered to valid lat/lng bounds)
  const routePoints: Array<{ lat: number; lng: number }> = [];
  let recHrSum = 0;
  let recHrCount = 0;
  let recHrMax = 0;
  let recCadSum = 0;
  let recCadCount = 0;
  let recCadMax = 0;
  let recWattsSum = 0;
  let recWattsCount = 0;
  let recEleGainM = 0;
  let lastRecEleM: number | null = null;
  let recTempSum = 0;
  let recTempCount = 0;

  for (const rec of records) {
    const lat = readNum(rec, 'position_lat');
    const lng = readNum(rec, 'position_long');
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(lat === 0 && lng === 0)
    ) {
      routePoints.push({ lat, lng });
    }

    const hr = readNum(rec, 'heart_rate');
    if (Number.isFinite(hr) && hr >= 60 && hr <= 240) {
      recHrSum += hr;
      recHrCount++;
      if (hr > recHrMax) recHrMax = hr;
    }

    const cadRaw = Number.isFinite(readNum(rec, 'cadence'))
      ? readNum(rec, 'cadence')
      : readNum(rec, 'running_cadence');
    const fracCad = readNum(rec, 'fractional_cadence');
    const combinedCad = Number.isFinite(cadRaw)
      ? cadRaw + (Number.isFinite(fracCad) ? fracCad : 0)
      : NaN;
    const spm = normalizeSpm(combinedCad);
    if (spm !== undefined) {
      recCadSum += spm;
      recCadCount++;
      if (spm > recCadMax) recCadMax = spm;
    }

    const watts = readNum(rec, 'power');
    if (Number.isFinite(watts) && watts >= 40 && watts <= 1000) {
      recWattsSum += watts;
      recWattsCount++;
    }

    const alt = Number.isFinite(readNum(rec, 'enhanced_altitude'))
      ? readNum(rec, 'enhanced_altitude')
      : readNum(rec, 'altitude');
    if (Number.isFinite(alt) && alt > -500 && alt < 9000) {
      if (lastRecEleM === null) {
        lastRecEleM = alt;
      } else {
        const diff = alt - lastRecEleM;
        if (diff >= 2) {
          recEleGainM += diff;
          lastRecEleM = alt;
        } else if (diff <= -2) {
          lastRecEleM = alt;
        }
      }
    }

    const temp = readNum(rec, 'temperature');
    if (Number.isFinite(temp) && temp >= -20 && temp <= 60) {
      recTempSum += temp;
      recTempCount++;
    }
  }

  const encodedPolyline = routePoints.length >= 2 ? encodePolyline(routePoints) : undefined;
  const cleanFileName = fileName.replace(/\.fit$/i, '').trim();

  const buildLaps = (sourceLaps: Array<Record<string, unknown>>): ImportedLap[] => {
    const out: ImportedLap[] = [];
    for (const lap of sourceLaps.slice(0, 200)) {
      const distM = readNum(lap, 'total_distance');
      const timerS = Number.isFinite(readNum(lap, 'total_timer_time'))
        ? readNum(lap, 'total_timer_time')
        : readNum(lap, 'total_elapsed_time');
      if (!Number.isFinite(distM) || distM < 50 || !Number.isFinite(timerS) || timerS < 5) {
        continue;
      }
      const distanceKm = Math.round((distM / 1000) * 100) / 100;
      const timeSeconds = Math.round(timerS);
      const paceSeconds = timeSeconds / distanceKm;
      if (paceSeconds >= 100 && paceSeconds <= 2400) {
        out.push({ distanceKm, timeSeconds, paceSeconds });
      }
    }
    return out;
  };

  if (sessions.length > 0) {
    const isSingleSession = sessions.length === 1;
    const parsedLaps = isSingleSession ? buildLaps(allLaps) : [];

    for (const session of sessions) {
      const sport = typeof session['sport'] === 'string' ? session['sport'] : '';
      const subSport = typeof session['sub_sport'] === 'string' ? session['sub_sport'] : '';
      if (!isRunningFitSport(sport, subSport)) {
        skippedNonRun++;
        continue;
      }

      const distM = readNum(session, 'total_distance');
      const timerS = Number.isFinite(readNum(session, 'total_timer_time'))
        ? readNum(session, 'total_timer_time')
        : readNum(session, 'total_elapsed_time');
      const distanceKm = Math.round((distM / 1000) * 100) / 100;
      const timeSeconds = Math.round(timerS);

      if (!Number.isFinite(distanceKm) || distanceKm <= 0.1 || !Number.isFinite(timeSeconds) || timeSeconds <= 0) {
        skippedInvalid++;
        continue;
      }

      const paceSeconds = timeSeconds / distanceKm;
      if (paceSeconds < 120 || paceSeconds > 1800) {
        skippedInvalid++;
        continue;
      }

      const rawStart = session['start_time'] ?? session['timestamp'];
      const startDate =
        rawStart instanceof Date
          ? rawStart
          : typeof rawStart === 'string' || typeof rawStart === 'number'
            ? new Date(rawStart)
            : null;
      const validStart = startDate && !isNaN(startDate.getTime()) ? startDate : null;
      const dateStr = validStart ? formatDateFromObj(validStart) : getLocalToday();
      const startTime = validStart ? extractLocalClockTime(validStart) : undefined;

      const eleRaw = readNum(session, 'total_ascent');
      const elevationGain =
        Number.isFinite(eleRaw) && eleRaw >= 0 && eleRaw <= 15000
          ? Math.round(eleRaw)
          : isSingleSession && Math.round(recEleGainM) > 0 && Math.round(recEleGainM) <= 15000
            ? Math.round(recEleGainM)
            : undefined;

      const avgHrRaw = readNum(session, 'avg_heart_rate');
      const avgHr =
        Number.isFinite(avgHrRaw) && avgHrRaw >= 60 && avgHrRaw <= 230
          ? Math.round(avgHrRaw)
          : isSingleSession && recHrCount > 0
            ? Math.round(recHrSum / recHrCount)
            : undefined;

      const maxHrRaw = readNum(session, 'max_heart_rate');
      let maxHr =
        Number.isFinite(maxHrRaw) && maxHrRaw >= 70 && maxHrRaw <= 240
          ? Math.round(maxHrRaw)
          : isSingleSession && recHrMax >= 70
            ? Math.round(recHrMax)
            : undefined;
      if (avgHr !== undefined && maxHr !== undefined && maxHr < avgHr) {
        maxHr = avgHr;
      }

      const avgCadRaw = Number.isFinite(readNum(session, 'avg_running_cadence'))
        ? readNum(session, 'avg_running_cadence')
        : readNum(session, 'avg_cadence');
      const avgCadence =
        normalizeSpm(avgCadRaw) ??
        (isSingleSession && recCadCount > 0 ? Math.round(recCadSum / recCadCount) : undefined);

      const maxCadRaw = Number.isFinite(readNum(session, 'max_running_cadence'))
        ? readNum(session, 'max_running_cadence')
        : readNum(session, 'max_cadence');
      let maxCadence =
        normalizeSpm(maxCadRaw) ??
        (isSingleSession && recCadMax >= 80 ? Math.round(recCadMax) : undefined);
      if (avgCadence !== undefined && maxCadence !== undefined && maxCadence < avgCadence) {
        maxCadence = avgCadence;
      }

      const avgWattsRaw = readNum(session, 'avg_power');
      const avgWatts =
        Number.isFinite(avgWattsRaw) && avgWattsRaw >= 40 && avgWattsRaw <= 1000
          ? Math.round(avgWattsRaw)
          : isSingleSession && recWattsCount > 0
            ? Math.round(recWattsSum / recWattsCount)
            : undefined;

      const avgTempRaw = readNum(session, 'avg_temperature');
      const temperature =
        Number.isFinite(avgTempRaw) && avgTempRaw >= -20 && avgTempRaw <= 60
          ? Math.round(avgTempRaw * 10) / 10
          : isSingleSession && recTempCount > 0
            ? Math.round((recTempSum / recTempCount) * 10) / 10
            : undefined;

      const title = cleanFileName ? `Garmin · ${cleanFileName}` : 'Importado do Garmin (.FIT)';
      const id = `garmin-fit-${dateStr}-${Math.round(distanceKm * 100)}-${timeSeconds}`;

      runs.push({
        id,
        date: dateStr,
        ...(startTime ? { startTime } : {}),
        distance: distanceKm,
        timeSeconds,
        paceSeconds,
        type: inferGarminWorkoutType(title, subSport, distanceKm, parsedLaps.length),
        notes: title,
        ...(elevationGain !== undefined ? { elevationGain } : {}),
        ...(temperature !== undefined ? { temperature } : {}),
        ...(avgHr !== undefined ? { avgHr } : {}),
        ...(maxHr !== undefined ? { maxHr } : {}),
        ...(avgCadence !== undefined ? { avgCadence } : {}),
        ...(maxCadence !== undefined ? { maxCadence } : {}),
        ...(avgWatts !== undefined ? { avgWatts } : {}),
        ...(parsedLaps.length >= 2 ? { laps: parsedLaps } : {}),
        ...(isSingleSession && encodedPolyline ? { summaryPolyline: encodedPolyline } : {}),
        source: 'strava_file',
      });
    }
  } else if (records.length >= 2) {
    // Fallback: rebuild run summary directly from records when session message is absent
    const lastRec = records[records.length - 1];
    const firstRec = records[0];
    let totalDistM = readNum(lastRec, 'distance');
    if (!Number.isFinite(totalDistM) || totalDistM <= 0) {
      totalDistM = 0;
      for (let i = 1; i < routePoints.length; i++) {
        totalDistM += haversineMeters(
          routePoints[i - 1].lat,
          routePoints[i - 1].lng,
          routePoints[i].lat,
          routePoints[i].lng
        );
      }
    }
    const t0 = firstRec['timestamp'] instanceof Date ? firstRec['timestamp'].getTime() : NaN;
    const t1 = lastRec['timestamp'] instanceof Date ? lastRec['timestamp'].getTime() : NaN;
    const timeSeconds = Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0 ? Math.round((t1 - t0) / 1000) : 0;
    const distanceKm = Math.round((totalDistM / 1000) * 100) / 100;
    if (distanceKm > 0.1 && timeSeconds > 0) {
      const paceSeconds = timeSeconds / distanceKm;
      if (paceSeconds >= 120 && paceSeconds <= 1800) {
        const startDate = Number.isFinite(t0) ? new Date(t0) : null;
        const dateStr = startDate ? formatDateFromObj(startDate) : getLocalToday();
        const startTime = startDate ? extractLocalClockTime(startDate) : undefined;
        const title = cleanFileName ? `Garmin · ${cleanFileName}` : 'Importado do Garmin (.FIT)';
        runs.push({
          id: `garmin-fit-${dateStr}-${Math.round(distanceKm * 100)}-${timeSeconds}`,
          date: dateStr,
          ...(startTime ? { startTime } : {}),
          distance: distanceKm,
          timeSeconds,
          paceSeconds,
          type: inferGarminWorkoutType(title, '', distanceKm, 0),
          notes: title,
          ...(Math.round(recEleGainM) > 0 && Math.round(recEleGainM) <= 15000 ? { elevationGain: Math.round(recEleGainM) } : {}),
          ...(recHrCount > 0 ? { avgHr: Math.round(recHrSum / recHrCount) } : {}),
          ...(recHrMax >= 70 ? { maxHr: Math.round(recHrMax) } : {}),
          ...(recCadCount > 0 ? { avgCadence: Math.round(recCadSum / recCadCount) } : {}),
          ...(recCadMax >= 80 ? { maxCadence: Math.round(recCadMax) } : {}),
          ...(recWattsCount > 0 ? { avgWatts: Math.round(recWattsSum / recWattsCount) } : {}),
          ...(encodedPolyline ? { summaryPolyline: encodedPolyline } : {}),
          source: 'strava_file',
        });
      } else {
        skippedInvalid++;
      }
    } else {
      skippedInvalid++;
    }
  } else {
    skippedInvalid++;
  }

  return { runs, skippedNonRun, skippedInvalid, format: 'fit' };
}

function getTagNumber(parent: Element, names: string[]): number {
  for (const name of names) {
    const el = parent.getElementsByTagName(name)[0];
    if (el?.textContent) {
      const val = parseFloat(el.textContent.trim());
      if (Number.isFinite(val)) return val;
    }
  }
  return NaN;
}

export function parseGarminTcx(xmlText: string, fileName = ''): StravaImportResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  if (doc.querySelector('parsererror')) {
    return { runs: [], skippedNonRun: 0, skippedInvalid: 1, format: 'tcx' };
  }

  const activities = Array.from(doc.getElementsByTagName('Activity'));
  const runs: ImportedRun[] = [];
  let skippedNonRun = 0;
  let skippedInvalid = 0;
  const cleanFileName = fileName.replace(/\.tcx$/i, '').trim();

  for (const act of activities) {
    const sportAttr = act.getAttribute('Sport') || '';
    if (sportAttr && !isRunningFitSport(sportAttr)) {
      skippedNonRun++;
      continue;
    }

    const lapEls = Array.from(act.getElementsByTagName('Lap'));
    if (lapEls.length === 0) {
      skippedInvalid++;
      continue;
    }

    let totalDistM = 0;
    let totalTimeSec = 0;
    let hrSum = 0;
    let hrCount = 0;
    let hrMax = 0;
    let cadSum = 0;
    let cadCount = 0;
    let cadMax = 0;
    let wattsSum = 0;
    let wattsCount = 0;
    let elevationGainM = 0;
    let refEleM: number | null = null;
    const routePoints: Array<{ lat: number; lng: number }> = [];
    const parsedLaps: ImportedLap[] = [];

    const idText = act.getElementsByTagName('Id')[0]?.textContent?.trim() || '';
    const firstLapStart = lapEls[0]?.getAttribute('StartTime')?.trim() || '';
    const startRaw = firstLapStart || idText;
    const parsedStart = startRaw ? new Date(startRaw) : null;
    const validStart = parsedStart && !isNaN(parsedStart.getTime()) ? parsedStart : null;
    const dateStr = validStart ? formatDateFromObj(validStart) : getLocalToday();
    const startTime = validStart ? extractLocalClockTime(validStart) : undefined;

    for (const lap of lapEls) {
      const lapDistM = getTagNumber(lap, ['DistanceMeters']);
      const lapTimeS = getTagNumber(lap, ['TotalTimeSeconds']);
      if (Number.isFinite(lapDistM) && lapDistM > 0) totalDistM += lapDistM;
      if (Number.isFinite(lapTimeS) && lapTimeS > 0) totalTimeSec += lapTimeS;

      if (Number.isFinite(lapDistM) && lapDistM >= 50 && Number.isFinite(lapTimeS) && lapTimeS >= 5) {
        const dKm = Math.round((lapDistM / 1000) * 100) / 100;
        const tSec = Math.round(lapTimeS);
        const pSec = tSec / dKm;
        if (pSec >= 100 && pSec <= 2400) {
          parsedLaps.push({ distanceKm: dKm, timeSeconds: tSec, paceSeconds: pSec });
        }
      }

      const tps = Array.from(lap.getElementsByTagName('Trackpoint'));
      for (const tp of tps) {
        const lat = getTagNumber(tp, ['LatitudeDegrees']);
        const lng = getTagNumber(tp, ['LongitudeDegrees']);
        if (
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180 &&
          !(lat === 0 && lng === 0)
        ) {
          routePoints.push({ lat, lng });
        }

        const alt = getTagNumber(tp, ['AltitudeMeters']);
        if (Number.isFinite(alt) && alt > -500 && alt < 9000) {
          if (refEleM === null) {
            refEleM = alt;
          } else {
            const diff = alt - refEleM;
            if (diff >= 2) {
              elevationGainM += diff;
              refEleM = alt;
            } else if (diff <= -2) {
              refEleM = alt;
            }
          }
        }

        const hrEl = tp.getElementsByTagName('HeartRateBpm')[0];
        const hrVal = hrEl ? getTagNumber(hrEl, ['Value']) : NaN;
        if (Number.isFinite(hrVal) && hrVal >= 60 && hrVal <= 240) {
          hrSum += hrVal;
          hrCount++;
          if (hrVal > hrMax) hrMax = hrVal;
        }

        const cadVal = getTagNumber(tp, ['RunCadence', 'ns3:RunCadence', 'Cadence']);
        const spm = normalizeSpm(cadVal);
        if (spm !== undefined) {
          cadSum += spm;
          cadCount++;
          if (spm > cadMax) cadMax = spm;
        }

        const wattsVal = getTagNumber(tp, ['Watts', 'ns3:Watts', 'Power', 'ns3:Power']);
        if (Number.isFinite(wattsVal) && wattsVal >= 40 && wattsVal <= 1000) {
          wattsSum += wattsVal;
          wattsCount++;
        }
      }
    }

    const distanceKm = Math.round((totalDistM / 1000) * 100) / 100;
    const timeSeconds = Math.round(totalTimeSec);
    if (distanceKm <= 0.1 || timeSeconds <= 0) {
      skippedInvalid++;
      continue;
    }

    const paceSeconds = timeSeconds / distanceKm;
    if (paceSeconds < 120 || paceSeconds > 1800) {
      skippedInvalid++;
      continue;
    }

    const notesEl = act.getElementsByTagName('Notes')[0];
    const notesText = notesEl?.textContent?.trim() || '';
    const title = notesText || (cleanFileName ? `Garmin · ${cleanFileName}` : 'Importado do Garmin (.TCX)');
    const roundedEle = Math.round(elevationGainM);
    const encodedPolyline = routePoints.length >= 2 ? encodePolyline(routePoints) : undefined;

    runs.push({
      id: `garmin-tcx-${dateStr}-${Math.round(distanceKm * 100)}-${timeSeconds}`,
      date: dateStr,
      ...(startTime ? { startTime } : {}),
      distance: distanceKm,
      timeSeconds,
      paceSeconds,
      type: inferGarminWorkoutType(title, '', distanceKm, parsedLaps.length),
      notes: title,
      ...(roundedEle > 0 && roundedEle <= 15000 ? { elevationGain: roundedEle } : {}),
      ...(hrCount > 0 ? { avgHr: Math.round(hrSum / hrCount) } : {}),
      ...(hrMax >= 70 ? { maxHr: Math.round(hrMax) } : {}),
      ...(cadCount > 0 ? { avgCadence: Math.round(cadSum / cadCount) } : {}),
      ...(cadMax >= 80 ? { maxCadence: Math.round(cadMax) } : {}),
      ...(wattsCount > 0 ? { avgWatts: Math.round(wattsSum / wattsCount) } : {}),
      ...(parsedLaps.length >= 2 ? { laps: parsedLaps } : {}),
      ...(encodedPolyline ? { summaryPolyline: encodedPolyline } : {}),
      source: 'strava_file',
    });
  }

  return { runs, skippedNonRun, skippedInvalid, format: 'tcx' };
}
