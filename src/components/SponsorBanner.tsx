/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ExternalLink,
  Megaphone,
  Mail,
  Phone,
  Copy,
  Check,
  X,
  MessageCircle,
  Instagram,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { SPONSORS, type SponsorBadge, type SponsorItem } from '../data/sponsors';
import { trackSponsorMetric, type SponsorChannel } from '../utils/sponsorMetrics';

interface SponsorBannerProps {
  placement: 'meu_diario' | 'treinador_ia';
  rotationMs?: number;
}

const BADGE_STYLES: Record<SponsorBadge, string> = {
  'Patrocinador Master': 'bg-amber-50 text-amber-800 border-amber-200',
  Apoiador: 'bg-sky-50 text-sky-700 border-sky-200',
  'Saúde & Nutrição': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Personal Trainer': 'bg-zinc-100 text-zinc-800 border-zinc-300',
  Educação: 'bg-teal-50 text-teal-800 border-teal-200',
  'Loja Esportiva': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Disponível: 'bg-slate-100 text-slate-600 border-slate-200',
};

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function getSafeLogoUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) return trimmed;
  return getSafeExternalUrl(trimmed);
}

function sanitizePhoneDigits(raw?: string): string {
  return (raw || '').replace(/\D/g, '');
}

function getSafeInstagramHandle(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '');
  return /^[a-zA-Z0-9._]{1,30}$/.test(cleaned) ? cleaned : null;
}

export const SponsorBanner: React.FC<SponsorBannerProps> = ({
  placement,
  rotationMs = 7000,
}) => {
  const { t } = useTranslation();
  const activeSponsors = useMemo<SponsorItem[]>(
    () => SPONSORS.filter(s => s.active),
    []
  );
  const [index, setIndex] = useState(0);
  const [isVisible, setIsVisible] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const [showContact, setShowContact] = useState(false);
  const [showDescription, setShowDescription] = useState(false);
  const [copiedField, setCopiedField] = useState<'email' | 'phone' | null>(null);
  const impressedRef = useRef<Set<string>>(new Set());
  const fadeTimeoutRef = useRef<number | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const didSwipeRef = useRef(false);

  const safeIndex = activeSponsors.length > 0 ? index % activeSponsors.length : 0;
  const current = activeSponsors[safeIndex];

  // Track unique impression per sponsor + placement once per session mount
  useEffect(() => {
    if (!current) return;
    const key = `${placement}:${current.id}`;
    if (impressedRef.current.has(key)) return;
    impressedRef.current.add(key);
    trackSponsorMetric({
      sponsorId: current.id,
      sponsorName: current.name,
      eventType: 'impression',
      placement,
    });
  }, [current, placement]);

  // Smooth rotation with fade transition (resets countdown after manual swipe/tap)
  useEffect(() => {
    if (activeSponsors.length <= 1 || isPaused || showContact || showDescription) return;
    const timer = window.setTimeout(() => {
      setSlideDirection(1);
      setIsVisible(false);
      fadeTimeoutRef.current = window.setTimeout(() => {
        setIndex(prev => (prev + 1) % activeSponsors.length);
        setIsVisible(true);
      }, 220);
    }, rotationMs);

    return () => {
      window.clearTimeout(timer);
      if (fadeTimeoutRef.current !== null) {
        window.clearTimeout(fadeTimeoutRef.current);
      }
    };
  }, [safeIndex, activeSponsors.length, isPaused, showContact, showDescription, rotationMs]);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const goToIndex = (targetIdx: number, direction: 1 | -1) => {
    if (activeSponsors.length <= 1) return;
    const normalized = (targetIdx + activeSponsors.length) % activeSponsors.length;
    if (normalized === safeIndex) return;
    if (fadeTimeoutRef.current !== null) {
      window.clearTimeout(fadeTimeoutRef.current);
    }
    setSlideDirection(direction);
    setShowContact(false);
    setShowDescription(false);
    setIsVisible(false);
    fadeTimeoutRef.current = window.setTimeout(() => {
      setIndex(normalized);
      setIsVisible(true);
    }, 160);
  };

  const handleSelectDot = (targetIdx: number) => {
    goToIndex(targetIdx, targetIdx >= safeIndex ? 1 : -1);
  };

  const handlePrev = () => goToIndex(safeIndex - 1, -1);
  const handleNext = () => goToIndex(safeIndex + 1, 1);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (activeSponsors.length <= 1) return;
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    didSwipeRef.current = false;
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setIsPaused(false);
    if (!start || activeSponsors.length <= 1) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      didSwipeRef.current = true;
      if (dx < 0) {
        handleNext();
      } else {
        handlePrev();
      }
      window.setTimeout(() => {
        didSwipeRef.current = false;
      }, 250);
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    setIsPaused(false);
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (didSwipeRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didSwipeRef.current = false;
    }
  };

  const handleCopy = async (field: 'email' | 'phone', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  };

  if (!current) return null;

  const safeUrl = getSafeExternalUrl(current.url);
  const safeLogoUrl = getSafeLogoUrl(current.logo?.url);
  const isWideLogo = Boolean(safeLogoUrl && current.logo?.layout === 'wide');

  const contactEmail = current.contact?.email?.trim() || undefined;
  const contactPhoneDisplay = current.contact?.phoneDisplay?.trim() || undefined;
  const contactPhoneRaw = sanitizePhoneDigits(current.contact?.phoneRaw);
  const instagramHandle = getSafeInstagramHandle(current.contact?.instagram);
  const hasPhoneContact = Boolean(contactPhoneRaw && contactPhoneDisplay);
  const hasAdContact = Boolean(contactEmail || hasPhoneContact);

  // Only the "Disponível" ("Anuncie sua marca aqui") slot shows the megaphone CTA.
  const isAdSlot = current.badge === 'Disponível';
  const showDirectSponsorContacts =
    !isAdSlot && (hasPhoneContact || Boolean(instagramHandle) || Boolean(contactEmail));
  const useAboutAsCta = !isAdSlot && !safeUrl && Boolean(current.fullDescription);
  const wrapWholeCardInLink = Boolean(
    safeUrl && !showDirectSponsorContacts && !current.fullDescription
  );

  const logoBgClass = current.logo?.bgClass || 'bg-white border-slate-200/90';
  const logoPadClass =
    current.logo?.padClass || (isWideLogo ? 'px-2 py-1.5' : 'p-1');
  const badgeStyle =
    (current.badge && BADGE_STYLES[current.badge]) || BADGE_STYLES.Disponível;

  const handleExternalClick = (channel: SponsorChannel = 'site') => {
    trackSponsorMetric({
      sponsorId: current.id,
      sponsorName: current.name,
      eventType: 'click',
      placement,
      channel,
    });
  };

  const handleToggleContact = () => {
    setShowContact(prev => {
      const next = !prev;
      if (next) {
        setShowDescription(false);
        trackSponsorMetric({
          sponsorId: current.id,
          sponsorName: current.name,
          eventType: 'contact_open',
          placement,
          channel: 'contact',
        });
      }
      return next;
    });
  };

  const handleToggleDescription = () => {
    setShowDescription(prev => {
      const next = !prev;
      if (next) {
        setShowContact(false);
        trackSponsorMetric({
          sponsorId: current.id,
          sponsorName: current.name,
          eventType: 'about_open',
          placement,
          channel: 'about',
        });
      }
      return next;
    });
  };

  const badgeElement = current.badge ? (
    <span
      className={`text-[9px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badgeStyle}`}
    >
      {t(`sponsor.badges.${current.badge}`, { defaultValue: current.badge })}
    </span>
  ) : null;

  const ctaElement = safeUrl ? (
    wrapWholeCardInLink ? (
      <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1.5 rounded-xl whitespace-nowrap">
        <span>{current.ctaLabel}</span>
        <ExternalLink className="w-3 h-3" />
      </span>
    ) : (
      <a
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => handleExternalClick('site')}
        className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1.5 rounded-xl transition-colors whitespace-nowrap"
      >
        <span>{current.ctaLabel}</span>
        <ExternalLink className="w-3 h-3" />
      </a>
    )
  ) : useAboutAsCta ? (
    <button
      type="button"
      onClick={handleToggleDescription}
      aria-expanded={showDescription}
      className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
        showDescription
          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
          : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
      }`}
    >
      <span>{showDescription ? t('sponsor.collapse') : current.ctaLabel}</span>
      {showDescription ? (
        <ChevronUp className="w-3 h-3" />
      ) : (
        <ChevronDown className="w-3 h-3" />
      )}
    </button>
  ) : isAdSlot && hasAdContact ? (
    <button
      type="button"
      onClick={handleToggleContact}
      aria-expanded={showContact}
      aria-label={t('sponsor.viewContactAria')}
      className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
        showContact
          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
          : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
      }`}
    >
      <Megaphone className="w-3 h-3" />
      <span>{current.ctaLabel}</span>
    </button>
  ) : null;

  const logoElement = safeLogoUrl ? (
    isWideLogo ? (
      <div
        className={`h-14 w-36 sm:h-14 sm:w-40 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden ${logoBgClass} ${logoPadClass}`}
      >
        <img
          src={safeLogoUrl}
          alt={current.name}
          className="max-h-full max-w-full object-contain"
        />
      </div>
    ) : (
      <div
        className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden ${logoBgClass} ${logoPadClass}`}
      >
        <img
          src={safeLogoUrl}
          alt={current.name}
          className="max-h-full max-w-full object-contain"
        />
      </div>
    )
  ) : (
    <div
      className={`w-12 h-12 rounded-xl flex items-center justify-center text-xs font-extrabold tracking-tight shrink-0 shadow-xs ${current.monogram.accentClass}`}
    >
      {current.monogram.text}
    </div>
  );

  const directContactsElement = showDirectSponsorContacts ? (
    <div className="mt-1.5 flex items-center flex-wrap gap-x-3 gap-y-1">
      {hasPhoneContact && contactPhoneDisplay && (
        <a
          href={`tel:+${contactPhoneRaw}`}
          onClick={() => handleExternalClick('phone')}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:text-blue-700 transition-colors"
        >
          <Phone className="w-3 h-3 text-sky-600 shrink-0" />
          <span>{contactPhoneDisplay}</span>
        </a>
      )}
      {hasPhoneContact && (
        <a
          href={`https://wa.me/${contactPhoneRaw}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleExternalClick('whatsapp')}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
        >
          <MessageCircle className="w-3 h-3 shrink-0" />
          <span>WhatsApp</span>
        </a>
      )}
      {instagramHandle && (
        <a
          href={`https://www.instagram.com/${instagramHandle}/`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleExternalClick('instagram')}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-pink-700 hover:text-pink-800 hover:underline"
        >
          <Instagram className="w-3 h-3 shrink-0" />
          <span>@{instagramHandle}</span>
        </a>
      )}
      {contactEmail && (
        <a
          href={`mailto:${contactEmail}`}
          onClick={() => handleExternalClick('email')}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-800 hover:underline"
        >
          <Mail className="w-3 h-3 shrink-0" />
          <span className="truncate max-w-[160px]">{contactEmail}</span>
        </a>
      )}
      {!isAdSlot && safeUrl && current.fullDescription && (
        <button
          type="button"
          onClick={handleToggleDescription}
          aria-expanded={showDescription}
          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
        >
          <span>{showDescription ? t('sponsor.collapse') : t('sponsor.learnMore')}</span>
          {showDescription ? (
            <ChevronUp className="w-3 h-3 shrink-0" />
          ) : (
            <ChevronDown className="w-3 h-3 shrink-0" />
          )}
        </button>
      )}
    </div>
  ) : null;

  const slideClass = isVisible
    ? 'opacity-100 translate-x-0'
    : slideDirection === 1
      ? 'opacity-0 -translate-x-2'
      : 'opacity-0 translate-x-2';

  const innerContent = isWideLogo ? (
    <div
      className={`flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 transition-all duration-200 motion-reduce:transition-none ${slideClass}`}
    >
      <div className="flex items-center justify-between gap-2 sm:justify-start shrink-0">
        {logoElement}
        <div className="flex flex-col items-end gap-1.5 sm:hidden">
          {badgeElement}
          {ctaElement}
        </div>
      </div>

      <div className="min-w-0 flex-1">
        {badgeElement && (
          <div className="hidden sm:flex items-center gap-1.5 flex-wrap mb-0.5">
            {badgeElement}
          </div>
        )}
        <p className="text-[11px] text-slate-600 leading-snug line-clamp-2">
          {current.tagline}
        </p>
        {directContactsElement}
      </div>

      {ctaElement && <div className="hidden sm:block shrink-0">{ctaElement}</div>}
    </div>
  ) : (
    <div
      className={`flex items-center gap-3 sm:gap-3.5 transition-all duration-200 motion-reduce:transition-none ${slideClass}`}
    >
      {logoElement}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-extrabold text-slate-900 truncate">
            {current.name}
          </span>
          {badgeElement}
        </div>
        <p className="text-[11px] text-slate-600 leading-snug line-clamp-2 mt-0.5">
          {current.tagline}
        </p>
        {directContactsElement}
      </div>

      {ctaElement}
    </div>
  );

  return (
    <aside
      aria-label={t('sponsor.asideAria')}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onClickCapture={handleClickCapture}
      className="bg-white/95 rounded-2xl border border-slate-200/80 shadow-xs p-3.5 space-y-2.5 touch-pan-y select-none sm:select-auto overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
          {isAdSlot ? t('sponsor.availableLabel') : t('sponsor.sponsoredLabel')}
        </span>
        {activeSponsors.length > 1 && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handlePrev}
              aria-label={t('sponsor.prevAria')}
              className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div
              className="flex items-center"
              role="tablist"
              aria-label={t('sponsor.switchAria')}
            >
              {activeSponsors.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={t('sponsor.viewSponsorAria', { index: idx + 1, name: item.name })}
                  onClick={() => handleSelectDot(idx)}
                  className="p-1 cursor-pointer flex items-center"
                >
                  <span
                    className={`h-1.5 rounded-full transition-all block ${
                      idx === safeIndex
                        ? 'w-4 bg-blue-600'
                        : 'w-1.5 bg-slate-200 hover:bg-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleNext}
              aria-label={t('sponsor.nextAria')}
              className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {wrapWholeCardInLink && safeUrl ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleExternalClick('card')}
          className="block rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        >
          {innerContent}
        </a>
      ) : (
        <div>{innerContent}</div>
      )}

      {!isAdSlot && current.fullDescription && showDescription && (
        <div className="mt-2 pt-2.5 border-t border-slate-200/80 space-y-1.5 animate-in fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-slate-800">
              {t('sponsor.aboutPrefix', { name: current.name })}
            </span>
            <button
              type="button"
              onClick={() => setShowDescription(false)}
              className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label={t('sponsor.closeDescAria')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            {current.fullDescription}
          </p>
        </div>
      )}

      {isAdSlot && hasAdContact && showContact && (
        <div className="mt-2 pt-2.5 border-t border-slate-200/80 space-y-2 animate-in fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-slate-800">
              {t('sponsor.contactTitle', { label: current.ctaLabel })}
            </span>
            <button
              type="button"
              onClick={() => setShowContact(false)}
              className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label={t('sponsor.closeContactAria')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {contactEmail && (
            <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-2">
              <a
                href={`mailto:${contactEmail}`}
                onClick={() => handleExternalClick('email')}
                className="flex items-center gap-2 min-w-0 text-[11px] font-semibold text-blue-700 hover:underline truncate"
              >
                <Mail className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                <span className="truncate">{contactEmail}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('email', contactEmail)}
                className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 hover:text-blue-700 bg-white border border-slate-200 px-2 py-1 rounded-lg transition-colors cursor-pointer"
              >
                {copiedField === 'email' ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-700">{t('sponsor.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>{t('sponsor.copy')}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {hasPhoneContact && contactPhoneDisplay && (
            <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-2">
              <a
                href={`tel:+${contactPhoneRaw}`}
                onClick={() => handleExternalClick('phone')}
                className="flex items-center gap-2 min-w-0 text-[11px] font-semibold text-slate-800 hover:text-blue-700 hover:underline"
              >
                <Phone className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                <span>{contactPhoneDisplay}</span>
              </a>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`https://wa.me/${contactPhoneRaw}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleExternalClick('whatsapp')}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-1 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-3 h-3" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy('phone', contactPhoneDisplay)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 hover:text-blue-700 bg-white border border-slate-200 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                  aria-label={t('sponsor.copyPhoneAria')}
                >
                  {copiedField === 'phone' ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
