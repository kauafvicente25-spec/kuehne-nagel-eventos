// Banco de dados local (IndexedDB) + criptografia (WebCrypto).
//
// Modelo de chaves:
//   senha do administrador --PBKDF2-SHA256 (310 mil iterações)--> KEK
//   KEK cifra (AES-GCM) a chave-mestra aleatória (DEK)
//   DEK cifra os vetores biométricos.
// Sem a senha, a biometria guardada no aparelho é ilegível. Nenhuma foto é guardada.
import { agora, b64, deB64 } from "./util.js";

const NOME_DB = "acesso-facial";
const VERSAO_DB = 2;
const ITERACOES = 310000;
const LOJAS = ["meta", "colaboradores", "eventos", "presencas", "auditoria"];

let db = null;
let cofre = null; // { dek: CryptoKey, hmac: CryptoKey } quando desbloqueado

// ================================================================ IndexedDB
export function abrir() {
  if (db) return Promise.resolve(db);
  return new Promise((ok, erro) => {
    const req = indexedDB.open(NOME_DB, VERSAO_DB);
    req.onupgradeneeded = (ev) => {
      const d = req.result;
      if (ev.oldVersion < 1) {
        d.createObjectStore("meta", { keyPath: "chave" });
        const c = d.createObjectStore("colaboradores", { keyPath: "id", autoIncrement: true });
        c.createIndex("matricula", "matricula", { unique: true });
        d.createObjectStore("eventos", { keyPath: "id", autoIncrement: true });
        const p = d.createObjectStore("presencas", { keyPath: "id", autoIncrement: true });
        p.createIndex("evento", "evento_id", { unique: false });
        p.createIndex("evento_matricula", ["evento_id", "matricula"], { unique: false });
        d.createObjectStore("auditoria", { keyPath: "id", autoIncrement: true });
      } else if (ev.oldVersion < 2) {
        // v2: a mesma pessoa pode retirar mais de uma vez por evento (limite configurável)
        const p = req.transaction.objectStore("presencas");
        p.deleteIndex("evento_matricula");
        p.createIndex("evento_matricula", ["evento_id", "matricula"], { unique: false });
      }
    };
    req.onsuccess = () => { db = req.result; ok(db); };
    req.onerror = () => erro(req.error);
  });
}

function pedir(req) {
  return new Promise((ok, erro) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => erro(req.error);
  });
}

async function loja(nome, modo = "readonly") {
  await abrir();
  return db.transaction(nome, modo).objectStore(nome);
}

export const obter = async (nome, chave) => pedir((await loja(nome)).get(chave));
export const todos = async (nome) => pedir((await loja(nome)).getAll());
export const salvar = async (nome, obj) => pedir((await loja(nome, "readwrite")).put(obj));
export const excluir = async (nome, chave) => pedir((await loja(nome, "readwrite")).delete(chave));
export const porIndice = async (nome, indice, valor) => pedir((await loja(nome)).index(indice).getAll(valor));
export const umPorIndice = async (nome, indice, valor) => pedir((await loja(nome)).index(indice).get(valor));

export async function inserir(nome, obj) {
  const o = { ...obj };
  delete o.id;
  return pedir((await loja(nome, "readwrite")).add(o));
}

export async function limparTudo() {
  await abrir();
  const tx = db.transaction(LOJAS, "readwrite");
  LOJAS.forEach((l) => tx.objectStore(l).clear());
  return new Promise((ok, erro) => { tx.oncomplete = ok; tx.onerror = () => erro(tx.error); });
}

export async function getMeta(chave, padrao = null) {
  const r = await obter("meta", chave);
  return r ? r.valor : padrao;
}
export const setMeta = (chave, valor) => salvar("meta", { chave, valor });

export async function auditar(acao, detalhe = "") {
  try { await inserir("auditoria", { em: agora(), acao, detalhe: String(detalhe).slice(0, 500) }); } catch (e) { /* não bloqueia */ }
}

/** Pede ao navegador para não apagar os dados quando faltar espaço. */
export async function pedirPersistencia() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* indisponível */ }
  return false;
}

// ================================================================ cripto
const enc = new TextEncoder();
const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));

async function derivarKEK(senha, sal, iteracoes = ITERACOES) {
  const base = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: iteracoes, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function cifrarBytes(chave, bytes) {
  const iv = aleatorio(12);
  const dados = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave, bytes));
  return { iv, dados };
}
const decifrarBytes = async (chave, { iv, dados }) =>
  new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, chave, dados));

async function importarChaves(dekBruta, hmacBruta) {
  return {
    dek: await crypto.subtle.importKey("raw", dekBruta, "AES-GCM", false, ["encrypt", "decrypt"]),
    hmac: await crypto.subtle.importKey("raw", hmacBruta, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]),
  };
}

export const configurado = async () => !!(await getMeta("cofre"));
export const desbloqueado = () => cofre !== null;
export function bloquear() { cofre = null; }

/** Primeiro uso: cria o cofre protegido pela senha do administrador. */
export async function criarCofre(senha) {
  const sal = aleatorio(16);
  const kek = await derivarKEK(senha, sal);
  const dekBruta = aleatorio(32);
  const hmacBruta = aleatorio(32);
  const dekCif = await cifrarBytes(kek, dekBruta);
  cofre = await importarChaves(dekBruta, hmacBruta);
  const hmacCif = await cifrarBytes(cofre.dek, hmacBruta);
  await setMeta("cofre", { sal, iteracoes: ITERACOES, dek: dekCif, hmac: hmacCif, criado_em: agora() });
}

async function abrirCofre(senha) {
  const c = await getMeta("cofre");
  const kek = await derivarKEK(senha, c.sal, c.iteracoes);
  const dekBruta = await decifrarBytes(kek, c.dek); // lança erro se a senha estiver errada
  const dek = await crypto.subtle.importKey("raw", dekBruta, "AES-GCM", false, ["decrypt"]);
  const hmacBruta = await decifrarBytes(dek, c.hmac);
  return { c, dekBruta, hmacBruta };
}

/** Retorna {ok:true} ou {ok:false, espera:segundos}. Bloqueio progressivo após erros. */
export async function desbloquear(senha) {
  const t = (await getMeta("tentativas")) || { falhas: 0, ate: 0 };
  const agoraMs = Date.now();
  if (t.ate > agoraMs) return { ok: false, espera: Math.ceil((t.ate - agoraMs) / 1000) };
  try {
    const { dekBruta, hmacBruta } = await abrirCofre(senha);
    cofre = await importarChaves(dekBruta, hmacBruta);
    await setMeta("tentativas", { falhas: 0, ate: 0 });
    return { ok: true };
  } catch (e) {
    t.falhas += 1;
    if (t.falhas >= 5) t.ate = agoraMs + Math.min(15 * 60, 30 * 2 ** (t.falhas - 5)) * 1000;
    await setMeta("tentativas", t);
    await auditar("senha_incorreta", `tentativa ${t.falhas}`);
    return { ok: false, espera: t.ate > agoraMs ? Math.ceil((t.ate - agoraMs) / 1000) : 0 };
  }
}

/** Confere a senha sem mudar o estado (usado para sair do modo totem). */
export async function conferirSenha(senha) {
  const r = await desbloquear(senha);
  return r;
}

export async function trocarSenha(atual, nova) {
  const { c, dekBruta } = await abrirCofre(atual);
  const sal = aleatorio(16);
  const kek = await derivarKEK(nova, sal);
  c.sal = sal;
  c.iteracoes = ITERACOES;
  c.dek = await cifrarBytes(kek, dekBruta);
  await setMeta("cofre", c);
}

function exigirCofre() {
  if (!cofre) throw new Error("Sistema bloqueado. Digite a senha.");
  return cofre;
}

// ---- biometria: lista de vetores Float32Array(128) <-> bytes cifrados
export async function cifrarBiometria(vetores) {
  const { dek } = exigirCofre();
  const junto = new Float32Array(vetores.length * 128);
  vetores.forEach((v, i) => junto.set(v, i * 128));
  const r = await cifrarBytes(dek, new Uint8Array(junto.buffer));
  return { ...r, n: vetores.length };
}

export async function decifrarBiometria(bio) {
  const { dek } = exigirCofre();
  const bytes = await decifrarBytes(dek, bio);
  const f = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const vetores = [];
  for (let i = 0; i < bio.n; i++) vetores.push(new Float32Array(f.subarray(i * 128, (i + 1) * 128)));
  return vetores;
}

// ================================================================ backup cifrado
function serializar(v) {
  if (v instanceof Uint8Array) return { __b64: b64(v) };
  if (v instanceof ArrayBuffer) return { __b64: b64(new Uint8Array(v)) };
  if (Array.isArray(v)) return v.map(serializar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serializar(x)]));
  return v;
}
function desserializar(v) {
  if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "__b64" in v) return deB64(v.__b64);
  if (Array.isArray(v)) return v.map(desserializar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, desserializar(x)]));
  return v;
}

/** Gera o arquivo de backup: tudo cifrado com a chave-mestra (só abre com a senha). */
export async function exportarBackup() {
  const { dek } = exigirCofre();
  const dados = {};
  for (const l of LOJAS) dados[l] = (await todos(l)).filter((r) => !(l === "meta" && r.chave === "tentativas"));
  const cofreMeta = dados.meta.find((m) => m.chave === "cofre");
  const conteudo = enc.encode(JSON.stringify(serializar(dados)));
  const cif = await cifrarBytes(dek, conteudo);
  return JSON.stringify({ app: "acesso-facial", formato: 1, exportado_em: agora(),
    cofre: serializar(cofreMeta.valor), iv: b64(cif.iv), dados: b64(cif.dados) });
}

/** Restaura um backup (substitui tudo). Precisa da senha de quando o backup foi feito. */
export async function importarBackup(texto, senha) {
  let pacote;
  try { pacote = JSON.parse(texto); } catch (e) { throw new Error("Arquivo inválido."); }
  if (pacote.app !== "acesso-facial" || pacote.formato !== 1) throw new Error("Este arquivo não é um backup do Acesso Facial.");
  const c = desserializar(pacote.cofre);
  let dekBruta;
  try {
    const kek = await derivarKEK(senha, c.sal, c.iteracoes);
    dekBruta = await decifrarBytes(kek, c.dek);
  } catch (e) {
    throw new Error("Senha do backup incorreta.");
  }
  const dek = await crypto.subtle.importKey("raw", dekBruta, "AES-GCM", false, ["decrypt"]);
  const bytes = await decifrarBytes(dek, { iv: deB64(pacote.iv), dados: deB64(pacote.dados) });
  const dados = desserializar(JSON.parse(new TextDecoder().decode(bytes)));
  await limparTudo();
  await abrir();
  const tx = db.transaction(LOJAS, "readwrite");
  for (const l of LOJAS) for (const r of dados[l] || []) tx.objectStore(l).put(r);
  await new Promise((ok, erro) => { tx.oncomplete = ok; tx.onerror = () => erro(tx.error); });
  bloquear();
}
