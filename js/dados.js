// Regras de negócio sobre o banco local: configuração, colaboradores, eventos e presenças.
import * as A from "./armazenamento.js";
import * as F from "./facial.js";
import { agora, gerarCSV, fmtDataHora } from "./util.js";

export const CONFIG_PADRAO = {
  empresa: "Kuehne+Nagel",
  unidade: "",
  aparelho: "Totem 1",
  limiar: 0.5,          // distância máxima para aceitar (menor = mais rígido)
  margem: 0.06,         // folga mínima para a 2ª pessoa mais parecida
  tamanho_minimo: 90,
  desafio: true,
  giro: 0.18,
  tempo_desafio: 8,
  inverter: false,
  detector: "rapido",
  versao_termo: "1.0",
  bloqueio_min: 10,     // bloqueia o painel após X minutos sem uso
};

let cache = null;
export async function config() {
  if (!cache) cache = { ...CONFIG_PADRAO, ...((await A.getMeta("config")) || {}) };
  return cache;
}
export async function salvarConfig(novo) {
  cache = { ...(await config()), ...novo };
  await A.setMeta("config", cache);
  return cache;
}
export function esquecerConfig() { cache = null; }

// ================================================================ colaboradores
export const listarColaboradores = async () =>
  (await A.todos("colaboradores")).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
export const colaborador = (id) => A.obter("colaboradores", Number(id));
export const porMatricula = (m) => A.umPorIndice("colaboradores", "matricula", m);

export const normalizarNome = (n) => String(n || "").trim().replace(/\s+/g, " ");
const chaveNome = (n) => normalizarNome(n).toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Procura um colaborador pelo nome completo (sem diferenciar maiúsculas e acentos). */
export async function porNome(nome) {
  const k = chaveNome(nome);
  return (await A.todos("colaboradores")).find((c) => chaveNome(c.nome) === k) || null;
}

/** Código interno automático (P0001, P0002...). Ninguém precisa digitar matrícula. */
async function proximoCodigo() {
  let maior = 0;
  for (const c of await A.todos("colaboradores")) {
    const m = /^P(\d+)$/.exec(c.matricula || "");
    if (m) maior = Math.max(maior, Number(m[1]));
  }
  return "P" + String(maior + 1).padStart(4, "0");
}

export async function criarColaborador({ nome, matricula, setor }) {
  nome = normalizarNome(nome);
  if (nome.length < 3 || nome.length > 120) throw new Error("Informe o nome completo.");
  if (await porNome(nome)) throw new Error(`Já existe alguém cadastrado como “${nome}”. Se for outra pessoa, acrescente um sobrenome.`);
  matricula = matricula || await proximoCodigo();
  if (await porMatricula(matricula)) matricula = await proximoCodigo();
  const id = await A.inserir("colaboradores", {
    matricula, nome, setor: setor || "", ativo: true, bio: null, consentimento: null,
    revogado_em: null, criado_em: agora(),
  });
  await A.auditar("colaborador_criado", `matricula=${matricula}`);
  return id;
}

export async function atualizarColaborador(id, campos, acao, detalhe) {
  const c = await colaborador(id);
  Object.assign(c, campos);
  await A.salvar("colaboradores", c);
  if (acao) await A.auditar(acao, detalhe || `matricula=${c.matricula}`);
  return c;
}

export async function salvarBiometria(id, vetores) {
  const cfg = await config();
  const bio = await A.cifrarBiometria(vetores);
  await atualizarColaborador(id, {
    bio, revogado_em: null,
    consentimento: { em: agora(), versao: cfg.versao_termo, por: "administrador" },
  }, "biometria_cadastrada", undefined);
  await recarregarGaleria();
}

export async function apagarBiometria(id, desligar = false) {
  const campos = { bio: null, revogado_em: agora() };
  if (desligar) campos.ativo = false;
  const c = await atualizarColaborador(id, campos, desligar ? "colaborador_desligado" : "biometria_revogada");
  await recarregarGaleria();
  return c;
}

export async function excluirColaborador(id) {
  const c = await colaborador(id);
  await A.excluir("colaboradores", Number(id));
  await A.auditar("colaborador_excluido", `matricula=${c.matricula}`);
  await recarregarGaleria();
}

export async function recarregarGaleria() {
  const lista = [];
  for (const c of await A.todos("colaboradores")) {
    if (c.ativo && c.bio) {
      try { lista.push({ id: c.id, vetores: await A.decifrarBiometria(c.bio) }); } catch (e) { /* ignora registro corrompido */ }
    }
  }
  F.carregarGaleria(lista);
  return lista.length;
}

// ================================================================ eventos
export const LIMITE_MAXIMO = 20;

function normalizarEvento(e) {
  if (!e) return e;
  return { brinde: "", limite: 1, intervalo: 60, ...e };
}

export const listarEventos = async () => (await A.todos("eventos")).map(normalizarEvento).sort((a, b) => b.id - a.id);
export const evento = async (id) => normalizarEvento(await A.obter("eventos", Number(id)));
export async function eventoAberto() {
  return normalizarEvento((await A.todos("eventos")).find((e) => e.status === "aberto") || null);
}

function validarCamposEvento({ nome, limite, intervalo }) {
  if (!nome || nome.length < 3) throw new Error("Dê um nome ao evento (mín. 3 letras).");
  const l = Number(limite), t = Number(intervalo);
  if (!Number.isInteger(l) || l < 1 || l > LIMITE_MAXIMO) throw new Error(`O limite por pessoa deve ser de 1 a ${LIMITE_MAXIMO}.`);
  if (!Number.isFinite(t) || t < 0 || t > 3600) throw new Error("O intervalo deve ser de 0 a 3600 segundos.");
  return { limite: l, intervalo: Math.round(t) };
}

export async function criarEvento({ nome, data, local, brinde, limite = 1, intervalo = 60 }) {
  const v = validarCamposEvento({ nome, limite, intervalo });
  const id = await A.inserir("eventos", {
    nome, data: data || "", local: local || "", brinde: brinde || "", ...v, status: "rascunho", criado_em: agora(),
  });
  await A.auditar("evento_criado", `id=${id} nome=${nome} limite=${v.limite}`);
  return id;
}

export async function atualizarEvento(id, campos) {
  const e = await evento(id);
  const v = validarCamposEvento({ ...e, ...campos });
  Object.assign(e, campos, v);
  await A.salvar("eventos", e);
  await A.auditar("evento_editado", `id=${id} nome=${e.nome} limite=${e.limite} intervalo=${e.intervalo}s`);
  return e;
}

export async function mudarStatusEvento(id, status) {
  if (status === "aberto") {
    const outro = await eventoAberto();
    if (outro && outro.id !== Number(id)) throw new Error(`Já existe um evento aberto: “${outro.nome}”. Encerre-o antes.`);
  }
  const e = await evento(id);
  e.status = status;
  await A.salvar("eventos", e);
  await A.auditar(`evento_${status}`, `id=${id} nome=${e.nome}`);
}
export async function excluirEvento(id) {
  if ((await presencas(id)).length) throw new Error("Eventos com retiradas registradas não podem ser excluídos (são o comprovante).");
  await A.excluir("eventos", Number(id));
  await A.auditar("evento_excluido", `id=${id}`);
}

// ================================================================ retiradas de brinde
export const presencas = async (eventoId) =>
  (await A.porIndice("presencas", "evento", Number(eventoId))).sort((a, b) => b.id - a.id);
export const retiradasDe = async (eventoId, matricula) =>
  (await A.porIndice("presencas", "evento_matricula", [Number(eventoId), matricula])).sort((a, b) => a.id - b.id);
export async function presencaDe(eventoId, matricula) {
  const r = await retiradasDe(eventoId, matricula);
  return r.length ? r[r.length - 1] : null;
}

const segundosDesde = (iso) => (Date.now() - new Date(iso).getTime()) / 1000;

/** Pode retirar? {permitido, motivo: 'limite'|'intervalo'|null, usadas, limite, segundos} */
export async function verificarRetirada(ev, colab) {
  ev = normalizarEvento(ev);
  const lista = await retiradasDe(ev.id, colab.matricula);
  const usadas = lista.length;
  if (usadas >= ev.limite) return { permitido: false, motivo: "limite", usadas, limite: ev.limite };
  const ultima = lista[lista.length - 1];
  if (ultima && ev.intervalo > 0) {
    const passou = segundosDesde(ultima.registrado_em);
    if (passou < ev.intervalo) {
      return { permitido: false, motivo: "intervalo", usadas, limite: ev.limite, segundos: Math.ceil(ev.intervalo - passou) };
    }
  }
  return { permitido: true, motivo: null, usadas, limite: ev.limite };
}

const ultimosBloqueios = new Map();
export async function registrarBloqueio(ev, colab, v, metodo) {
  // A pessoa costuma ficar parada na frente do totem: registra no máximo 1 bloqueio por minuto por pessoa
  const chave = `${ev.id}|${colab.matricula}|${v.motivo}`;
  if (Date.now() - (ultimosBloqueios.get(chave) || 0) < 60000) return;
  ultimosBloqueios.set(chave, Date.now());
  await A.auditar("retirada_bloqueada",
    `evento=${ev.id} matricula=${colab.matricula} nome=${colab.nome} motivo=${v.motivo} usadas=${v.usadas}/${v.limite} via=${metodo}`);
}

/** Registra uma retirada respeitando o limite (ou não, se extra.excecao).
 *  Retorna {ok:true, numero, limite, em} ou {ok:false, ...resultado de verificarRetirada}. */
export async function registrarRetirada(ev, colab, metodo, extra = {}) {
  ev = normalizarEvento(ev);
  const v = await verificarRetirada(ev, colab);
  if (!v.permitido && !(extra.excecao && v.motivo === "limite")) {
    await registrarBloqueio(ev, colab, v, metodo);
    return { ok: false, ...v };
  }
  const cfg = await config();
  const em = agora();
  const numero = v.usadas + 1;
  await A.inserir("presencas", {
    evento_id: Number(ev.id), colaborador_id: colab.id, matricula: colab.matricula, nome: colab.nome,
    setor: colab.setor || "", metodo, numero, distancia: extra.distancia ?? null, registrado_em: em,
    aparelho: cfg.aparelho, observacao: extra.observacao || "", excecao: !!extra.excecao,
  });
  if (metodo === "manual") {
    await A.auditar(extra.excecao && !v.permitido ? "retirada_excecao" : "retirada_manual",
      `evento=${ev.id} matricula=${colab.matricula} nº${numero}/${ev.limite} motivo=${extra.observacao}`);
  }
  return { ok: true, numero, limite: ev.limite, em };
}

/** Compatibilidade com telas antigas. */
export async function registrarPresenca(eventoId, colab, metodo, extra = {}) {
  const r = await registrarRetirada(await evento(eventoId), colab, metodo, extra);
  return { novo: r.ok, em: r.em };
}

export async function removerPresenca(id, motivo) {
  const p = await A.obter("presencas", Number(id));
  await A.excluir("presencas", Number(id));
  await A.auditar("retirada_estornada", `evento=${p.evento_id} matricula=${p.matricula} nº${p.numero || 1} motivo=${motivo}`);
}

export async function bloqueios(eventoId) {
  const prefixo = `evento=${eventoId} `;
  return (await A.todos("auditoria"))
    .filter((a) => a.acao === "retirada_bloqueada" && a.detalhe.startsWith(prefixo))
    .sort((a, b) => b.id - a.id);
}

export async function csvPresencas(eventoId) {
  const e = await evento(eventoId);
  const lista = (await presencas(eventoId)).sort((a, b) => a.registrado_em.localeCompare(b.registrado_em) || a.id - b.id);
  const linhas = [["Evento", "Brinde", "Nome", "Retirada nº", "Limite", "Data/hora", "Método",
    "Exceção", "Distância", "Aparelho", "Observação"]];
  for (const p of lista) {
    linhas.push([e.nome, e.brinde, p.nome, p.numero || 1, e.limite, fmtDataHora(p.registrado_em),
      p.metodo, p.excecao ? "sim" : "", p.distancia != null ? p.distancia.toFixed(3).replace(".", ",") : "",
      p.aparelho, p.observacao]);
  }
  await A.auditar("retiradas_exportadas", `evento=${eventoId} linhas=${lista.length}`);
  return { nome: `retiradas_${e.nome.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 40)}.csv`, conteudo: gerarCSV(linhas) };
}
