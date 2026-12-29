import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Trophy, Sparkles, Flame, CheckCircle2, X } from 'lucide-react';
import { playSound } from '../utils/audio';

export interface CelebrationPayload {
  kind: 'weekly' | 'monthly' | 'both';
  weekKm: number;
  weeklyGoal: number;
  monthKm: number;
  monthlyGoal: number;
}

interface GoalCelebrationProps {
  celebration: CelebrationPayload | null;
  onClose: () => void;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vr: number;
  shape: 'rect' | 'circle' | 'ribbon';
  alpha: number;
  decay: number;
  wobble: number;
  wobbleSpeed: number;
}

const COLORS = ['#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#fbbf24', '#14b8a6', '#f97316'];

function fmtKm(km: number): string {
  return `${km.toFixed(2).replace('.', ',')} km`;
}

export default function GoalCelebration({ celebration, onClose }: GoalCelebrationProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!celebration) return;
    playSound('goal_achieved');
  }, [celebration]);

  useEffect(() => {
    if (!celebration) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [celebration, onClose]);

  useEffect(() => {
    if (!celebration) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: ConfettiParticle[] = [];

    const spawnBurst = (originX: number, originY: number, count: number, spreadAngle: number, baseAngle: number) => {
      const shapes: ConfettiParticle['shape'][] = ['rect', 'circle', 'ribbon'];
      for (let i = 0; i < count; i++) {
        const angle = baseAngle + (Math.random() - 0.5) * spreadAngle;
        const speed = 7 + Math.random() * 11;
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - (2 + Math.random() * 3),
          size: 6 + Math.random() * 7,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.25,
          shape: shapes[Math.floor(Math.random() * shapes.length)],
          alpha: 1,
          decay: 0.0032 + Math.random() * 0.0035,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.08 + Math.random() * 0.08,
        });
      }
    };

    const w = window.innerWidth;
    const h = window.innerHeight;
    spawnBurst(w * 0.15, h * 0.85, 48, 0.9, -Math.PI * 0.38);
    spawnBurst(w * 0.85, h * 0.85, 48, 0.9, -Math.PI * 0.62);
    spawnBurst(w * 0.5, h * 0.12, 55, Math.PI * 0.9, Math.PI * 0.5);

    const secondWaveTimer = window.setTimeout(() => {
      const cw = window.innerWidth;
      const ch = window.innerHeight;
      spawnBurst(cw * 0.5, ch * 0.28, 60, Math.PI * 1.8, -Math.PI * 0.5);
    }, 650);

    let rafId = 0;
    const tick = () => {
      const cw = window.innerWidth;
      const ch = window.innerHeight;
      ctx.clearRect(0, 0, cw, ch);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.wobble += p.wobbleSpeed;
        p.x += p.vx + Math.sin(p.wobble) * 1.4;
        p.y += p.vy;
        p.vy += 0.24; // gravity
        p.vx *= 0.992; // air drag
        p.rotation += p.vr;
        p.alpha -= p.decay;

        if (p.alpha <= 0 || p.y > ch + 40) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.48, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'ribbon') {
          ctx.fillRect(-p.size * 0.9, -p.size * 0.22, p.size * 1.8, p.size * 0.44);
        } else {
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        }
        ctx.restore();
      }

      if (particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(secondWaveTimer);
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(rafId);
    };
  }, [celebration]);

  if (!celebration) return null;

  const { kind, weekKm, weeklyGoal, monthKm, monthlyGoal } = celebration;
  const weekPct = weeklyGoal > 0 ? Math.round((weekKm / weeklyGoal) * 100) : 0;
  const monthPct = monthlyGoal > 0 ? Math.round((monthKm / monthlyGoal) * 100) : 0;
  const weekExtra = Math.max(0, weekKm - weeklyGoal);
  const monthExtra = Math.max(0, monthKm - monthlyGoal);

  const isExceeded =
    kind === 'both'
      ? weekExtra > 0 || monthExtra > 0
      : kind === 'weekly'
        ? weekExtra > 0
        : monthExtra > 0;

  const title =
    kind === 'both'
      ? t('celebration.bothTitle')
      : kind === 'weekly'
        ? isExceeded
          ? t('celebration.weeklyExceeded')
          : t('celebration.weeklyHit')
        : isExceeded
          ? t('celebration.monthlyExceeded')
          : t('celebration.monthlyHit');

  const subtitle =
    kind === 'both'
      ? t('celebration.bothSub')
      : kind === 'weekly'
        ? t('celebration.weeklySub')
        : t('celebration.monthlySub');

  const badgeGradient =
    kind === 'both'
      ? 'from-amber-400 via-emerald-500 to-blue-600'
      : kind === 'weekly'
        ? 'from-amber-400 via-orange-500 to-emerald-500'
        : 'from-emerald-400 via-teal-500 to-blue-600';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-5 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-0" />

      <div
        className="relative z-10 w-full max-w-sm bg-white rounded-3xl p-6 text-center shadow-2xl border border-white/60 overflow-hidden animate-in fade-in zoom-in-95"
        onClick={e => e.stopPropagation()}
      >
        <div className={`absolute inset-x-0 top-0 h-2 bg-gradient-to-r ${badgeGradient}`} />

        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          aria-label={t('celebration.closeLabel')}
        >
          <X className="w-5 h-5" />
        </button>

        {/* Animated Trophy Emblem */}
        <div className="relative mx-auto w-24 h-24 mt-2 mb-4 flex items-center justify-center">
          <div className={`absolute inset-0 rounded-full bg-gradient-to-tr ${badgeGradient} opacity-20 animate-ping`} />
          <div className={`absolute inset-1.5 rounded-full bg-gradient-to-tr ${badgeGradient} opacity-15`} />
          <div
            className={`relative w-20 h-20 rounded-full bg-gradient-to-tr ${badgeGradient} flex items-center justify-center text-white shadow-xl animate-bounce`}
          >
            {kind === 'weekly' ? (
              <Flame className="w-10 h-10 stroke-[2.2]" />
            ) : (
              <Trophy className="w-10 h-10 stroke-[2.2]" />
            )}
          </div>
          <Sparkles className="w-5 h-5 text-amber-400 absolute -top-0.5 right-1 animate-pulse" />
          <Sparkles className="w-4 h-4 text-emerald-500 absolute bottom-1 -left-0.5 animate-pulse" />
        </div>

        <span className="inline-flex items-center space-x-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full mb-2">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{t('celebration.goalCompleted')}</span>
        </span>

        <h2 className="text-2xl font-black tracking-tight text-slate-900">{title}</h2>
        <p className="text-xs text-slate-600 leading-relaxed mt-1.5">{subtitle}</p>

        <div className="mt-5 space-y-2.5 text-left">
          {(kind === 'weekly' || kind === 'both') && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
                  {t('celebration.weeklyLabel')}
                </span>
                <strong className="text-base font-black text-slate-900">
                  {fmtKm(weekKm)}{' '}
                  <span className="text-xs font-semibold text-slate-500">/ {weeklyGoal} km</span>
                </strong>
                {weekExtra > 0.01 && (
                  <span className="block text-[10px] font-bold text-emerald-700 mt-0.5">
                    {t('celebration.extra', { km: fmtKm(weekExtra) })}
                  </span>
                )}
              </div>
              <span className="text-sm font-black text-emerald-700 bg-white border border-emerald-200 px-2.5 py-1 rounded-xl shrink-0">
                {weekPct}%
              </span>
            </div>
          )}

          {(kind === 'monthly' || kind === 'both') && (
            <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                  {t('celebration.monthlyLabel')}
                </span>
                <strong className="text-base font-black text-slate-900">
                  {fmtKm(monthKm)}{' '}
                  <span className="text-xs font-semibold text-slate-500">/ {monthlyGoal} km</span>
                </strong>
                {monthExtra > 0.01 && (
                  <span className="block text-[10px] font-bold text-emerald-700 mt-0.5">
                    {t('celebration.extra', { km: fmtKm(monthExtra) })}
                  </span>
                )}
              </div>
              <span className="text-sm font-black text-emerald-700 bg-white border border-emerald-200 px-2.5 py-1 rounded-xl shrink-0">
                {monthPct}%
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`mt-5 w-full bg-gradient-to-r ${badgeGradient} hover:brightness-105 text-white font-extrabold py-3.5 rounded-2xl text-sm shadow-lg transition-all active:scale-95`}
        >
          {t('celebration.cta')}
        </button>
      </div>
    </div>
  );
}
