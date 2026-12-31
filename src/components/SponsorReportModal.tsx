/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Send,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { SPONSORS } from '../data/sponsors';
import {
  buildCommercialProposalText,
  buildMonthlySponsorReportText,
  fetchMonthlySponsorReport,
  formatMonthPt,
  formatPercentPt,
  type SponsorMonthlyItem,
  type SponsorReportResponse,
} from '../utils/sponsorMetrics';

interface SponsorReportModalProps {
  onClose: () => void;
}

function getDefaultMonthYm(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export default function SponsorReportModal({ onClose }: SponsorReportModalProps) {
  const [activeDocTab, setActiveDocTab] = useState<'monthly' | 'proposal'>('monthly');
  const [month, setMonth] = useState<string>(getDefaultMonthYm);
  const [selectedSponsorId, setSelectedSponsorId] = useState<string>('all');
  const [report, setReport] = useState<SponsorReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Editable complementary fields for the Monthly Report
  const [planLabel, setPlanLabel] = useState('Trimestral (3 meses)');
  const [validityLabel, setValidityLabel] = useState('');
  const [socialReachText, setSocialReachText] = useState('');
  const [highlightsText, setHighlightsText] = useState('');
  const [nextStepsText, setNextStepsText] = useState('');
  const [isImplantationPeriod, setIsImplantationPeriod] = useState(false);

  // Commercial Proposal optional prospect name
  const [prospectName, setProspectName] = useState('');

  const [copied, setCopied] = useState(false);

  const realSponsors = useMemo(
    () => SPONSORS.filter((s) => s.active && s.badge !== 'Disponível'),
    []
  );

  const loadReport = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMonthlySponsorReport(targetMonth);
      setReport(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar os dados do relatório.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(month);
  }, [month, loadReport]);

  const selectedSponsorObj = useMemo(
    () => realSponsors.find((s) => s.id === selectedSponsorId) || null,
    [realSponsors, selectedSponsorId]
  );

  const selectedSponsorMetrics: SponsorMonthlyItem | null = useMemo(() => {
    if (!report || selectedSponsorId === 'all') return null;
    const found = report.sponsors.find((s) => s.sponsorId === selectedSponsorId);
    if (found) return found;
    return {
      sponsorId: selectedSponsorId,
      impressionsTotal: 0,
      impressionsDiario: 0,
      impressionsTreinador: 0,
      impressionsFeed: 0,
      clicksTotal: 0,
      clicksDiario: 0,
      clicksTreinador: 0,
      clicksFeed: 0,
      ctrPercent: 0,
      impressionsGrowthPercent: null,
      clicksGrowthPercent: null,
      channels: {
        whatsapp: 0,
        instagram: 0,
        site: 0,
        phone: 0,
        email: 0,
        about: 0,
        contact: 0,
        card: 0,
      },
    };
  }, [report, selectedSponsorId]);

  const generatedText = useMemo(() => {
    if (activeDocTab === 'proposal') {
      return buildCommercialProposalText(prospectName);
    }
    if (!report) return '';
    return buildMonthlySponsorReportText({
      report,
      sponsorName: selectedSponsorObj ? selectedSponsorObj.name : 'Todos os Patrocinadores (Geral)',
      sponsorMetrics: selectedSponsorMetrics,
      planLabel,
      validityLabel,
      socialReachText,
      highlightsText,
      nextStepsText,
      isImplantationPeriod,
    });
  }, [
    activeDocTab,
    prospectName,
    report,
    selectedSponsorObj,
    selectedSponsorMetrics,
    planLabel,
    validityLabel,
    socialReachText,
    highlightsText,
    nextStepsText,
    isImplantationPeriod,
  ]);

  const handleCopyText = async () => {
    if (!generatedText) return;
    try {
      await navigator.clipboard.writeText(generatedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadMarkdown = () => {
    if (!generatedText) return;
    const slug =
      activeDocTab === 'proposal'
        ? `proposta-patrocinio-corridas-de-rua`
        : `relatorio-${selectedSponsorId}-${month}`;
    const blob = new Blob([generatedText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#101830] text-slate-100 w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-700/60 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#0c1326] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-white truncate">
                Central de Patrocinadores
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Números reais do banco + Relatório Mensal e Proposta Comercial
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar central de patrocinadores"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-800/80 bg-[#0e162b] shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#080d1d] border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveDocTab('monthly')}
              className={`py-2 px-3 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeDocTab === 'monthly'
                  ? 'bg-amber-400 text-[#101830] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Relatório Mensal</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveDocTab('proposal')}
              className={`py-2 px-3 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeDocTab === 'proposal'
                  ? 'bg-blue-500 text-white shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Proposta Comercial</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {activeDocTab === 'monthly' ? (
            <>
              {/* Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Mês de referência
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="month"
                      value={month}
                      onChange={(e) => setMonth(e.target.value || getDefaultMonthYm())}
                      className="flex-1 bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void loadReport(month)}
                      title="Atualizar dados"
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Patrocinador
                  </label>
                  <select
                    value={selectedSponsorId}
                    onChange={(e) => setSelectedSponsorId(e.target.value)}
                    className="w-full bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="all">Resumo Geral (Todos os Patrocinadores)</option>
                    {realSponsors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loading ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                  <span className="text-xs font-semibold">Consultando métricas reais do banco...</span>
                </div>
              ) : error ? (
                <div className="rounded-2xl bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-xs font-semibold text-rose-200">
                  {error}
                </div>
              ) : report ? (
                <>
                  {/* App-level KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-[#162040] border border-slate-700/60 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                        <Users className="w-3.5 h-3.5 text-sky-400" />
                        <span>Ativos ({formatMonthPt(report.month).split('/')[0]})</span>
                      </div>
                      <p className="text-lg font-extrabold text-white mt-1">
                        {report.appMetrics.activeUsers.toLocaleString('pt-BR')}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {report.appMetrics.growth.activeUsersPercent !== null
                          ? formatPercentPt(report.appMetrics.growth.activeUsersPercent)
                          : 'Sem base anterior'}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#162040] border border-slate-700/60 p-3">
                      <div className="text-[10px] font-bold text-slate-400">Novos cadastros</div>
                      <p className="text-lg font-extrabold text-white mt-1">
                        {report.appMetrics.newSignups.toLocaleString('pt-BR')}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Total: {report.appMetrics.totalRegisteredUsers.toLocaleString('pt-BR')}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#162040] border border-slate-700/60 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Sessões / Acessos</span>
                      </div>
                      <p className="text-lg font-extrabold text-white mt-1">
                        {report.appMetrics.sessions.toLocaleString('pt-BR')}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {report.appMetrics.growth.sessionsPercent !== null
                          ? formatPercentPt(report.appMetrics.growth.sessionsPercent)
                          : 'Sem base anterior'}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#162040] border border-amber-400/30 p-3">
                      <div className="text-[10px] font-bold text-amber-300">
                        {selectedSponsorObj ? 'Marca (Views / Cliques)' : 'Patrocinadores (Total)'}
                      </div>
                      <p className="text-lg font-extrabold text-white mt-1">
                        {(selectedSponsorMetrics
                          ? selectedSponsorMetrics.impressionsTotal
                          : report.appMetrics.totalSponsorImpressions
                        ).toLocaleString('pt-BR')}{' '}
                        <span className="text-xs font-bold text-amber-300">
                          /{' '}
                          {(selectedSponsorMetrics
                            ? selectedSponsorMetrics.clicksTotal
                            : report.appMetrics.totalSponsorClicks
                          ).toLocaleString('pt-BR')}
                        </span>
                      </p>
                      <p className="text-[10px] text-slate-300 mt-0.5">
                        CTR:{' '}
                        {(selectedSponsorMetrics
                          ? selectedSponsorMetrics.ctrPercent
                          : report.appMetrics.ctrPercent
                        )
                          .toFixed(1)
                          .replace('.', ',')}
                        %
                      </p>
                    </div>
                  </div>

                  {/* Per-sponsor breakdown when a specific sponsor is chosen */}
                  {selectedSponsorMetrics && (
                    <div className="rounded-2xl bg-[#0c1326] border border-slate-700/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-200">
                        <span>Detalhamento — {selectedSponsorObj?.name}</span>
                        <span className="text-slate-400">
                          Diário: {selectedSponsorMetrics.impressionsDiario + selectedSponsorMetrics.impressionsTreinador} · Feed: {selectedSponsorMetrics.impressionsFeed}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                        {[
                          { label: 'WhatsApp', value: selectedSponsorMetrics.channels.whatsapp },
                          { label: 'Instagram', value: selectedSponsorMetrics.channels.instagram },
                          { label: 'Site', value: selectedSponsorMetrics.channels.site },
                          { label: 'Telefone', value: selectedSponsorMetrics.channels.phone },
                          {
                            label: 'Saiba mais',
                            value:
                              selectedSponsorMetrics.channels.about +
                              selectedSponsorMetrics.channels.contact +
                              selectedSponsorMetrics.channels.email +
                              selectedSponsorMetrics.channels.card,
                          },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="rounded-xl bg-[#162040] border border-slate-700/50 py-2 px-1.5"
                          >
                            <div className="text-[10px] text-slate-400 font-semibold">
                              {item.label}
                            </div>
                            <div className="text-sm font-extrabold text-white mt-0.5">
                              {item.value.toLocaleString('pt-BR')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Manual fields (plan, validity, social media reach, highlights) */}
                  <div className="rounded-2xl bg-[#0c1326] border border-slate-700/60 p-3.5 space-y-3">
                    <div className="text-[11px] font-extrabold text-amber-300">
                      Dados complementares do relatório (opcional)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={planLabel}
                        onChange={(e) => setPlanLabel(e.target.value)}
                        placeholder="Plano (ex.: Trimestral - 3 meses)"
                        className="bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="text"
                        value={validityLabel}
                        onChange={(e) => setValidityLabel(e.target.value)}
                        placeholder="Vigência / Renovação (ex.: 01/05 a 01/08)"
                        className="bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="text"
                        value={socialReachText}
                        onChange={(e) => setSocialReachText(e.target.value)}
                        placeholder="Alcance nas redes sociais (ex.: 4.200 visualizações no Instagram)"
                        className="sm:col-span-2 bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="text"
                        value={highlightsText}
                        onChange={(e) => setHighlightsText(e.target.value)}
                        placeholder="Destaques do mês (ex.: lançamento do Feed e divulgação em prova local)"
                        className="sm:col-span-2 bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="text"
                        value={nextStepsText}
                        onChange={(e) => setNextStepsText(e.target.value)}
                        placeholder="Próximos passos (ex.: novos vídeos de treino e cobertura regional)"
                        className="sm:col-span-2 bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isImplantationPeriod}
                        onChange={(e) => setIsImplantationPeriod(e.target.checked)}
                        className="accent-amber-400 rounded cursor-pointer"
                      />
                      <span>
                        Incluir nota de período de implantação (informa a data de início da medição automática)
                      </span>
                    </label>
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Nome da empresa / marca para personalizar a proposta (opcional)
                </label>
                <input
                  type="text"
                  value={prospectName}
                  onChange={(e) => setProspectName(e.target.value)}
                  placeholder="Ex.: Academia Vida Ativa"
                  className="w-full bg-[#0a1022] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-400"
                />
              </div>
            </div>
          )}

          {/* Live Ready-to-Send Preview */}
          {generatedText && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-300">
                  Prévia pronta para enviar (WhatsApp, E-mail ou Markdown)
                </span>
              </div>
              <textarea
                readOnly
                value={generatedText}
                rows={12}
                className="w-full bg-[#080d1d] border border-slate-700/80 rounded-2xl p-3 text-[11.5px] leading-relaxed font-mono text-slate-200 focus:outline-none resize-y"
              />
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0c1326] flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!generatedText}
            onClick={() => void handleCopyText()}
            className="flex-1 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#101830] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copiado!' : 'Copiar para Enviar'}</span>
          </button>
          <button
            type="button"
            disabled={!generatedText}
            onClick={handleDownloadMarkdown}
            className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white border border-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Baixar .md</span>
          </button>
        </div>
      </div>
    </div>
  );
}
