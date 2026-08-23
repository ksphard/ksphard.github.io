/* =========================================================
   SERVICE WORKER
   Нужен, чтобы приложение открывалось даже без интернета
   (данные всё равно хранятся локально в localStorage,
   а этот файл просто кэширует сами файлы приложения).
   ========================================================= */

const CACHE_NAME = 'budget-app-v2';
const FILES_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './script.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// При установке — сразу кладём в кэш все файлы приложения
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(FILES_TO_CACHE))
  );
  self.skipWaiting();
});

// Удаляем старые версии кэша при активации новой версии
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Стратегия "сначала кэш, потом сеть" — приложение открывается мгновенно
// и работает офлайн, а если файла в кэше нет — пробуем загрузить из сети
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
