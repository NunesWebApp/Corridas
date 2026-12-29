/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface SplashScreenProps {
  onFinish: () => void;
  minDurationMs?: number;
}

const SPEED_STREAKS: Array<{
  top: string;
  width: string;
  height: string;
  duration: string;
  delay: string;
  color: string;
}> = [
  { top: '14%', width: '160px', height: '2px', duration: '1.15s', delay: '-0.2s', color: 'from-transparent via-sky-400/75 to-transparent' },
  { top: '24%', width: '210px', height: '2.5px', duration: '0.92s', delay: '-0.6s', color: 'from-transparent via-orange-400/80 to-transparent' },
  { top: '36%', width: '130px', height: '1.5px', duration: '1.35s', delay: '-0.9s', color: 'from-transparent via-cyan-300/65 to-transparent' },
  { top: '48%', width: '240px', height: '3px', duration: '0.84s', delay: '-0.35s', color: 'from-transparent via-sky-300/85 to-transparent' },
  { top: '56%', width: '190px', height: '2px', duration: '1.05s', delay: '-0.75s', color: 'from-transparent via-amber-400/80 to-transparent' },
  { top: '67%', width: '150px', height: '2px', duration: '1.22s', delay: '-0.1s', color: 'from-transparent via-orange-500/75 to-transparent' },
  { top: '76%', width: '220px', height: '2.5px', duration: '0.95s', delay: '-0.5s', color: 'from-transparent via-sky-400/70 to-transparent' },
  { top: '86%', width: '140px', height: '1.5px', duration: '1.4s', delay: '-0.8s', color: 'from-transparent via-amber-300/60 to-transparent' },
];

export default function SplashScreen({ onFinish, minDurationMs = 6000 }: SplashScreenProps) {
  const { t } = useTranslation();
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, minDurationMs);

    return () => {
      window.clearTimeout(exitTimer);
    };
  }, [minDurationMs]);

  useEffect(() => {
    if (!exiting) return;
    const finishTimer = window.setTimeout(() => {
      onFinish();
    }, 460);
    return () => window.clearTimeout(finishTimer);
  }, [exiting, onFinish]);

  const handleSkip = () => {
    if (!exiting) setExiting(true);
  };

  return (
    <div
      onClick={handleSkip}
      role="status"
      aria-label="Carregando Corridas de Rua"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer transition-all duration-500 ease-out ${
        exiting ? 'opacity-0 scale-[1.04] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 88% 48%, rgba(249,115,22,0.28) 0%, rgba(16,24,48,0) 44%), radial-gradient(circle at 18% 36%, rgba(56,189,248,0.22) 0%, rgba(10,18,36,0) 48%), linear-gradient(160deg, #091124 0%, #101b36 52%, #172038 100%)',
      }}
    >
      {/* Parallax Speed Streaks Layer (right → left opposite runner sprint direction) */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        {SPEED_STREAKS.map((s, idx) => (
          <div
            key={idx}
            className={`splash-streak absolute left-0 rounded-full bg-gradient-to-r ${s.color}`}
            style={{
              top: s.top,
              width: s.width,
              height: s.height,
              animationDuration: s.duration,
              animationDelay: s.delay,
            }}
          />
        ))}
      </div>

      {/* Subtle Sunrise Finish Glow */}
      <div
        className="absolute -right-24 top-1/2 -translate-y-1/2 w-72 h-72 rounded-full bg-amber-400/20 blur-3xl pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="absolute -left-20 top-1/3 w-64 h-64 rounded-full bg-sky-500/15 blur-3xl pointer-events-none"
        aria-hidden="true"
      />

      {/* Central Hero Runner & Brand Block */}
      <div className="relative z-10 flex flex-col items-center px-6 max-w-sm w-full">
        {/* Dual Energy Aura Rings + Runner Artwork */}
        <div className="relative flex items-center justify-center mb-7">
          <div
            className="splash-aura absolute -inset-5 rounded-[2.6rem] bg-gradient-to-tr from-sky-400/35 via-transparent to-orange-500/40 blur-xl"
            aria-hidden="true"
          />
          <div
            className="absolute -inset-2 rounded-[2.2rem] border border-sky-400/25"
            aria-hidden="true"
          />
          <div className="splash-runner relative w-40 h-40 sm:w-44 sm:h-44 rounded-[2rem] overflow-hidden shadow-2xl shadow-black/50 ring-2 ring-white/20 bg-slate-900">
            <img
              src="/icons/app-logo-512.png"
              alt={t('app.logoAlt')}
              width={176}
              height={176}
              loading="eager"
              decoding="sync"
              className="w-full h-full object-cover"
            />
            {/* Subtle diagonal specular sheen */}
            <div
              className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-transparent pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Brand Typography */}
        <div className="splash-brand-rise text-center space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            {t('app.title')}
          </h1>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-300/90">
            {t('app.subtitle')}
          </p>
        </div>

        {/* Kinetic Progress Track */}
        <div className="splash-brand-rise w-52 h-1.5 rounded-full bg-white/12 overflow-hidden mt-7 ring-1 ring-white/10">
          <div className="splash-progress-fill h-full w-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-orange-400 shadow-[0_0_12px_rgba(249,115,22,0.7)]" />
        </div>
      </div>

      {/* Moving Asphalt Horizon Dashes */}
      <div
        className="absolute inset-x-0 bottom-14 h-4 overflow-hidden opacity-45 pointer-events-none"
        aria-hidden="true"
      >
        <div className="splash-road-track flex items-center w-[200%]">
          {Array.from({ length: 16 }).map((_, i) => (
            <div key={i} className="w-[6.25%] flex justify-center">
              <span className="block w-10 h-1 rounded-full bg-gradient-to-r from-sky-300/60 to-amber-300/80" />
            </div>
          ))}
        </div>
      </div>

      {/* Developer Attribution */}
      <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] inset-x-0 flex items-center justify-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-400" aria-hidden="true" />
        <span className="text-slate-200 font-extrabold">NunesWebApp</span>
        <span aria-hidden="true">·</span>
        <span>{t('app.developer')}</span>
      </div>
    </div>
  );
}
