/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, X, ExternalLink, Mail, Printer } from 'lucide-react';

interface PrivacyPolicyModalProps {
  onClose: () => void;
}

export default function PrivacyPolicyModal({ onClose }: PrivacyPolicyModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-title"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-lg max-h-[92vh] sm:max-h-[86vh] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="privacy-policy-title" className="text-sm font-extrabold text-slate-900 truncate">
                {t('privacy.title')}
              </h2>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {t('privacy.updated')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            aria-label={t('privacy.closeAria')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Document Body */}
        <div className="px-5 py-4 overflow-y-auto space-y-5 text-[13px] leading-relaxed text-slate-600">
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-1.5">
            <p className="text-xs font-extrabold tracking-tight text-slate-900 uppercase">
              {t('privacy.docHeading')}
            </p>
            <p className="text-[11px] font-semibold text-slate-500">
              {t('privacy.updated')}
            </p>
            <p className="text-[12.5px] text-slate-600 pt-1">
              A sua privacidade é fundamental para nós. Esta Política de Privacidade descreve como o aplicativo{' '}
              <strong className="text-slate-900">Corridas de Rua</strong> (&ldquo;nós&rdquo;, &ldquo;aplicativo&rdquo;
              ou &ldquo;plataforma&rdquo;) coleta, utiliza, armazena, compartilha e protege as informações pessoais e
              dados de desempenho físico dos seus usuários (&ldquo;você&rdquo;), em conformidade com a Lei Geral de
              Proteção de Dados (LGPD - Lei nº 13.709/2018), o Regulamento Geral de Proteção de Dados da UE (GDPR) e
              as diretrizes da Google Play Store e Apple App Store.
            </p>
          </div>

          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900">1. Informações que Coletamos</h3>
            <p>
              Para fornecer funcionalidades de acompanhamento de treinos, análise de desempenho com inteligência
              artificial e sincronização com serviços esportivos, coletamos os seguintes dados:
            </p>

            <div className="space-y-2">
              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">a) Dados de Perfil e Identificação</h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-slate-800">Dados Pessoais Básicos:</strong> Nome completo, foto de perfil
                    (avatar) e endereço de e-mail (obtidos via autenticação de conta ou integração com o Strava).
                  </li>
                  <li>
                    <strong className="text-slate-800">Dados Antropométricos e Físicos:</strong> Idade, altura, peso,
                    nível de corrida (iniciante, intermediário, avançado), frequência cardíaca máxima e de repouso, e
                    objetivo de treino (distância e frequência semanal).
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">b) Dados de Atividades Físicas e Saúde</h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-slate-800">Registro de Treinos:</strong> Distância percorrida, tempo de
                    duração, ritmo (pace médio e instantâneo), altimetria (ganho de elevação D+), voltas/parciais
                    (laps), treinos de aquecimento e desaquecimento.
                  </li>
                  <li>
                    <strong className="text-slate-800">Métricas Cardíacas e Condições Climáticas:</strong> Frequência
                    cardíaca média e máxima atingidas durante as corridas, além de condições meteorológicas anotadas
                    ou registradas (temperatura, chuva, vento).
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">
                  c) Dados de Localização e Geolocalização (GPS)
                </h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-slate-800">Rotas de Corrida:</strong> Polilinhas de rota de mapa (summary
                    polylines) e coordenadas geográficas de treinos importados via conexão de API ou upload de
                    arquivos de GPS (formatos GPX ou CSV).
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">d) Fotos e Arquivos do Dispositivo</h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-slate-800">Galeria de Fotos dos Treinos:</strong> Imagens que você optar
                    por vincular aos seus registros de treinos ou ao seu cartão de compartilhamento social. Essas
                    imagens são processadas localmente e armazenadas no dispositivo.
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">e) Dados Técnicos e Telemetria de Uso</h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-slate-800">Identificadores do Dispositivo e Uso:</strong> Endereço IP,
                    tipo de navegador, sistema operacional e métricas de navegação/páginas vistas coletadas de forma
                    anônima através do Google Analytics 4 (GA4).
                  </li>
                </ul>
              </div>
            </div>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">2. Finalidade do Tratamento dos Dados</h3>
            <p>Coletamos e processamos seus dados exclusivamente para as seguintes finalidades:</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong className="text-slate-800">Prestação dos Serviços do Aplicativo:</strong> Registrar, exibir e
                organizar seu histórico de corridas, gráficos de volume mensal/semanal, calculadoras de parciais e
                controle de desgaste de tênis (Gear Tracker).
              </li>
              <li>
                <strong className="text-slate-800">Análise Personalizada via IA (Treinador IA):</strong>{' '}
                Processamento dos dados de histórico de corrida, idade, peso e frequência cardíaca pelo modelo Google
                Gemini AI para gerar planos de treino estruturados, recomendações de ritmo e feedback de recuperação.
              </li>
              <li>
                <strong className="text-slate-800">Sincronização Automatizada:</strong> Conexão com a plataforma
                Strava para importação automática de suas atividades físicas executadas.
              </li>
              <li>
                <strong className="text-slate-800">Notificações e Lembretes:</strong> Envio de lembretes de treinos e
                notificações motivacionais através do sistema de Web Push Notifications.
              </li>
              <li>
                <strong className="text-slate-800">Melhoria Contínua da Plataforma:</strong> Análise agregada de dados
                de navegação para correção de erros técnicos e otimização da experiência do usuário.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">3. Compartilhamento de Dados com Terceiros</h3>
            <p>
              Não vendemos, alugamos ou comercializamos seus dados pessoais com terceiros. O compartilhamento ocorre
              estritamente para o funcionamento das integrações do aplicativo:
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong className="text-slate-800">Strava, Inc. (API v3):</strong> Quando você opta por conectar sua
                conta ao Strava via OAuth 2.0, trocamos tokens de autenticação seguros para sincronizar suas corridas.
                O uso dos dados obtidos da API do Strava cumpre rigorosamente os Strava API Terms of Service.
              </li>
              <li>
                <strong className="text-slate-800">Google Gemini AI (Google LLC):</strong> Enviamos dados anonimizados
                ou estritamente necessários do histórico de treinos e perfil atlético à API do Google Gemini para a
                geração inteligente do seu plano de treinamento. O Google trata essas requisições sob padrões
                corporativos de privacidade e segurança de dados.
              </li>
              <li>
                <strong className="text-slate-800">Google Analytics 4 (Google LLC):</strong> Coleta métricas
                estatísticas e anônimas sobre a navegação e interações na plataforma para fins estatísticos.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">
              4. Armazenamento, Segurança e Retenção de Dados
            </h3>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong className="text-slate-800">Armazenamento em Nuvem e Criptografia:</strong> Os dados de conta
                e registros de corridas são armazenados em banco de dados PostgreSQL estruturado, com conexões
                criptografadas via protocolo SSL/TLS (HTTPS).
              </li>
              <li>
                <strong className="text-slate-800">Armazenamento Local (No Dispositivo):</strong> Fotos de treinos,
                avatares recortados e preferências de notificações são salvos diretamente no armazenamento local do
                seu navegador/dispositivo (IndexedDB e localStorage).
              </li>
              <li>
                <strong className="text-slate-800">Retenção:</strong> Mantemos seus dados cadastrais e de treinos
                apenas enquanto sua conta estiver ativa ou conforme necessário para prestar os serviços do aplicativo.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">
              5. Exclusão de Dados e Seus Direitos (LGPD / GDPR)
            </h3>
            <p>
              Você possui controle total sobre suas informações pessoais. A qualquer momento, você pode exercer os
              seguintes direitos:
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong className="text-slate-800">Desconexão do Strava:</strong> Você pode revogar o acesso do
                aplicativo à sua conta do Strava diretamente pelas configurações da sua conta no aplicativo ou pelo
                painel do Strava.
              </li>
              <li>
                <strong className="text-slate-800">Exclusão de Registros:</strong> Você pode apagar corridas
                individuais ou fotos cadastradas diretamente na interface do aplicativo.
              </li>
              <li>
                <strong className="text-slate-800">Solicitação de Exclusão Total da Conta e Dados:</strong> Para
                solicitar a remoção completa do seu usuário, dados de perfil e histórico de corridas dos nossos
                servidores, envie um e-mail para o nosso Encarregado de Proteção de Dados (DPO) indicado na seção de
                Contato abaixo. Os dados serão excluídos definitivamente em até 15 dias úteis.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">6. Privacidade de Menores de Idade</h3>
            <p>
              O aplicativo Corridas de Rua não é direcionado a crianças e adolescentes menores de 13 anos (ou 16 anos
              na União Europeia). Não coletamos intencionalmente dados pessoais de menores sem o consentimento dos
              pais ou responsáveis legais.
            </p>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">
              7. Alterações Nesta Política de Privacidade
            </h3>
            <p>
              Podemos atualizar esta Política de Privacidade periodicamente para refletir melhorias no aplicativo ou
              mudanças regulatórias. Quando alterações significativas forem realizadas, você será notificado por meio
              de um aviso no aplicativo ou por e-mail.
            </p>
          </section>

          <section className="space-y-2.5 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-extrabold text-slate-900">8. Contato e Encarregado de Dados (DPO)</h3>
            <p>
              Se você tiver dúvidas, solicitações de exclusão de dados ou sugestões sobre esta Política de
              Privacidade, entre em contato conosco:
            </p>
            <div className="bg-blue-50/80 border border-blue-200/80 rounded-2xl p-3.5 space-y-1.5 text-blue-950">
              <p className="text-xs">
                <strong>{t('privacy.devLabel')}</strong> Corridas de Rua App Team
              </p>
              <p className="text-xs flex items-center gap-1.5 flex-wrap">
                <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <strong>{t('privacy.emailLabel')}</strong>{' '}
                <a
                  href="mailto:fernando.nunes@educacao.mg.gov.br"
                  className="text-blue-700 font-bold underline decoration-blue-300 underline-offset-2 hover:text-blue-900 break-all"
                >
                  fernando.nunes@educacao.mg.gov.br
                </a>
              </p>
            </div>
          </section>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
          <a
            href="/privacidade.html"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t('privacy.openDoc')}</span>
            <Printer className="w-3 h-3 text-slate-400 hidden sm:inline" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
          >
            {t('privacy.closeBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
