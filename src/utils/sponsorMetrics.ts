/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from '../lib/firebase';
import { trackEvent } from './analytics';
import { getOrCreateInstallationId } from './offlineSync';
import { DEVELOPER_CONTACT } from '../data/sponsors';

export type SponsorEventType = 'impression' | 'click' | 'contact_open' | 'about_open';
export type SponsorPlacement = 'meu_diario' | 'treinador_ia' | 'feed';
export type SponsorChannel =
  | 'site'
  | 'whatsapp'
  | 'phone'
  | 'instagram'
  | 'email'
  | 'about'
  | 'contact'
  | 'card';

export interface TrackSponsorParams {
  sponsorId: string;
  sponsorName: string;
  eventType: SponsorEventType;
  placement: SponsorPlacement;
  channel?: SponsorChannel;
}

export interface SponsorChannelBreakdown {
  whatsapp: number;
  instagram: number;
  site: number;
  phone: number;
  email: number;
  about: number;
  contact: number;
  card: number;
}

export interface SponsorMonthlyItem {
  sponsorId: string;
  impressionsTotal: number;
  impressionsDiario: number;
  impressionsTreinador: number;
  impressionsFeed: number;
  clicksTotal: number;
  clicksDiario: number;
  clicksTreinador: number;
  clicksFeed: number;
  ctrPercent: number;
  impressionsGrowthPercent: number | null;
  clicksGrowthPercent: number | null;
  channels: SponsorChannelBreakdown;
}

export interface SponsorReportResponse {
  month: string;
  previousMonth: string;
  generatedAt: string;
  trackingStartedAt: string | null;
  appMetrics: {
    activeUsers: number;
    newSignups: number;
    totalRegisteredUsers: number;
    sessions: number;
    totalSponsorImpressions: number;
    totalSponsorClicks: number;
    ctrPercent: number;
    previous: {
      activeUsers: number;
      newSignups: number;
      sessions: number;
      totalImpressions: number;
      totalClicks: number;
    };
    growth: {
      activeUsersPercent: number | null;
      newSignupsPercent: number | null;
      sessionsPercent: number | null;
      impressionsPercent: number | null;
    };
  };
  sponsors: SponsorMonthlyItem[];
}

const GA_EVENT_MAP: Record<SponsorEventType, string> = {
  impression: 'sponsor_impression',
  click: 'sponsor_click',
  contact_open: 'sponsor_contact_open',
  about_open: 'sponsor_about_open',
};

/**
 * Records sponsor impressions and clicks to BOTH Google Analytics 4 (when enabled)
 * and the app's own PostgreSQL database so monthly sponsor reports use 100% real data.
 */
export function trackSponsorMetric(params: TrackSponsorParams): void {
  const { sponsorId, sponsorName, eventType, placement, channel } = params;

  // 1. Keep GA4 event tracking active
  trackEvent(GA_EVENT_MAP[eventType], {
    sponsor_id: sponsorId,
    sponsor_name: sponsorName,
    placement,
    ...(channel ? { channel } : {}),
  });

  // 2. Persist real event to server database (fire-and-forget, keepalive for external links)
  if (typeof window === 'undefined' || !window.navigator.onLine) return;
  try {
    const installationId = getOrCreateInstallationId();
    void fetch('/api/sponsors/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({
        sponsorId,
        eventType,
        placement,
        channel: channel || undefined,
        installationId: installationId || undefined,
      }),
    }).catch(() => {
      // Ignore transient network errors so sponsor links never break
    });
  } catch {
    // Ignore client tracking errors
  }
}

async function adminSessionFetch(url: string): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Fall back to DB session cookie
    }
  }
  return fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
}

export async function checkIsAdminUser(): Promise<boolean> {
  try {
    const res = await adminSessionFetch('/api/admin/me');
    if (!res.ok) return false;
    const data = (await res.json()) as { isAdmin?: boolean };
    return Boolean(data?.isAdmin);
  } catch {
    return false;
  }
}

export async function fetchMonthlySponsorReport(month?: string): Promise<SponsorReportResponse> {
  const qs = month ? `?month=${encodeURIComponent(month)}` : '';
  const res = await adminSessionFetch(`/api/admin/sponsor-report${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: string })?.error || 'Não foi possível carregar o relatório.'
    );
  }
  return data as SponsorReportResponse;
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function formatMonthPt(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_NAMES_PT[m - 1]}/${y}`;
}

export function formatPercentPt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Primeiro período com medição (sem base anterior)';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('.', ',')}%`;
}

export interface MonthlyReportTextOptions {
  report: SponsorReportResponse;
  sponsorName: string;
  sponsorMetrics: SponsorMonthlyItem | null;
  planLabel?: string;
  validityLabel?: string;
  socialReachText?: string;
  highlightsText?: string;
  nextStepsText?: string;
  isImplantationPeriod?: boolean;
}

export function buildMonthlySponsorReportText(opts: MonthlyReportTextOptions): string {
  const {
    report,
    sponsorName,
    sponsorMetrics,
    planLabel,
    validityLabel,
    socialReachText,
    highlightsText,
    nextStepsText,
    isImplantationPeriod,
  } = opts;

  const monthLabel = formatMonthPt(report.month);
  const app = report.appMetrics;

  const impTotal = sponsorMetrics ? sponsorMetrics.impressionsTotal : app.totalSponsorImpressions;
  const impDiario = sponsorMetrics
    ? sponsorMetrics.impressionsDiario + sponsorMetrics.impressionsTreinador
    : null;
  const impFeed = sponsorMetrics ? sponsorMetrics.impressionsFeed : null;
  const clicksTotal = sponsorMetrics ? sponsorMetrics.clicksTotal : app.totalSponsorClicks;
  const ctr = sponsorMetrics ? sponsorMetrics.ctrPercent : app.ctrPercent;

  const trackingDateStr = report.trackingStartedAt
    ? new Date(report.trackingStartedAt).toLocaleDateString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
      })
    : new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  const lines: string[] = [
    `# Relatório Mensal aos Patrocinadores — Corridas de Rua`,
    ``,
    `**Patrocinador:** ${sponsorName}`,
    `**Mês de referência:** ${monthLabel}`,
  ];

  if (planLabel?.trim()) {
    lines.push(`**Plano contratado:** ${planLabel.trim()}`);
  }
  if (validityLabel?.trim()) {
    lines.push(`**Vigência / Renovação:** ${validityLabel.trim()}`);
  }

  lines.push(
    ``,
    `---`,
    ``,
    `## 1. Desempenho Geral do Aplicativo`,
    `- **Usuários ativos no mês:** ${app.activeUsers.toLocaleString('pt-BR')}`,
    `- **Novos cadastros no mês:** ${app.newSignups.toLocaleString('pt-BR')} (base total: ${app.totalRegisteredUsers.toLocaleString('pt-BR')})`,
    `- **Acessos ao app (sessões):** ${app.sessions.toLocaleString('pt-BR')}`,
    `- **Crescimento de acessos vs. mês anterior:** ${formatPercentPt(app.growth.sessionsPercent)}`,
    ``,
    `## 2. Desempenho da Sua Marca no App`,
    `- **Visualizações totais da marca:** ${impTotal.toLocaleString('pt-BR')}`
  );

  if (impDiario !== null && impFeed !== null) {
    lines.push(
      `  - No Diário e Treinador (tela inicial): ${impDiario.toLocaleString('pt-BR')}`,
      `  - No Feed da Comunidade: ${impFeed.toLocaleString('pt-BR')}`
    );
  }

  lines.push(
    `- **Cliques / interações totais na marca:** ${clicksTotal.toLocaleString('pt-BR')}`,
    `- **Taxa de cliques (CTR):** ${ctr.toFixed(1).replace('.', ',')}%`
  );

  if (sponsorMetrics) {
    const ch = sponsorMetrics.channels;
    lines.push(
      `- **Cliques por canal:**`,
      `  - WhatsApp: ${ch.whatsapp.toLocaleString('pt-BR')}`,
      `  - Instagram: ${ch.instagram.toLocaleString('pt-BR')}`,
      `  - Site: ${ch.site.toLocaleString('pt-BR')}`,
      `  - Telefone: ${ch.phone.toLocaleString('pt-BR')}`,
      `  - Saiba mais / Contato: ${(ch.about + ch.contact + ch.email + ch.card).toLocaleString('pt-BR')}`
    );
  }

  lines.push(``, `## 3. Alcance nas Redes Sociais`);
  if (socialReachText?.trim()) {
    lines.push(`- **Visualizações de postagens/vídeos com a marca:** ${socialReachText.trim()}`);
  } else {
    lines.push(
      `- **Visualizações de postagens/vídeos com a marca:** Em consolidação (informar alcance real antes do envio)`
    );
  }

  if (highlightsText?.trim() || nextStepsText?.trim()) {
    lines.push(``, `## 4. Destaques e Próximos Passos`);
    if (highlightsText?.trim()) {
      lines.push(`- **Ações deste mês:** ${highlightsText.trim()}`);
    }
    if (nextStepsText?.trim()) {
      lines.push(`- **Próximo mês:** ${nextStepsText.trim()}`);
    }
  }

  lines.push(``, `---`, ``);
  if (isImplantationPeriod) {
    lines.push(
      `> **Período de implantação:** A medição automática detalhada por tela e canal foi iniciada em ${trackingDateStr}. Todos os valores exibidos são números reais registrados a partir dessa data, sem estimativas.`
    );
  } else {
    lines.push(
      `> **Compromisso de transparência:** Todos os números acima representam medições reais registradas no aplicativo Corridas de Rua durante ${monthLabel}, sem estimativas.`
    );
  }

  return lines.join('\n');
}

export function buildCommercialProposalText(prospectName?: string): string {
  const greeting = prospectName?.trim()
    ? `Olá, equipe **${prospectName.trim()}**!`
    : `Olá!`;

  return [
    `# Proposta de Patrocínio — Aplicativo Corridas de Rua`,
    ``,
    `${greeting}`,
    ``,
    `O **Corridas de Rua** (https://corridas-de-rua.app) conecta corredores iniciantes e praticantes de corrida de rua e caminhada em **Carangola e região**, com expansão contínua para todo o Brasil.`,
    ``,
    `## Onde sua marca aparece`,
    `- **Diário (tela inicial do app):** exibida diariamente sempre que o corredor registra e acompanha seus treinos.`,
    `- **Feed da Comunidade:** card dedicado entre as atividades dos atletas com botões diretos para **WhatsApp, Instagram, Telefone e Site**.`,
    `- **Peças de divulgação e vídeos do app:** presença da marca nas ações de divulgação e redes sociais do projeto.`,
    ``,
    `## Acompanhamento mensal com números reais`,
    `Todo mês você recebe um **Relatório Mensal do Patrocinador** com métricas medidas diretamente no app:`,
    `- Usuários ativos, novos cadastros e acessos (sessões) no período`,
    `- Visualizações da sua marca no Diário e no Feed`,
    `- Cliques por canal (WhatsApp, Instagram, Site e Telefone) e taxa de cliques (CTR)`,
    `- Alcance nas redes sociais e crescimento em relação ao mês anterior`,
    ``,
    `> Compromisso de transparência: nunca estimamos números sem base. Todos os relatórios trazem apenas dados reais do período.`,
    ``,
    `## Planos de Patrocínio`,
    `- **3 meses:** R$ 100,00`,
    `- **6 meses:** R$ 150,00`,
    `- **12 meses:** R$ 200,00`,
    ``,
    `## Contato`,
    `- **WhatsApp / Telefone:** ${DEVELOPER_CONTACT.phoneDisplay}`,
    `- **E-mail:** ${DEVELOPER_CONTACT.email}`,
    `- **App:** https://corridas-de-rua.app`,
  ].join('\n');
}
