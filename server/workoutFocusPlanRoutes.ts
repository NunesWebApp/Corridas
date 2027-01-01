/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import {
  buildRecentHistoryCalibration,
  formatDurationSimple,
  formatPaceMinKmSimple,
  type CalibrationRunInput,
} from './trainingHistorySummary.ts';

export interface WorkoutFocusPlanResponse {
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

function isSameOrigin(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true;
  return isAllowedRequestOrigin(origin, req);
}

function sanitizeIncomingRun(raw: unknown): CalibrationRunInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date.trim())
    ? r.date.trim()
    : new Date().toISOString().slice(0, 10);
  const distance = Number(r.distance);
  const timeSeconds = Number(r.timeSeconds);
  if (!Number.isFinite(distance) || distance <= 0 || distance > 300) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || timeSeconds > 604800) return null;
  const paceSeconds = Number.isFinite(Number(r.paceSeconds)) && Number(r.paceSeconds) > 0
    ? Number(r.paceSeconds)
    : timeSeconds / distance;
  return {
    id: typeof r.id === 'string' ? r.id.slice(0, 100) : undefined,
    date,
    startTime: typeof r.startTime === 'string' ? r.startTime.slice(0, 5) : undefined,
    distance: Math.round(distance * 100) / 100,
    timeSeconds: Math.round(timeSeconds),
    paceSeconds,
    type: typeof r.type === 'string' && r.type.trim() ? r.type.trim().slice(0, 30) : 'Treino',
    elevationGain:
      r.elevationGain !== undefined && r.elevationGain !== null && Number.isFinite(Number(r.elevationGain))
        ? Math.max(0, Math.round(Number(r.elevationGain)))
        : undefined,
    avgHr:
      r.avgHr !== undefined && r.avgHr !== null && Number.isFinite(Number(r.avgHr))
        ? Math.round(Number(r.avgHr))
        : undefined,
    maxHr:
      r.maxHr !== undefined && r.maxHr !== null && Number.isFinite(Number(r.maxHr))
        ? Math.round(Number(r.maxHr))
        : undefined,
    notes: typeof r.notes === 'string' ? r.notes.trim().slice(0, 400) : undefined,
  };
}

function buildFallbackWorkoutFocusPlan(
  run: CalibrationRunInput,
  focusMode: 'trail' | 'run',
  history: ReturnType<typeof buildRecentHistoryCalibration>
): WorkoutFocusPlanResponse {
  const basePace = run.paceSeconds > 0 ? run.paceSeconds : 360;
  const dPlus = run.elevationGain || 0;
  const dPlusPerKm = run.distance > 0 ? Math.round(dPlus / run.distance) : 0;
  const weeklyBaseKm = Math.max(
    Math.round(run.distance * 2.5 * 10) / 10,
    history.weeklyAvgKm30d || history.weeklyAvgKm60d || 15
  );

  if (focusMode === 'trail') {
    const targetLongDist = Math.round(Math.min(Math.max(run.distance * 1.1, 8), Math.max(run.distance + 4, weeklyBaseKm * 0.45)) * 10) / 10;
    const targetLongDPlus = Math.max(150, Math.round((dPlus || run.distance * 25) * 1.15));
    return {
      title: `Instrução & Microciclo Trail — Base ${run.distance.toFixed(1)} km`,
      focusMode: 'trail',
      summary: `Análise específica para evoluir a partir do treino de ${run.distance.toFixed(2)} km (${formatDurationSimple(run.timeSeconds)}${dPlus > 0 ? `, +${dPlus}m D+` : ''}) com foco em eficiência de subida, controle de descida técnica e tempo sob tensão.`,
      calibrationNote:
        history.runs60d > 0
          ? `Calibrado com seu histórico real de 30–60 dias (${history.weeklyAvgKm30d} km/sem nos últimos 30d e +${history.dPlus60d}m D+ acumulados em 60d) para progressão segura sem sobrecarga.`
          : 'Calibrado com progressão conservadora baseada nos dados deste treino para proteger tendões e articulações.',
      keyMetrics: [
        { label: 'Treino Base', value: `${run.distance.toFixed(2)} km` },
        { label: 'D+ do Treino', value: dPlus > 0 ? `+${dPlus}m (${dPlusPerKm} m/km)` : 'Terreno plano' },
        { label: 'Média 30d', value: `${history.weeklyAvgKm30d} km/sem` },
        { label: 'D+ Alvo Microciclo', value: `+${Math.round(targetLongDPlus * 1.6)}m` },
      ],
      technicalInstructions: [
        'Subidas (>8% inclinação): troque para Power Hiking (caminhada rápida com mãos apoiadas na parte superior das coxas) mantendo cadência curta e respiração controlada em Z2–Z3.',
        'Cadência em subida: reduza a amplitude da passada e mantenha entre 168–176 passos/min em trechos corridáveis para preservar panturrilhas e posterior.',
        'Descida técnica: incline levemente o tronco à frente (sem travar no calcanhar), olhos 3–5 metros adiante escolhendo o próximo ponto de apoio e braços abertos para equilíbrio.',
        'Tempo sob tensão: priorize duração contínua em esforço aeróbico (Z2) em vez de perseguir pace de asfalto; hidrate 400–600 ml/h e reponha carboidrato em treinos acima de 60 min.',
      ],
      microcycle: [
        {
          day: 'Dia 1 · Regenerativo & Mobilidade',
          title: 'Soltura Aeróbica + Estabilidade de Tornozelo',
          target: 'Esforço Z1–Z2 (confortável)',
          durationOrDistance: `${Math.max(4, Math.round(run.distance * 0.55))} km`,
          notes: 'Rodagem leve em terreno macio/estradão + 12 min de exercícios unilaterais de tornozelo e quadril.',
        },
        {
          day: 'Dia 2 · Força Específica de Subida',
          title: 'Repetições em Ladeira / Cadência',
          target: 'Esforço Z3–Z4 na subida / trote leve na descida',
          durationOrDistance: `6x 2 min subida (+${Math.max(120, Math.round(targetLongDPlus * 0.45))}m D+)`,
          notes: 'Aquecimento 12 min leve + 6 repetições fortes em inclinação de 6% a 10% focando cadência alta e postura ereta.',
        },
        {
          day: 'Dia 3 · Fortalecimento Excêntrico',
          title: 'Blindagem para Descidas Técnicas',
          target: 'Força controlada (30–40 min)',
          durationOrDistance: '3 séries funcionais',
          notes: 'Avanço búlgaro lento na fase excêntrica, step-down controlado, panturrilha unilateral e core anti-rotação.',
        },
        {
          day: 'Dia 4 · Longão Trail (Tempo sob Tensão)',
          title: 'Simulado de Trilha Progressivo',
          target: 'FC Z2 constante (Power Hiking nas rampas)',
          durationOrDistance: `${targetLongDist} km · +${targetLongDPlus}m D+`,
          notes: 'Pratique alimentação a cada 35–40 min e execute descidas com passadas curtas e rápidas sem freadas bruscas.',
        },
      ],
      generatedAt: new Date().toISOString(),
      source: 'local',
    };
  }

  // Run focus mode
  const z2Pace = formatPaceMinKmSimple(basePace * 1.12);
  const z3Pace = formatPaceMinKmSimple(basePace * 1.0);
  const z4Pace = formatPaceMinKmSimple(basePace * 0.93);
  const z5Pace = formatPaceMinKmSimple(basePace * 0.87);

  return {
    title: `Instrução & Microciclo Run — Base ${run.distance.toFixed(1)} km`,
    focusMode: 'run',
    summary: `Plano técnico de corrida de rua construído a partir do seu treino de ${run.distance.toFixed(2)} km em ${formatPaceMinKmSimple(basePace)}, focado em controle de parciais, limiar anaeróbico e economia de corrida.`,
    calibrationNote:
      history.runs60d > 0
        ? `Calibrado com seu histórico real de 30–60 dias (${history.km30d} km nos últimos 30d · média ${history.weeklyAvgKm30d} km/sem) para manter consistência e prevenir lesões.`
        : 'Calibrado diretamente pelo ritmo do treino selecionado com progressão segura.',
    keyMetrics: [
      { label: 'Treino Base', value: `${run.distance.toFixed(2)} km` },
      { label: 'Pace Base', value: formatPaceMinKmSimple(basePace) },
      { label: 'Z2 Rodagem', value: z2Pace },
      { label: 'Z4 Limiar', value: z4Pace },
    ],
    technicalInstructions: [
      `Zonas de Pace calibradas: Z2 Aeróbico (${z2Pace}) | Z3 Tempo Contínuo (${z3Pace}) | Z4 Limiar (${z4Pace}) | Z5 Tiros Curtos (${z5Pace}).`,
      'Controle de parciais (Split Negativo): inicie o primeiro 1–2 km 8 a 12 s/km mais leve que o pace-alvo para estabilizar frequência cardíaca antes de acelerar na segunda metade.',
      'Economia de corrida: busque cadência fluida próxima de 174–182 spm, aterrissagem sob o centro de massa e ombros relaxados.',
      'Recuperação ativa: nos treinos intervalados, respeite o trote ou caminhada de intervalo para garantir qualidade mecânica em todas as repetições.',
    ],
    microcycle: [
      {
        day: 'Dia 1 · Base Aeróbica (Z2)',
        title: 'Rodagem Leve Controlada',
        target: `Pace ${z2Pace} (Z2)`,
        durationOrDistance: `${Math.max(4, Math.round(run.distance * 0.7 * 10) / 10)} km`,
        notes: 'Mantenha respiração nasal/conversa fácil; termine com 4 acelerações soltas de 80m para ativação neuromuscular.',
      },
      {
        day: 'Dia 2 · Qualidade / Intervalado (Z4–Z5)',
        title: 'Tiros com Controle de Parciais',
        target: `Tiros a ${z5Pace} · Rec. trote leve`,
        durationOrDistance: `2 km aquec. + 5x 800m + 1,5 km desaq.`,
        notes: 'Busque consistência de tempo entre o 1º e o último tiro (variação máxima de 3 segundos por repetição).',
      },
      {
        day: 'Dia 3 · Limiar / Ritmo Sustentado (Z4)',
        title: 'Bloco de Tempo Run Progressivo',
        target: `Bloco principal a ${z4Pace} (Z4)`,
        durationOrDistance: `${Math.max(5, Math.round(run.distance * 0.85 * 10) / 10)} km`,
        notes: '15 min aquecimento em Z2 + bloco central em ritmo firme controlado + 10 min de soltura em Z1–Z2.',
      },
      {
        day: 'Dia 4 · Longão com Split Negativo',
        title: 'Resistência Aeróbica Progressiva',
        target: `Primeiros 70% em ${z2Pace}, final em ${z3Pace}`,
        durationOrDistance: `${Math.round(Math.min(Math.max(run.distance * 1.15, 7), Math.max(run.distance + 4, weeklyBaseKm * 0.45)) * 10) / 10} km`,
        notes: 'Segure o ritmo no início e só encaixe o pace mais firme no terço final se a postura e a FC estiverem estáveis.',
      },
    ],
    generatedAt: new Date().toISOString(),
    source: 'local',
  };
}

export function registerWorkoutFocusPlanRoutes(app: Express): void {
  let aiClient: GoogleGenAI | null = null;
  const getAiClient = (key: string): GoogleGenAI => {
    if (!aiClient) {
      aiClient = new GoogleGenAI({ apiKey: key });
    }
    return aiClient;
  };

  app.post('/api/generate-workout-plan', async (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const focusMode: 'trail' | 'run' = body.focusMode === 'trail' ? 'trail' : 'run';
      const targetRun = sanitizeIncomingRun(body.run);
      if (!targetRun) {
        return res.status(400).json({ error: 'Dados do treino selecionado inválidos.' });
      }

      const rawHistory = Array.isArray(body.runs) ? body.runs : [];
      const historyRuns: CalibrationRunInput[] = [];
      for (const item of rawHistory.slice(0, 300)) {
        const clean = sanitizeIncomingRun(item);
        if (clean) historyRuns.push(clean);
      }
      historyRuns.sort((a, b) => b.date.localeCompare(a.date));

      const calibration = buildRecentHistoryCalibration(historyRuns);
      const apiKey = process.env['GEMINI_API_KEY'];
      const hasValidKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.trim().length > 10);

      if (!hasValidKey) {
        return res.json(buildFallbackWorkoutFocusPlan(targetRun, focusMode, calibration));
      }

      const focusDirective =
        focusMode === 'trail'
          ? `FOCO TRAIL RUNNING (MONTANHA/TRILHA):
- Priorize progressão de altimetria (D+), cadência de subida e Power Hiking em inclinações acentuadas (>8%).
- Inclua técnica prática de descida técnica (olhar à frente, passadas curtas, absorção excêntrica sem travar o calcanhar).
- Calibre esforço por tempo sob tensão e zonas de FC/esforço percebido, não apenas pace de asfalto.`
          : `FOCO CORRIDA DE RUA (RUN):
- Defina claramente zonas de pace Z1 a Z5 derivadas do treino selecionado e do histórico real.
- Inclua orientações objetivas de treinos intervalados/limiar (Z4/Z5) e controle de parciais (split negativo).
- Prescreva cadência eficiente, aquecimento e desaquecimento adequados.`;

      const systemInstruction = `Você é um treinador de corrida de rua e trail running de elite, especialista em fisiologia do esporte e prevenção de lesões.
Gere instruções técnicas personalizadas e um microciclo focado (4 sessões estratégicas) a partir de UM treino específico selecionado pelo atleta, calibrado obrigatoriamente pelo histórico real unificado dos últimos 30 a 60 dias.
Escreva tudo em Português do Brasil (pt-BR), de forma clara, objetiva e aplicável. Responda estritamente no schema JSON solicitado.`;

      const promptInput = `TREINO SELECIONADO PELO ATLETA:
- Data: ${targetRun.date}${targetRun.startTime ? ` às ${targetRun.startTime}` : ''}
- Categoria atual: ${targetRun.type}
- Distância: ${targetRun.distance} km
- Tempo total: ${formatDurationSimple(targetRun.timeSeconds)}
- Pace médio: ${formatPaceMinKmSimple(targetRun.paceSeconds)}
${targetRun.elevationGain ? `- Altimetria acumulada (D+): +${targetRun.elevationGain} m (${Math.round(targetRun.elevationGain / Math.max(0.1, targetRun.distance))} m/km)` : '- Altimetria (D+): não informada / plano'}
${targetRun.avgHr ? `- Frequência cardíaca média: ${targetRun.avgHr} bpm${targetRun.maxHr ? ` (máx ${targetRun.maxHr} bpm)` : ''}` : ''}
${targetRun.notes ? `- Observações do atleta: ${targetRun.notes}` : ''}

${calibration.promptBlock}

${focusDirective}`;

      try {
        const interaction = await getAiClient(apiKey!).interactions.create({
          model: 'gemini-helium',
          input: promptInput,
          system_instruction: systemInstruction,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                calibrationNote: { type: 'string' },
                keyMetrics: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' },
                      value: { type: 'string' },
                    },
                    required: ['label', 'value'],
                  },
                },
                technicalInstructions: {
                  type: 'array',
                  items: { type: 'string' },
                },
                microcycle: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      day: { type: 'string' },
                      title: { type: 'string' },
                      target: { type: 'string' },
                      durationOrDistance: { type: 'string' },
                      notes: { type: 'string' },
                    },
                    required: ['day', 'title', 'target', 'durationOrDistance', 'notes'],
                  },
                },
              },
              required: [
                'title',
                'summary',
                'calibrationNote',
                'keyMetrics',
                'technicalInstructions',
                'microcycle',
              ],
            },
          },
        });

        const rawText = interaction.output_text?.trim() || '';
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/, '')
          .replace(/\s*```$/, '');
        const parsed = JSON.parse(cleaned || '{}');

        if (
          parsed &&
          typeof parsed.title === 'string' &&
          Array.isArray(parsed.microcycle) &&
          parsed.microcycle.length > 0
        ) {
          const responsePayload: WorkoutFocusPlanResponse = {
            title: parsed.title.trim(),
            focusMode,
            summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
            calibrationNote:
              typeof parsed.calibrationNote === 'string' ? parsed.calibrationNote.trim() : '',
            keyMetrics: Array.isArray(parsed.keyMetrics)
              ? parsed.keyMetrics.slice(0, 6).map((m: Record<string, unknown>) => ({
                  label: String(m?.label || '').slice(0, 40),
                  value: String(m?.value || '').slice(0, 40),
                }))
              : [],
            technicalInstructions: Array.isArray(parsed.technicalInstructions)
              ? parsed.technicalInstructions
                  .slice(0, 8)
                  .map((s: unknown) => String(s || '').trim())
                  .filter(Boolean)
              : [],
            microcycle: parsed.microcycle.slice(0, 7).map((item: Record<string, unknown>, idx: number) => ({
              day: String(item?.day || `Dia ${idx + 1}`).trim(),
              title: String(item?.title || 'Treino').trim(),
              target: String(item?.target || '').trim(),
              durationOrDistance: String(item?.durationOrDistance || '').trim(),
              notes: String(item?.notes || '').trim(),
            })),
            generatedAt: new Date().toISOString(),
            source: 'gemini',
          };
          return res.json(responsePayload);
        }
      } catch (aiErr) {
        console.warn(
          'Single-workout AI plan failed, using local fallback:',
          aiErr instanceof Error ? aiErr.message : aiErr
        );
      }

      return res.json(buildFallbackWorkoutFocusPlan(targetRun, focusMode, calibration));
    } catch (err) {
      console.error('Error generating workout focus plan:', err);
      return res.status(500).json({ error: 'Não foi possível gerar a instrução para este treino.' });
    }
  });
}
