function notificationURL(click) {
  const home = new URL('/view/shell/Index', self.location.origin);
  try {
    const url = new URL(click, home);
    if (url.origin === home.origin && url.pathname === home.pathname) return url.href;
  } catch {}
  return home.href;
}

self.addEventListener('push', event => {
  const { id, title, body, click } = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification(title || 'ThinkIac', {
    body,
    tag: id,
    data: { url: notificationURL(click) },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = notificationURL(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url === url);
    if (existing) return existing.focus();
    return self.clients.openWindow(url);
  })());
});
