// Painel do Acesso Facial (aplicativo de página única, 100% no aparelho).
import * as A from "./armazenamento.js";
import * as D from "./dados.js";
import * as F from "./facial.js";
import { iniciarTotem } from "./totem.js";
import {
  $, $$, html, cru, esc, aviso, dialogo, agora, hoje, fmtDataHora, hora, nomeCurto,
  RE_MATRICULA, entregarArquivo, lerArquivo, lerCSV, dormir, nativo,
} from "./util.js";

const app = $("#app");
let limpezas = [];
let ultimoUso = Date.now();
let modeloStatus = "";

// ================================================================ infraestrutura
function limpar() { limpezas.forEach((f) => { try { f(); } catch (e) { /* ok */ } }); limpezas = []; }
const ir = (rota) => { if (location.hash === rota) render(); else location.hash = rota; };

function carregarModelos() {
  return D.config().then((cfg) => F.carregar(cfg.detector, (m) => { modeloStatus = m; const s = $("#status-modelo"); if (s) s.textContent = m; }))
    .then(() => { modeloStatus = "pronto"; const s = $("#status-modelo"); if (s) s.textContent = ""; });
}

function moldura(conteudo, ativo) {
  const abas = [["#/", "Início", "inicio"], ["#/eventos", "Eventos", "eventos"], ["#/pessoas", "Pessoas", "pessoas"], ["#/mais", "Mais", "mais"]];
  return html`
    <header class="barra-topo">
      <div class="marca"><span class="marca-icone" aria-hidden="true"></span><strong>Acesso Facial</strong></div>
      <span class="status-modelo" id="status-modelo">${modeloStatus === "pronto" ? "" : modeloStatus}</span>
      <button class="botao pequeno" data-acao="bloquear" title="Bloquear">🔒 Bloquear</button>
    </header>
    <main class="pagina">${conteudo}</main>
    <nav class="abas">${abas.map(([h, t, k]) => html`<a href="${h}" class="${k === ativo ? "ativa" : ""}">${t}</a>`)}</nav>`;
}

function pagina(conteudo, aba) {
  app.innerHTML = String(moldura(conteudo, aba));
  $('[data-acao="bloquear"]').addEventListener("click", () => { A.bloquear(); A.auditar("painel_bloqueado"); ir("#/"); });
}

const selo = (texto, cor = "cinza") => html`<span class="selo selo-${cor}">${texto}</span>`;
const corStatus = { aberto: "verde", rascunho: "cinza", encerrado: "azul" };

// ================================================================ primeiro uso e desbloqueio
async function telaConfigurar() {
  app.innerHTML = String(html`
    <main class="cartao-central">
      <div class="marca grande"><span class="marca-icone" aria-hidden="true"></span><div><strong>Acesso Facial</strong><small>Check-in de eventos sem papel</small></div></div>
      <h1>Configurar este aparelho</h1>
      <p class="nota">Tudo fica guardado <strong>só neste aparelho</strong>, e a biometria fica criptografada com a sua senha. Sem a senha, ninguém consegue ler os dados.</p>
      <form id="f" class="formulario">
        <label>Nome da empresa <input name="empresa" value="Kuehne+Nagel" required maxlength="60"></label>
        <label>Nome deste aparelho <input name="aparelho" value="Totem 1" required maxlength="40"></label>
        <label>Senha do administrador (mín. 10 caracteres)
          <input name="senha" type="password" minlength="10" required autocomplete="new-password"></label>
        <label>Confirmar senha <input name="confirmar" type="password" minlength="10" required autocomplete="new-password"></label>
        <p class="alerta alerta-aviso">Anote a senha num lugar seguro. <strong>Se ela for esquecida, não há como recuperar</strong> os cadastros faciais (só refazendo).</p>
        <button class="botao primario largo">Criar e começar</button>
      </form>
      <hr>
      <p class="nota">Já usa o sistema em outro aparelho? Copie tudo de lá com o arquivo de backup:</p>
      <label class="botao largo">📂 Restaurar de um backup… <input type="file" id="restaurar" accept=".afbak,application/json" hidden></label>
    </main>`);
  $("#restaurar").addEventListener("change", async (e) => {
    const arq = e.target.files[0];
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
    if (!arq) return;
    const senha = await dialogo({ titulo: "Restaurar backup", texto: "Digite a senha de quando o backup foi feito.", campo: { tipo: "password" }, ok: "Restaurar" });
    if (senha === null) return;
    try {
      await A.importarBackup(await lerArquivo(arq), senha);
      D.esquecerConfig();
      await A.desbloquear(senha);
      await A.auditar("backup_restaurado", arq.name);
      await D.recarregarGaleria();
      A.pedirPersistencia();
      carregarModelos();
      aviso("Backup restaurado.");
      ir("#/");
    } catch (err) { aviso(err.message, "erro", 6000); }
  });
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const senha = f.senha.value;
    if (senha !== f.confirmar.value) return aviso("As senhas não conferem.", "erro");
    if (/^\d+$/.test(senha) || /^[A-Za-zÀ-ú]+$/.test(senha)) return aviso("Use letras e números (ou símbolos) na senha.", "erro");
    f.querySelector("button").disabled = true;
    await A.criarCofre(senha);
    await D.salvarConfig({ empresa: f.empresa.value.trim(), aparelho: f.aparelho.value.trim() });
    await A.auditar("configuracao_inicial", f.aparelho.value.trim());
    A.pedirPersistencia();
    await D.recarregarGaleria();
    carregarModelos();
    ir("#/");
  });
}

async function telaDesbloquear() {
  const cfg = await D.config();
  app.innerHTML = String(html`
    <main class="cartao-central">
      <div class="marca grande"><span class="marca-icone" aria-hidden="true"></span><div><strong>Acesso Facial</strong><small>${cfg.empresa} · ${cfg.aparelho}</small></div></div>
      <h1>Desbloquear</h1>
      <form id="f" class="formulario">
        <label>Senha do administrador <input name="senha" type="password" required autocomplete="current-password" autofocus></label>
        <button class="botao primario largo">Entrar</button>
      </form>
    </main>`);
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button");
    b.disabled = true; b.textContent = "Verificando…";
    const r = await A.desbloquear(e.target.senha.value);
    if (!r.ok) {
      b.disabled = false; b.textContent = "Entrar";
      e.target.senha.value = "";
      return aviso(r.espera ? `Muitas tentativas. Aguarde ${r.espera} segundos.` : "Senha incorreta.", "erro");
    }
    await A.auditar("painel_desbloqueado");
    await D.recarregarGaleria();
    carregarModelos();
    ultimoUso = Date.now();
    render();
  });
}

// ================================================================ início
async function telaInicio() {
  const cfg = await D.config();
  const ev = await D.eventoAberto();
  const pessoas = (await D.listarColaboradores()).filter((c) => c.ativo);
  const comBio = pessoas.filter((c) => c.bio).length;
  const pres = ev ? await D.presencas(ev.id) : [];
  const persistente = nativo() || (navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false);
  const ultimoBackup = await A.getMeta("ultimo_backup");
  pagina(html`
    <h1>${cfg.empresa}</h1>
    <section class="faixa-evento ${ev ? "aberto" : ""}">
      ${ev ? html`
        <div>${selo("Evento aberto", "verde")}<h2>${ev.nome}</h2><p>${ev.brinde ? ev.brinde + " · " : ""}${textoLimite(ev)}${ev.local ? " · " + ev.local : ""}</p></div>
        <div class="faixa-acoes">
          <button class="botao totem-botao" data-acao="totem">▶ Iniciar totem</button>
          <a class="botao claro" href="#/eventos/${ev.id}">Lista ao vivo</a>
        </div>` : html`
        <div>${selo("Nenhum evento aberto")}<p>Crie ou abra um evento para o totem aceitar check-in.</p></div>
        <a class="botao primario" href="#/eventos">Eventos</a>`}
    </section>
    <div class="grade-numeros">
      <div class="numero"><strong>${ev ? pres.length : "–"}</strong><span>brindes entregues</span></div>
      <div class="numero"><strong>${pessoas.length}</strong><span>colaboradores</span></div>
      <div class="numero"><strong>${comBio}</strong><span>com cadastro facial</span></div>
      <div class="numero"><strong>${pessoas.length ? Math.round((100 * comBio) / pessoas.length) : 0}%</strong><span>adesão ao facial</span></div>
    </div>
    ${!persistente ? html`<p class="alerta alerta-aviso">O navegador ainda não garantiu que os dados deste aparelho não serão apagados. Em <a href="#/backup">Backup</a>, toque em “Proteger dados” e faça backups regularmente.</p>` : ""}
    ${pessoas.length && !ultimoBackup ? html`<p class="alerta alerta-aviso">Você ainda não fez nenhum <a href="#/backup">backup</a>. Se o aparelho quebrar ou for formatado, os cadastros se perdem.</p>` : ""}
    <section class="bloco">
      <h2>Como usar</h2>
      <ol class="passos">
        <li>Cadastre os colaboradores em <a href="#/pessoas">Pessoas</a> (ou importe uma planilha).</li>
        <li>Com o <a href="#/termo">termo de consentimento</a> assinado, faça o cadastro facial de quem aceitar.</li>
        <li>Crie o evento em <a href="#/eventos">Eventos</a>, defina <strong>quantas vezes cada pessoa pode pegar o brinde</strong>, abra e toque em <strong>Iniciar totem</strong>.</li>
        <li>Quem passar do limite é <strong>bloqueado</strong> pelo totem. Acompanhe ao vivo e, no final, exporte a lista (CSV para Excel).</li>
      </ol>
    </section>`, "inicio");
  const b = $('[data-acao="totem"]');
  if (b) b.addEventListener("click", () => ir("#/totem"));
}

// ================================================================ eventos
const textoLimite = (e) => (e.limite === 1 ? "1 retirada por pessoa" : `${e.limite} retiradas por pessoa`);
const OPCOES_INTERVALO = [[0, "Sem intervalo"], [30, "30 segundos"], [60, "1 minuto (recomendado)"], [300, "5 minutos"], [1800, "30 minutos"]];

function camposEvento(e = {}) {
  const limite = e.limite || 1, intervalo = e.intervalo ?? 60;
  const opcoes = OPCOES_INTERVALO.some(([v]) => v === intervalo) ? OPCOES_INTERVALO : [...OPCOES_INTERVALO, [intervalo, `${intervalo} segundos`]];
  return html`
    <label>Nome do evento <input name="nome" value="${e.nome || ""}" required minlength="3" maxlength="120" placeholder="ex.: Confraternização de fim de ano"></label>
    <label>Brinde / o que será entregue <input name="brinde" value="${e.brinde || ""}" maxlength="80" placeholder="ex.: Kit de Natal"></label>
    <div class="grade-2">
      <label>Quantas vezes cada pessoa pode pegar
        <input name="limite" type="number" inputmode="numeric" min="1" max="${D.LIMITE_MAXIMO}" value="${limite}" required></label>
      <label>Tempo mínimo entre retiradas
        <select name="intervalo">${opcoes.map(([v, t]) => html`<option value="${v}" ${cru(v === intervalo ? "selected" : "")}>${t}</option>`)}</select></label>
    </div>
    <p class="nota">Ao passar do limite, o totem <strong>bloqueia</strong> a pessoa. O tempo mínimo evita contar duas vezes quem fica parado na frente do totem.</p>
    <div class="grade-2">
      <label>Data <input name="data" type="date" value="${e.data || hoje()}"></label>
      <label>Local <input name="local" value="${e.local || ""}" maxlength="80" placeholder="ex.: Refeitório"></label>
    </div>`;
}
const lerCamposEvento = (f) => ({
  nome: f.nome.value.trim(), brinde: f.brinde.value.trim(), limite: Number(f.limite.value),
  intervalo: Number(f.intervalo.value), data: f.data.value, local: f.local.value.trim(),
});

async function telaEventos() {
  const lista = await D.listarEventos();
  const pessoasPorEvento = {};
  for (const e of lista) pessoasPorEvento[e.id] = new Set((await D.presencas(e.id)).map((p) => p.matricula)).size;
  pagina(html`
    <h1>Eventos</h1>
    <details class="bloco" ${cru(lista.length ? "" : "open")}>
      <summary class="botao primario">+ Novo evento</summary>
      <form id="f" class="formulario">${camposEvento()}<button class="botao primario">Criar evento</button></form>
    </details>
    ${lista.length ? html`<ul class="lista">${lista.map((e) => html`
      <li><a href="#/eventos/${e.id}">
        <span><strong>${e.nome}</strong><small>${e.brinde ? e.brinde + " · " : ""}${textoLimite(e)} · ${e.data || "sem data"}</small></span>
        <span class="lado">${selo(e.status, corStatus[e.status])}<small>${pessoasPorEvento[e.id]} pessoa(s)</small></span>
      </a></li>`)}</ul>` : html`<p class="vazio">Nenhum evento ainda.</p>`}`, "eventos");
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { const id = await D.criarEvento(lerCamposEvento(e.target)); ir(`#/eventos/${id}`); }
    catch (err) { aviso(err.message, "erro", 6000); }
  });
}

async function telaEvento(id) {
  const ev = await D.evento(id);
  if (!ev) return ir("#/eventos");
  const ativos = (await D.listarColaboradores()).filter((c) => c.ativo).length;
  pagina(html`
    <p class="migalha"><a href="#/eventos">← Eventos</a></p>
    <h1>${ev.nome}</h1>
    <p class="nota">${selo(ev.status, corStatus[ev.status])} ${ev.brinde ? html`<strong>${ev.brinde}</strong> · ` : ""}${textoLimite(ev)} · ${ev.data || "sem data"}${ev.local ? " · " + ev.local : ""}</p>
    <div class="faixa-acoes">
      ${ev.status === "aberto" ? html`
        <button class="botao totem-botao" data-acao="totem">▶ Iniciar totem</button>
        <button class="botao" data-acao="encerrar">Encerrar evento</button>` : html`
        <button class="botao primario" data-acao="abrir">${ev.status === "encerrado" ? "Reabrir" : "Abrir"} evento</button>`}
      <button class="botao" data-acao="exportar">⬇ Exportar (CSV)</button>
    </div>
    <div class="grade-numeros">
      <div class="numero"><strong data-c="pessoas">–</strong><span>pessoas atendidas (de ${ativos})</span></div>
      <div class="numero"><strong data-c="total">–</strong><span>brindes entregues</span></div>
      <div class="numero"><strong data-c="completas">–</strong><span>já no limite</span></div>
      <div class="numero alerta-num"><strong data-c="bloqueios">–</strong><span>tentativas bloqueadas</span></div>
    </div>
    <details class="bloco">
      <summary class="botao">✎ Editar evento (limite, brinde…)</summary>
      <form id="editar" class="formulario">${camposEvento(ev)}<button class="botao primario">Salvar alterações</button></form>
    </details>
    ${ev.status === "aberto" ? html`
    <details class="bloco">
      <summary class="botao">Registrar retirada manualmente</summary>
      <form id="manual" class="formulario">
        <label>Matrícula <input name="matricula" required maxlength="30" autocomplete="off"></label>
        <label>Motivo (obrigatório, fica na auditoria) <input name="motivo" required maxlength="200" placeholder="ex.: não reconhecido, conferido pelo RG"></label>
        <label class="check"><input type="checkbox" name="excecao"><span><strong>Exceção:</strong> liberar mesmo que a pessoa já tenha atingido o limite.</span></label>
        <button class="botao primario">Registrar</button>
      </form>
    </details>` : ""}
    <section class="bloco">
      <div class="cabecalho-bloco"><h2>Retiradas por pessoa</h2><small class="nota" id="atualizado"></small></div>
      <input id="busca" type="search" placeholder="Buscar nome ou matrícula" aria-label="Buscar" class="busca-evento">
      <ul class="lista compacta" id="lista"></ul>
    </section>
    <section class="bloco">
      <h2>Tentativas bloqueadas</h2>
      <p class="nota">Quem tentou pegar de novo depois do limite (ou rápido demais). Cada pessoa conta no máximo uma vez por minuto.</p>
      <ul class="lista compacta" id="bloqueios"></ul>
    </section>
    ${ev.status !== "aberto" ? html`<div class="zona-perigo"><button class="botao perigo" data-acao="excluir">Excluir evento</button></div>` : ""}`, "eventos");

  const acao = (nome, fn) => { const b = $(`[data-acao="${nome}"]`); if (b) b.addEventListener("click", fn); };
  acao("totem", () => ir("#/totem"));
  acao("abrir", async () => { try { await D.mudarStatusEvento(id, "aberto"); aviso("Evento aberto."); render(); } catch (e) { aviso(e.message, "erro", 6000); } });
  acao("encerrar", async () => {
    if (await dialogo({ titulo: "Encerrar evento?", texto: "O totem para de liberar brindes.", ok: "Encerrar" }) === null) return;
    await D.mudarStatusEvento(id, "encerrado"); render();
  });
  acao("exportar", async () => { const r = await D.csvPresencas(id); await entregarArquivo(r.nome, r.conteudo, "text/csv;charset=utf-8"); });
  acao("excluir", async () => {
    if (await dialogo({ titulo: "Excluir evento?", ok: "Excluir", perigo: true }) === null) return;
    try { await D.excluirEvento(id); ir("#/eventos"); } catch (e) { aviso(e.message, "erro", 6000); }
  });
  $("#editar").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await D.atualizarEvento(id, lerCamposEvento(e.target)); aviso("Evento atualizado."); render(); }
    catch (err) { aviso(err.message, "erro", 6000); }
  });
  const fm = $("#manual");
  if (fm) fm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const colab = await D.porMatricula(fm.matricula.value.trim());
    if (!colab || !colab.ativo) return aviso("Matrícula não encontrada entre os colaboradores ativos.", "erro");
    const r = await D.registrarRetirada(await D.evento(id), colab, "manual",
      { observacao: fm.motivo.value.trim(), excecao: fm.excecao.checked });
    if (r.ok) aviso(`Retirada ${r.numero} de ${r.limite} registrada para ${colab.nome}.`);
    else if (r.motivo === "limite") aviso(`${colab.nome} já retirou ${r.usadas} de ${r.limite}. Marque “Exceção” para liberar mesmo assim.`, "aviso", 7000);
    else aviso(`${colab.nome} retirou há pouco. Aguarde ${r.segundos} s.`, "aviso", 6000);
    if (r.ok) fm.reset();
    atualizar();
  });

  let ultimo = "";
  async function atualizar() {
    const evAtual = await D.evento(id);
    const lista = await D.presencas(id);
    const blq = await D.bloqueios(id);
    const pessoas = new Map();
    for (const p of [...lista].reverse()) {
      if (!pessoas.has(p.matricula)) pessoas.set(p.matricula, { nome: p.nome, matricula: p.matricula, itens: [] });
      pessoas.get(p.matricula).itens.push(p);
    }
    const grupos = [...pessoas.values()].sort((a, b) => b.itens[b.itens.length - 1].id - a.itens[a.itens.length - 1].id);
    const set = (k, v) => { const el = $(`[data-c="${k}"]`); if (el) el.textContent = v; };
    set("pessoas", grupos.length);
    set("total", lista.length);
    set("completas", grupos.filter((g) => g.itens.length >= evAtual.limite).length);
    set("bloqueios", blq.length);
    const q = ($("#busca") || { value: "" }).value.trim().toLowerCase();
    const filtrados = grupos.filter((g) => !q || `${g.nome} ${g.matricula}`.toLowerCase().includes(q));
    const assinatura = JSON.stringify([q, lista.map((p) => p.id), blq.length, evAtual.limite]);
    if (assinatura !== ultimo) {
      ultimo = assinatura;
      $("#lista").innerHTML = filtrados.length ? String(html`${filtrados.map((g) => {
        const cheio = g.itens.length >= evAtual.limite;
        return html`<li class="${cheio ? "linha-cheia" : ""}">
          <span><strong>${g.nome}</strong><small>${g.matricula} · ${g.itens.map((p) => `${hora(p.registrado_em)} (${p.metodo}${p.excecao ? ", exceção" : ""})`).join(" · ")}</small></span>
          <span class="lado"><span class="contador ${cheio ? "cheio" : ""}">${g.itens.length}/${evAtual.limite}</span>
          <button class="botao pequeno perigo" data-estornar="${g.itens[g.itens.length - 1].id}" aria-label="Estornar última retirada de ${g.nome}" title="Estornar última retirada">↺</button></span></li>`;
      })}`) : '<li class="vazio">Ninguém retirou ainda.</li>';
      $("#bloqueios").innerHTML = blq.length ? String(html`${blq.slice(0, 50).map((b) => {
        const nome = (b.detalhe.match(/nome=(.*?) motivo=/) || [])[1] || "";
        const mat = (b.detalhe.match(/matricula=(\S+)/) || [])[1] || "";
        const mot = (b.detalhe.match(/motivo=(\S+)/) || [])[1] === "limite" ? "acima do limite" : "muito rápido";
        const via = (b.detalhe.match(/via=(\S+)/) || [])[1] || "";
        return html`<li><span><strong>${nome}</strong><small>${mat} · ${mot} · ${via}</small></span><small class="lado">${hora(b.em)}</small></li>`;
      })}`) : '<li class="vazio">Nenhuma tentativa bloqueada.</li>';
    }
    const a = $("#atualizado");
    if (a) a.textContent = "atualizado " + new Date().toLocaleTimeString("pt-BR");
  }
  $("#busca").addEventListener("input", atualizar);
  $("#lista").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-estornar]");
    if (!b) return;
    const motivo = await dialogo({ titulo: "Estornar a última retirada?", texto: "A pessoa volta a ter direito a mais uma retirada. Informe o motivo (fica na auditoria).", campo: { placeholder: "motivo" }, ok: "Estornar", perigo: true });
    if (!motivo) return;
    await D.removerPresenca(b.dataset.estornar, motivo);
    atualizar();
  });
  await atualizar();
  const t = setInterval(atualizar, 4000);
  limpezas.push(() => clearInterval(t));
}

// ================================================================ pessoas
async function telaPessoas() {
  const todosC = await D.listarColaboradores();
  pagina(html`
    <div class="cabecalho"><h1>Pessoas</h1>
      <div class="faixa-acoes"><a class="botao primario" href="#/pessoas/novo">+ Cadastrar</a></div></div>
    <details class="bloco">
      <summary class="botao">Importar planilha (CSV)</summary>
      <p class="nota">Colunas: <code>matricula;nome;setor</code> (a 1ª linha pode ser cabeçalho). No Excel: Salvar como → CSV (separado por ponto e vírgula). A importação cria só o cadastro; o rosto é feito depois, pessoa por pessoa, com o termo assinado.</p>
      <input type="file" id="csv" accept=".csv,text/csv,text/plain">
    </details>
    <div class="filtros">
      <input id="busca" type="search" placeholder="Buscar nome, matrícula ou setor" aria-label="Buscar">
      <select id="filtro" aria-label="Filtro">
        <option value="ativos">Ativos</option><option value="sem">Ativos sem facial</option>
        <option value="desligados">Desligados</option><option value="todos">Todos</option>
      </select>
    </div>
    <ul class="lista" id="lista"></ul>`, "pessoas");

  const desenhar = () => {
    const q = $("#busca").value.trim().toLowerCase();
    const f = $("#filtro").value;
    const lista = todosC.filter((c) =>
      (f === "todos" || (f === "ativos" && c.ativo) || (f === "sem" && c.ativo && !c.bio) || (f === "desligados" && !c.ativo))
      && (!q || `${c.nome} ${c.matricula} ${c.setor}`.toLowerCase().includes(q)));
    $("#lista").innerHTML = lista.length ? String(html`${lista.slice(0, 300).map((c) => html`
      <li><a href="#/pessoas/${c.id}"><span><strong>${c.nome}</strong><small>${c.matricula}${c.setor ? " · " + c.setor : ""}</small></span>
      <span class="lado">${c.ativo ? (c.bio ? selo("facial", "verde") : selo("sem facial")) : selo("desligado", "azul")}</span></a></li>`)}`)
      : '<li class="vazio">Ninguém encontrado.</li>';
  };
  $("#busca").addEventListener("input", desenhar);
  $("#filtro").addEventListener("change", desenhar);
  desenhar();

  $("#csv").addEventListener("change", async (e) => {
    const arq = e.target.files[0];
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
    if (!arq) return;
    let novos = 0;
    const ignorados = [];
    const linhas = lerCSV(await lerArquivo(arq));
    for (const [n, l] of linhas.entries()) {
      const matricula = (l[0] || "").trim();
      if (n === 0 && /^matr[ií]cula$/i.test(matricula)) continue;
      const nome = (l[1] || "").trim().replace(/\s+/g, " ");
      if (!RE_MATRICULA.test(matricula) || nome.length < 3 || nome.length > 120) { ignorados.push(`linha ${n + 1}`); continue; }
      try { await D.criarColaborador({ matricula, nome, setor: (l[2] || "").trim().slice(0, 60) }); novos += 1; }
      catch (err) { ignorados.push(`linha ${n + 1} (${matricula} já existe)`); }
    }
    await A.auditar("colaboradores_importados", `novos=${novos} ignorados=${ignorados.length}`);
    aviso(`${novos} importado(s).${ignorados.length ? " Ignorados: " + ignorados.slice(0, 8).join(", ") : ""}`, ignorados.length ? "aviso" : "ok", 7000);
    render();
  });
}

async function telaPessoa(id) {
  const c = await D.colaborador(id);
  if (!c) return ir("#/pessoas");
  const hist = [];
  for (const ev of await D.listarEventos()) {
    for (const p of await D.retiradasDe(ev.id, c.matricula)) hist.push({ ev, p });
  }
  pagina(html`
    <p class="migalha"><a href="#/pessoas">← Pessoas</a></p>
    <h1>${c.nome}</h1>
    <p class="nota">Matrícula ${c.matricula}${c.setor ? " · " + c.setor : ""} · ${c.ativo ? "ativo" : "desligado"}</p>
    ${c.ativo ? html`<div class="faixa-acoes">
      <a class="botao primario" href="#/pessoas/${c.id}/facial">${c.bio ? "Refazer" : "Fazer"} cadastro facial</a></div>` : ""}
    <section class="bloco">
      <h2>Biometria facial</h2>
      ${c.bio ? html`<p>${selo("cadastrada", "verde")} ${c.bio.n} amostras, guardadas só como números criptografados (nenhuma foto).</p>
        <p class="nota">Consentimento: termo v${c.consentimento?.versao} em ${fmtDataHora(c.consentimento?.em)}.</p>
        <button class="botao perigo" data-acao="revogar">Revogar consentimento e apagar biometria</button>`
        : html`<p>${selo("não cadastrada")} Retira o brinde pelo registro manual da organização.</p>
        ${c.revogado_em ? html`<p class="nota">Biometria apagada em ${fmtDataHora(c.revogado_em)}.</p>` : ""}`}
    </section>
    <section class="bloco">
      <h2>Dados</h2>
      <form id="f" class="formulario">
        <label>Nome completo <input name="nome" value="${c.nome}" required minlength="3" maxlength="120"></label>
        <label>Setor <input name="setor" value="${c.setor || ""}" maxlength="60"></label>
        <button class="botao">Salvar</button>
      </form>
    </section>
    <section class="bloco">
      <h2>Retiradas de brindes</h2>
      ${hist.length ? html`<ul class="lista compacta">${hist.map(({ ev, p }) => html`<li><span><strong>${ev.nome}</strong><small>${fmtDataHora(p.registrado_em)} · retirada ${p.numero || 1} de ${ev.limite}</small></span><span class="metodo metodo-${p.metodo}">${p.metodo}</span></li>`)}</ul>` : html`<p class="vazio">Nenhuma retirada.</p>`}
    </section>
    <div class="zona-perigo">
      ${c.ativo ? html`<button class="botao perigo" data-acao="desligar">Desligado da empresa</button>` : html`<button class="botao" data-acao="reativar">Reativar</button>`}
      <button class="botao perigo" data-acao="excluir">Excluir cadastro (pedido do titular)</button>
    </div>`, "pessoas");

  const acao = (n, fn) => { const b = $(`[data-acao="${n}"]`); if (b) b.addEventListener("click", fn); };
  const confirmar = (titulo, texto) => dialogo({ titulo, texto, ok: "Confirmar", perigo: true });
  acao("revogar", async () => { if (await confirmar("Apagar a biometria?", "Use quando o colaborador revogar o consentimento. Ele continua podendo retirar pelo registro manual.") === null) return; await D.apagarBiometria(c.id); aviso("Biometria apagada."); render(); });
  acao("desligar", async () => { if (await confirmar("Marcar como desligado?", "A biometria é apagada na hora e o totem deixa de reconhecê-lo.") === null) return; await D.apagarBiometria(c.id, true); render(); });
  acao("reativar", async () => { await D.atualizarColaborador(c.id, { ativo: true }, "colaborador_reativado"); render(); });
  acao("excluir", async () => { if (await confirmar("Excluir definitivamente?", "Apaga cadastro e biometria. As presenças antigas ficam como comprovante.") === null) return; await D.excluirColaborador(c.id); ir("#/pessoas"); });
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    await D.atualizarColaborador(c.id, { nome: e.target.nome.value.trim().replace(/\s+/g, " "), setor: e.target.setor.value.trim() }, "colaborador_editado");
    aviso("Dados salvos.");
  });
}

// ================================================================ cadastro facial
async function telaCadastro(id) {
  const cfg = await D.config();
  const c = id ? await D.colaborador(id) : null;
  if (id && (!c || !c.ativo)) return ir("#/pessoas");
  const ativos = (await D.listarColaboradores()).filter((x) => x.ativo);
  const comFacial = ativos.filter((x) => x.bio).length;
  pagina(html`
    <p class="migalha"><a href="${c ? `#/pessoas/${c.id}` : "#/pessoas"}">← Voltar</a></p>
    <h1>${c ? `Cadastro facial de ${nomeCurto(c.nome)}` : "Cadastrar colaborador"}</h1>
    ${!c ? html`<p class="nota">${comFacial} de ${ativos.length} colaboradores com facial cadastrado.</p>` : ""}
    <form id="f" class="captura">
      <div class="captura-camera">
        <div class="camera"><video id="video" autoplay playsinline muted></video><div class="moldura" aria-hidden="true"></div>
          <div class="contagem" id="contagem" hidden></div></div>
        <div class="progresso-captura" id="progresso" aria-hidden="true"></div>
      </div>
      <div class="captura-dados">
        ${!c ? html`
          <label>Matrícula <input name="matricula" required maxlength="30" pattern="[A-Za-z0-9_\\-]{1,30}" autocomplete="off"></label>
          <label>Nome completo <input name="nome" required minlength="3" maxlength="120" autocomplete="off"></label>
          <label>Setor <input name="setor" maxlength="60" placeholder="opcional" autocomplete="off"></label>` : ""}
        <label class="check consentimento"><input type="checkbox" id="consentimento">
          <span>Confirmo que o colaborador <strong>leu e assinou</strong> o <a href="#/termo" target="_blank">termo de consentimento</a> (v${cfg.versao_termo}) e sabe que pode retirar pelo registro manual da organização, sem usar o rosto.</span></label>
        <ul class="dicas"><li>Rosto de frente, sem boné, óculos escuros ou máscara.</li><li>Luz de frente para o rosto.</li><li>Só uma pessoa na câmera.</li></ul>
        ${!c ? html`<label class="check"><input type="checkbox" id="proximo" checked><span>Depois de salvar, já abrir o cadastro do <strong>próximo</strong> colaborador</span></label>` : ""}
        <button type="button" class="botao primario largo" id="capturar" disabled>📷 Capturar rosto e salvar</button>
        ${!c ? html`<button type="button" class="botao largo" id="sem-bio">Salvar sem facial (retirada manual)</button>` : ""}
        <p class="mensagem" id="msg" role="status" aria-live="polite"></p>
      </div>
    </form>`, "pessoas");

  const video = $("#video"), msg = $("#msg"), btn = $("#capturar"), consent = $("#consentimento"), form = $("#f");
  const proximo = () => !c && $("#proximo") && $("#proximo").checked;
  let cameraOk = false, ocupado = false;
  const mensagem = (t, tipo = "") => { msg.textContent = t; msg.className = "mensagem " + tipo; };
  const atualizarBotao = () => { btn.disabled = !(cameraOk && consent.checked) || ocupado; };
  consent.addEventListener("change", atualizarBotao);
  limpezas.push(() => F.fecharCamera(video));

  const camposOk = () => {
    if (c) return true;
    for (const n of ["matricula", "nome"]) if (!form[n].checkValidity()) { form[n].reportValidity(); return false; }
    return true;
  };
  async function criarSeNovo() {
    if (c) return c.id;
    const matricula = form.matricula.value.trim();
    if (await D.porMatricula(matricula)) throw new Error("Já existe colaborador com essa matrícula.");
    return D.criarColaborador({ matricula, nome: form.nome.value.trim().replace(/\s+/g, " "), setor: form.setor.value.trim() });
  }

  const semBio = $("#sem-bio");
  if (semBio) semBio.addEventListener("click", async () => {
    if (!camposOk()) return;
    try {
      const novoId = await criarSeNovo();
      if (proximo()) { aviso(`${form.nome.value.trim()} salvo(a) sem biometria. Próximo!`); render(); }
      else ir(`#/pessoas/${novoId}`);
    } catch (e) { mensagem(e.message, "erro"); }
  });

  btn.addEventListener("click", async () => {
    if (!camposOk()) return;
    ocupado = true; atualizarBotao();
    try {
      if (modeloStatus !== "pronto") { mensagem("Carregando o reconhecimento… (só na primeira vez)", "info"); await carregarModelos(); }
      const cont = $("#contagem");
      cont.hidden = false;
      for (const n of [3, 2, 1]) { cont.textContent = n; await dormir(700); }
      cont.hidden = true;
      mensagem("Capturando… olhe para a câmera e mexa a cabeça bem de leve.", "info");
      const quadros = [];
      $("#progresso").replaceChildren();
      for (let i = 0; i < 6; i++) {
        quadros.push(F.capturarQuadro(video, document.createElement("canvas")));
        $("#progresso").appendChild(document.createElement("span"));
        await dormir(400);
      }
      mensagem("Processando…", "info");
      const vetores = [];
      const motivos = {};
      for (const q of quadros) {
        const rostos = await F.detectar(q);
        if (!rostos.length) { motivos["Nenhum rosto encontrado"] = (motivos["Nenhum rosto encontrado"] || 0) + 1; continue; }
        if (rostos.length > 1 && rostos[1].area > 0.3 * rostos[0].area) { motivos["Mais de uma pessoa"] = (motivos["Mais de uma pessoa"] || 0) + 1; continue; }
        const ql = F.qualidade(q, rostos[0], cfg.tamanho_minimo);
        if (!ql.ok) { motivos[ql.motivo] = (motivos[ql.motivo] || 0) + 1; continue; }
        vetores.push(await F.vetor(q, rostos[0]));
      }
      if (vetores.length < 3) {
        const dica = Object.entries(motivos).sort((a, b) => b[1] - a[1])[0];
        throw new Error(`Poucas imagens boas (${vetores.length} de 6). Dica: ${dica ? dica[0] : "tente de novo"}.`);
      }
      let pior = 0;
      for (let i = 0; i < vetores.length; i++) for (let j = i + 1; j < vetores.length; j++) pior = Math.max(pior, F.distancia(vetores[i], vetores[j]));
      if (pior > 0.55) throw new Error("As capturas parecem ser de pessoas diferentes. Refaça com só uma pessoa na câmera.");
      for (const v of vetores) {
        const r = F.ranking(v, c ? c.id : null);
        if (r.id !== null && r.melhor <= cfg.limiar) {
          const o = await D.colaborador(r.id);
          throw new Error(`Este rosto é muito parecido com o de ${o.nome} (matrícula ${o.matricula}), já cadastrado. Verifique se não é cadastro duplicado.`);
        }
      }
      const alvo = await criarSeNovo();
      await D.salvarBiometria(alvo, vetores);
      F.fecharCamera(video);
      if (proximo()) { aviso(`✔ ${form.nome.value.trim()} cadastrado(a). Próximo!`); render(); }
      else { aviso("Cadastro facial concluído!"); ir(`#/pessoas/${alvo}`); }
    } catch (e) {
      $("#contagem").hidden = true;
      mensagem(e.message, "erro");
    } finally {
      ocupado = false; atualizarBotao();
    }
  });

  try { await F.abrirCamera(video); cameraOk = true; }
  catch (e) { mensagem(`Não foi possível abrir a câmera (${e.name || e.message}). Permita o acesso nas configurações do navegador.`, "erro"); }
  atualizarBotao();
  if (modeloStatus !== "pronto") carregarModelos();
}

// ================================================================ mais
async function telaMais() {
  pagina(html`
    <h1>Mais</h1>
    <ul class="lista">
      <li><a href="#/backup"><span><strong>Backup</strong><small>Salvar ou restaurar todos os dados (criptografado)</small></span><span class="lado">›</span></a></li>
      <li><a href="#/termo"><span><strong>Termo de consentimento</strong><small>Para imprimir e colher assinaturas</small></span><span class="lado">›</span></a></li>
      <li><a href="#/ajustes"><span><strong>Ajustes</strong><small>Empresa, aparelho, sensibilidade, senha</small></span><span class="lado">›</span></a></li>
      <li><a href="#/auditoria"><span><strong>Auditoria</strong><small>Tudo o que aconteceu neste aparelho</small></span><span class="lado">›</span></a></li>
      <li><a href="#/sobre"><span><strong>Segurança e LGPD</strong><small>Como os dados são protegidos</small></span><span class="lado">›</span></a></li>
    </ul>`, "mais");
}

async function telaBackup() {
  const persistente = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
  let uso = "";
  try { const e = await navigator.storage.estimate(); uso = `${(e.usage / 1048576).toFixed(1)} MB usados`; } catch (e) { /* ok */ }
  const ultimo = await A.getMeta("ultimo_backup");
  pagina(html`
    <p class="migalha"><a href="#/mais">← Mais</a></p>
    <h1>Backup</h1>
    <section class="bloco">
      <h2>Salvar backup</h2>
      <p>Gera um arquivo com <strong>todos os dados</strong> (pessoas, biometria, eventos, presenças), <strong>criptografado com a senha do administrador</strong>. Guarde no Drive/OneDrive da empresa ou num pen drive.</p>
      <p class="nota">Último backup: ${ultimo ? fmtDataHora(ultimo) : "nunca"}. Faça um sempre que cadastrar pessoas novas.</p>
      <button class="botao primario" data-acao="exportar">⬇ Salvar backup agora</button>
    </section>
    <section class="bloco">
      <h2>Restaurar ou copiar para outro aparelho</h2>
      <p>Abra este site no outro aparelho, escolha “Restaurar backup” e use a <strong>senha de quando o backup foi feito</strong>. <strong>Isso substitui tudo</strong> o que estiver no aparelho.</p>
      <label class="botao">📂 Restaurar backup… <input type="file" id="arquivo" accept=".afbak,application/json" hidden></label>
    </section>
    <section class="bloco" ${cru(nativo() ? "hidden" : "")}>
      <h2>Armazenamento do navegador</h2>
      <p>${persistente ? selo("protegido", "verde") : selo("pode ser limpo", "cinza")} ${uso}</p>
      <p class="nota">Os dados ficam no navegador deste aparelho. <strong>Não limpe os dados do site</strong> nem use aba anônima. Se aparecer “pode ser limpo”, toque abaixo (alguns navegadores só protegem depois de instalar o app na tela inicial).</p>
      <button class="botao" data-acao="persistir">Proteger dados</button>
    </section>`, "mais");
  $('[data-acao="exportar"]').addEventListener("click", async () => {
    const conteudo = await A.exportarBackup();
    await A.setMeta("ultimo_backup", agora());
    await A.auditar("backup_exportado");
    await entregarArquivo(`acesso-facial-backup-${hoje()}.afbak`, conteudo, "application/json");
  });
  $('[data-acao="persistir"]').addEventListener("click", async () => {
    aviso(await A.pedirPersistencia() ? "Dados protegidos." : "O navegador não liberou. Instale o app na tela inicial (menu ⋮ → Instalar app / Adicionar à tela inicial) e tente de novo.", "aviso", 7000);
    render();
  });
  $("#arquivo").addEventListener("change", async (e) => {
    const arq = e.target.files[0];
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
    if (!arq) return;
    const senha = await dialogo({ titulo: "Restaurar backup", texto: "Tudo o que está neste aparelho será substituído. Digite a senha de quando o backup foi feito.", campo: { tipo: "password" }, ok: "Restaurar", perigo: true });
    if (senha === null) return;
    try {
      await A.importarBackup(await lerArquivo(arq), senha);
      D.esquecerConfig();
      const r = await A.desbloquear(senha);
      await A.auditar("backup_restaurado", arq.name);
      if (r.ok) await D.recarregarGaleria();
      aviso("Backup restaurado.");
      ir("#/");
    } catch (err) { aviso(err.message, "erro", 6000); }
  });
}

async function telaAjustes() {
  const cfg = await D.config();
  pagina(html`
    <p class="migalha"><a href="#/mais">← Mais</a></p>
    <h1>Ajustes</h1>
    <form id="f" class="formulario bloco">
      <label>Empresa <input name="empresa" value="${cfg.empresa}" maxlength="60" required></label>
      <label>Unidade <input name="unidade" value="${cfg.unidade}" maxlength="40"></label>
      <label>Nome deste aparelho <input name="aparelho" value="${cfg.aparelho}" maxlength="40" required></label>
      <label>Detector de rosto
        <select name="detector">
          <option value="rapido" ${cru(cfg.detector === "rapido" ? "selected" : "")}>Rápido (recomendado para celular)</option>
          <option value="preciso" ${cru(cfg.detector === "preciso" ? "selected" : "")}>Preciso (aparelhos mais potentes)</option>
        </select></label>
      <label>Rigidez do reconhecimento: <output id="lv">${cfg.limiar.toFixed(2)}</output>
        <input type="range" name="limiar" min="0.40" max="0.60" step="0.01" value="${cfg.limiar}">
        <small class="nota">Menor = mais rígido (menos chance de confundir pessoas, mais “não reconhecido”). Padrão 0,50.</small></label>
      <label class="check"><input type="checkbox" name="desafio" ${cru(cfg.desafio ? "checked" : "")}><span>Prova de vida (pedir para girar o rosto). Recomendado.</span></label>
      <label class="check"><input type="checkbox" name="inverter" ${cru(cfg.inverter ? "checked" : "")}><span>Inverter direção do desafio (só se o totem sempre disser “virou para o outro lado”).</span></label>
      <label>Versão do termo de consentimento <input name="versao_termo" value="${cfg.versao_termo}" maxlength="10"></label>
      <label>Bloquear o painel após (minutos sem uso) <input name="bloqueio_min" type="number" min="1" max="120" value="${cfg.bloqueio_min}"></label>
      <button class="botao primario">Salvar ajustes</button>
    </form>
    <form id="senha" class="formulario bloco">
      <h2>Trocar senha</h2>
      <label>Senha atual <input name="atual" type="password" required autocomplete="current-password"></label>
      <label>Nova senha (mín. 10) <input name="nova" type="password" minlength="10" required autocomplete="new-password"></label>
      <label>Confirmar <input name="confirmar" type="password" minlength="10" required autocomplete="new-password"></label>
      <button class="botao">Trocar senha</button>
    </form>
    <div class="zona-perigo"><button class="botao perigo" data-acao="apagar">Apagar todos os dados deste aparelho</button></div>`, "mais");
  const f = $("#f");
  f.limiar.addEventListener("input", () => { $("#lv").textContent = Number(f.limiar.value).toFixed(2); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    await D.salvarConfig({
      empresa: f.empresa.value.trim(), unidade: f.unidade.value.trim(), aparelho: f.aparelho.value.trim(),
      detector: f.detector.value, limiar: Number(f.limiar.value), desafio: f.desafio.checked, inverter: f.inverter.checked,
      versao_termo: f.versao_termo.value.trim() || "1.0", bloqueio_min: Math.max(1, Number(f.bloqueio_min.value) || 10),
    });
    F.definirDetector(f.detector.value);
    await A.auditar("ajustes_alterados");
    aviso("Ajustes salvos.");
  });
  $("#senha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = e.target;
    if (s.nova.value !== s.confirmar.value) return aviso("As senhas não conferem.", "erro");
    try { await A.trocarSenha(s.atual.value, s.nova.value); await A.auditar("senha_alterada"); aviso("Senha alterada. Faça um backup novo."); s.reset(); }
    catch (err) { aviso("Senha atual incorreta.", "erro"); }
  });
  $('[data-acao="apagar"]').addEventListener("click", async () => {
    const t = await dialogo({ titulo: "Apagar TUDO?", texto: "Pessoas, biometria, eventos e presenças deste aparelho serão apagados. Digite APAGAR para confirmar.", campo: { placeholder: "APAGAR" }, ok: "Apagar tudo", perigo: true });
    if (t !== "APAGAR") return;
    await A.limparTudo(); A.bloquear(); D.esquecerConfig(); F.carregarGaleria([]);
    ir("#/");
  });
}

async function telaAuditoria() {
  const linhas = (await A.todos("auditoria")).sort((a, b) => b.id - a.id).slice(0, 400);
  pagina(html`
    <p class="migalha"><a href="#/mais">← Mais</a></p>
    <h1>Auditoria</h1>
    <p class="nota">Últimos 400 registros. Em destaque: senhas erradas e tentativas de fraude no totem.</p>
    <ul class="lista compacta auditoria">${linhas.map((l) => html`
      <li class="${/falhou|incorreta|revogado_usado/.test(l.acao) ? "alerta-linha" : ""}"><span><code>${l.acao}</code><small>${l.detalhe}</small></span><small class="lado">${fmtDataHora(l.em)}</small></li>`)}</ul>`, "mais");
}

async function telaTermo() {
  const cfg = await D.config();
  pagina(html`
    <div class="nao-imprimir"><p class="migalha"><a href="#/mais">← Mais</a></p>
    <p class="alerta alerta-aviso">Modelo: peça para o Jurídico/DPO da empresa revisar antes de usar.</p>
    ${nativo() ? html`<p class="nota">Para imprimir, abra o site no computador e vá em Mais → Termo de consentimento.</p>` : html`<button class="botao primario" data-acao="imprimir">🖨 Imprimir termo</button>`}</div>
    <article class="termo">
      <h1>Termo de consentimento para uso de biometria facial</h1>
      <p><strong>Versão ${cfg.versao_termo}</strong> · Controlador: ${cfg.empresa}${cfg.unidade ? " · " + cfg.unidade : ""}</p>
      <p>Colaborador(a): ________________________________________ Matrícula: ____________</p>
      <h2>1. Finalidade</h2><p>Usar a imagem do meu rosto <strong>somente</strong> para confirmar minha presença em <strong>eventos internos</strong> (confraternizações, entregas de brindes e kits, treinamentos), no lugar de listas de assinatura e tickets de papel.</p>
      <h2>2. Dados tratados</h2><p>Nome, matrícula, setor e um <strong>código numérico gerado a partir do rosto</strong>. As imagens capturadas no cadastro são descartadas na hora; <strong>nenhuma foto é armazenada</strong>. Também são registradas data e hora das presenças.</p>
      <h2>3. Proteção</h2><p>O código biométrico fica <strong>criptografado</strong>, apenas no aparelho usado no evento e nas cópias de segurança da empresa, sem envio para a internet nem para terceiros.</p>
      <h2>4. Participação voluntária</h2><p>O cadastro facial é <strong>opcional</strong>. Se eu não quiser, ou mudar de ideia, participo normalmente pelo <strong>registro manual feito pela organização</strong> (com conferência da matrícula), sem nenhum prejuízo.</p>
      <h2>5. Prazo</h2><p>O código biométrico é mantido enquanto eu tiver vínculo e não revogar este consentimento, e é <strong>apagado</strong> no desligamento ou a meu pedido. O registro de presença pode ser mantido como comprovante.</p>
      <h2>6. Direitos (LGPD, art. 18)</h2><p>Posso pedir acesso, correção ou eliminação dos meus dados e <strong>revogar este consentimento a qualquer momento</strong> (art. 8º, §5º), pelo RH ou pelo Encarregado de Dados.</p>
      <h2>7. Declaração</h2><p>Li e entendi este termo e <strong>consinto, de forma livre, informada e específica</strong>, com o tratamento do meu dado biométrico facial para a finalidade do item 1.</p>
      <p class="assinaturas">Local e data: __________________, ____/____/______<br><br>Assinatura do(a) colaborador(a): ______________________________<br><br>Responsável pela coleta: ______________________________</p>
    </article>`, "mais");
  const imp = $('[data-acao="imprimir"]');
  if (imp) imp.addEventListener("click", () => window.print());
}

async function telaSobre() {
  pagina(html`
    <p class="migalha"><a href="#/mais">← Mais</a></p>
    <h1>Segurança e LGPD</h1>
    <section class="bloco"><h2>Onde ficam os dados</h2><p>Só neste aparelho, no armazenamento do navegador. O site é apenas o “programa”: nenhum dado é enviado para a internet, nem para o servidor onde o site está publicado. Depois de aberto a primeira vez, funciona até sem internet.</p></section>
    <section class="bloco"><h2>Como são protegidos</h2><ul class="passos">
      <li><strong>Nenhuma foto é guardada.</strong> Do rosto, só fica um código de 128 números.</li>
      <li>Esse código é <strong>criptografado (AES-256-GCM)</strong> com uma chave que só abre com a senha do administrador (PBKDF2 com 310 mil repetições, para dificultar quem tentar adivinhar).</li>
      <li>Senha errada várias vezes = espera cada vez maior.</li>
      <li><strong>Prova de vida:</strong> o totem pede para girar o rosto para um lado sorteado e confere de novo a pessoa no final. Isso barra foto impressa e foto na tela do celular.</li>
      <li>O painel bloqueia sozinho após alguns minutos sem uso; sair do totem exige a senha.</li>
      <li>O backup é um arquivo criptografado que só abre com a senha.</li>
      <li>Tudo fica registrado na <a href="#/auditoria">auditoria</a>.</li></ul></section>
    <section class="bloco"><h2>LGPD</h2><p>Biometria é <strong>dado pessoal sensível</strong> (art. 5º, II). O sistema exige o registro do <a href="#/termo">consentimento</a> (art. 11, I), permite revogar e apagar na hora (art. 8º, §5º; art. 18) e apaga a biometria de quem é desligado. Como existe relação de emprego, o registro manual pela organização garante uma alternativa <strong>sem prejuízo</strong> para quem não quiser o facial. Antes de usar, valide com o Jurídico/DPO.</p></section>
    <section class="bloco"><h2>Limitações</h2><p>A prova de vida não é certificada: um vídeo da pessoa girando o rosto poderia enganar. Para eventos internos o risco é baixo; para controle de acesso físico (catraca, área restrita), use equipamento próprio. Quem tiver o aparelho desbloqueado e a senha tem acesso aos dados, então use um aparelho só para isso, com bloqueio de tela.</p></section>`, "mais");
}

// ================================================================ totem
async function telaTotem() {
  limpar();
  app.innerHTML = '<div class="carregando"><div class="girando" aria-hidden="true"></div><p id="status-modelo">Preparando o reconhecimento…</p><p class="nota">Na primeira vez pode levar até 1 minuto.</p></div>';
  try { await carregarModelos(); } catch (e) { app.innerHTML = String(html`<div class="carregando"><p>Erro ao carregar o reconhecimento: ${e.message}</p><a class="botao" href="#/">Voltar</a></div>`); return; }
  await D.recarregarGaleria();
  app.innerHTML = String(html`
    <div class="inicio-totem">
      <h1>Totem de check-in</h1>
      <p>Toque para abrir a câmera em tela cheia.</p>
      <button class="botao totem-botao grande" id="iniciar">▶ Iniciar</button>
      <p class="nota">Para sair do totem: toque <strong>5 vezes rápido no canto superior esquerdo</strong> e digite a senha.</p>
      <a class="botao claro" href="#/">Voltar ao painel</a>
    </div>`);
  $("#iniciar").addEventListener("click", async () => {
    const avisos = $("#avisos");
    if (avisos) avisos.replaceChildren();
    document.body.classList.add("modo-totem");
    const t = await iniciarTotem(app, () => { document.body.classList.remove("modo-totem"); ultimoUso = Date.now(); ir("#/"); });
    limpezas.push(() => { document.body.classList.remove("modo-totem"); t.sair && t.sair(); });
  });
}

// ================================================================ roteador
const ROTAS = [
  [/^#?\/?$/, telaInicio],
  [/^#\/eventos$/, telaEventos],
  [/^#\/eventos\/(\d+)$/, telaEvento],
  [/^#\/pessoas$/, telaPessoas],
  [/^#\/pessoas\/novo$/, () => telaCadastro(null)],
  [/^#\/pessoas\/(\d+)$/, telaPessoa],
  [/^#\/pessoas\/(\d+)\/facial$/, telaCadastro],
  [/^#\/mais$/, telaMais],
  [/^#\/backup$/, telaBackup],
  [/^#\/ajustes$/, telaAjustes],
  [/^#\/auditoria$/, telaAuditoria],
  [/^#\/termo$/, telaTermo],
  [/^#\/sobre$/, telaSobre],
  [/^#\/totem$/, telaTotem],
];

let renderizando = false;
async function render() {
  if (renderizando) return;
  renderizando = true;
  limpar();
  try {
    if (!(await A.configurado())) return await telaConfigurar();
    if (!A.desbloqueado()) {
      if (location.hash !== "" && location.hash !== "#/") history.replaceState(null, "", "#/");
      return await telaDesbloquear();
    }
    const h = location.hash || "#/";
    for (const [re, fn] of ROTAS) {
      const m = h.match(re);
      if (m) { await fn(m[1]); window.scrollTo(0, 0); return; }
    }
    ir("#/");
  } catch (e) {
    console.error(e);
    app.innerHTML = String(html`<main class="cartao-central"><h1>Algo deu errado</h1><p>${e.message}</p><a class="botao" href="#/">Voltar</a></main>`);
  } finally {
    renderizando = false;
  }
}

// Bloqueio automático do painel por inatividade (não vale durante o modo totem)
["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, () => { ultimoUso = Date.now(); }, { passive: true }));
setInterval(async () => {
  if (!A.desbloqueado() || document.body.classList.contains("modo-totem")) return;
  const cfg = await D.config();
  if (Date.now() - ultimoUso > cfg.bloqueio_min * 60000) {
    A.bloquear();
    A.auditar("painel_bloqueado_automatico");
    render();
  }
}, 20000);

window.addEventListener("hashchange", render);

// Funciona offline: registra o service worker (cache do app e dos modelos)
// (no app Android os arquivos já vêm dentro do APK, então não precisa)
if ("serviceWorker" in navigator && location.protocol !== "file:" && !nativo()) {
  navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service worker:", e));
}

render();
