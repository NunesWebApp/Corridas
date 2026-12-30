/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeAppLanguage } from '../i18n';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  Move,
  RotateCcw,
  Share2,
  Trash2,
  User,
  X,
  ZoomIn,
} from 'lucide-react';
import { auth, signInWithGoogle } from '../lib/firebase';
import {
  checkRemoteProfileSession,
  getAthleteInitials,
  saveRemoteAthleteProfile,
  type AthleteMeta,
} from '../utils/athleteProfile';
import { formatCPF, isValidCPF, unformatCPF } from '../utils/cpf';
import { isSafeAvatarUrl } from '../utils/photoStore';

interface AthleteProfileModalProps {
  meta: AthleteMeta;
  avatarUrl: string | null;
  stravaAvatarUrl?: string | null;
  stravaAthleteName?: string | null;
  totalRuns: number;
  totalKm: number;
  weeklyGoal: number;
  onSaveMeta: (meta: AthleteMeta) => void;
  onSaveAvatar: (avatarUrl: string | null) => Promise<void>;
  onClose: () => void;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const EXPORT_SIZE = 512;
const PREVIEW_SIZE = 240;

export default function AthleteProfileModal({
  meta,
  avatarUrl,
  stravaAvatarUrl,
  stravaAthleteName,
  totalRuns,
  totalKm,
  weeklyGoal,
  onSaveMeta,
  onSaveAvatar,
  onClose,
}: AthleteProfileModalProps) {
  const { t, i18n } = useTranslation();
  const currentLang = normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
  const [name, setName] = useState(meta.name);
  const [fullName, setFullName] = useState(meta.fullName || '');
  const [birthDate, setBirthDate] = useState(meta.birthDate || '');
  const [cpf, setCpf] = useState(formatCPF(meta.cpf || ''));
  const [email, setEmail] = useState(meta.email || '');
  const [cpfError, setCpfError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [showOnShareCard, setShowOnShareCard] = useState(meta.showOnShareCard);
  const [saving, setSaving] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [loadingStrava, setLoadingStrava] = useState(false);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [cloudSession, setCloudSession] = useState<{
    checked: boolean;
    authenticated: boolean;
    provider?: 'firebase' | 'strava';
  }>({ checked: false, authenticated: false });
  const [savedLocalOnly, setSavedLocalOnly] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    const refreshSession = async () => {
      const status = await checkRemoteProfileSession();
      if (!active) return;
      setCloudSession({
        checked: true,
        authenticated: status.authenticated,
        provider: status.provider,
      });
      if (status.authenticated) {
        setSavedLocalOnly(false);
      }
    };

    void refreshSession();
    const unsub = onAuthStateChanged(auth, () => {
      void refreshSession();
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Cropper state
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [cropImage, setCropImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0.5, originY: 0.5 });

  const drawCrop = useCallback(
    (ctx: CanvasRenderingContext2D, size: number, img: HTMLImageElement, applyMask: boolean) => {
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      if (!natW || !natH) return;

      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, size, size);

      const baseScale = Math.max(size / natW, size / natH);
      const scale = baseScale * zoom;
      const drawW = natW * scale;
      const drawH = natH * scale;
      const maxPanX = Math.max(0, drawW - size);
      const maxPanY = Math.max(0, drawH - size);
      const clampedX = Math.min(1, Math.max(0, offset.x));
      const clampedY = Math.min(1, Math.max(0, offset.y));

      const dx = -maxPanX * clampedX;
      const dy = -maxPanY * clampedY;
      ctx.drawImage(img, dx, dy, drawW, drawH);

      if (applyMask) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
        ctx.beginPath();
        ctx.rect(0, 0, size, size);
        ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2, true);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    },
    [zoom, offset]
  );

  useEffect(() => {
    if (!cropSourceUrl) {
      setCropImage(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    if (cropSourceUrl.startsWith('https://')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!cancelled) {
        setCropImage(img);
        setError('');
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setCropImage(null);
        setCropSourceUrl(null);
        setError(t('profile.errLoadImage'));
      }
    };
    img.src = cropSourceUrl;
    return () => {
      cancelled = true;
    };
  }, [cropSourceUrl, t]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !cropImage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawCrop(ctx, PREVIEW_SIZE, cropImage, true);
  }, [cropImage, drawCrop]);

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setFeedback('');

    if (!file.type.startsWith('image/') || file.size > MAX_UPLOAD_BYTES) {
      setError(t('profile.errInvalidFile'));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result || !result.startsWith('data:image/')) {
        setError(t('profile.errInvalidImage'));
        return;
      }
      setZoom(1);
      setOffset({ x: 0.5, y: 0.5 });
      setCropSourceUrl(result);
    };
    reader.onerror = () => setError(t('profile.errReadPhoto'));
    reader.readAsDataURL(file);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cropImage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || !cropImage) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (e.clientX - dragRef.current.startX) / rect.width;
    const dy = (e.clientY - dragRef.current.startY) / rect.height;
    setOffset({
      x: Math.min(1, Math.max(0, dragRef.current.originX - dx * 1.4)),
      y: Math.min(1, Math.max(0, dragRef.current.originY - dy * 1.4)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleApplyCrop = async () => {
    if (!cropImage) return;
    setSaving(true);
    setError('');
    try {
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = EXPORT_SIZE;
      exportCanvas.height = EXPORT_SIZE;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) throw new Error(t('profile.errNoCanvas'));
      drawCrop(ctx, EXPORT_SIZE, cropImage, false);
      const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.85);
      await onSaveAvatar(dataUrl);
      setCropSourceUrl(null);
      setCropImage(null);
      setFeedback(t('profile.msgPhotoUpdated'));
    } catch {
      setError(t('profile.errSaveCrop'));
    } finally {
      setSaving(false);
    }
  };

  const handleUseStravaAvatar = async () => {
    if (!stravaAvatarUrl || !isSafeAvatarUrl(stravaAvatarUrl)) return;
    setLoadingStrava(true);
    setError('');
    setFeedback('');
    try {
      // Try loading via CORS to crop locally as crisp 512x512 JPEG for offline & share card support
      const converted = await new Promise<string | null>(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = EXPORT_SIZE;
            c.height = EXPORT_SIZE;
            const ctx = c.getContext('2d');
            if (!ctx) {
              resolve(null);
              return;
            }
            const natW = img.naturalWidth || img.width;
            const natH = img.naturalHeight || img.height;
            const scale = Math.max(EXPORT_SIZE / natW, EXPORT_SIZE / natH);
            const drawW = natW * scale;
            const drawH = natH * scale;
            ctx.drawImage(img, (EXPORT_SIZE - drawW) / 2, (EXPORT_SIZE - drawH) / 2, drawW, drawH);
            resolve(c.toDataURL('image/jpeg', 0.85));
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = stravaAvatarUrl;
      });

      await onSaveAvatar(converted || stravaAvatarUrl);
      if (!name.trim() && stravaAthleteName?.trim()) {
        setName(stravaAthleteName.trim().slice(0, 40));
      }
      setFeedback(t('profile.msgStravaImported'));
    } catch {
      setError(t('profile.errStravaPhoto'));
    } finally {
      setLoadingStrava(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setSaving(true);
    setError('');
    try {
      await onSaveAvatar(null);
      setCropSourceUrl(null);
      setFeedback(t('profile.msgPhotoRemoved'));
    } catch {
      setError(t('profile.errRemovePhoto'));
    } finally {
      setSaving(false);
    }
  };

  const handleCpfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCpf(formatCPF(e.target.value));
    if (cpfError) setCpfError('');
  };

  const buildCurrentMeta = (): AthleteMeta => ({
    name: name.trim().slice(0, 40),
    fullName: fullName.trim().slice(0, 120),
    birthDate: birthDate.trim().slice(0, 10),
    cpf: unformatCPF(cpf),
    email: email.trim().toLowerCase().slice(0, 160),
    showOnShareCard,
  });

  const handleConnectGoogleAndSync = async () => {
    if (signingInGoogle) return;
    setError('');
    setCpfError('');
    setEmailError('');

    const cleanCpf = unformatCPF(cpf);
    if (cleanCpf.length > 0 && !isValidCPF(cleanCpf)) {
      setCpfError('CPF inválido. Verifique os dígitos informados.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setEmailError('Informe um endereço de e-mail válido.');
      return;
    }

    setSigningInGoogle(true);
    try {
      await signInWithGoogle();
      const nextMeta = buildCurrentMeta();
      const remoteResult = await saveRemoteAthleteProfile(nextMeta);
      if (!remoteResult.ok) {
        if (remoteResult.status === 409) {
          setCpfError(remoteResult.error);
        } else {
          setError(remoteResult.error);
        }
        return;
      }
      setCloudSession({ checked: true, authenticated: true, provider: 'firebase' });
      setSavedLocalOnly(false);
      onSaveMeta(nextMeta);
      setFeedback('Conta conectada e perfil publicado! Agora outros atletas já podem encontrar você na busca.');
    } catch {
      setError('Não foi possível entrar com o Google. Tente novamente.');
    } finally {
      setSigningInGoogle(false);
    }
  };

  const handleSaveDetails = async () => {
    setError('');
    setCpfError('');
    setEmailError('');

    const cleanCpf = unformatCPF(cpf);
    if (cleanCpf.length > 0 && !isValidCPF(cleanCpf)) {
      setCpfError('CPF inválido. Verifique os dígitos informados.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setEmailError('Informe um endereço de e-mail válido.');
      return;
    }

    const nextMeta = buildCurrentMeta();

    setSavingDetails(true);
    try {
      const remoteResult = await saveRemoteAthleteProfile(nextMeta);
      if (!remoteResult.ok) {
        if (remoteResult.status === 409) {
          setCpfError(remoteResult.error);
        } else {
          setError(remoteResult.error);
        }
        return;
      }

      onSaveMeta(nextMeta);

      if (remoteResult.requiresAuth) {
        setSavedLocalOnly(true);
        setCloudSession({ checked: true, authenticated: false });
        return;
      }

      onClose();
    } finally {
      setSavingDetails(false);
    }
  };

  const initials = getAthleteInitials(name || stravaAthleteName || '');
  const formattedKm = totalKm.toLocaleString(currentLang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">{t('profile.title')}</h2>
            <p className="text-[11px] text-slate-500">{t('profile.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('profile.closeAria')}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Hidden file inputs */}
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileSelected}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={handleFileSelected}
          />

          {/* Interactive Circular Cropper OR Avatar Preview */}
          {cropSourceUrl ? (
            <div className="rounded-2xl bg-slate-950 p-4 space-y-3 flex flex-col items-center">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Move className="w-3.5 h-3.5 text-sky-400" />
                <span>{t('profile.dragHint')}</span>
              </div>
              <canvas
                ref={canvasRef}
                width={PREVIEW_SIZE}
                height={PREVIEW_SIZE}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-[240px] h-[240px] rounded-2xl touch-none cursor-grab active:cursor-grabbing shadow-lg"
              />
              <div className="w-full flex items-center gap-2.5 text-white">
                <ZoomIn className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.05}
                  value={zoom}
                  onChange={e => setZoom(Number(e.target.value))}
                  aria-label={t('profile.zoomAria')}
                  className="flex-1 accent-blue-500 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffset({ x: 0.5, y: 0.5 });
                  }}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('profile.center')}</span>
                </button>
              </div>
              <div className="w-full grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCropSourceUrl(null)}
                  className="py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                >
                  {t('profile.cancel')}
                </button>
                <button
                  type="button"
                  disabled={saving || !cropImage}
                  onClick={() => void handleApplyCrop()}
                  className="py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>{t('profile.savePhoto')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-1">
              <div className="relative">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={name || t('profile.avatarAlt')}
                    className="w-24 h-24 rounded-full object-cover ring-4 ring-blue-50 shadow-md border border-slate-200"
                  />
                ) : initials ? (
                  <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center text-2xl font-extrabold ring-4 ring-blue-50 shadow-md">
                    {initials}
                  </div>
                ) : (
                  <div className="w-24 h-24 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center ring-4 ring-slate-50 border border-slate-200">
                    <User className="w-10 h-10" />
                  </div>
                )}
              </div>

              <div className="flex items-center flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{t('profile.gallery')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{t('profile.camera')}</span>
                </button>
                {avatarUrl && avatarUrl.startsWith('data:image/') && (
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setOffset({ x: 0.5, y: 0.5 });
                      setCropSourceUrl(avatarUrl);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Move className="w-3.5 h-3.5" />
                    <span>{t('profile.adjust')}</span>
                  </button>
                )}
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleRemoveAvatar()}
                    aria-label={t('profile.removeAria')}
                    className="px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('profile.remove')}</span>
                  </button>
                )}
              </div>

              {stravaAvatarUrl && (
                <button
                  type="button"
                  disabled={loadingStrava}
                  onClick={() => void handleUseStravaAvatar()}
                  className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-[#FC5200] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {loadingStrava ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <img
                      src={stravaAvatarUrl}
                      alt=""
                      className="w-4 h-4 rounded-full object-cover"
                    />
                  )}
                  <span>{t('profile.useStravaPhoto')}</span>
                </button>
              )}
            </div>
          )}

          {/* Cloud account / Athlete directory visibility status */}
          {cloudSession.checked && (
            cloudSession.authenticated ? (
              <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="leading-snug">
                  <strong className="font-bold">
                    Conta conectada ({cloudSession.provider === 'strava' ? 'Strava' : 'Google'})
                  </strong>
                  {' · '}Seu Nome de Exibição fica visível na busca de atletas.
                </span>
              </div>
            ) : (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 space-y-2 text-[11px] text-amber-900">
                <div className="flex items-start gap-2">
                  <CloudOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    <strong className="font-bold">Salvo apenas neste aparelho.</strong>{' '}
                    Entre com Google ou conecte o Strava para publicar seu cadastro na nuvem e aparecer na busca de outros atletas.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={signingInGoogle}
                  onClick={() => void handleConnectGoogleAndSync()}
                  className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {signingInGoogle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span>Entrar com Google e Sincronizar Perfil</span>
                </button>
              </div>
            )
          )}

          {/* Compact athlete summary */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-2.5 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">{t('profile.runsLabel')}</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5">{totalRuns}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-2.5 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">{t('profile.totalLabel')}</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5">{formattedKm} km</p>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-2.5 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">{t('profile.weeklyGoalLabel')}</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5">{weeklyGoal} km</p>
            </div>
          </div>

          {/* Display name (Public in Feed) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="athlete-display-name" className="text-xs font-bold text-slate-700 block">
                {t('profile.nameLabel')}
              </label>
              <span className="text-[10px] font-semibold text-blue-600">
                Público no Feed
              </span>
            </div>
            <input
              id="athlete-display-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={stravaAthleteName || t('profile.namePlaceholder')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          {/* Private registration details */}
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <p className="text-[11px] text-slate-600 leading-snug">
                Apenas o <span className="font-bold text-slate-800">Nome de Exibição</span> aparece nas interações do Feed. Nome completo, CPF, data de nascimento e e-mail são privados.
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="athlete-full-name" className="text-xs font-bold text-slate-700 block">
                Nome Completo
              </label>
              <input
                id="athlete-full-name"
                type="text"
                maxLength={120}
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                placeholder="Ex: Maria Aparecida Silva"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="athlete-birth-date" className="text-xs font-bold text-slate-700 block">
                  Data de Nascimento
                </label>
                <input
                  id="athlete-birth-date"
                  type="date"
                  min="1900-01-01"
                  max={new Date().toISOString().slice(0, 10)}
                  value={birthDate}
                  onChange={e => setBirthDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="athlete-cpf" className="text-xs font-bold text-slate-700 block">
                  CPF
                </label>
                <input
                  id="athlete-cpf"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={14}
                  value={cpf}
                  onChange={handleCpfChange}
                  placeholder="000.000.000-00"
                  className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    cpfError
                      ? 'border-rose-400 focus:ring-rose-500/25 focus:border-rose-500'
                      : 'border-slate-200 focus:ring-blue-500/30 focus:border-blue-500'
                  }`}
                />
                {cpfError && (
                  <p className="text-[11px] font-medium text-rose-600 leading-tight">{cpfError}</p>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="athlete-email" className="text-xs font-bold text-slate-700 block">
                E-mail
              </label>
              <input
                id="athlete-email"
                type="email"
                maxLength={160}
                value={email}
                onChange={e => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError('');
                }}
                placeholder="seu.email@exemplo.com"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  emailError
                    ? 'border-rose-400 focus:ring-rose-500/25 focus:border-rose-500'
                    : 'border-slate-200 focus:ring-blue-500/30 focus:border-blue-500'
                }`}
              />
              {emailError && (
                <p className="text-[11px] font-medium text-rose-600 leading-tight">{emailError}</p>
              )}
            </div>
          </div>

          {/* Share card badge toggle */}
          <button
            type="button"
            onClick={() => setShowOnShareCard(prev => !prev)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Share2 className="w-4 h-4 text-blue-600 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800">{t('profile.shareToggleTitle')}</p>
                <p className="text-[10px] text-slate-500">
                  {t('profile.shareToggleDesc')}
                </p>
              </div>
            </div>
            <span
              className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                showOnShareCard ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          {error && (
            <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}
          {feedback && (
            <p className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
              {feedback}
            </p>
          )}

          {savedLocalOnly && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3 space-y-2 text-[11px] text-amber-900">
              <p className="font-semibold leading-snug">
                Dados salvos neste aparelho! Para que outros atletas encontrem você na busca do Feed, entre com Google abaixo (ou conecte o Strava).
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={signingInGoogle}
                  onClick={() => void handleConnectGoogleAndSync()}
                  className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {signingInGoogle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span>Entrar com Google</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/50 text-amber-900 font-bold text-xs cursor-pointer"
                >
                  Fechar assim
                </button>
              </div>
            </div>
          )}

          {/* Save button */}
          <button
            type="button"
            disabled={savingDetails || saving}
            onClick={() => void handleSaveDetails()}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs shadow-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {savingDetails && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{t('profile.doneBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
