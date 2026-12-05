// Reconhecimento facial 100% no aparelho (face-api.js / TensorFlow.js). Nada sai do celular.
import * as faceapi from "../vendor/face-api.esm.js";

let pronto = null;
let detector = "rapido";
const OPCOES = {
  rapido: () => new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 }),
  preciso: () => new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }),
};

/** Carrega os modelos (uma vez) e "aquece" a GPU para o primeiro reconhecimento não demorar. */
export function carregar(tipoDetector = "rapido", progresso = () => {}) {
  detector = OPCOES[tipoDetector] ? tipoDetector : "rapido";
  if (pronto) return pronto;
  pronto = (async () => {
    progresso("Preparando o processador…");
    await faceapi.tf.ready();
    const redes = [["tinyFaceDetector", "detector rápido"], ["ssdMobilenetv1", "detector preciso"],
      ["faceLandmark68Net", "pontos do rosto"], ["faceRecognitionNet", "reconhecimento"]];
    for (const [rede, nome] of redes) {
      progresso(`Carregando ${nome}…`);
      await faceapi.nets[rede].loadFromUri("./modelos");
    }
    progresso("Aquecendo…");
    const c = document.createElement("canvas");
    c.width = 160; c.height = 120;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#888"; ctx.fillRect(0, 0, 160, 120);
    for (const tipo of Object.keys(OPCOES)) await faceapi.detectAllFaces(c, OPCOES[tipo]()).withFaceLandmarks();
    await faceapi.computeFaceDescriptor(c);
    return faceapi.tf.getBackend();
  })();
  return pronto;
}

export function definirDetector(tipo) { if (OPCOES[tipo]) detector = tipo; }

/** Rostos (com 68 pontos) do maior para o menor. */
export async function detectar(fonte) {
  const r = await faceapi.detectAllFaces(fonte, OPCOES[detector]()).withFaceLandmarks();
  return r.map((x) => ({
    caixa: x.detection.box,
    confianca: x.detection.score,
    pontos: x.landmarks.positions,
    alinhado: x.alignedRect,
    area: x.detection.box.width * x.detection.box.height,
  })).sort((a, b) => b.area - a.area);
}

/** Vetor de 128 números que representa o rosto. */
export async function vetor(fonte, rosto) {
  const [recorte] = await faceapi.extractFaces(fonte, [rosto.alinhado]);
  const v = await faceapi.computeFaceDescriptor(recorte);
  return v instanceof Float32Array ? v : new Float32Array(v);
}

const media = (pts) => pts.reduce((a, p) => ({ x: a.x + p.x / pts.length, y: a.y + p.y / pts.length }), { x: 0, y: 0 });

/** Giro horizontal da cabeça (≈0 de frente). Positivo = pessoa virou para a ESQUERDA dela
 *  (na imagem não espelhada da câmera, o nariz vai para a direita). */
export function giro(rosto) {
  const p = rosto.pontos;
  const olhoA = media(p.slice(36, 42)), olhoB = media(p.slice(42, 48)), nariz = p[30];
  const dist = Math.abs(olhoB.x - olhoA.x);
  if (dist < 1) return 0;
  return (nariz.x - (olhoA.x + olhoB.x) / 2) / dist;
}

/** {ok, motivo} — checa tamanho, enquadramento, luz e se está de frente. */
export function qualidade(canvas, rosto, tamanhoMinimo = 90) {
  const { x, y, width: w, height: h } = rosto.caixa;
  const W = canvas.width, H = canvas.height;
  const menorLado = Math.min(W, H);
  if (w < tamanhoMinimo * (menorLado / 480)) return { ok: false, motivo: "Aproxime-se da câmera" };
  if (w > W * 0.85 || h > H * 0.95) return { ok: false, motivo: "Afaste-se um pouco" };
  if (x < 2 || y < 2 || x + w > W - 2 || y + h > H - 2) return { ok: false, motivo: "Centralize o rosto na moldura" };
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const cx = Math.max(0, Math.round(x + w * 0.2)), cy = Math.max(0, Math.round(y + h * 0.2));
  const cw = Math.max(1, Math.round(w * 0.6)), ch = Math.max(1, Math.round(h * 0.6));
  const px = ctx.getImageData(cx, cy, Math.min(cw, W - cx), Math.min(ch, H - cy)).data;
  let soma = 0;
  for (let i = 0; i < px.length; i += 16) soma += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  const brilho = soma / (px.length / 16);
  if (brilho < 45) return { ok: false, motivo: "Ambiente muito escuro" };
  if (brilho > 220) return { ok: false, motivo: "Luz forte demais no rosto" };
  if (Math.abs(giro(rosto)) > 0.22) return { ok: false, motivo: "Olhe de frente para a câmera" };
  return { ok: true, motivo: "" };
}

export function distancia(a, b) {
  let s = 0;
  for (let i = 0; i < 128; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

// ---------------------------------------------------------------- galeria
let galeria = []; // [{id, vetores: Float32Array[]}]
export function carregarGaleria(lista) { galeria = lista; }
export const tamanhoGaleria = () => galeria.length;

/** Pessoa mais parecida: {id, melhor, segunda} (distância: menor = mais parecido). */
export function ranking(v, ignorarId = null) {
  let melhor = { id: null, d: Infinity }, segunda = Infinity;
  for (const p of galeria) {
    if (p.id === ignorarId) continue;
    let d = Infinity;
    for (const g of p.vetores) d = Math.min(d, distancia(v, g));
    if (d < melhor.d) { segunda = melhor.d; melhor = { id: p.id, d }; }
    else if (d < segunda) segunda = d;
  }
  return { id: melhor.id, melhor: melhor.d, segunda };
}

/** Só aceita se estiver abaixo do limiar E com folga para a 2ª pessoa mais parecida. */
export function identificar(v, limiar, margem) {
  const r = ranking(v);
  const aceito = r.id !== null && r.melhor <= limiar && (r.segunda - r.melhor) >= margem;
  return { id: aceito ? r.id : null, distancia: r.melhor, segunda: r.segunda };
}

/** Copia o quadro do vídeo para um canvas, mantendo a proporção (lado maior ≤ 640). */
export function capturarQuadro(video, canvas) {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const esc = Math.min(1, 640 / Math.max(vw, vh));
  const w = Math.round(vw * esc), h = Math.round(vh * esc);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, w, h);
  return canvas;
}

export async function abrirCamera(video) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Este navegador não permite usar a câmera aqui. Use HTTPS e o Chrome/Safari atualizado.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
  });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  video.muted = true;
  await video.play();
  return stream;
}

export function fecharCamera(video) {
  const s = video && video.srcObject;
  if (s) s.getTracks().forEach((t) => t.stop());
  if (video) video.srcObject = null;
}
