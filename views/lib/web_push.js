import { api } from '../api.js';

const scope = '/shell/web-push/';
const options = { timeoutMs: 5000 };

export function supportsWebPush() {
  return window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;
}

async function request(path, method, body) {
  return api(`/web-push/${path}`, method, body, 'shell', options);
}

export async function webPushState() {
  const config = await request('config', 'GET');
  if (!config?.publicKey) return null;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  const subscription = registration?.scope === new URL(scope, location.origin).href
    ? await registration.pushManager.getSubscription() : null;
  const status = subscription && await request('subscription', 'POST', { subscription, statusOnly: true });
  return { publicKey: config.publicKey, active: status?.active === true };
}

async function waitForActivation(registration) {
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker) throw new Error('Notification worker is unavailable.');
  if (worker.state === 'activated') return;
  await new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timeout);
      worker.removeEventListener('statechange', update);
      if (error) reject(error);
      else resolve();
    };
    const update = () => {
      if (worker.state === 'activated') finish();
      if (worker.state === 'redundant') finish(new Error('Notification worker could not start.'));
    };
    const timeout = setTimeout(() => finish(new Error('Notification worker took too long to start.')), 10_000);
    worker.addEventListener('statechange', update);
    update();
  });
}

export async function enableWebPush(publicKey) {
  if (await Notification.requestPermission() !== 'granted') return false;
  const registration = await navigator.serviceWorker.register(`${scope}worker.js`, { scope });
  if (!registration.active) await waitForActivation(registration);
  const bytes = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/'));
  const subscription = await registration.pushManager.getSubscription() ||
    await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from(bytes, char => char.charCodeAt(0)),
    });
  const saved = await request('subscription', 'POST', { subscription });
  if (!saved?.active) throw new Error(saved?.error || 'Could not save notification subscription.');
  return true;
}
