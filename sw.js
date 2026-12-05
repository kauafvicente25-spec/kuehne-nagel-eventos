// Service worker: guarda o app e os modelos no aparelho para funcionar sem internet.
// Ao publicar uma versão nova, aumente o número abaixo.
const VERSAO = "acesso-facial-v6";
const ARQUIVOS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./js/app.js",
  "./js/armazenamento.js",
  "./js/dados.js",
  "./js/facial.js",
  "./js/totem.js",
  "./js/util.js",
  "./vendor/face-api.esm.js",
  "./icones/icone.svg",
  "./icones/icone-192.png",
  "./icones/icone-512.png",
  "./modelos/tiny_face_detector_model-weights_manifest.json",
  "./modelos/tiny_face_detector_model.bin",
  "./modelos/ssd_mobilenetv1_model-weights_manifest.json",
  "./modelos/ssd_mobilenetv1_model.bin",
  "./modelos/face_landmark_68_model-weights_manifest.json",
  "./modelos/face_landmark_68_model.bin",
  "./modelos/face_recognition_model-weights_manifest.json",
  "./modelos/face_recognition_model.bin",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Primeiro o que está guardado no aparelho; se não tiver, busca na rede e guarda.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((salvo) => {
      if (salvo) return salvo;
      return fetch(req).then((resp) => {
        if (resp.ok && resp.type === "basic") {
          const copia = resp.clone();
          caches.open(VERSAO).then((c) => c.put(req, copia));
        }
        return resp;
      }).catch(() => (req.mode === "navigate" ? caches.match("./index.html") : Response.error()));
    }),
  );
});
