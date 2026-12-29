/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ChevronLeft, ChevronRight, Download, Trash2 } from 'lucide-react';
import { RunPhoto } from '../utils/photoStore';

interface PhotoLightboxModalProps {
  photos: RunPhoto[];
  initialIndex: number;
  title?: string;
  onDeletePhoto?: (photoId: string) => void;
  onClose: () => void;
}

export default function PhotoLightboxModal({
  photos,
  initialIndex,
  title,
  onDeletePhoto,
  onClose,
}: PhotoLightboxModalProps) {
  const { t } = useTranslation();
  const [currentIndex, setCurrentIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (photos.length === 0) {
      onClose();
      return;
    }
    if (currentIndex >= photos.length) {
      setCurrentIndex(photos.length - 1);
    }
  }, [photos.length, currentIndex, onClose]);

  useEffect(() => {
    setConfirmDelete(false);
  }, [currentIndex]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && photos.length > 1) {
        setCurrentIndex(i => (i - 1 + photos.length) % photos.length);
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        setCurrentIndex(i => (i + 1) % photos.length);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [photos.length, onClose]);

  if (photos.length === 0) return null;
  const active = photos[currentIndex];
  if (!active) return null;

  const goPrev = () => setCurrentIndex(i => (i - 1 + photos.length) % photos.length);
  const goNext = () => setCurrentIndex(i => (i + 1) % photos.length);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = active.dataUrl;
    const base = active.name ? active.name.replace(/\.[^.]+$/, '') : `foto-treino-${currentIndex + 1}`;
    a.download = `${base}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/95 backdrop-blur-xs flex flex-col justify-between p-3 sm:p-5 select-none animate-in fade-in"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 text-white">
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">{title || t('lightbox.defaultTitle')}</div>
          <div className="text-xs text-slate-300">
            {t('lightbox.counter', { current: currentIndex + 1, total: photos.length })}
          </div>
        </div>
        <div className="flex items-center space-x-1.5 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            title={t('lightbox.download')}
          >
            <Download className="w-4 h-4" />
          </button>
          {onDeletePhoto && (
            <button
              type="button"
              onClick={() => setConfirmDelete(v => !v)}
              className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/80 text-white transition-colors"
              title={t('lightbox.remove')}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            title={t('lightbox.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Inline delete confirmation bar */}
      {confirmDelete && onDeletePhoto && (
        <div className="max-w-sm w-full mx-auto mt-2 bg-rose-950/90 border border-rose-500/40 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 text-white text-xs">
          <span className="font-semibold">{t('lightbox.confirmTitle')}</span>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold"
            >
              {t('lightbox.no')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                onDeletePhoto(active.id);
              }}
              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 font-bold"
            >
              {t('lightbox.delete')}
            </button>
          </div>
        </div>
      )}

      {/* Main Image Area */}
      <div
        className="relative flex-1 flex items-center justify-center my-3 min-h-0"
        onTouchStart={e => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={e => {
          if (touchStartX.current === null || photos.length <= 1) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const delta = endX - touchStartX.current;
          if (delta > 50) goPrev();
          else if (delta < -50) goNext();
          touchStartX.current = null;
        }}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            className="absolute left-1 sm:left-3 z-10 p-2.5 rounded-full bg-slate-900/70 hover:bg-slate-800 text-white border border-white/15 transition-colors"
            title={t('lightbox.prev')}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={active.dataUrl}
          alt={active.name || t('lightbox.photoAlt', { index: currentIndex + 1 })}
          className="max-h-full max-w-full object-contain rounded-2xl shadow-2xl"
        />

        {photos.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            className="absolute right-1 sm:right-3 z-10 p-2.5 rounded-full bg-slate-900/70 hover:bg-slate-800 text-white border border-white/15 transition-colors"
            title={t('lightbox.next')}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Thumbnails Strip */}
      {photos.length > 1 && (
        <div className="flex items-center justify-center gap-2 overflow-x-auto pb-1">
          {photos.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`w-12 h-12 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                idx === currentIndex
                  ? 'border-blue-400 scale-105 opacity-100'
                  : 'border-transparent opacity-55 hover:opacity-90'
              }`}
            >
              <img
                src={p.dataUrl}
                alt={t('lightbox.thumbAlt', { index: idx + 1 })}
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
