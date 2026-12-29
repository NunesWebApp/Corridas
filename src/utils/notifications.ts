/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { detectPlatform, getOrCreateInstallationId } from './offlineSync';
import {
  checkAndFireOfflineNotifications,
  evaluateOfflineAlerts,
  getDefaultNotificationPrefs,
  loadNotificationPrefs,
  saveNotificationPrefs,
  showLocalNotification,
  type NotificationPrefs,
  type OfflineNotificationAlert,
} from './notificationsOffline';

export {
  checkAndFireOfflineNotifications,
  evaluateOfflineAlerts,
  getDefaultNotificationPrefs,
  loadNotificationPrefs,
  saveNotificationPrefs,
  showLocalNotification,
  type NotificationPrefs,
  type OfflineNotificationAlert,
};

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isPushSupported(): boolean {
  return (
    isNotificationSupported() &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

/**
 * Converts a Base64URL-encoded VAPID public key to Uint8Array
 * required by PushManager.subscribe({ applicationServerKey }).
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputBuffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(outputBuffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function getVapidPublicKey(): Promise<{
  configured: boolean;
  publicKey: string | null;
}> {
  if (typeof window === 'undefined' || !window.navigator.onLine) {
    return { configured: false, publicKey: null };
  }
  try {
    const resp = await fetch('/api/push/vapid-public-key');
    if (!resp.ok) return { configured: false, publicKey: null };
    const data = (await resp.json()) as { configured?: boolean; publicKey?: string | null };
    return {
      configured: Boolean(data.configured && data.publicKey),
      publicKey: typeof data.publicKey === 'string' ? data.publicKey : null,
    };
  } catch {
    return { configured: false, publicKey: null };
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export interface WebPushSubscribeResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  vapidConfigured: boolean;
  message?: string;
}

/**
 * Requests browser notification permission and, when VAPID keys are configured
 * on the server, creates and persists a Web Push subscription.
 */
export async function subscribeToWebPush(): Promise<WebPushSubscribeResult> {
  const permission = await requestNotificationPermission();
  if (permission === 'unsupported') {
    return {
      ok: false,
      permission,
      subscribed: false,
      vapidConfigured: false,
      message: 'Este navegador não suporta notificações.',
    };
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      subscribed: false,
      vapidConfigured: false,
      message: 'Permissão de notificações negada no navegador.',
    };
  }

  if (!isPushSupported() || !window.navigator.onLine) {
    return {
      ok: true,
      permission,
      subscribed: false,
      vapidConfigured: false,
      message: 'Alertas offline ativados! Conecte-se à internet para registrar o Push online.',
    };
  }

  const vapid = await getVapidPublicKey();
  if (!vapid.configured || !vapid.publicKey) {
    return {
      ok: true,
      permission,
      subscribed: false,
      vapidConfigured: false,
      message:
        'Alertas offline ativados! Para receber Push com o app fechado, configure as chaves VAPID no servidor.',
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
    }

    const installationId = getOrCreateInstallationId();
    const resp = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        installation_id: installationId || undefined,
        platform: detectPlatform(),
      }),
    });

    if (!resp.ok) {
      return {
        ok: true,
        permission,
        subscribed: false,
        vapidConfigured: true,
        message: 'Alertas offline ativados, mas não foi possível salvar a inscrição Push no servidor.',
      };
    }

    return {
      ok: true,
      permission,
      subscribed: true,
      vapidConfigured: true,
      message: 'Notificações offline e online (Push) ativadas!',
    };
  } catch (err) {
    console.warn('Web Push subscription failed:', err);
    return {
      ok: true,
      permission,
      subscribed: false,
      vapidConfigured: true,
      message: 'Alertas offline ativados! O Push online não pôde ser registrado neste dispositivo.',
    };
  }
}

export async function unsubscribeFromWebPush(): Promise<boolean> {
  const installationId = getOrCreateInstallationId();
  let endpoint: string | undefined;

  if (isPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        endpoint = sub.endpoint;
        await sub.unsubscribe();
      }
    } catch {
      // Continue with server-side cleanup
    }
  }

  if (typeof window !== 'undefined' && window.navigator.onLine && (endpoint || installationId)) {
    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint,
          installation_id: installationId || undefined,
        }),
      });
    } catch {
      // Ignore network errors during unsubscribe
    }
  }

  return true;
}

export async function sendServerTestPush(): Promise<{ ok: boolean; message: string }> {
  if (!window.navigator.onLine) {
    return { ok: false, message: 'Sem conexão com a internet para enviar teste Push.' };
  }
  const sub = await getExistingPushSubscription();
  const installationId = getOrCreateInstallationId();
  try {
    const resp = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: sub?.endpoint,
        installation_id: installationId || undefined,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        message: data.error || 'Não foi possível enviar o teste Push neste momento.',
      };
    }
    return { ok: true, message: 'Notificação Push enviada! Confira a barra de notificações.' };
  } catch {
    return { ok: false, message: 'Falha de rede ao solicitar teste Push.' };
  }
}
