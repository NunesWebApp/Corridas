/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SponsorBadge =
  | 'Patrocinador Master'
  | 'Apoiador'
  | 'Saúde & Nutrição'
  | 'Personal Trainer'
  | 'Educação'
  | 'Loja Esportiva'
  | 'Disponível';

export type LogoLayout = 'wide' | 'square';

export interface SponsorContactInfo {
  email?: string;
  /** Digits only with country + area code (e.g. "5532984428184") for WhatsApp/tel links. */
  phoneRaw?: string;
  /** Formatted phone string for UI display (e.g. "(32) 98442-8184"). */
  phoneDisplay?: string;
  /** Optional Instagram handle without leading '@' (e.g. "fisiokaylanelozi"). */
  instagram?: string;
}

export interface SponsorItem {
  id: string;
  /** Max 30 characters. */
  name: string;
  /** Max 90 characters. */
  tagline: string;
  /** Optional complete institutional text (max 350 characters) revealed inline on "Saiba mais". */
  fullDescription?: string;
  badge?: SponsorBadge;
  ctaLabel: string;
  /** External destination URL (only https:// or http:// links are rendered). */
  url?: string;
  /** Optional contact info rendered as mailto/tel/WhatsApp/Instagram actions. */
  contact?: SponsorContactInfo;
  /** Optional logo image configuration. Falls back to monogram when omitted. */
  logo?: { url: string; layout: LogoLayout; bgClass?: string; padClass?: string };
  /** Required visual fallback displayed when logo is not configured. */
  monogram: { text: string; accentClass: string };
  active: boolean;
}

export const DEVELOPER_CONTACT: Required<
  Pick<SponsorContactInfo, 'email' | 'phoneRaw' | 'phoneDisplay'>
> = {
  email: 'nuneswebapp@gmail.com',
  phoneRaw: '5532984428184',
  phoneDisplay: '(32) 98442-8184',
};

/**
 * Configure your sponsors here.
 * Set `active: false` to temporarily hide a slot without removing it.
 */
export const SPONSORS: SponsorItem[] = [
  {
    id: 'colegio-conceito',
    name: 'Colégio Conceito',
    tagline:
      'Excelência acadêmica, acolhimento e formação humana da Educação Infantil ao Ensino Médio.',
    fullDescription:
      'O Colégio Conceito é uma instituição de ensino que alia excelência acadêmica, acolhimento e formação humana. Da Educação Infantil ao Ensino Médio, valoriza a individualidade de cada aluno, a parceria com as famílias e a construção de uma trajetória de aprendizado pautada no propósito de ser melhor que ontem.',
    badge: 'Apoiador',
    ctaLabel: 'Site',
    url: 'https://souconceito.com.br/',
    contact: {
      phoneRaw: '5532998350986',
      phoneDisplay: '(32) 99835-0986',
      instagram: 'colegio.conceito',
    },
    logo: {
      url: '/assets/aistudio/Colegio-Conceito_Logo_Principal_RGB_1cc56f79.png',
      layout: 'wide',
      padClass: 'px-3 py-2.5',
    },
    monogram: {
      text: 'CC',
      accentClass: 'bg-blue-700 text-white',
    },
    active: true,
  },
  {
    id: 'nunes-refrigeracao',
    name: 'Nunes Refrigeração',
    tagline:
      'A Nunes Refrigeração apoia os esportes e incentiva a corrida de rua na nossa comunidade.',
    badge: 'Apoiador',
    ctaLabel: 'WhatsApp',
    contact: {
      phoneRaw: '5532999593960',
      phoneDisplay: '(32) 99959-3960',
      instagram: 'empresa.nunes',
    },
    logo: {
      url: '/assets/sponsors/nunes-refrigeracao.png',
      layout: 'square',
      padClass: 'p-0.5',
    },
    monogram: {
      text: 'NR',
      accentClass: 'bg-sky-700 text-white',
    },
    active: true,
  },
  {
    id: 'kaylane-lozi-fisio',
    name: 'Kaylane Lozi Fisioterapeuta',
    tagline:
      'Fisioterapia especializada em corrida, prevenção de lesões e reabilitação para atletas.',
    badge: 'Saúde & Nutrição',
    ctaLabel: 'Site',
    url: 'https://kaylanefisio.com.br/',
    contact: {
      phoneRaw: '5532998284004',
      phoneDisplay: '(32) 99828-4004',
      instagram: 'fisiokaylanelozi',
    },
    logo: {
      url: '/assets/sponsors/kaylane-lozi-official.png',
      layout: 'wide',
      padClass: 'px-1.5 py-1',
    },
    monogram: {
      text: 'KL',
      accentClass: 'bg-emerald-800 text-white',
    },
    active: true,
  },
  {
    id: 'arthur-de-alcantara-personal',
    name: 'Arthur de Alcântara',
    tagline:
      'Personal Trainer focado em força, performance e condicionamento físico para corredores.',
    badge: 'Personal Trainer',
    ctaLabel: 'Contato',
    contact: {
      phoneRaw: '5532999136882',
      phoneDisplay: '(32) 99913-6882',
      instagram: 'arthurdealcantarapersonal',
    },
    logo: {
      url: '/assets/sponsors/arthur-alcantara-dark.png',
      layout: 'wide',
      padClass: 'px-2 py-1.5',
    },
    monogram: {
      text: 'AA',
      accentClass: 'bg-slate-900 text-white',
    },
    active: true,
  },
  {
    id: 'qualifica-muriae',
    name: 'Qualifica Muriaé',
    tagline:
      'Cursos de extensão e capacitação profissional em Muriaé para impulsionar sua carreira.',
    badge: 'Educação',
    ctaLabel: 'Contato',
    contact: {
      phoneRaw: '5532999136882',
      phoneDisplay: '(32) 99913-6882',
      instagram: 'qualificamuriae',
    },
    logo: {
      url: '/assets/sponsors/qualifica-muriae-clean.png',
      layout: 'wide',
      padClass: 'px-1.5 py-1',
    },
    monogram: {
      text: 'QM',
      accentClass: 'bg-slate-900 text-white',
    },
    active: true,
  },
  {
    id: 'slot-parceiro-esporte',
    name: 'Anuncie sua marca aqui',
    tagline: 'Espaço discreto para lojas de corrida, tênis e artigos esportivos.',
    badge: 'Disponível',
    ctaLabel: 'nuneswebapp',
    contact: {
      email: DEVELOPER_CONTACT.email,
      phoneRaw: DEVELOPER_CONTACT.phoneRaw,
      phoneDisplay: DEVELOPER_CONTACT.phoneDisplay,
    },
    monogram: {
      text: 'ES',
      accentClass: 'bg-blue-600 text-white',
    },
    active: true,
  },
];
