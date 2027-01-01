/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeAppLanguage } from '../i18n';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Move,
  RotateCcw,
  Share2,
  Sun,
  Trash2,
  User,
  UserPlus,
  X,
  ZoomIn,
} from 'lucide-react';
import { useThemePreference, type ThemePreference } from '../lib/theme';
import {
  auth,
  hasFirebaseGoogleProvider,
  hasFirebasePasswordProvider,
  linkPasswordToCurrentUser,
  logOut,
  reauthenticateWithGoogle,
  refreshCurrentFirebaseUser,
  requestPasswordReset,
  signInWithEmailPassword,
  signInWithGoogle,
  signUpWithEmailPassword,
} from '../lib/firebase';
import {
  ATHLETE_EMAIL_REGEX,
  checkRemoteProfileSession,
  fetchRemoteAthleteProfile,
  getAthleteInitials,
  loginDirectAppAccount,
  logoutDirectAppAccount,
  registerDirectAppAccount,
  requestNativeForgotPassword,
  saveRemoteAthleteProfile,
  type AthleteAuthMethod,
  type AthleteMeta,
} from '../utils/athleteProfile';
import { formatCPF, isValidCPF, unformatCPF } from '../utils/cpf';
import { isSafeAvatarUrl } from '../utils/photoStore';
import { checkIsAdminUser } from '../utils/sponsorMetrics';
import SponsorReportModal from './SponsorReportModal';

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
  onRequirePasswordReset?: () => void;
  onClose: () => void;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const EXPORT_SIZE = 512;
const PREVIEW_SIZE = 240;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return '';
}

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
  onRequirePasswordReset,
  onClose,
}: AthleteProfileModalProps) {
  const { t, i18n } = useTranslation();
  const currentLang = normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
  const { theme: themePref, setTheme: setThemePref } = useThemePreference();

  // Mode: email registration vs direct in-app (CPF+password) vs returning login vs password reset
  const [authMode, setAuthMode] = useState<'profile' | 'direct' | 'login' | 'reset'>(
    meta.authMethod === 'local' ? 'direct' : 'profile'
  );
  const [loginMethod, setLoginMethod] = useState<'email' | 'cpf'>(
    meta.authMethod === 'local' ? 'cpf' : 'email'
  );

  // Form fields
  const [name, setName] = useState(meta.name.slice(0, 30));
  const [fullName, setFullName] = useState((meta.fullName || '').slice(0, 80));
  const [birthDate, setBirthDate] = useState(meta.birthDate || '');
  const [cpf, setCpf] = useState(formatCPF(meta.cpf || ''));
  const [email, setEmail] = useState(meta.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [hasExistingPassword, setHasExistingPassword] = useState(
    Boolean(meta.hasPassword || hasFirebasePasswordProvider())
  );
  const [showOnShareCard, setShowOnShareCard] = useState(meta.showOnShareCard);

  // Password reset state
  const [resetEmail, setResetEmail] = useState(meta.email || '');
  const [sendingReset, setSendingReset] = useState(false);
  const [resetFeedback, setResetFeedback] = useState('');
  const [resetError, setResetError] = useState('');

  // Login tab state
  const [loginEmail, setLoginEmail] = useState(meta.email || '');
  const [loginCpf, setLoginCpf] = useState(formatCPF(meta.cpf || ''));
  const [loginPassword, setLoginPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Field-level real-time validation touched/errors
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [cpfConflictError, setCpfConflictError] = useState('');

  // General state
  const [saving, setSaving] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [loadingStrava, setLoadingStrava] = useState(false);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [cloudSession, setCloudSession] = useState<{
    checked: boolean;
    authenticated: boolean;
    provider?: 'firebase' | 'strava' | 'local';
  }>({ checked: false, authenticated: false });
  const [error, setError] = useState('');
  const [showEmailInUseActions, setShowEmailInUseActions] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSponsorReportOpen, setIsSponsorReportOpen] = useState(false);

  // Cropper state
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [cropImage, setCropImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  const bodyRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [authMode]);

  useEffect(() => {
    let active = true;
    const refreshSession = async () => {
      await refreshCurrentFirebaseUser();
      const [status, adminFlag] = await Promise.all([
        checkRemoteProfileSession(),
        checkIsAdminUser(),
      ]);
      if (!active) return;
      setIsAdmin(adminFlag);
      setCloudSession({
        checked: true,
        authenticated: status.authenticated,
        provider: status.provider,
      });
      if (status.hasPassword || hasFirebasePasswordProvider()) {
        setHasExistingPassword(true);
      }
      if (status.provider === 'local') {
        setAuthMode((prev) => (prev === 'profile' ? 'direct' : prev));
      }
    };

    void refreshSession();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser?.email) {
        setEmail((prev) => prev || fbUser.email!.toLowerCase());
      }
      if (hasFirebasePasswordProvider()) {
        setHasExistingPassword(true);
      }
      void refreshSession();
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Real-time computed field validation
  const cleanName = name.trim();
  const cleanFullName = fullName.trim();
  const cleanBirthDate = birthDate.trim();
  const cleanCpfDigits = unformatCPF(cpf);
  const cleanEmail = email.trim().toLowerCase();

  const isDirectMode = authMode === 'direct';
  const isNameValid = cleanName.length > 0 && cleanName.length <= 30;
  const isFullNameValid = cleanFullName.length > 0 && cleanFullName.length <= 80;
  const isBirthDateValid =
    DATE_REGEX.test(cleanBirthDate) &&
    cleanBirthDate >= '1900-01-01' &&
    cleanBirthDate <= new Date().toISOString().slice(0, 10);
  const isCpfDigitsValid = cleanCpfDigits.length === 11 && isValidCPF(cleanCpfDigits);
  const isEmailValid = isDirectMode
    ? cleanEmail.length === 0 || ATHLETE_EMAIL_REGEX.test(cleanEmail)
    : ATHLETE_EMAIL_REGEX.test(cleanEmail);
  const hasFederatedAuth = Boolean(
    hasFirebaseGoogleProvider() ||
      (cloudSession.authenticated && (cloudSession.provider === 'strava' || cloudSession.provider === 'firebase'))
  );
  const isPasswordOptionalNow = Boolean(hasExistingPassword || (!isDirectMode && hasFederatedAuth));
  const isPasswordValid = isPasswordOptionalNow
    ? password.length === 0 || password.length >= 6
    : password.length >= 6;

  const nameErrorMsg =
    touched.name && !isNameValid ? t('profile.errNameRequired') : '';
  const fullNameErrorMsg =
    touched.fullName && !isFullNameValid ? t('profile.errFullNameRequired') : '';
  const birthDateErrorMsg =
    touched.birthDate && !isBirthDateValid ? t('profile.errBirthDateRequired') : '';
  const cpfErrorMsg =
    cpfConflictError ||
    (cleanCpfDigits.length === 11 && !isValidCPF(cleanCpfDigits)
      ? t('profile.errCpfInvalid')
      : touched.cpf && !isCpfDigitsValid
        ? t('profile.errCpfRequired')
        : '');
  const emailErrorMsg =
    touched.email && !isEmailValid ? t('profile.errEmailRequired') : '';
  const passwordErrorMsg =
    (touched.password || password.length > 0) && !isPasswordValid
      ? password.length > 0
        ? t('profile.errPasswordWeak')
        : t('profile.errPasswordRequired')
      : '';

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
      const converted = await new Promise<string | null>((resolve) => {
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
        setName(stravaAthleteName.trim().slice(0, 30));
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
    if (cpfConflictError) setCpfConflictError('');
  };

  const buildCurrentMeta = (
    passwordConfirmed: boolean,
    authMethodOverride?: AthleteAuthMethod
  ): AthleteMeta => ({
    name: cleanName.slice(0, 30),
    fullName: cleanFullName.slice(0, 80),
    birthDate: cleanBirthDate.slice(0, 10),
    cpf: cleanCpfDigits,
    email: cleanEmail.slice(0, 160),
    hasPassword: Boolean(passwordConfirmed || hasExistingPassword || hasFirebasePasswordProvider()),
    authMethod: authMethodOverride ?? (isDirectMode ? 'local' : meta.authMethod || 'email'),
    showOnShareCard,
  });

  const handleSignOutAll = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    setFeedback('');
    try {
      await logoutDirectAppAccount();
      if (auth.currentUser) {
        await logOut();
      }
      setCloudSession({ checked: true, authenticated: false, provider: undefined });
      setHasExistingPassword(false);
      onSaveMeta({
        ...buildCurrentMeta(false, undefined),
        hasPassword: false,
        authMethod: undefined,
      });
    } finally {
      setLoggingOut(false);
    }
  };

  const handleConnectGoogleAndSync = async () => {
    if (signingInGoogle) return;
    setError('');
    setShowEmailInUseActions(false);
    setFeedback('');
    setCpfConflictError('');

    setSigningInGoogle(true);
    try {
      const cred = await signInWithGoogle();
      await refreshCurrentFirebaseUser();
      const googleEmail = cred.user.email?.toLowerCase() || cleanEmail;
      if (googleEmail && !email) setEmail(googleEmail);
      if (cred.user.displayName && !name) setName(cred.user.displayName.slice(0, 30));

      const hasPwdNow = Boolean(hasExistingPassword || hasFirebasePasswordProvider());
      if (hasPwdNow) {
        setHasExistingPassword(true);
      }

      const remote = await fetchRemoteAthleteProfile();
      const merged: AthleteMeta = {
        name: (cleanName || remote?.name || cred.user.displayName || '').slice(0, 30),
        fullName: (cleanFullName || remote?.fullName || '').slice(0, 80),
        birthDate: cleanBirthDate || remote?.birthDate || '',
        cpf: cleanCpfDigits || remote?.cpf || '',
        email: cleanEmail || remote?.email || googleEmail || '',
        hasPassword: hasPwdNow,
        authMethod: hasPwdNow ? 'email' : 'google',
        showOnShareCard,
      };

      setName(merged.name);
      setFullName(merged.fullName || '');
      setBirthDate(merged.birthDate || '');
      setCpf(formatCPF(merged.cpf || ''));
      setEmail(merged.email || '');

      const remoteResult = await saveRemoteAthleteProfile(merged);
      if (!remoteResult.ok) {
        if (remoteResult.status === 409) {
          setCpfConflictError(remoteResult.error);
        } else {
          setError(remoteResult.error);
        }
        return;
      }

      setCloudSession({ checked: true, authenticated: true, provider: 'firebase' });
      onSaveMeta(merged);
      setAuthMode('profile');
      setFeedback(t('profile.loginSuccess'));
    } catch {
      setError(t('profile.errAuthGeneric'));
    } finally {
      setSigningInGoogle(false);
    }
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (loginMethod === 'cpf') {
      const cleanLoginCpf = unformatCPF(loginCpf);
      if (!isValidCPF(cleanLoginCpf)) {
        setError(t('profile.errCpfInvalid'));
        return;
      }
      if (loginPassword.length < 6) {
        setError(t('profile.errPasswordWeak'));
        return;
      }

      setLoggingIn(true);
      try {
        const result = await loginDirectAppAccount({
          cpf: cleanLoginCpf,
          password: loginPassword,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setHasExistingPassword(true);
        setCloudSession({ checked: true, authenticated: true, provider: 'local' });
        const merged: AthleteMeta = {
          name: (result.profile.name || name || '').slice(0, 30),
          fullName: (result.profile.fullName || fullName || '').slice(0, 80),
          birthDate: result.profile.birthDate || birthDate || '',
          cpf: result.profile.cpf || cleanLoginCpf,
          email: result.profile.email || email || '',
          hasPassword: true,
          authMethod: 'local',
          showOnShareCard,
        };
        setName(merged.name);
        setFullName(merged.fullName || '');
        setBirthDate(merged.birthDate || '');
        setCpf(formatCPF(merged.cpf || ''));
        setEmail(merged.email || '');
        setLoginPassword('');
        onSaveMeta(merged);
        if (result.requirePasswordReset) {
          onRequirePasswordReset?.();
          onClose();
          return;
        }
        setAuthMode('direct');
        setFeedback(t('profile.loginSuccess'));
      } finally {
        setLoggingIn(false);
      }
      return;
    }

    const targetEmail = loginEmail.trim().toLowerCase();
    if (!ATHLETE_EMAIL_REGEX.test(targetEmail)) {
      setError(t('profile.errEmailRequired'));
      return;
    }
    if (loginPassword.length < 6) {
      setError(t('profile.errPasswordWeak'));
      return;
    }

    setLoggingIn(true);
    try {
      // Try native server login first (handles temporary recovery passwords & native accounts)
      const nativeResult = await loginDirectAppAccount({
        email: targetEmail,
        password: loginPassword,
      });

      if (nativeResult.ok) {
        setHasExistingPassword(true);
        setCloudSession({ checked: true, authenticated: true, provider: 'local' });
        const merged: AthleteMeta = {
          name: (nativeResult.profile.name || name || '').slice(0, 30),
          fullName: (nativeResult.profile.fullName || fullName || '').slice(0, 80),
          birthDate: nativeResult.profile.birthDate || birthDate || '',
          cpf: nativeResult.profile.cpf || cleanCpfDigits || '',
          email: nativeResult.profile.email || targetEmail,
          hasPassword: true,
          authMethod: 'local',
          showOnShareCard,
        };
        setName(merged.name);
        setFullName(merged.fullName || '');
        setBirthDate(merged.birthDate || '');
        setCpf(formatCPF(merged.cpf || ''));
        setEmail(merged.email || '');
        setLoginPassword('');
        onSaveMeta(merged);
        if (nativeResult.requirePasswordReset) {
          onRequirePasswordReset?.();
          onClose();
          return;
        }
        setAuthMode('profile');
        setFeedback(t('profile.loginSuccess'));
        return;
      }

      // If temporary recovery password expired, stop immediately and display the clear expiration notice
      if (nativeResult.code === 'TEMP_PASSWORD_EXPIRED') {
        setError(nativeResult.error);
        return;
      }

      // Fall back to Firebase email/password login
      await signInWithEmailPassword(targetEmail, loginPassword);
      setHasExistingPassword(true);
      setCloudSession({ checked: true, authenticated: true, provider: 'firebase' });

      const remote = await fetchRemoteAthleteProfile();
      const merged: AthleteMeta = {
        name: (remote?.name || name || '').slice(0, 30),
        fullName: (remote?.fullName || fullName || '').slice(0, 80),
        birthDate: remote?.birthDate || birthDate || '',
        cpf: remote?.cpf || cleanCpfDigits || '',
        email: remote?.email || targetEmail,
        hasPassword: true,
        authMethod: 'email',
        showOnShareCard,
      };
      setName(merged.name);
      setFullName(merged.fullName || '');
      setBirthDate(merged.birthDate || '');
      setCpf(formatCPF(merged.cpf || ''));
      setEmail(merged.email || '');
      setLoginPassword('');
      onSaveMeta(merged);
      setAuthMode('profile');
      setFeedback(t('profile.loginSuccess'));
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/operation-not-allowed') {
        setError(t('profile.errAuthProviderDisabled'));
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setError(t('profile.errWrongCredentials'));
      } else if (code === 'auth/too-many-requests') {
        setError(t('profile.resetErrTooMany'));
      } else {
        setError(t('profile.errAuthGeneric'));
      }
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetFeedback('');
    const targetEmail = resetEmail.trim().toLowerCase();
    if (!ATHLETE_EMAIL_REGEX.test(targetEmail)) {
      setResetError(t('profile.resetErrInvalidEmail'));
      return;
    }

    setSendingReset(true);
    try {
      const nativeRes = await requestNativeForgotPassword(targetEmail);
      // Also trigger Firebase reset silently for Firebase-only accounts if applicable
      void requestPasswordReset(targetEmail).catch(() => {});

      if (!nativeRes.ok) {
        setResetError(nativeRes.error || t('profile.resetErrGeneric'));
        return;
      }
      setResetFeedback(
        nativeRes.message ||
          'Se o e-mail informado estiver cadastrado, enviamos uma senha temporária válida por 20 minutos.'
      );
    } catch {
      setResetError(t('profile.resetErrGeneric'));
    } finally {
      setSendingReset(false);
    }
  };

  const handleSaveDetails = async () => {
    setError('');
    setShowEmailInUseActions(false);
    setFeedback('');
    setCpfConflictError('');
    setTouched({
      name: true,
      fullName: true,
      birthDate: true,
      cpf: true,
      email: true,
      password: true,
    });

    if (
      !isNameValid ||
      !isFullNameValid ||
      !isBirthDateValid ||
      !isCpfDigitsValid ||
      !isEmailValid ||
      !isPasswordValid
    ) {
      return;
    }

    setSavingDetails(true);

    // Direct in-app registration flow (CPF + password, no email/Strava required)
    if (isDirectMode) {
      try {
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        const alreadyDirectAuthed =
          cloudSession.authenticated && cloudSession.provider === 'local' && hasExistingPassword;

        if (!alreadyDirectAuthed && isOnline) {
          const directResult = await registerDirectAppAccount({
            name: cleanName,
            fullName: cleanFullName,
            birthDate: cleanBirthDate,
            cpf: cleanCpfDigits,
            password,
            email: cleanEmail || undefined,
          });
          if (!directResult.ok) {
            if (directResult.status === 409) {
              setCpfConflictError(directResult.error);
              setError(directResult.error);
              setShowEmailInUseActions(true);
            } else {
              setError(directResult.error);
            }
            return;
          }

          setPassword('');
          setHasExistingPassword(true);
          setCloudSession({ checked: true, authenticated: true, provider: 'local' });
          const nextMeta = buildCurrentMeta(true, 'local');
          onSaveMeta(nextMeta);
          onClose();
          return;
        }

        // Updating an already-authenticated direct account (or offline local save)
        const nextMeta = buildCurrentMeta(true, 'local');
        const remoteResult = await saveRemoteAthleteProfile(nextMeta);
        if (!remoteResult.ok) {
          if (remoteResult.status === 409) {
            setCpfConflictError(remoteResult.error);
          } else {
            setError(remoteResult.error);
          }
          return;
        }
        setPassword('');
        onSaveMeta(nextMeta);
        onClose();
        return;
      } finally {
        setSavingDetails(false);
      }
    }

    await refreshCurrentFirebaseUser();
    let passwordConfirmed = hasExistingPassword || hasFirebasePasswordProvider();

    try {
      // Authenticate or link email/password via Firebase Auth (never store plaintext passwords)
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline && password.length >= 6) {
        const currentUser = auth.currentUser;
        const currentUserEmail = currentUser?.email?.trim().toLowerCase() || '';

        if (!currentUser) {
          // No Firebase user signed in yet: try creating account, then fall back to signing in
          try {
            await signUpWithEmailPassword(cleanEmail, password, cleanName);
            passwordConfirmed = true;
            setHasExistingPassword(true);
          } catch (signUpErr) {
            const code = getFirebaseErrorCode(signUpErr);
            if (code === 'auth/email-already-in-use') {
              try {
                await signInWithEmailPassword(cleanEmail, password);
                passwordConfirmed = true;
                setHasExistingPassword(true);
              } catch {
                setError(t('profile.errEmailInUse'));
                setShowEmailInUseActions(true);
                return;
              }
            } else if (code === 'auth/operation-not-allowed') {
              setError(t('profile.errAuthProviderDisabled'));
              return;
            } else if (code === 'auth/weak-password') {
              setError(t('profile.errPasswordWeak'));
              return;
            } else {
              setError(t('profile.errAuthGeneric'));
              return;
            }
          }
        } else if (currentUserEmail === cleanEmail) {
          // Signed in with this same email (e.g. Google Sign-In)
          if (hasFirebasePasswordProvider()) {
            passwordConfirmed = true;
            setHasExistingPassword(true);
          } else {
            try {
              await linkPasswordToCurrentUser(cleanEmail, password);
              passwordConfirmed = true;
              setHasExistingPassword(true);
            } catch (linkErr) {
              const code = getFirebaseErrorCode(linkErr);
              if (code === 'auth/provider-already-linked') {
                passwordConfirmed = true;
                setHasExistingPassword(true);
              } else if (code === 'auth/requires-recent-login' && hasFirebaseGoogleProvider()) {
                try {
                  await reauthenticateWithGoogle();
                  await linkPasswordToCurrentUser(cleanEmail, password);
                  passwordConfirmed = true;
                  setHasExistingPassword(true);
                } catch {
                  setError(t('profile.errRecentLogin'));
                  setShowEmailInUseActions(true);
                  return;
                }
              } else if (code === 'auth/requires-recent-login') {
                setError(t('profile.errRecentLogin'));
                setShowEmailInUseActions(true);
                return;
              } else if (code === 'auth/operation-not-allowed') {
                setError(t('profile.errAuthProviderDisabled'));
                return;
              } else if (code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use') {
                // Account may already have a password (e.g. after password reset); try signing in directly
                try {
                  await signInWithEmailPassword(cleanEmail, password);
                  passwordConfirmed = true;
                  setHasExistingPassword(true);
                } catch {
                  setError(t('profile.errEmailInUse'));
                  setShowEmailInUseActions(true);
                  return;
                }
              } else {
                setError(t('profile.errAuthGeneric'));
                return;
              }
            }
          }
        } else {
          // Signed into Firebase with a DIFFERENT email than the one typed in the form:
          // Try signing into the typed email first, or creating it if unused
          try {
            await signInWithEmailPassword(cleanEmail, password);
            passwordConfirmed = true;
            setHasExistingPassword(true);
          } catch (signInErr) {
            const signInCode = getFirebaseErrorCode(signInErr);
            if (signInCode === 'auth/operation-not-allowed') {
              setError(t('profile.errAuthProviderDisabled'));
              return;
            }
            try {
              await signUpWithEmailPassword(cleanEmail, password, cleanName);
              passwordConfirmed = true;
              setHasExistingPassword(true);
            } catch (signUpErr) {
              const signUpCode = getFirebaseErrorCode(signUpErr);
              if (signUpCode === 'auth/email-already-in-use') {
                setError(t('profile.errEmailInUse'));
                setShowEmailInUseActions(true);
                return;
              } else if (signUpCode === 'auth/weak-password') {
                setError(t('profile.errPasswordWeak'));
                return;
              } else {
                setError(t('profile.errAuthGeneric'));
                return;
              }
            }
          }
        }
      } else if (!isOnline && password.length >= 6) {
        // Offline mode: allow saving profile metadata locally while marking sync pending
        passwordConfirmed = true;
      }

      const resolvedAuthMethod: AthleteAuthMethod = passwordConfirmed
        ? 'email'
        : cloudSession.provider === 'strava'
          ? 'strava'
          : hasFirebaseGoogleProvider()
            ? 'google'
            : meta.authMethod || 'email';
      const nextMeta = buildCurrentMeta(passwordConfirmed, resolvedAuthMethod);
      const remoteResult = await saveRemoteAthleteProfile(nextMeta);
      if (!remoteResult.ok) {
        if (remoteResult.status === 409) {
          setCpfConflictError(remoteResult.error);
          setError(remoteResult.error);
          setShowEmailInUseActions(true);
        } else {
          setError(remoteResult.error);
        }
        return;
      }

      setPassword('');
      onSaveMeta(nextMeta);
      if (remoteResult.synced) {
        setCloudSession({ checked: true, authenticated: true, provider: auth.currentUser ? 'firebase' : 'strava' });
        onClose();
      } else if (remoteResult.requiresAuth) {
        setError(t('profile.localOnlyBadge'));
      } else {
        onClose();
      }
    } finally {
      setSavingDetails(false);
    }
  };

  const initials = getAthleteInitials(name || stravaAthleteName || '');
  const formattedKm = totalKm.toLocaleString(currentLang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const openResetPanel = () => {
    setResetEmail(cleanEmail || loginEmail.trim().toLowerCase());
    setResetError('');
    setResetFeedback('');
    setAuthMode('reset');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#101830] text-slate-100 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-700/80 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-[#0c1226]">
          <div>
            <h2 className="text-sm font-extrabold text-white">{t('profile.title')}</h2>
            <p className="text-[11px] text-slate-400">{t('profile.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('profile.closeAria')}
            className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div ref={bodyRef} className="p-5 space-y-4 overflow-y-auto">
          {/* Mode switcher (With Email | Direct in App | Sign In) */}
          {authMode !== 'reset' && (!cloudSession.authenticated || (!auth.currentUser && cloudSession.provider !== 'local')) && (
            <div className="grid grid-cols-3 gap-1 bg-[#0b1022] p-1 rounded-2xl border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('profile');
                  setError('');
                  setShowEmailInUseActions(false);
                  setFeedback('');
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  authMode === 'profile'
                    ? 'bg-amber-400 text-[#101830] shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t('profile.tabRegister')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('direct');
                  setError('');
                  setShowEmailInUseActions(false);
                  setFeedback('');
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  authMode === 'direct'
                    ? 'bg-emerald-400 text-[#101830] shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t('profile.tabDirect')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginEmail(cleanEmail || loginEmail);
                  setLoginCpf(cpf || loginCpf);
                  setAuthMode('login');
                  setError('');
                  setShowEmailInUseActions(false);
                  setFeedback('');
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t('profile.tabLogin')}
              </button>
            </div>
          )}

          {/* PASSWORD RESET VIEW */}
          {authMode === 'reset' ? (
            <form onSubmit={(e) => void handleSendPasswordReset(e)} className="space-y-4">
              <div className="rounded-2xl bg-[#162040] border border-slate-700/80 p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-400/15 border border-amber-400/30">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-white">{t('profile.resetTitle')}</h3>
                    <p className="text-[11px] text-slate-300 leading-snug">{t('profile.resetDesc')}</p>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reset-email-input" className="text-xs font-bold text-slate-200 block">
                    {t('profile.emailLabel')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reset-email-input"
                      type="email"
                      required
                      maxLength={160}
                      value={resetEmail}
                      onChange={(e) => {
                        setResetEmail(e.target.value);
                        if (resetError) setResetError('');
                      }}
                      placeholder={t('profile.emailPlaceholder')}
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1022] pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400"
                    />
                  </div>
                </div>

                {resetError && (
                  <p className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                    {resetError}
                  </p>
                )}
                {resetFeedback && (
                  <div className="text-xs text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded-xl px-3 py-2.5 space-y-2">
                    <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{resetFeedback}</span>
                    </p>
                    <p className="text-[11px] text-slate-200 leading-snug">
                      {t('profile.resetSentHint')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginEmail(resetEmail.trim().toLowerCase());
                        setAuthMode('login');
                        setError('');
                      }}
                      className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>{t('profile.resetGoLoginBtn')}</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAuthMode('profile')}
                    className="px-4 py-2.5 rounded-xl border border-slate-700 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    {t('profile.resetBackBtn')}
                  </button>
                  <button
                    type="submit"
                    disabled={sendingReset}
                    className="flex-1 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-[#101830] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {sendingReset && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{t('profile.resetSendBtn')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={signingInGoogle}
                  onClick={() => void handleConnectGoogleAndSync()}
                  className="w-full py-2.5 rounded-xl border border-slate-700 bg-white/5 hover:bg-white/10 disabled:opacity-60 text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {signingInGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5 text-amber-400" />}
                  <span>{t('profile.googleBtn')}</span>
                </button>
              </div>
            </form>
          ) : authMode === 'login' ? (
            /* RETURNING LOGIN VIEW (EMAIL OR DIRECT CPF) */
            <form onSubmit={(e) => void handleEmailPasswordLogin(e)} className="space-y-4">
              <div className="rounded-2xl bg-[#162040] border border-slate-700/80 p-4 space-y-3">
                {/* Login identifier toggle: Email vs CPF */}
                <div className="grid grid-cols-2 gap-1 bg-[#0b1022] p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('email');
                      setError('');
                    }}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      loginMethod === 'email'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t('profile.loginMethodEmail')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('cpf');
                      setError('');
                    }}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      loginMethod === 'cpf'
                        ? 'bg-emerald-500 text-[#101830]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t('profile.loginMethodCpf')}
                  </button>
                </div>

                {loginMethod === 'cpf' ? (
                  <div className="space-y-1">
                    <label htmlFor="login-cpf-input" className="text-xs font-bold text-slate-200 block">
                      {t('profile.cpfLabel')}
                    </label>
                    <input
                      id="login-cpf-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={14}
                      required
                      value={loginCpf}
                      onChange={(e) => setLoginCpf(formatCPF(e.target.value))}
                      placeholder={t('profile.cpfPlaceholder')}
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1022] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 focus:border-emerald-400"
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label htmlFor="login-email-input" className="text-xs font-bold text-slate-200 block">
                      {t('profile.emailLabel')}
                    </label>
                    <input
                      id="login-email-input"
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder={t('profile.emailPlaceholder')}
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1022] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-400"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="login-password-input" className="text-xs font-bold text-slate-200 block">
                    {t('profile.passwordLabel')}
                  </label>
                  <div className="relative">
                    <input
                      id="login-password-input"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder={t('profile.passwordPlaceholder')}
                      className="w-full rounded-xl border border-slate-700 bg-[#0b1022] pl-3 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('profile.hidePasswordAria') : t('profile.showPasswordAria')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {loginMethod === 'email' && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={openResetPanel}
                        className="text-[11px] font-bold text-amber-400 hover:text-amber-300 underline underline-offset-2 cursor-pointer"
                      >
                        {t('profile.forgotPasswordLink')}
                      </button>
                    </div>
                  )}
                </div>

                {error && (
                  <p className="text-[11px] font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loggingIn}
                  className={`w-full py-2.5 rounded-xl disabled:opacity-60 font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer ${
                    loginMethod === 'cpf'
                      ? 'bg-emerald-400 hover:bg-emerald-300 text-[#101830]'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {loggingIn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                  <span>{loginMethod === 'cpf' ? t('profile.loginCpfBtn') : t('profile.loginBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={signingInGoogle}
                  onClick={() => void handleConnectGoogleAndSync()}
                  className="w-full py-2.5 rounded-xl border border-slate-700 bg-white/5 hover:bg-white/10 disabled:opacity-60 text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {signingInGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5 text-amber-400" />}
                  <span>{t('profile.googleBtn')}</span>
                </button>
              </div>
            </form>
          ) : (
            /* COMPLETE PROFILE REGISTRATION FORM */
            <>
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
                <div className="rounded-2xl bg-[#080d1d] p-4 space-y-3 flex flex-col items-center border border-slate-800">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                    <Move className="w-3.5 h-3.5 text-amber-400" />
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
                      onChange={(e) => setZoom(Number(e.target.value))}
                      aria-label={t('profile.zoomAria')}
                      className="flex-1 accent-amber-400 cursor-pointer"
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
                      className="py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                        className="w-20 h-20 rounded-full object-cover ring-4 ring-blue-500/30 shadow-md border border-slate-700"
                      />
                    ) : initials ? (
                      <div className="w-20 h-20 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center text-xl font-extrabold ring-4 ring-blue-500/30 shadow-md">
                        {initials}
                      </div>
                    ) : (
                      <div className="w-20 h-20 rounded-full bg-[#162040] text-slate-400 flex items-center justify-center ring-4 ring-slate-800 border border-slate-700">
                        <User className="w-9 h-9" />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{t('profile.gallery')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl border border-slate-700 bg-white/5 hover:bg-white/10 text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
                        className="px-3 py-1.5 rounded-xl border border-slate-700 bg-white/5 hover:bg-white/10 text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
                        className="px-2.5 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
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
                      className="px-3 py-1.5 rounded-xl border border-orange-400/35 bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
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

              {/* Direct in-app banner when in 'direct' mode */}
              {isDirectMode && !(cloudSession.authenticated && cloudSession.provider === 'local') && (
                <div className="rounded-2xl bg-emerald-500/12 border border-emerald-400/35 p-3 flex items-start gap-2.5 text-[11px] text-emerald-100">
                  <div className="p-1.5 rounded-xl bg-emerald-400/15 border border-emerald-400/30 shrink-0 mt-0.5">
                    <UserPlus className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-emerald-300">{t('profile.directBadgeTitle')}</p>
                    <p className="text-slate-200 leading-snug">{t('profile.directBadgeDesc')}</p>
                  </div>
                </div>
              )}

              {/* Cloud account status */}
              {cloudSession.checked && (
                cloudSession.authenticated ? (
                  <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2.5 space-y-2 text-[11px] text-emerald-200">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="leading-snug">
                          {t('profile.connectedBadge', {
                            provider:
                              cloudSession.provider === 'strava'
                                ? 'Strava'
                                : cloudSession.provider === 'local'
                                  ? t('profile.directProviderLabel')
                                  : 'Google / E-mail',
                          })}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={loggingOut}
                        onClick={() => void handleSignOutAll()}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {loggingOut ? <Loader2 className="w-3 h-3 animate-spin" /> : <LogOut className="w-3 h-3" />}
                        <span>{t('profile.logoutBtn')}</span>
                      </button>
                    </div>
                    {!auth.currentUser && cloudSession.provider !== 'local' && !isDirectMode && (
                      <button
                        type="button"
                        disabled={signingInGoogle}
                        onClick={() => void handleConnectGoogleAndSync()}
                        className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {signingInGoogle ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <LogIn className="w-3.5 h-3.5" />
                        )}
                        <span>{t('profile.googleBtn')}</span>
                      </button>
                    )}
                  </div>
                ) : !isDirectMode ? (
                  <div className="rounded-2xl bg-[#162040] border border-amber-400/30 p-3 space-y-2 text-[11px] text-slate-200">
                    <div className="flex items-start gap-2">
                      <CloudOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <p className="leading-snug">{t('profile.localOnlyBadge')}</p>
                    </div>
                    <button
                      type="button"
                      disabled={signingInGoogle}
                      onClick={() => void handleConnectGoogleAndSync()}
                      className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {signingInGoogle ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogIn className="w-3.5 h-3.5" />
                      )}
                      <span>{t('profile.googleBtn')}</span>
                    </button>
                  </div>
                ) : null
              )}

              {/* Compact athlete summary */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#162040] border border-slate-700/70 p-2.5 text-center">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{t('profile.runsLabel')}</p>
                  <p className="text-sm font-extrabold text-white mt-0.5">{totalRuns}</p>
                </div>
                <div className="rounded-2xl bg-[#162040] border border-slate-700/70 p-2.5 text-center">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{t('profile.totalLabel')}</p>
                  <p className="text-sm font-extrabold text-white mt-0.5">{formattedKm} km</p>
                </div>
                <div className="rounded-2xl bg-[#162040] border border-slate-700/70 p-2.5 text-center">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{t('profile.weeklyGoalLabel')}</p>
                  <p className="text-sm font-extrabold text-amber-400 mt-0.5">{weeklyGoal} km</p>
                </div>
              </div>

              {/* 1. Nome ou Apelido (obrigatório, máx 30) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="athlete-display-name" className="text-xs font-bold text-slate-200 block">
                    {t('profile.nameLabel')} <span className="text-amber-400">*</span>
                  </label>
                  <span className="text-[10px] font-semibold text-blue-300">
                    {t('profile.publicInFeed')} · {name.length}/30
                  </span>
                </div>
                <input
                  id="athlete-display-name"
                  type="text"
                  required
                  maxLength={30}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value.slice(0, 30));
                    if (!touched.name) setTouched((prev) => ({ ...prev, name: true }));
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                  placeholder={stravaAthleteName || t('profile.namePlaceholder')}
                  className={`w-full rounded-xl border bg-[#0b1022] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                    nameErrorMsg
                      ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                      : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                  }`}
                />
                {nameErrorMsg && (
                  <p className="text-[11px] font-medium text-rose-300 leading-tight">{nameErrorMsg}</p>
                )}
              </div>

              {/* Private registration details */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="flex items-start gap-2 rounded-xl bg-[#162040] border border-slate-700/80 px-3 py-2">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-slate-300 leading-snug">{t('profile.privacyNote')}</p>
                </div>

                {/* 2. Nome Completo (obrigatório, máx 80) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="athlete-full-name" className="text-xs font-bold text-slate-200 block">
                      {t('profile.fullNameLabel')} <span className="text-amber-400">*</span>
                    </label>
                    <span className="text-[10px] text-slate-400">{fullName.length}/80</span>
                  </div>
                  <input
                    id="athlete-full-name"
                    type="text"
                    required
                    maxLength={80}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value.slice(0, 80));
                      if (!touched.fullName) setTouched((prev) => ({ ...prev, fullName: true }));
                    }}
                    onBlur={() => setTouched((prev) => ({ ...prev, fullName: true }))}
                    placeholder={t('profile.fullNamePlaceholder')}
                    className={`w-full rounded-xl border bg-[#0b1022] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                      fullNameErrorMsg
                        ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                        : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                    }`}
                  />
                  {fullNameErrorMsg && (
                    <p className="text-[11px] font-medium text-rose-300 leading-tight">{fullNameErrorMsg}</p>
                  )}
                </div>

                {/* 3. Data de Nascimento + 4. CPF */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="athlete-birth-date" className="text-xs font-bold text-slate-200 block">
                      {t('profile.birthDateLabel')} <span className="text-amber-400">*</span>
                    </label>
                    <input
                      id="athlete-birth-date"
                      type="date"
                      required
                      min="1900-01-01"
                      max={new Date().toISOString().slice(0, 10)}
                      value={birthDate}
                      onChange={(e) => {
                        setBirthDate(e.target.value);
                        if (!touched.birthDate) setTouched((prev) => ({ ...prev, birthDate: true }));
                      }}
                      onBlur={() => setTouched((prev) => ({ ...prev, birthDate: true }))}
                      className={`w-full rounded-xl border bg-[#0b1022] px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 [color-scheme:dark] ${
                        birthDateErrorMsg
                          ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                          : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                      }`}
                    />
                    {birthDateErrorMsg && (
                      <p className="text-[11px] font-medium text-rose-300 leading-tight">{birthDateErrorMsg}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label htmlFor="athlete-cpf" className="text-xs font-bold text-slate-200 block">
                        {t('profile.cpfLabel')} <span className="text-amber-400">*</span>
                      </label>
                      {isCpfDigitsValid && !cpfConflictError && (
                        <span className="text-[10px] font-bold text-emerald-400 inline-flex items-center gap-0.5">
                          <Check className="w-3 h-3" />
                          <span>{t('profile.cpfValid')}</span>
                        </span>
                      )}
                    </div>
                    <input
                      id="athlete-cpf"
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={14}
                      value={cpf}
                      onChange={handleCpfChange}
                      onBlur={() => setTouched((prev) => ({ ...prev, cpf: true }))}
                      placeholder={t('profile.cpfPlaceholder')}
                      className={`w-full rounded-xl border bg-[#0b1022] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                        cpfErrorMsg
                          ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                          : isCpfDigitsValid
                            ? 'border-emerald-400/70 focus:ring-emerald-400/30 focus:border-emerald-400'
                            : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                      }`}
                    />
                    {cpfErrorMsg && (
                      <p className="text-[11px] font-medium text-rose-300 leading-tight">{cpfErrorMsg}</p>
                    )}
                  </div>
                </div>

                {/* 5. E-mail (oculto no cadastro direto sem e-mail) */}
                {!isDirectMode && (
                  <div className="space-y-1">
                    <label htmlFor="athlete-email" className="text-xs font-bold text-slate-200 block">
                      {t('profile.emailLabel')} <span className="text-amber-400">*</span>
                    </label>
                    <input
                      id="athlete-email"
                      type="email"
                      required
                      maxLength={160}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (!touched.email) setTouched((prev) => ({ ...prev, email: true }));
                      }}
                      onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                      placeholder={t('profile.emailPlaceholder')}
                      className={`w-full rounded-xl border bg-[#0b1022] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                        emailErrorMsg
                          ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                          : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                      }`}
                    />
                    {emailErrorMsg && (
                      <p className="text-[11px] font-medium text-rose-300 leading-tight">{emailErrorMsg}</p>
                    )}
                  </div>
                )}

                {/* 6. Senha + Esqueceu a senha? */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="athlete-password" className="text-xs font-bold text-slate-200 block">
                      {t('profile.passwordLabel')} {!isPasswordOptionalNow && <span className="text-amber-400">*</span>}
                    </label>
                    {!isDirectMode && (
                      <button
                        type="button"
                        onClick={openResetPanel}
                        className="text-[11px] font-bold text-amber-400 hover:text-amber-300 underline underline-offset-2 cursor-pointer"
                      >
                        {t('profile.forgotPasswordLink')}
                      </button>
                    )}
                  </div>

                  {hasExistingPassword ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{t('profile.passwordConfigured')}</span>
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <input
                          id="athlete-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (!touched.password) setTouched((prev) => ({ ...prev, password: true }));
                          }}
                          onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                          placeholder={t('profile.passwordPlaceholder')}
                          className={`w-full rounded-xl border bg-[#0b1022] pl-3 pr-10 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                            passwordErrorMsg
                              ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-400'
                              : password.length >= 6
                                ? 'border-emerald-400/70 focus:ring-emerald-400/30 focus:border-emerald-400'
                                : 'border-slate-700 focus:ring-amber-400/30 focus:border-amber-400'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? t('profile.hidePasswordAria') : t('profile.showPasswordAria')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {passwordErrorMsg ? (
                        <p className="text-[11px] font-medium text-rose-300 leading-tight">{passwordErrorMsg}</p>
                      ) : (
                        <p className="text-[10px] text-slate-400">{t('profile.passwordMinHint')}</p>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Theme Appearance Selector (Light / Dark / System) */}
              <div className="w-full rounded-2xl border border-slate-700/80 bg-[#162040] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {themePref === 'light' ? (
                      <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : themePref === 'dark' ? (
                      <Moon className="w-4 h-4 text-indigo-300 shrink-0" />
                    ) : (
                      <Monitor className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">Aparência do Aplicativo</p>
                      <p className="text-[10px] text-slate-400">Escolha entre Modo Claro, Escuro ou Automático</p>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Tema do aplicativo">
                  {(
                    [
                      { id: 'light', label: 'Claro', Icon: Sun },
                      { id: 'dark', label: 'Escuro', Icon: Moon },
                      { id: 'system', label: 'Automático', Icon: Monitor },
                    ] as Array<{ id: ThemePreference; label: string; Icon: React.ComponentType<{ className?: string }> }>
                  ).map(({ id, label, Icon }) => {
                    const active = themePref === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setThemePref(id)}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                          active
                            ? 'bg-amber-400 text-[#0f172a] border-amber-300 shadow-xs'
                            : 'bg-[#0b1022] text-slate-300 border-slate-700 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Share card badge toggle */}
              <button
                type="button"
                onClick={() => setShowOnShareCard((prev) => !prev)}
                className="w-full rounded-2xl border border-slate-700/80 bg-[#162040] hover:bg-[#1a264d] p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Share2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">{t('profile.shareToggleTitle')}</p>
                    <p className="text-[10px] text-slate-400">{t('profile.shareToggleDesc')}</p>
                  </div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    showOnShareCard ? 'bg-amber-400 justify-end' : 'bg-slate-600 justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              {error && (
                <div className="text-[11px] font-semibold text-rose-200 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2.5 space-y-2">
                  <p className="leading-snug">{error}</p>
                  {showEmailInUseActions && (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLoginEmail(cleanEmail || loginEmail);
                          setLoginCpf(cpf || loginCpf);
                          setLoginMethod(isDirectMode ? 'cpf' : 'email');
                          setAuthMode('login');
                          setError('');
                          setShowEmailInUseActions(false);
                        }}
                        className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#101830] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{t('profile.tabLogin')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={signingInGoogle}
                        onClick={() => void handleConnectGoogleAndSync()}
                        className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {signingInGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                        <span>{t('profile.googleBtn')}</span>
                      </button>
                      {!isDirectMode && (
                        <button
                          type="button"
                          onClick={openResetPanel}
                          className="py-2 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-300 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{t('profile.forgotPasswordLink')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {feedback && (
                <p className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-xl px-3 py-2">
                  {feedback}
                </p>
              )}

              {/* Primary Save CTA */}
              <button
                type="button"
                disabled={savingDetails || saving}
                onClick={() => void handleSaveDetails()}
                className={`w-full py-3 rounded-xl disabled:opacity-60 font-extrabold text-xs shadow-md transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
                  isDirectMode && !(cloudSession.authenticated && cloudSession.provider === 'local')
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-[#101830]'
                    : 'bg-amber-400 hover:bg-amber-300 text-[#101830]'
                }`}
              >
                {savingDetails && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isDirectMode && !(cloudSession.authenticated && cloudSession.provider === 'local')
                    ? t('profile.directSaveBtn')
                    : t('profile.doneBtn')}
                </span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsSponsorReportOpen(true)}
                  className="w-full py-2.5 px-3 rounded-xl border border-amber-400/35 bg-amber-400/10 hover:bg-amber-400/20 text-amber-300 font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Central de Patrocinadores (Relatório Mensal)</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {isAdmin && isSponsorReportOpen && (
        <SponsorReportModal onClose={() => setIsSponsorReportOpen(false)} />
      )}
    </div>
  );
}
