/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

const START_DATE = '2026-12-31';
const END_DATE = '2027-01-02';
const STORAGE_KEY = 'corridas_new_year_2027_seen_v1';

const FIREWORK_PALETTES = [
  ['#FBBF24', '#FEF08A', '#FFFFFF'], // Champagne & Gold
  ['#38BDF8', '#93C5FD', '#FFFFFF'], // Electric Sky
  ['#34D399', '#A7F3D0', '#FEF08A'], // Emerald Spark
  ['#FB7185', '#FDBA74', '#FEF08A'], // Coral Sunset
  ['#F59E0B', '#FDE68A', '#60A5FA'], // Navy & Gold Signature
];

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  palette: string[];
  trail: Array<{ x: number; y: number }>;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  twinkle: boolean;
}

function getBrazilDateIso(now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback to local date if Intl timeZone is unavailable
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isWithinNewYearWindow(now = new Date()): boolean {
  const today = getBrazilDateIso(now);
  return today >= START_DATE && today <= END_DATE;
}

interface NewYearCelebrationProps {
  athleteName?: string;
  isSplashVisible: boolean;
}

export default function NewYearCelebration({
  athleteName,
  isSplashVisible,
}: NewYearCelebrationProps) {
  const { i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage || i18n.language || 'pt-BR').toLowerCase();
  const [visible, setVisible] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const launchAtRef = useRef<((x: number, y: number) => void) | null>(null);

  useEffect(() => {
    if (isSplashVisible) return;
    if (!isWithinNewYearWindow()) return;

    try {
      if (window.localStorage.getItem(STORAGE_KEY) === '1') {
        return;
      }
    } catch {
      // Proceed if storage is blocked
    }

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [isSplashVisible]);

  const handleClose = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setVisible(false);
  };

  // Close with Escape key
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  // HTML5 Canvas Fireworks animation (respects prefers-reduced-motion)
  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Subtle background stars
    const stars = Array.from({ length: 48 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height * 0.72,
      r: 0.7 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    if (reducedMotion) {
      ctx.clearRect(0, 0, width, height);
      for (const s of stars) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      return () => {
        window.removeEventListener('resize', resize);
      };
    }

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];

    const explode = (x: number, y: number, palette: string[]) => {
      const count = 42 + Math.floor(Math.random() * 24);
      const isWillow = Math.random() > 0.55;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        const speed = (isWillow ? 1.8 : 2.2) + Math.random() * 4.4;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          decay: isWillow ? 0.011 + Math.random() * 0.008 : 0.015 + Math.random() * 0.011,
          size: 1.5 + Math.random() * 1.8,
          color: palette[Math.floor(Math.random() * palette.length)],
          gravity: isWillow ? 0.065 : 0.045,
          drag: 0.968,
          twinkle: Math.random() > 0.45,
        });
      }
    };

    const launchRocket = (targetX?: number, targetY?: number) => {
      const palette =
        FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
      const startX =
        typeof targetX === 'number'
          ? Math.max(40, Math.min(width - 40, targetX + (Math.random() - 0.5) * 40))
          : width * (0.14 + Math.random() * 0.72);
      const destX = typeof targetX === 'number' ? targetX : startX + (Math.random() - 0.5) * 90;
      const destY =
        typeof targetY === 'number'
          ? Math.max(60, Math.min(height * 0.65, targetY))
          : height * (0.14 + Math.random() * 0.34);

      const frames = 28 + Math.random() * 14;
      rockets.push({
        x: startX,
        y: height + 10,
        vx: (destX - startX) / frames,
        vy: (destY - (height + 10)) / frames,
        targetY: destY,
        color: palette[0],
        palette,
        trail: [],
      });
    };

    launchAtRef.current = (x: number, y: number) => {
      const palette =
        FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
      explode(x, y, palette);
    };

    // Initial celebratory volley
    launchRocket(width * 0.25, height * 0.22);
    window.setTimeout(() => launchRocket(width * 0.75, height * 0.2), 260);
    window.setTimeout(() => launchRocket(width * 0.5, height * 0.16), 540);

    let lastLaunch = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      // Translucent clear for smooth luminous trails
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';

      // Draw gentle twinkling stars
      for (const s of stars) {
        const twinkleAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(now * 0.002 + s.phase));
        ctx.fillStyle = `rgba(254, 240, 138, ${twinkleAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (now - lastLaunch > 850 + Math.random() * 650 && rockets.length < 5) {
        launchRocket();
        lastLaunch = now;
      }

      // Update rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 7) r.trail.shift();
        r.x += r.vx;
        r.y += r.vy;

        // Draw rocket tail
        for (let t = 0; t < r.trail.length; t++) {
          const pt = r.trail[t];
          const a = ((t + 1) / r.trail.length) * 0.7;
          ctx.fillStyle = r.color;
          ctx.globalAlpha = a;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (r.y <= r.targetY) {
          explode(r.x, r.y, r.palette);
          rockets.splice(i, 1);
        }
      }

      // Update sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.alpha -= p.decay;

        if (p.alpha <= 0.02) {
          sparks.splice(i, 1);
          continue;
        }

        const flicker = p.twinkle && Math.random() > 0.72 ? 0.45 : 1;
        ctx.globalAlpha = Math.max(0, p.alpha * flicker);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      launchAtRef.current = null;
    };
  }, [visible]);

  if (!visible) return null;

  const firstName = athleteName?.trim().split(/\s+/)[0] || '';

  const copy = lang.startsWith('en')
    ? {
        kicker: 'CORRIDAS DE RUA · 2027',
        title: firstName ? `Happy New Year, ${firstName}!` : 'Happy New Year, 2027!',
        body: 'May 2027 bring you health, smooth miles, new personal bests, and unforgettable runs with our community.',
        hint: 'Tap the night sky to launch more fireworks',
        cta: "Let's Run in 2027",
        closeAria: 'Close New Year message',
      }
    : lang.startsWith('es')
      ? {
          kicker: 'CORRIDAS DE RUA · 2027',
          title: firstName ? `¡Feliz Año Nuevo, ${firstName}!` : '¡Feliz Año Nuevo 2027!',
          body: 'Que 2027 te traiga salud, buen ritmo, nuevas metas cumplidas y muchos kilómetros increíbles junto a nuestra comunidad.',
          hint: 'Toca el cielo para lanzar más fuegos artificiales',
          cta: 'A correr en 2027',
          closeAria: 'Cerrar mensaje de Año Nuevo',
        }
      : {
          kicker: 'CORRIDAS DE RUA · 2027',
          title: firstName ? `Feliz Ano Novo, ${firstName}!` : 'Feliz Ano Novo, 2027!',
          body: 'Que 2027 traga saúde, pace leve, novas conquistas e muitos quilômetros incríveis ao lado da nossa comunidade.',
          hint: 'Toque no céu para soltar mais fogos de artifício',
          cta: 'Vamos correr em 2027',
          closeAria: 'Fechar mensagem de Ano Novo',
        };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-year-2027-title"
      onClick={(e) => {
        if (e.target === e.currentTarget || e.target === canvasRef.current) {
          launchAtRef.current?.(e.clientX, e.clientY);
        }
      }}
      className="fixed inset-0 z-[80] bg-[#060b1b]/90 backdrop-blur-xs flex items-center justify-center p-5 overflow-hidden select-none"
    >
      {/* Full-viewport Fireworks Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-auto cursor-pointer"
      />

      {/* Celebratory Editorial Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-sm rounded-3xl bg-[#101830]/92 border border-amber-300/35 shadow-[0_24px_70px_rgba(0,0,0,0.65)] px-6 py-7 text-center text-slate-100"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label={copy.closeAria}
          className="absolute top-3.5 right-3.5 w-10 h-10 rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <p className="text-[11px] font-bold tracking-[0.22em] text-amber-300 uppercase">
          {copy.kicker}
        </p>

        <div
          aria-hidden="true"
          className="mt-2 text-5xl sm:text-6xl font-black tracking-tight bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 bg-clip-text text-transparent leading-none"
        >
          2027
        </div>

        <h2
          id="new-year-2027-title"
          className="mt-3 text-xl sm:text-2xl font-extrabold text-white tracking-tight leading-snug"
        >
          {copy.title}
        </h2>

        <p className="mt-3 text-sm text-slate-200 leading-relaxed">
          {copy.body}
        </p>

        <p className="mt-4 text-[11px] text-amber-200/80 font-medium">
          {copy.hint}
        </p>

        <button
          type="button"
          onClick={handleClose}
          className="mt-5 w-full min-h-[44px] py-3 px-6 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.99] text-[#101830] font-extrabold text-sm shadow-lg shadow-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 transition-all cursor-pointer"
        >
          {copy.cta}
        </button>
      </div>
    </div>
  );
}
