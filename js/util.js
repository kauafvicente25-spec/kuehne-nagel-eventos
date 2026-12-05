// Utilidades gerais (sem dependências).

// ---------------------------------------------------------------- HTML seguro
const MAPA = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => MAPA[c]);

class Cru { constructor(s) { this.s = s; } toString() { return this.s; } }
/** Marca um trecho como HTML confiável (já escapado/gerado pelo próprio app). */
export const cru = (s) => new Cru(String(s));

/** Template que ESCAPA tudo o que é interpolado, exceto cru(...) e arrays de cru. */
export function html(partes, ...valores) {
  let out = partes[0];
  valores.forEach((v, i) => {
    if (v instanceof Cru) out += v.s;
    else if (Array.isArray(v)) out += v.map((x) => (x instanceof Cru ? x.s : esc(x))).join("");
    else if (v === false || v === null || v === undefined) out += "";
    else out += esc(v);
    out += partes[i + 1];
  });
  return cru(out);
}

export const $ = (sel, raiz = document) => raiz.querySelector(sel);

/** true quando roda dentro do app Android (Capacitor), e não no navegador. */
export const nativo = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
export const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));

// ---------------------------------------------------------------- datas
const dois = (n) => String(n).padStart(2, "0");
export function agora() {
  const d = new Date();
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`;
}
export const hoje = () => agora().slice(0, 10);
export const fmtDataHora = (iso) => (iso ? iso.replace("T", " ") : "—");
export const hora = (iso) => (iso ? iso.slice(11, 16) : "");

export function nomeCurto(nome) {
  const p = String(nome).trim().split(/\s+/);
  return p.length === 1 ? p[0] : `${p[0]} ${p[p.length - 1][0]}.`;
}

export const RE_MATRICULA = /^[A-Za-z0-9_-]{1,30}$/;

// ---------------------------------------------------------------- avisos
export function aviso(texto, tipo = "ok", ms = 3500) {
  let caixa = $("#avisos");
  if (!caixa) {
    caixa = document.createElement("div");
    caixa.id = "avisos";
    caixa.setAttribute("role", "status");
    caixa.setAttribute("aria-live", "polite");
    document.body.appendChild(caixa);
  }
  const el = document.createElement("div");
  el.className = `aviso aviso-${tipo}`;
  el.textContent = texto;
  caixa.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** Caixa de diálogo própria (confirm/prompt nativos travam o modo quiosque em alguns celulares). */
export function dialogo({ titulo, texto = "", campo = null, ok = "Confirmar", cancelar = "Cancelar", perigo = false }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "dialogo";
    d.innerHTML = String(html`
      <form method="dialog">
        <h2>${titulo}</h2>
        ${texto ? html`<p>${texto}</p>` : ""}
        ${campo ? html`<input name="valor" type="${campo.tipo || "text"}" placeholder="${campo.placeholder || ""}"
              autocomplete="${campo.autocomplete || "off"}" ${cru(campo.obrigatorio === false ? "" : "required")}
              ${cru(campo.minimo ? `minlength="${Number(campo.minimo)}"` : "")} inputmode="${campo.inputmode || "text"}">` : ""}
        <div class="dialogo-botoes">
          ${cancelar ? html`<button value="cancelar" formnovalidate class="botao">${cancelar}</button>` : ""}
          <button value="ok" class="botao ${perigo ? "perigo-cheio" : "primario"}">${ok}</button>
        </div>
      </form>`);
    document.body.appendChild(d);
    const entrada = d.querySelector("input");
    d.addEventListener("close", () => {
      const confirmado = d.returnValue === "ok";
      const valor = entrada ? entrada.value : true;
      d.remove();
      resolve(confirmado ? valor : null);
    });
    d.showModal();
    if (entrada) entrada.focus();
  });
}

// ---------------------------------------------------------------- arquivos
function blobParaBase64(blob) {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => erro(r.error);
    r.readAsDataURL(blob);
  });
}

export async function entregarArquivo(nome, conteudo, mime) {
  const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: mime });
  // Dentro do app Android: salva o arquivo e abre o "Compartilhar" (WhatsApp, e-mail, Drive...)
  const P = window.Capacitor && window.Capacitor.Plugins;
  if (nativo() && P && P.Filesystem && P.Share) {
    try {
      const salvo = await P.Filesystem.writeFile({ path: nome, data: await blobParaBase64(blob), directory: "CACHE" });
      await P.Share.share({ title: nome, dialogTitle: "Salvar ou enviar arquivo", url: salvo.uri });
    } catch (e) {
      if (!/cancel/i.test(String(e && (e.message || e)))) aviso("Não foi possível compartilhar o arquivo: " + (e.message || e), "erro", 6000);
    }
    return;
  }
  // No celular, oferece "Compartilhar" (WhatsApp, e-mail, Drive...); senão, baixa.
  try {
    const arquivo = new File([blob], nome, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [arquivo] }) && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ files: [arquivo], title: nome });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function lerArquivo(arquivo, comoTexto = true) {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => erro(r.error);
    if (comoTexto) r.readAsText(arquivo); else r.readAsArrayBuffer(arquivo);
  });
}

// ---------------------------------------------------------------- CSV
/** Evita "CSV injection" ao abrir no Excel. */
export function celulaCSV(v) {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  if (/[";\n\r]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"';
  return t;
}
export const gerarCSV = (linhas) => "﻿" + linhas.map((l) => l.map(celulaCSV).join(";")).join("\r\n");

export function lerCSV(texto) {
  texto = texto.replace(/^﻿/, "");
  const primeira = texto.split(/\r?\n/)[0] || "";
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ";" : ",";
  const linhas = [];
  let campo = "", linha = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some((x) => x.trim()));
}

// ---------------------------------------------------------------- base64
export function b64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function deB64(texto) {
  const s = atob(texto);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
