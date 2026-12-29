/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Trophy, Zap } from 'lucide-react';
import { Run } from '../App';

interface RacePredictorModalProps {
  runs: Run[];
  onClose: () => void;
}

export default function RacePredictorModal({ runs, onClose }: RacePredictorModalProps) {
  const { t } = useTranslation();
  const bestRun = useMemo(() => {
    const candidates = runs.filter(r => r.distance >= 1 && r.timeSeconds > 0 && r.paceSeconds > 0);
    if (candidates.length === 0) return runs[0] || null;
    // Use highest Riegel performance score (lowest projected 10k time)
    return candidates.reduce((best, cur) => {
      const best10k = best.timeSeconds * Math.pow(10 / best.distance, 1.06);
      const cur10k = cur.timeSeconds * Math.pow(10 / cur.distance, 1.06);
      return cur10k < best10k ? cur : best;
    }, candidates[0]);
  }, [runs]);

  const [selectedRunId, setSelectedRunId] = useState<string>(bestRun?.id || '');

  useEffect(() => {
    if (!selectedRunId || !runs.some(r => r.id === selectedRunId)) {
      setSelectedRunId(bestRun?.id || '');
    }
  }, [bestRun, runs, selectedRunId]);

  const formatTime = (secs: number) => {
    const r = Math.round(secs);
    const h = Math.floor(r / 3600);
    const m = Math.floor((r % 3600) / 60);
    const s = r % 60;
    if (h > 0) return `${h}h ${m < 10 ? '0' : ''}${m}m ${s < 10 ? '0' : ''}${s}s`;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatPace = (secs: number) => {
    if (!secs || isNaN(secs)) return '-';
    const r = Math.round(secs);
    const m = Math.floor(r / 60);
    const s = r % 60;
    return `${m}:${s < 10 ? '0' : ''}${s} min/km`;
  };

  const formatBrDate = (iso: string) => {
    const parts = iso.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
  };

  const baseRun = useMemo(() => {
    return runs.find(r => r.id === selectedRunId) || bestRun;
  }, [runs, selectedRunId, bestRun]);

  const predictions = useMemo(() => {
    if (!baseRun || baseRun.distance <= 0 || baseRun.timeSeconds <= 0) return [];
    const d1 = baseRun.distance;
    const t1 = baseRun.timeSeconds;

    const targets = [
      { key: '5k', name: t('predictor.targets.5k'), dist: 5.0 },
      { key: '10k', name: t('predictor.targets.10k'), dist: 10.0 },
      { key: 'half', name: t('predictor.targets.half'), dist: 21.1 },
      { key: 'full', name: t('predictor.targets.full'), dist: 42.2 },
    ];

    return targets.map(target => {
      // Riegel formula: T2 = T1 * (D2 / D1)^1.06
      const predictedSecs = t1 * Math.pow(target.dist / d1, 1.06);
      const paceSecs = predictedSecs / target.dist;
      return {
        ...target,
        timeSeconds: predictedSecs,
        paceSeconds: paceSecs,
        isExactBase: Math.abs(target.dist - d1) < 0.08,
      };
    });
  }, [baseRun, t]);

  if (runs.length === 0) {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={e => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bg-white w-full max-w-sm rounded-3xl p-6 text-center space-y-4 shadow-2xl">
          <Trophy className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">{t('predictor.emptyTitle')}</h2>
          <p className="text-xs text-slate-500">
            {t('predictor.emptyDesc')}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-xs font-bold"
          >
            {t('predictor.close')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in slide-in-from-bottom-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Trophy className="w-4 h-4" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">{t('predictor.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          {t('predictor.introPrefix')} <strong>{t('predictor.introFormula')}</strong> {t('predictor.introSuffix')}
        </p>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">{t('predictor.baseRunLabel')}</label>
          <select
            value={baseRun?.id || ''}
            onChange={e => setSelectedRunId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500"
          >
            {runs.map(r => (
              <option key={r.id} value={r.id}>
                {bestRun?.id === r.id ? t('predictor.bestPrefix') : ''}
                {formatBrDate(r.date)} — {r.distance.toFixed(2).replace('.', ',')} km {t('predictor.inTime')} {formatTime(r.timeSeconds)} ({formatPace(r.paceSeconds)})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2.5 pt-1">
          {predictions.map(p => (
            <div
              key={p.key}
              className="bg-gradient-to-r from-blue-50 to-indigo-50/50 p-4 rounded-2xl border border-blue-100 flex items-center justify-between"
            >
              <div>
                <div className="flex items-center space-x-1.5">
                  <span className="text-xs font-extrabold text-blue-700 uppercase tracking-wide">{p.name}</span>
                  {p.isExactBase && (
                    <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full inline-flex items-center space-x-0.5">
                      <Zap className="w-2.5 h-2.5" />
                      <span>{t('predictor.baseBadge')}</span>
                    </span>
                  )}
                </div>
                <div className="text-xl font-black text-slate-900 mt-0.5">{formatTime(p.timeSeconds)}</div>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold text-slate-400 block">{t('predictor.paceNeeded')}</span>
                <span className="text-sm font-extrabold text-emerald-700">{formatPace(p.paceSeconds)}</span>
              </div>
            </div>
          ))}
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          {t('predictor.disclaimer')}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-2xl font-bold text-xs shadow-md transition-all"
        >
          {t('predictor.gotIt')}
        </button>
      </div>
    </div>
  );
}
