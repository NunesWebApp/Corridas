/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Plus, Trash2, Edit3, Footprints, AlertCircle, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Run } from '../App';

export interface Shoe {
  id: string;
  name: string;
  brand: string;
  nickname?: string;
  color?: string;
  maxKm: number;
  active: boolean;
}

export const SHOE_COLORS = [
  { id: 'blue', label: 'Azul', hex: '#2563eb' },
  { id: 'emerald', label: 'Verde', hex: '#059669' },
  { id: 'amber', label: 'Âmbar', hex: '#d97706' },
  { id: 'rose', label: 'Coral', hex: '#e11d48' },
  { id: 'violet', label: 'Violeta', hex: '#7c3aed' },
  { id: 'slate', label: 'Grafite', hex: '#334155' },
];

interface ShoeTrackerModalProps {
  shoes: Shoe[];
  onSaveShoe: (shoe: Shoe) => void;
  onDeleteShoe: (id: string) => void;
  onSetDefaultShoe: (id: string) => void;
  runs: Run[];
  onClose: () => void;
}

export default function ShoeTrackerModal({
  shoes,
  onSaveShoe,
  onDeleteShoe,
  onSetDefaultShoe,
  runs,
  onClose,
}: ShoeTrackerModalProps) {
  const { t } = useTranslation();
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [nickname, setNickname] = useState('');
  const [color, setColor] = useState('#2563eb');
  const [maxKm, setMaxKm] = useState('600');
  const [active, setActive] = useState(true);
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const calculateShoeKm = (shoeId: string) => {
    return runs
      .filter(r => r.shoeId === shoeId)
      .reduce((sum, r) => sum + r.distance, 0);
  };

  const countShoeRuns = (shoeId: string) => {
    return runs.filter(r => r.shoeId === shoeId).length;
  };

  const handleOpenAdd = () => {
    setEditingId(null);
    setName('');
    setBrand('');
    setNickname('');
    setColor('#2563eb');
    setMaxKm('600');
    setActive(shoes.length === 0);
    setError('');
    setIsAdding(true);
  };

  const handleOpenEdit = (shoe: Shoe) => {
    setEditingId(shoe.id);
    setName(shoe.name);
    setBrand(shoe.brand);
    setNickname(shoe.nickname || '');
    setColor(shoe.color || '#2563eb');
    setMaxKm(shoe.maxKm.toString());
    setActive(shoe.active);
    setError('');
    setIsAdding(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('shoes.errName'));
      return;
    }
    const maxNum = parseFloat(maxKm);
    if (isNaN(maxNum) || maxNum < 50 || maxNum > 3000) {
      setError(t('shoes.errMaxKm'));
      return;
    }

    onSaveShoe({
      id: editingId || Date.now().toString(),
      name: name.trim(),
      brand: brand.trim() || t('shoes.generic'),
      nickname: nickname.trim() || undefined,
      color,
      maxKm: Math.round(maxNum),
      active,
    });
    setIsAdding(false);
  };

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
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Footprints className="w-4 h-4" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">{t('shoes.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isAdding ? (
          <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
            <h3 className="text-xs font-extrabold uppercase text-slate-400 tracking-wider">
              {editingId ? t('shoes.editTitle') : t('shoes.newTitle')}
            </h3>
            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('shoes.brand')}</label>
                <input
                  type="text"
                  placeholder={t('shoes.brandPlaceholder')}
                  value={brand}
                  onChange={e => setBrand(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('shoes.model')}</label>
                <input
                  type="text"
                  placeholder={t('shoes.modelPlaceholder')}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('shoes.nickname')}</label>
                <input
                  type="text"
                  placeholder={t('shoes.nicknamePlaceholder')}
                  value={nickname}
                  onChange={e => setNickname(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('shoes.limitKm')}</label>
                <input
                  type="number"
                  min="50"
                  max="3000"
                  value={maxKm}
                  onChange={e => setMaxKm(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t('shoes.colorLabel')}</label>
              <div className="flex items-center space-x-2.5">
                {SHOE_COLORS.map(c => {
                  const colorName = t(`shoes.colors.${c.id}`);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setColor(c.hex)}
                      className={`w-7 h-7 rounded-full transition-all border-2 ${
                        color === c.hex ? 'border-slate-900 scale-110 shadow-sm' : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                      title={colorName}
                      aria-label={colorName}
                    />
                  );
                })}
              </div>
            </div>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 block">{t('shoes.defaultActive')}</span>
                <span className="text-[10px] text-slate-500">{t('shoes.defaultActiveHint')}</span>
              </div>
              <input
                type="checkbox"
                checked={active}
                onChange={e => setActive(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>

            <div className="flex space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl text-xs font-bold"
              >
                {t('shoes.cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-xs font-bold shadow-sm"
              >
                {t('shoes.save')}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">{t('shoes.subtitle')}</span>
              <button
                type="button"
                onClick={handleOpenAdd}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-3 py-2 rounded-xl text-xs inline-flex items-center space-x-1 shadow-xs shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('shoes.newBtn')}</span>
              </button>
            </div>

            {shoes.length === 0 ? (
              <div className="bg-slate-50 border border-slate-100 rounded-2xl p-6 text-center space-y-1.5">
                <Footprints className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-600">{t('shoes.emptyTitle')}</p>
                <p className="text-[11px] text-slate-400">
                  {t('shoes.emptyDesc')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
                {shoes.map(shoe => {
                  const km = calculateShoeKm(shoe.id);
                  const count = countShoeRuns(shoe.id);
                  const rawPct = shoe.maxKm > 0 ? (km / shoe.maxKm) * 100 : 0;
                  const pct = Math.min(100, rawPct);
                  const barColor = rawPct > 90 ? 'bg-rose-500' : rawPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';
                  const statusBadge =
                    rawPct > 90
                      ? { text: t('shoes.replaceNow'), cls: 'bg-rose-50 text-rose-700 border-rose-200', icon: AlertTriangle }
                      : rawPct >= 70
                        ? { text: t('shoes.mediumWear'), cls: 'bg-amber-50 text-amber-700 border-amber-200', icon: AlertCircle }
                        : { text: t('shoes.goodCondition'), cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle2 };
                  const StatusIcon = statusBadge.icon;
                  const remaining = Math.max(0, shoe.maxKm - km);

                  return (
                    <div key={shoe.id} className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start space-x-2.5 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full mt-1 shrink-0 border border-white shadow-xs"
                            style={{ backgroundColor: shoe.color || '#2563eb' }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span className="text-xs font-extrabold text-slate-900 truncate">
                                {shoe.brand} {shoe.name}
                              </span>
                              {shoe.active && (
                                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-blue-600 text-white uppercase">
                                  {t('shoes.defaultBadge')}
                                </span>
                              )}
                            </div>
                            {shoe.nickname && (
                              <div className="text-[10px] font-semibold text-slate-500">{shoe.nickname}</div>
                            )}
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              <strong>{km.toFixed(1).replace('.', ',')} km</strong> / {shoe.maxKm} km • {count}{' '}
                              {t('shoes.runs', { count })}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center space-x-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(shoe)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white rounded-lg"
                            title={t('shoes.edit')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(confirmDeleteId === shoe.id ? null : shoe.id)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                            title={t('shoes.delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                          <div className={`h-full ${barColor} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-[10px]">
                          <span className={`inline-flex items-center space-x-1 font-bold px-2 py-0.5 rounded-full border ${statusBadge.cls}`}>
                            <StatusIcon className="w-3 h-3" />
                            <span>
                              {statusBadge.text} ({Math.round(rawPct)}%)
                            </span>
                          </span>
                          <span className="text-slate-500 font-semibold">
                            {t('shoes.remainingKm', { km: remaining.toFixed(0) })}
                          </span>
                        </div>
                      </div>

                      {!shoe.active && (
                        <button
                          type="button"
                          onClick={() => onSetDefaultShoe(shoe.id)}
                          className="text-[10px] font-bold text-blue-600 hover:underline"
                        >
                          {t('shoes.setDefault')}
                        </button>
                      )}

                      {confirmDeleteId === shoe.id && (
                        <div className="flex items-center justify-between bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-2 text-[11px]">
                          <span className="text-rose-800 font-semibold">{t('shoes.deleteConfirm')}</span>
                          <div className="flex space-x-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg bg-white text-slate-600 font-bold border border-slate-200"
                            >
                              {t('shoes.no')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteShoe(shoe.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white font-bold"
                            >
                              {t('shoes.delete')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-2xl font-bold text-xs mt-1"
            >
              {t('shoes.done')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
