/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Download,
  Share2,
  ImagePlus,
  Layers,
  LayoutPanelTop,
  Move,
  RotateCcw,
  SunMedium,
  ZoomIn,
  Route,
} from 'lucide-react';
import { Run } from '../App';
import type { RunPhoto } from '../utils/photoStore';
import { decodePolylineCoords } from '../utils/feed';

interface SocialShareModalProps {
  run: Run | null;
  shoeName?: string;
  gapPaceSec?: number;
  photos?: RunPhoto[];
  athleteName?: string;
  athleteAvatarUrl?: string | null;
  defaultShowAthleteBadge?: boolean;
  onClose: () => void;
}

type PhotoLayout = 'overlay' | 'split';
type StatsPosition = 'top' | 'center' | 'bottom';
type StatsStyle = 'compact' | 'full';
type RouteStyle = 'white' | 'amber' | 'gradient';
type RoutePosition = 'corner' | 'center' | 'top';

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const THEMES = [
  { id: 'blue', gradient: ['#2563eb', '#4338ca'], accent: '#93c5fd', swatch: '#2563eb' },
  { id: 'emerald', gradient: ['#059669', '#0f766e'], accent: '#6ee7b7', swatch: '#059669' },
  { id: 'sunset', gradient: ['#ea580c', '#be185d'], accent: '#fed7aa', swatch: '#ea580c' },
  { id: 'midnight', gradient: ['#0f172a', '#1e293b'], accent: '#38bdf8', swatch: '#0f172a' },
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  zoom: number,
  offsetX: number,
  offsetY: number
) {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return;

  const baseScale = Math.max(boxW / natW, boxH / natH);
  const scale = baseScale * zoom;
  const drawW = natW * scale;
  const drawH = natH * scale;

  const maxPanX = Math.max(0, drawW - boxW);
  const maxPanY = Math.max(0, drawH - boxH);

  const clampedX = Math.min(1, Math.max(0, offsetX));
  const clampedY = Math.min(1, Math.max(0, offsetY));

  const dx = boxX - maxPanX * clampedX;
  const dy = boxY - maxPanY * clampedY;

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

export default function SocialShareModal({
  run,
  shoeName,
  gapPaceSec,
  photos,
  athleteName,
  athleteAvatarUrl,
  defaultShowAthleteBadge = true,
  onClose,
}: SocialShareModalProps) {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useState(THEMES[0]);
  const [aspect, setAspect] = useState<'story' | 'square'>('story');
  const [shareHint, setShareHint] = useState('');
  const [showAthleteBadge, setShowAthleteBadge] = useState(defaultShowAthleteBadge);
  const [athleteAvatarImg, setAthleteAvatarImg] = useState<HTMLImageElement | null>(null);

  // Photo studio state
  const [selectedPhotoUrl, setSelectedPhotoUrl] = useState<string | null>(null);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [photoLayout, setPhotoLayout] = useState<PhotoLayout>('overlay');
  const [statsPos, setStatsPos] = useState<StatsPosition>('bottom');
  const [statsStyle, setStatsStyle] = useState<StatsStyle>('compact');
  const [scrimOpacity, setScrimOpacity] = useState(0.55);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoOffset, setPhotoOffset] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  // GPS Route overlay state
  const [showRoute, setShowRoute] = useState(true);
  const [routeStyle, setRouteStyle] = useState<RouteStyle>('amber');
  const [routePos, setRoutePos] = useState<RoutePosition>('center');

  const routeCoords = useMemo(
    () => decodePolylineCoords(run?.summaryPolyline),
    [run?.summaryPolyline]
  );
  const hasRoute = routeCoords.length >= 2;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0.5, originY: 0.5 });

  const locale = i18n.resolvedLanguage || i18n.language || 'pt-BR';
  const decimalSep = locale.toLowerCase().startsWith('en') ? '.' : ',';

  const formatDistance = useCallback(
    (km: number) => km.toFixed(2).replace('.', decimalSep) + ' km',
    [decimalSep]
  );

  const formatTime = (secs: number) => {
    const r = Math.round(secs);
    const h = Math.floor(r / 3600);
    const m = Math.floor((r % 3600) / 60);
    const s = r % 60;
    if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatPace = (secs: number) => {
    if (!secs || isNaN(secs)) return '-';
    const r = Math.round(secs);
    const m = Math.floor(r / 60);
    const s = r % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}/km`;
  };

  // Reset photo state when opening a different run
  useEffect(() => {
    setSelectedPhotoUrl(null);
    setUploadedPhotoUrl(null);
    setLoadedImage(null);
    setPhotoError('');
    setPhotoLayout('overlay');
    setStatsPos('bottom');
    setStatsStyle('compact');
    setScrimOpacity(0.55);
    setPhotoZoom(1);
    setPhotoOffset({ x: 0.5, y: 0.5 });
    setShowRoute(true);
    setRouteStyle('amber');
    setRoutePos('center');
  }, [run?.id]);

  // Decode selected photo data URL safely
  useEffect(() => {
    if (!selectedPhotoUrl) {
      setLoadedImage(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        setPhotoError('');
        setLoadedImage(img);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setLoadedImage(null);
        setPhotoError(t('share.photoError'));
      }
    };
    img.src = selectedPhotoUrl;
    return () => {
      cancelled = true;
    };
  }, [selectedPhotoUrl, t]);

  // Safely preload athlete avatar with CORS protection so PNG export never taints
  useEffect(() => {
    setShowAthleteBadge(defaultShowAthleteBadge);
  }, [defaultShowAthleteBadge]);

  useEffect(() => {
    if (!athleteAvatarUrl) {
      setAthleteAvatarImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    if (athleteAvatarUrl.startsWith('https://')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!cancelled) setAthleteAvatarImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setAthleteAvatarImg(null);
    };
    img.src = athleteAvatarUrl;
    return () => {
      cancelled = true;
    };
  }, [athleteAvatarUrl]);

  const handleUploadPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/') || file.size > MAX_UPLOAD_BYTES) {
      setPhotoError(t('share.photoError'));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (!result || !result.startsWith('data:image/')) {
        setPhotoError(t('share.photoError'));
        return;
      }
      setPhotoError('');
      setUploadedPhotoUrl(result);
      setSelectedPhotoUrl(result);
      setPhotoOffset({ x: 0.5, y: 0.5 });
      setPhotoZoom(1);
    };
    reader.onerror = () => setPhotoError(t('share.photoError'));
    reader.readAsDataURL(file);
  };

  const handleSelectPhoto = (url: string | null) => {
    setPhotoError('');
    setSelectedPhotoUrl(url);
    setPhotoOffset({ x: 0.5, y: 0.5 });
    setPhotoZoom(1);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: photoOffset.x,
      originY: photoOffset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active || !loadedImage) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // Dragging photo right moves crop origin left (intuitive pan direction)
    const deltaX = (e.clientX - dragStateRef.current.startX) / rect.width;
    const deltaY = (e.clientY - dragStateRef.current.startY) / rect.height;
    const sensitivity = 1.4;

    setPhotoOffset({
      x: Math.min(1, Math.max(0, dragStateRef.current.originX - deltaX * sensitivity)),
      y: Math.min(1, Math.max(0, dragStateRef.current.originY - deltaY * sensitivity)),
    });
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  // Main Canvas Renderer
  useEffect(() => {
    if (!run) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 1080;
    const height = aspect === 'square' ? 1080 : 1920;
    canvas.width = width;
    canvas.height = height;

    const brDate = run.date.split('-').reverse().join('/');
    const dateLine = run.startTime ? `${brDate}  •  ${run.startTime}` : brDate;
    const workoutLabel = t(`workoutTypes.${run.type}`, { defaultValue: run.type }).toUpperCase();
    const hasGap = Boolean(gapPaceSec && run.elevationGain && run.elevationGain > 0);
    const hasPhoto = Boolean(loadedImage);

    // Prepare 6 metrics used in full card/box modes
    const metricCells = [
      { label: t('share.totalTime'), val: formatTime(run.timeSeconds) },
      { label: t('share.avgPace'), val: formatPace(run.paceSeconds) },
      {
        label: t('share.elevationDPlus'),
        val: run.elevationGain ? `+${run.elevationGain} m` : '0 m',
      },
      {
        label: hasGap ? t('share.gapPace') : t('share.avgHr'),
        val: hasGap && gapPaceSec ? formatPace(gapPaceSec) : run.avgHr ? `${run.avgHr} bpm` : '—',
      },
      {
        label: run.avgHr && hasGap ? t('share.avgHr') : t('share.weather'),
        val:
          run.avgHr && hasGap
            ? `${run.avgHr} bpm`
            : [
                run.weather,
                run.temperature !== undefined
                  ? `${String(run.temperature).replace('.', decimalSep)}°C`
                  : null,
              ]
                .filter(Boolean)
                .join(' • ') || '—',
      },
      {
        label: shoeName
          ? t('share.shoe')
          : run.laps && run.laps.length > 0
            ? t('share.laps')
            : t('share.weather'),
        val: shoeName
          ? shoeName.length > 16
            ? shoeName.slice(0, 16) + '…'
            : shoeName
          : run.laps && run.laps.length > 0
            ? t('share.partials', { count: run.laps.length })
            : run.weather || '—',
      },
    ];

    const drawFullStatsBox = (boxX: number, boxY: number, boxW: number, boxH: number, fillStyle: string, borderStyle: string) => {
      ctx.fillStyle = fillStyle;
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 36);
      ctx.fill();
      ctx.strokeStyle = borderStyle;
      ctx.lineWidth = 2;
      ctx.stroke();

      const colW = boxW / 2;
      const rowH = boxH / 3;
      const c1X = boxX + 54;
      const c2X = boxX + colW + 24;
      const labelFont = aspect === 'square' ? 21 : 23;
      const valFont = aspect === 'square' ? 44 : 54;
      const yOff = boxH < 420 ? 58 : boxH < 520 ? 74 : 112;

      metricCells.forEach((m, idx) => {
        const row = Math.floor(idx / 2);
        const col = idx % 2;
        const x = col === 0 ? c1X : c2X;
        const y = boxY + row * rowH + yOff;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.font = `bold ${labelFont}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(m.label.toUpperCase(), x, y);

        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${valFont}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(m.val, x, y + (boxH < 420 ? 48 : 66));
      });
    };

    const drawThemeBackground = (x: number, y: number, w: number, h: number) => {
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, theme.gradient[0]);
      grad.addColorStop(1, theme.gradient[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
      ctx.beginPath();
      ctx.arc(x + w * 0.88, y + h * 0.16, Math.min(w, h) * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + w * 0.08, y + h * 0.9, Math.min(w, h) * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const cleanAthleteName = (athleteName || '').trim().slice(0, 32);
    const hasAthleteInfo = Boolean(cleanAthleteName || athleteAvatarImg);
    const drawAthleteBadge = (centerX: number, centerY: number, darkBg: boolean) => {
      if (!showAthleteBadge || !hasAthleteInfo) return;
      const avatarSize = aspect === 'square' ? 44 : 52;
      const fontSize = aspect === 'square' ? 22 : 26;
      const padX = 16;
      const gap = cleanAthleteName && athleteAvatarImg ? 12 : 0;

      ctx.save();
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
      const textW = cleanAthleteName ? ctx.measureText(cleanAthleteName).width : 0;
      const pillW = padX * 2 + (athleteAvatarImg ? avatarSize : 0) + gap + textW;
      const pillH = avatarSize + 14;
      const pillX = centerX - pillW / 2;
      const pillY = centerY - pillH / 2;

      ctx.fillStyle = darkBg ? 'rgba(0, 0, 0, 0.45)' : 'rgba(255, 255, 255, 0.16)';
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      let cursorX = pillX + padX;
      if (athleteAvatarImg) {
        const ax = cursorX + avatarSize / 2;
        const ay = centerY;
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, ay, avatarSize / 2, 0, Math.PI * 2);
        ctx.clip();
        const nw = athleteAvatarImg.naturalWidth || athleteAvatarImg.width;
        const nh = athleteAvatarImg.naturalHeight || athleteAvatarImg.height;
        const sc = Math.max(avatarSize / nw, avatarSize / nh);
        ctx.drawImage(
          athleteAvatarImg,
          ax - (nw * sc) / 2,
          ay - (nh * sc) / 2,
          nw * sc,
          nh * sc
        );
        ctx.restore();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, avatarSize / 2, 0, Math.PI * 2);
        ctx.stroke();
        cursorX += avatarSize + gap;
      }

      if (cleanAthleteName) {
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(cleanAthleteName, cursorX, centerY + 1);
      }
      ctx.restore();
    };

    const drawRouteGraphic = (
      boxX: number,
      boxY: number,
      boxW: number,
      boxH: number,
      opts?: { showCard?: boolean; lineWidth?: number; padding?: number; showDots?: boolean; dotGrid?: boolean }
    ) => {
      if (!hasRoute || !showRoute) return;
      const showCard = opts?.showCard ?? false;
      const lineWidth = opts?.lineWidth ?? 8;
      const padding = opts?.padding ?? 28;
      const showDots = opts?.showDots ?? true;

      ctx.save();
      if (showCard) {
        ctx.fillStyle = 'rgba(10, 15, 30, 0.42)';
        drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (opts?.dotGrid) {
        ctx.save();
        ctx.beginPath();
        drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 32);
        ctx.clip();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        const spacing = 36;
        for (let gx = boxX + spacing / 2; gx < boxX + boxW; gx += spacing) {
          for (let gy = boxY + spacing / 2; gy < boxY + boxH; gy += spacing) {
            ctx.beginPath();
            ctx.arc(gx, gy, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      for (const [lat, lng] of routeCoords) {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      }

      const midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
      const cosLat = Math.max(0.2, Math.cos(midLatRad));
      const latSpan = maxLat - minLat || 0.0001;
      const lngSpan = (maxLng - minLng || 0.0001) * cosLat;
      const availW = Math.max(10, boxW - padding * 2);
      const availH = Math.max(10, boxH - padding * 2);
      const scale = Math.min(availW / lngSpan, availH / latSpan);

      const drawnW = lngSpan * scale;
      const drawnH = latSpan * scale;
      const offsetX = boxX + (boxW - drawnW) / 2;
      const offsetY = boxY + (boxH - drawnH) / 2;

      const pts = routeCoords.map(([lat, lng]) => ({
        x: offsetX + (lng - minLng) * cosLat * scale,
        y: offsetY + (maxLat - lat) * scale,
      }));

      // Soft outer glow
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle =
        routeStyle === 'white'
          ? 'rgba(255, 255, 255, 0.25)'
          : routeStyle === 'amber'
            ? 'rgba(245, 158, 11, 0.34)'
            : 'rgba(249, 115, 22, 0.30)';
      ctx.lineWidth = lineWidth * 2.5;
      ctx.stroke();

      // Main crisp route line
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (routeStyle === 'gradient') {
        const lineGrad = ctx.createLinearGradient(
          pts[0].x,
          pts[0].y,
          pts[pts.length - 1].x,
          pts[pts.length - 1].y
        );
        lineGrad.addColorStop(0, '#38bdf8');
        lineGrad.addColorStop(1, '#f97316');
        ctx.strokeStyle = lineGrad;
      } else if (routeStyle === 'amber') {
        ctx.strokeStyle = '#fbbf24';
      } else {
        ctx.strokeStyle = '#ffffff';
      }
      ctx.lineWidth = lineWidth;
      ctx.stroke();

      if (showDots) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        const dotR = Math.max(6, lineWidth * 1.1);
        ctx.beginPath();
        ctx.arc(first.x, first.y, dotR, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(last.x, last.y, dotR + 1, 0, Math.PI * 2);
        ctx.fillStyle = routeStyle === 'white' ? '#ffffff' : '#f97316';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.restore();
    };

    // ===== 1. PHOTO OVERLAY MODE (Strava / NRC Full-Bleed) =====
    if (hasPhoto && loadedImage && photoLayout === 'overlay') {
      drawCoverImage(ctx, loadedImage, 0, 0, width, height, photoZoom, photoOffset.x, photoOffset.y);

      // Smart directional gradient scrim so stats pop without hiding the photo
      const scrim = ctx.createLinearGradient(0, 0, 0, height);
      if (statsPos === 'bottom') {
        scrim.addColorStop(0, `rgba(0, 0, 0, ${(scrimOpacity * 0.42).toFixed(2)})`);
        scrim.addColorStop(0.32, 'rgba(0, 0, 0, 0)');
        scrim.addColorStop(0.55, `rgba(0, 0, 0, ${(scrimOpacity * 0.48).toFixed(2)})`);
        scrim.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.92, scrimOpacity + 0.18).toFixed(2)})`);
      } else if (statsPos === 'top') {
        scrim.addColorStop(0, `rgba(0, 0, 0, ${Math.min(0.92, scrimOpacity + 0.18).toFixed(2)})`);
        scrim.addColorStop(0.45, `rgba(0, 0, 0, ${(scrimOpacity * 0.45).toFixed(2)})`);
        scrim.addColorStop(0.72, 'rgba(0, 0, 0, 0)');
        scrim.addColorStop(1, `rgba(0, 0, 0, ${(scrimOpacity * 0.48).toFixed(2)})`);
      } else {
        const mid = Math.min(0.85, scrimOpacity * 0.78);
        scrim.addColorStop(0, `rgba(0, 0, 0, ${(mid * 0.55).toFixed(2)})`);
        scrim.addColorStop(0.5, `rgba(0, 0, 0, ${mid.toFixed(2)})`);
        scrim.addColorStop(1, `rgba(0, 0, 0, ${(mid * 0.75).toFixed(2)})`);
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);

      // Brand header (always anchored subtly at top unless stats are at top)
      const topBrandY = aspect === 'square' ? 76 : 120;
      if (statsPos !== 'top') {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 12;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(t('app.title').toUpperCase(), 68, topBrandY);

        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
        ctx.fillText(workoutLabel, width - 68, topBrandY);
        ctx.restore();
      }

      if (statsStyle === 'compact') {
        // Minimalist floating Strava/NRC metric strip
        const blockH = aspect === 'square' ? 300 : 360;
        const blockY =
          statsPos === 'top'
            ? aspect === 'square'
              ? 88
              : 145
            : statsPos === 'center'
              ? Math.round((height - blockH) / 2)
              : height - blockH - (aspect === 'square' ? 92 : 170);

        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 24;
        ctx.textAlign = 'center';

        if (statsPos === 'top') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.font = 'bold 25px system-ui, -apple-system, sans-serif';
          ctx.fillText(`${t('app.title').toUpperCase()}  •  ${workoutLabel}`, width / 2, blockY);
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${aspect === 'square' ? 128 : 156}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(formatDistance(run.distance), width / 2, blockY + (statsPos === 'top' ? 132 : 120));

        ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
        ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(dateLine, width / 2, blockY + (statsPos === 'top' ? 182 : 170));
        ctx.restore();

        // Crisp translucent bottom metric bar
        const compactMetrics: Array<{ label: string; val: string }> = [
          { label: t('share.totalTime'), val: formatTime(run.timeSeconds) },
          { label: t('share.avgPace'), val: formatPace(run.paceSeconds) },
        ];
        if (run.elevationGain && run.elevationGain > 0) {
          compactMetrics.push({ label: 'D+', val: `+${run.elevationGain} m` });
        } else if (run.avgHr) {
          compactMetrics.push({ label: 'FC', val: `${run.avgHr} bpm` });
        }

        const pillW = width - 136;
        const pillH = aspect === 'square' ? 112 : 132;
        const pillX = 68;
        const pillY = blockY + (statsPos === 'top' ? 212 : 202);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 28);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 2;
        ctx.stroke();

        const segW = pillW / compactMetrics.length;
        compactMetrics.forEach((cm, i) => {
          const cx = pillX + segW * i + segW / 2;
          if (i > 0) {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(pillX + segW * i, pillY + 24);
            ctx.lineTo(pillX + segW * i, pillY + pillH - 24);
            ctx.stroke();
          }
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cm.label.toUpperCase(), cx, pillY + (aspect === 'square' ? 40 : 48));

          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${aspect === 'square' ? 40 : 46}px system-ui, -apple-system, sans-serif`;
          ctx.fillText(cm.val, cx, pillY + (aspect === 'square' ? 88 : 102));
        });
      } else {
        // Full frosted glass stats card over photo
        const boxH = aspect === 'square' ? 375 : 540;
        const heroH = aspect === 'square' ? 175 : 225;
        const totalBlockH = heroH + boxH;
        const blockY =
          statsPos === 'top'
            ? aspect === 'square'
              ? 64
              : 130
            : statsPos === 'center'
              ? Math.round((height - totalBlockH) / 2)
              : height - totalBlockH - (aspect === 'square' ? 82 : 148);

        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 20;
        ctx.textAlign = 'center';

        if (statsPos === 'top') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
          ctx.fillText(`${t('app.title').toUpperCase()}  •  ${workoutLabel}`, width / 2, blockY + 12);
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${aspect === 'square' ? 112 : 142}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(formatDistance(run.distance), width / 2, blockY + (aspect === 'square' ? 108 : 138));

        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
        ctx.fillText(dateLine, width / 2, blockY + (aspect === 'square' ? 152 : 192));
        ctx.restore();

        drawFullStatsBox(
          68,
          blockY + heroH,
          width - 136,
          boxH,
          'rgba(10, 15, 30, 0.56)',
          'rgba(255, 255, 255, 0.24)'
        );
      }

      // Optional GPS Route sticker over photo
      if (hasRoute && showRoute) {
        if (routePos === 'corner') {
          const rSize = aspect === 'square' ? 210 : 250;
          const rx = width - rSize - 68;
          const ry = statsPos === 'top' ? height - rSize - (aspect === 'square' ? 92 : 170) : aspect === 'square' ? 120 : 185;
          drawRouteGraphic(rx, ry, rSize, rSize, { showCard: true, lineWidth: 7, padding: 26 });
        } else if (routePos === 'top') {
          const rW = aspect === 'square' ? 380 : 480;
          const rH = aspect === 'square' ? 220 : 290;
          const rx = (width - rW) / 2;
          const ry =
            statsPos === 'top'
              ? height - rH - (aspect === 'square' ? 110 : 195)
              : aspect === 'square'
                ? 185
                : 275;
          drawRouteGraphic(rx, ry, rW, rH, { showCard: false, lineWidth: 9, padding: 24 });
        } else {
          // 'center' clean sticker centered in open photo space opposite stats block
          const rW = aspect === 'square' ? 420 : 580;
          const rH = aspect === 'square' ? 260 : 420;
          const rx = (width - rW) / 2;
          const ry =
            statsPos === 'bottom'
              ? aspect === 'square'
                ? 210
                : 410
              : statsPos === 'top'
                ? height - rH - (aspect === 'square' ? 140 : 260)
                : aspect === 'square'
                  ? 110
                  : 220;
          drawRouteGraphic(rx, ry, rW, rH, { showCard: false, lineWidth: 10, padding: 24 });
        }
      }

      // Subtle footer watermark + optional athlete badge
      if (statsPos !== 'bottom') {
        drawAthleteBadge(width / 2, height - (aspect === 'square' ? 92 : 156), true);
      } else {
        drawAthleteBadge(width / 2, aspect === 'square' ? 132 : 206, true);
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('share.footer'), width / 2, height - (aspect === 'square' ? 36 : 84));
      ctx.restore();
      return;
    }

    // ===== 2. PHOTO SPLIT MODE (Zero Overlap Editorial Layout) =====
    if (hasPhoto && loadedImage && photoLayout === 'split') {
      const photoH = aspect === 'square' ? 560 : 1120;
      drawCoverImage(ctx, loadedImage, 0, 0, width, photoH, photoZoom, photoOffset.x, photoOffset.y);

      // Subtle top badge on photo so brand stays crisp without blocking faces
      const badgeGrad = ctx.createLinearGradient(0, 0, 0, 140);
      badgeGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
      badgeGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = badgeGrad;
      ctx.fillRect(0, 0, width, 140);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(t('app.title').toUpperCase(), 54, 62);
      ctx.textAlign = 'right';
      ctx.fillText(workoutLabel, width - 54, 62);
      ctx.restore();

      // Bottom themed stats panel (completely separate from the photo!)
      const panelY = photoH;
      const panelH = height - photoH;
      drawThemeBackground(0, panelY, width, panelH);

      // Accent top border separating photo from stats panel
      ctx.fillStyle = theme.accent;
      ctx.fillRect(0, panelY, width, 6);

      // Hero distance row
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${aspect === 'square' ? 92 : 124}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(formatDistance(run.distance), 64, panelY + (aspect === 'square' ? 106 : 148));

      ctx.textAlign = 'right';
      ctx.fillStyle = theme.accent;
      ctx.font = `bold ${aspect === 'square' ? 24 : 28}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(dateLine, width - 64, panelY + (aspect === 'square' ? 96 : 132));

      // Metrics grid
      const boxY = panelY + (aspect === 'square' ? 140 : 190);
      const boxH = panelH - (aspect === 'square' ? 196 : 292);
      drawFullStatsBox(
        56,
        boxY,
        width - 112,
        boxH,
        'rgba(0, 0, 0, 0.22)',
        'rgba(255, 255, 255, 0.16)'
      );

      // Optional floating route sticker in bottom-right of photo panel
      if (hasRoute && showRoute) {
        const rSize = aspect === 'square' ? 175 : 220;
        drawRouteGraphic(width - rSize - 36, photoH - rSize - 32, rSize, rSize, {
          showCard: true,
          lineWidth: 6.5,
          padding: 22,
        });
      }

      drawAthleteBadge(width / 2, photoH - (aspect === 'square' ? 46 : 56), true);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('share.footer'), width / 2, height - (aspect === 'square' ? 26 : 56));
      return;
    }

    // ===== 3. CLASSIC GRADIENT CARD OR SOLO ROUTE POSTER (No Photo) =====
    drawThemeBackground(0, 0, width, height);

    if (hasRoute && showRoute) {
      // Hero GPS Route Poster Layout
      const topY = aspect === 'square' ? 76 : 148;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${t('app.title').toUpperCase()}  •  ${workoutLabel}`, width / 2, topY);

      const distY = aspect === 'square' ? 196 : 300;
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${aspect === 'square' ? 116 : 148}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(formatDistance(run.distance), width / 2, distY);

      ctx.fillStyle = theme.accent;
      ctx.font = `bold ${aspect === 'square' ? 28 : 32}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(dateLine, width / 2, distY + (aspect === 'square' ? 48 : 56));

      const routeY = aspect === 'square' ? 276 : 410;
      const routeH = aspect === 'square' ? 350 : 620;
      drawRouteGraphic(76, routeY, width - 152, routeH, {
        showCard: true,
        dotGrid: true,
        lineWidth: 11,
        padding: 46,
      });

      const boxY = routeY + routeH + (aspect === 'square' ? 28 : 48);
      const boxH = aspect === 'square' ? 290 : 540;
      drawFullStatsBox(76, boxY, width - 152, boxH, 'rgba(0, 0, 0, 0.24)', 'rgba(255, 255, 255, 0.14)');

      drawAthleteBadge(width / 2, height - (aspect === 'square' ? 88 : 176), false);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.font = '600 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('share.footer'), width / 2, height - (aspect === 'square' ? 36 : 96));
    } else {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(width / 2, aspect === 'square' ? 320 : 470, 260 + i * 38, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      const topY = aspect === 'square' ? 96 : 190;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('app.title').toUpperCase(), width / 2, topY);

      const badgeW = 310;
      const badgeH = 58;
      const badgeX = width / 2 - badgeW / 2;
      const badgeY = topY + 34;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 29);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 25px system-ui, -apple-system, sans-serif';
      ctx.fillText(workoutLabel, width / 2, badgeY + 38);

      const distY = aspect === 'square' ? 360 : 590;
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${aspect === 'square' ? 140 : 168}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(formatDistance(run.distance), width / 2, distY);

      ctx.fillStyle = theme.accent;
      ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
      ctx.fillText(dateLine, width / 2, distY + 62);

      const boxY = aspect === 'square' ? 495 : 790;
      const boxH = aspect === 'square' ? 430 : 720;
      drawFullStatsBox(76, boxY, width - 152, boxH, 'rgba(0, 0, 0, 0.24)', 'rgba(255, 255, 255, 0.14)');

      if (aspect === 'story' && run.notes) {
        const noteText = run.notes.length > 48 ? run.notes.slice(0, 48) + '…' : run.notes;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = 'italic 32px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`"${noteText}"`, width / 2, boxY + boxH + 100);
      }

      drawAthleteBadge(width / 2, height - (aspect === 'square' ? 116 : 196), false);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.font = '600 26px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('share.footer'), width / 2, height - (aspect === 'square' ? 56 : 110));
    }
  }, [
    run,
    theme,
    aspect,
    shoeName,
    gapPaceSec,
    loadedImage,
    photoLayout,
    statsPos,
    statsStyle,
    scrimOpacity,
    photoZoom,
    photoOffset,
    athleteName,
    athleteAvatarImg,
    showAthleteBadge,
    hasRoute,
    routeCoords,
    showRoute,
    routeStyle,
    routePos,
    decimalSep,
    formatDistance,
    t,
    i18n.language,
  ]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas || !run) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `run-${run.date}-${run.distance.toFixed(1)}km.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setShareHint(t('share.savedHint'));
    setTimeout(() => setShareHint(''), 2500);
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !run) return;
    if (!navigator.share || !navigator.canShare) {
      handleDownload();
      return;
    }
    canvas.toBlob(async blob => {
      if (!blob) return;
      const file = new File([blob], `run-${run.date}.png`, { type: 'image/png' });
      try {
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: t('share.shareTitle'),
            text: t('share.shareText', {
              distance: formatDistance(run.distance),
              time: formatTime(run.timeSeconds),
              pace: formatPace(run.paceSeconds),
            }),
            files: [file],
          });
        } else {
          handleDownload();
        }
      } catch {
        // User dismissed native share dialog
      }
    }, 'image/png');
  };

  if (!run) return null;

  const availablePhotoThumbs: Array<{ id: string; url: string }> = [
    ...(uploadedPhotoUrl ? [{ id: 'uploaded', url: uploadedPhotoUrl }] : []),
    ...(photos || [])
      .filter(p => p.dataUrl !== uploadedPhotoUrl)
      .map(p => ({ id: p.id, url: p.dataUrl })),
  ];
  const hasActivePhoto = Boolean(loadedImage && selectedPhotoUrl);
  const showThemePicker = !hasActivePhoto || photoLayout === 'split';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-5 space-y-3.5 animate-in fade-in slide-in-from-bottom-4 max-h-[94vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Share2 className="w-4 h-4" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">{t('share.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Aspect Ratio Toggle */}
        <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setAspect('story')}
            className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              aspect === 'story' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('share.story')}
          </button>
          <button
            type="button"
            onClick={() => setAspect('square')}
            className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              aspect === 'square' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('share.square')}
          </button>
        </div>

        {(athleteName?.trim() || athleteAvatarUrl) && (
          <button
            type="button"
            onClick={() => setShowAthleteBadge(prev => !prev)}
            className={`w-full px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
              showAthleteBadge
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            <span>Mostrar selo do atleta (foto/nome)</span>
            <span className="text-[10px] uppercase tracking-wider">
              {showAthleteBadge ? 'Ativo' : 'Oculto'}
            </span>
          </button>
        )}

        {/* Canvas Preview (draggable when photo is active) */}
        <div className="relative flex flex-col items-center bg-slate-950 p-2.5 rounded-2xl overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-w-full h-auto rounded-xl shadow-lg max-h-[340px] object-contain ${
              hasActivePhoto ? 'cursor-grab active:cursor-grabbing touch-none' : ''
            }`}
          />
          {hasActivePhoto && (
            <div className="mt-2 w-full flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                <Move className="w-3 h-3 text-sky-400" />
                {t('share.dragHint')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPhotoOffset({ x: 0.5, y: 0.5 });
                  setPhotoZoom(1);
                }}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-200 hover:text-white bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {t('share.resetFrame')}
              </button>
            </div>
          )}
        </div>

        {/* Photo Source Picker */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-700">
              {t('share.photoSection')}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleUploadPhoto}
              className="hidden"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => handleSelectPhoto(null)}
              className={`h-14 px-3 rounded-xl border text-[10px] font-bold shrink-0 transition-all cursor-pointer ${
                !selectedPhotoUrl
                  ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-500/20'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
              }`}
            >
              {t('share.removePhoto')}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-14 px-3 rounded-xl border border-dashed border-blue-300 bg-blue-50/50 hover:bg-blue-50 text-blue-700 text-[10px] font-bold shrink-0 inline-flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>{t('share.addPhoto')}</span>
            </button>
            {availablePhotoThumbs.map(item => {
              const active = selectedPhotoUrl === item.url;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectPhoto(item.url)}
                  className={`w-14 h-14 rounded-xl overflow-hidden border shrink-0 transition-all cursor-pointer ${
                    active
                      ? 'border-blue-600 ring-2 ring-blue-500/30 scale-[1.03]'
                      : 'border-slate-200 opacity-85 hover:opacity-100'
                  }`}
                >
                  <img src={item.url} alt="" className="w-full h-full object-cover" />
                </button>
              );
            })}
          </div>
          {photoError && <p className="text-[11px] font-semibold text-rose-600">{photoError}</p>}
        </div>

        {/* GPS Route Overlay Controls (shown whenever run has GPS route) */}
        {hasRoute && (
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3 space-y-2.5 animate-in fade-in">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800">
                <Route className="w-3.5 h-3.5 text-amber-500" />
                Rota GPS no Card
              </span>
              <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowRoute(false)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                    !showRoute ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Sem rota
                </button>
                <button
                  type="button"
                  onClick={() => setShowRoute(true)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                    showRoute ? 'bg-amber-500 text-slate-950' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Com rota
                </button>
              </div>
            </div>

            {showRoute && (
              <div className="grid grid-cols-1 gap-2">
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 mb-1">
                    Estilo da linha
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'white', label: 'Branco', swatch: 'bg-white border-slate-300' },
                        { id: 'amber', label: 'Âmbar', swatch: 'bg-amber-400 border-amber-500' },
                        { id: 'gradient', label: 'Gradiente', swatch: 'bg-gradient-to-r from-sky-400 to-orange-500 border-transparent' },
                      ] as Array<{ id: RouteStyle; label: string; swatch: string }>
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRouteStyle(opt.id)}
                        className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          routeStyle === opt.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${opt.swatch}`} />
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {hasActivePhoto && photoLayout === 'overlay' && (
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500 mb-1">
                      Posição sobre a foto
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-white p-0.5 rounded-xl border border-slate-200">
                      {(
                        [
                          { id: 'corner', label: 'Canto' },
                          { id: 'top', label: 'Alto' },
                          { id: 'center', label: 'Destaque' },
                        ] as Array<{ id: RoutePosition; label: string }>
                      ).map(pos => (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() => setRoutePos(pos.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                            routePos === pos.id
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Photo Layout & Readability Controls */}
        {hasActivePhoto && (
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3 space-y-2.5 animate-in fade-in">
            {/* Layout Mode: Overlay vs Split */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPhotoLayout('overlay')}
                className={`py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  photoLayout === 'overlay'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                {t('share.layoutOverlay')}
              </button>
              <button
                type="button"
                onClick={() => setPhotoLayout('split')}
                className={`py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  photoLayout === 'split'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                <LayoutPanelTop className="w-3.5 h-3.5" />
                {t('share.layoutSplit')}
              </button>
            </div>

            {photoLayout === 'overlay' && (
              <>
                {/* Position & Style */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500 mb-1">
                      {t('share.statsPos')}
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-white p-0.5 rounded-xl border border-slate-200">
                      {(['top', 'center', 'bottom'] as StatsPosition[]).map(pos => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => setStatsPos(pos)}
                          className={`py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                            statsPos === pos
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {t(
                            pos === 'top'
                              ? 'share.posTop'
                              : pos === 'center'
                                ? 'share.posCenter'
                                : 'share.posBottom'
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500 mb-1">
                      {t('share.statsStyle')}
                    </span>
                    <div className="grid grid-cols-2 gap-1 bg-white p-0.5 rounded-xl border border-slate-200">
                      {(['compact', 'full'] as StatsStyle[]).map(st => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStatsStyle(st)}
                          className={`py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                            statsStyle === st
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {t(st === 'compact' ? 'share.styleCompact' : 'share.styleFull')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Scrim contrast slider */}
                <label className="block">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 mb-0.5">
                    <span className="inline-flex items-center gap-1">
                      <SunMedium className="w-3 h-3 text-amber-500" />
                      {t('share.scrimLabel')}
                    </span>
                    <span>{Math.round(scrimOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={0.85}
                    step={0.05}
                    value={scrimOpacity}
                    onChange={e => setScrimOpacity(Number(e.target.value))}
                    className="w-full accent-blue-600 h-1.5"
                  />
                </label>
              </>
            )}

            {/* Zoom slider (works in both Overlay and Split) */}
            <label className="block">
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <ZoomIn className="w-3 h-3 text-blue-600" />
                  {t('share.zoomLabel')}
                </span>
                <span>{photoZoom.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={1}
                max={2.2}
                step={0.05}
                value={photoZoom}
                onChange={e => setPhotoZoom(Number(e.target.value))}
                className="w-full accent-blue-600 h-1.5"
              />
            </label>
          </div>
        )}

        {/* Theme Selector (shown for Classic Card and Split bottom panel) */}
        {showThemePicker && (
          <div className="flex gap-2 overflow-x-auto pb-0.5 justify-center">
            {THEMES.map(tItem => (
              <button
                key={tItem.id}
                type="button"
                onClick={() => setTheme(tItem)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all inline-flex items-center space-x-1.5 shrink-0 cursor-pointer ${
                  theme.id === tItem.id
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: tItem.swatch }}
                />
                <span>{t(`share.themes.${tItem.id}`)}</span>
              </button>
            ))}
          </div>
        )}

        {shareHint && <p className="text-center text-xs font-bold text-emerald-600">{shareHint}</p>}

        {/* Actions */}
        <div className="flex space-x-2">
          <button
            type="button"
            onClick={handleDownload}
            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 shadow-md shadow-blue-600/20 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('share.downloadBtn')}</span>
          </button>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="px-4 bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-2xl font-bold text-xs flex items-center justify-center space-x-1.5 cursor-pointer"
              title={t('share.title')}
            >
              <Share2 className="w-4 h-4" />
              <span>{t('share.sendBtn')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
