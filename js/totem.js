// Modo totem: câmera + reconhecimento + prova de vida, tudo no aparelho.
import * as F from "./facial.js";
import * as D from "./dados.js";
import * as A from "./armazenamento.js";
import { $, html, hora, nomeCurto, dialogo, aviso } from "./util.js";

// ================================================================ máquina de estados
// UMA PESSOA POR VEZ: depois de atender alguém (liberado ou bloqueado), o totem não conta essa
// mesma pessoa de novo enquanto ela não sair da frente da câmera por SAIDA_MS seguidos.
// Se outra pessoa aparecer, ela é atendida na hora.
export const SAIDA_MS = 2000;

// busca -> (mesma pessoa em 2 quadros) -> desafio "gire o rosto" -> "olhe para a câmera"
//       -> (de frente E mesma pessoa) -> liberado
export class Controlador {
  constructor(cfg) {
    this.cfg = cfg;
    this.s = this.novo();
  }
  novo() {
    return { candidato: null, contagem: 0, desconhecido: 0, desafio: null, falhas: 0, bloqueadoAte: 0,
      atendido: null, semRostoDesde: null };
  }
  zerar() { Object.assign(this.s, { candidato: null, contagem: 0, desconhecido: 0, desafio: null }); }

  /** rostos: resultado de F.detectar
   *  fns: {vetor(rosto), qualidade(rosto), colab(id), verificar(colab), bloqueio(colab, v), registrar(colab, dist)} */
  async processar(rostos, fns) {
    const s = this.s, cfg = this.cfg;
    if (s.bloqueadoAte > Date.now()) return { estado: "bloqueado", segundos: Math.ceil((s.bloqueadoAte - Date.now()) / 1000) };

    if (!rostos.length) {
      // Conta quanto tempo a câmera ficou sem ninguém (só libera a pessoa atendida depois de SAIDA_MS)
      if (s.atendido) {
        if (!s.semRostoDesde) s.semRostoDesde = Date.now();
        else if (Date.now() - s.semRostoDesde >= SAIDA_MS) { s.atendido = null; s.semRostoDesde = null; }
      }
      if (s.desafio) {
        s.desafio.ausente += 1;
        return s.desafio.ausente > 8 ? this.falha("rosto_perdido") : this.respostaDesafio();
      }
      this.zerar();
      return { estado: "sem_rosto" };
    }
    s.semRostoDesde = null;
    const rosto = rostos[0];
    if (rostos.length > 1 && rostos[1].area > 0.45 * rosto.area) {
      if (s.desafio) return this.falha("varias_pessoas");
      this.zerar();
      return { estado: "varias_pessoas" };
    }
    if (s.desafio) return this.passoDesafio(rosto, fns);

    const q = fns.qualidade(rosto);
    if (!q.ok) return { estado: "ajuste", mensagem: q.motivo };

    const v = await fns.vetor(rosto);
    const r = F.identificar(v, cfg.limiar, cfg.margem);
    if (r.id === null) {
      s.candidato = null; s.contagem = 0; s.desconhecido += 1;
      return { estado: s.desconhecido >= 4 ? "nao_reconhecido" : "analisando" };
    }
    s.desconhecido = 0;
    if (s.atendido) {
      if (r.id === s.atendido.id) {
        // Mesma pessoa que acabou de ser atendida e ainda não saiu: não conta de novo
        s.candidato = null; s.contagem = 0;
        return { estado: "proximo", nome: s.atendido.nome, liberado: s.atendido.liberado };
      }
      s.atendido = null; // chegou outra pessoa
    }
    if (s.candidato === r.id) s.contagem += 1; else { s.candidato = r.id; s.contagem = 1; }
    if (s.contagem < 2) return { estado: "analisando" };

    const colab = await fns.colab(r.id);
    if (!colab || !colab.ativo) { this.zerar(); return { estado: "nao_reconhecido" }; }
    // Já atingiu o limite de retiradas? Bloqueia antes mesmo da prova de vida.
    const pode = await fns.verificar(colab);
    if (!pode.permitido) return this.bloquearRetirada(colab, pode, fns);
    if (!cfg.desafio) return this.liberar(colab, r.distancia, fns);

    const c = rosto.caixa;
    s.desafio = {
      id: r.id, direcao: crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? "esquerda" : "direita",
      base: F.giro(rosto), inicio: Date.now(), girou: false, ausente: 0, progresso: 0,
      centro: { x: c.x + c.width / 2, y: c.y + c.height / 2 }, largura: c.width, nome: nomeCurto(colab.nome),
    };
    return this.respostaDesafio();
  }

  respostaDesafio() {
    const d = this.s.desafio;
    return { estado: "desafio", fase: d.girou ? "voltar" : "girar", direcao: d.direcao, nome: d.nome, progresso: d.progresso };
  }

  async passoDesafio(rosto, fns) {
    const d = this.s.desafio, cfg = this.cfg;
    d.ausente = 0;
    if (Date.now() - d.inicio > cfg.tempo_desafio * 1000) return this.falha("tempo_esgotado");
    const c = rosto.caixa, centro = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    if (Math.hypot(centro.x - d.centro.x, centro.y - d.centro.y) > 0.6 * d.largura) return this.falha("movimento_brusco");
    d.centro = centro; d.largura = c.width;

    const T = cfg.giro;
    let delta = F.giro(rosto) - d.base;
    if (cfg.inverter) delta = -delta;
    const mov = delta * (d.direcao === "esquerda" ? 1 : -1);
    if (!d.girou) {
      d.progresso = Math.max(0, Math.min(1, mov / T));
      if (mov >= T) d.girou = true;
      else if (mov <= -T) return this.falha("direcao_errada");
      return this.respostaDesafio();
    }
    if (Math.abs(delta) > T * 0.5) return this.respostaDesafio();
    if (!fns.qualidade(rosto).ok) return this.respostaDesafio();
    const r = F.identificar(await fns.vetor(rosto), cfg.limiar, cfg.margem);
    if (r.id !== d.id) return this.falha("identidade_divergente");
    const colab = await fns.colab(r.id);
    if (!colab || !colab.ativo) { this.zerar(); return { estado: "nao_reconhecido" }; }
    return this.liberar(colab, r.distancia, fns);
  }

  falha(motivo) {
    const d = this.s.desafio;
    if (d) A.auditar("prova_de_vida_falhou", `colaborador_id=${d.id} motivo=${motivo}`);
    this.zerar();
    this.s.falhas += 1;
    if (this.s.falhas >= 3) {
      this.s.falhas = 0;
      this.s.bloqueadoAte = Date.now() + 15000;
      return { estado: "bloqueado", segundos: 15 };
    }
    return { estado: "falha_desafio", motivo };
  }

  marcarAtendido(colab, liberado) {
    this.s.atendido = { id: colab.id, nome: nomeCurto(colab.nome), liberado };
    this.s.semRostoDesde = null;
  }

  async bloquearRetirada(colab, v, fns) {
    this.zerar();
    this.marcarAtendido(colab, false);
    await fns.bloqueio(colab, v);
    return respostaBloqueio(colab, v);
  }

  async liberar(colab, distancia, fns) {
    const r = await fns.registrar(colab, Math.round(distancia * 1000) / 1000);
    this.zerar();
    this.s.falhas = 0;
    this.marcarAtendido(colab, r.ok);
    if (!r.ok) return respostaBloqueio(colab, r);
    return { estado: "liberado", nome: nomeCurto(colab.nome), hora: hora(r.em), numero: r.numero, limite: r.limite };
  }
}

export function respostaBloqueio(colab, v) {
  return v.motivo === "limite"
    ? { estado: "limite", nome: nomeCurto(colab.nome), usadas: v.usadas, limite: v.limite }
    : { estado: "aguarde", nome: nomeCurto(colab.nome), segundos: v.segundos, usadas: v.usadas, limite: v.limite };
}

// ================================================================ interface do totem
const MOTIVOS = {
  tempo_esgotado: "O tempo acabou.", direcao_errada: "Você virou para o outro lado.",
  movimento_brusco: "Movimento muito rápido.", rosto_perdido: "Perdemos seu rosto de vista.",
  varias_pessoas: "Apareceu mais de uma pessoa.", identidade_divergente: "Não foi possível confirmar sua identidade.",
};

export async function iniciarTotem(raiz, aoSair) {
  const cfg = await D.config();
  const ev = await D.eventoAberto();
  raiz.innerHTML = String(html`
    <div class="totem" data-estado="espera">
      <header class="totem-topo">
        <button class="canto-saida" id="canto" aria-label="Área da organização"></button>
        <div class="totem-empresa">${cfg.empresa}</div>
        <div class="totem-evento">${ev ? ev.nome : "Nenhum evento aberto"}${ev && ev.brinde ? html`<small>${ev.brinde}</small>` : ""}</div>
        <div class="totem-relogio" id="relogio"></div>
      </header>
      <main class="totem-palco">
        <div class="totem-camera">
          <video id="video" autoplay playsinline muted></video>
          <div class="moldura" aria-hidden="true"></div>
          <div class="seta" id="seta" hidden aria-hidden="true"><span></span></div>
          <div class="barra-desafio" id="barra" hidden><span id="barra-preenchida"></span></div>
        </div>
        <section class="totem-status" aria-live="polite">
          <h1 id="titulo">Iniciando…</h1>
          <p id="subtitulo"></p>
          <div class="alternativa" id="alternativa">
            <span>Sem cadastro facial? <strong>Procure a organização do evento.</strong></span>
          </div>
        </section>
      </main>
      <div class="resultado" id="resultado" hidden>
        <div class="resultado-icone" aria-hidden="true"></div>
        <h2 id="r-titulo"></h2><p id="r-nome"></p><p id="r-detalhe"></p>
      </div>
      <footer class="totem-rodape">${cfg.aparelho} · Reconhecimento facial com consentimento (LGPD). Nenhuma foto é guardada.</footer>
      <canvas id="quadro" hidden></canvas>
    </div>`);

  const el = (id) => $("#" + id, raiz);
  const totem = $(".totem", raiz), video = el("video"), canvas = el("quadro");
  const ctrl = new Controlador(cfg);
  let ativo = true, pausadoAte = 0, travaTela = null, audio = null;

  const relogio = () => { el("relogio").textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  relogio();
  const timerRelogio = setInterval(relogio, 10000);

  function status(tipo, titulo, sub, op = {}) {
    if (!ativo || !el("titulo")) return;
    totem.dataset.estado = tipo;
    el("titulo").textContent = titulo;
    el("subtitulo").textContent = sub || "";
    el("alternativa").hidden = !!op.semAlternativa;
    el("seta").hidden = !op.direcao;
    if (op.direcao) el("seta").dataset.direcao = op.direcao;
    el("barra").hidden = typeof op.progresso !== "number";
    if (typeof op.progresso === "number") el("barra-preenchida").style.width = Math.round(op.progresso * 100) + "%";
  }

  function som(tipo) {
    if (!audio) return;
    const notas = tipo === "ok" ? [660, 880] : tipo === "info" ? [660] : [300, 220];
    notas.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.15;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + 0.15);
    });
  }

  function resultado(tipo, titulo, nome, detalhe, ms) {
    const r = el("resultado");
    if (!ativo || !r) return;
    r.dataset.tipo = tipo;
    el("r-titulo").textContent = titulo;
    el("r-nome").textContent = nome || "";
    el("r-detalhe").textContent = detalhe || "";
    r.hidden = false;
    pausadoAte = Date.now() + ms;
    som(tipo);
    if (navigator.vibrate) navigator.vibrate(tipo === "ok" ? 80 : tipo === "bloqueio" ? [200, 100, 200] : [60, 60, 60]);
    setTimeout(() => { r.hidden = true; }, ms);
  }

  function tratar(d) {
    switch (d.estado) {
      case "sem_rosto": status("espera", "Olhe para a câmera", "Posicione o rosto dentro da moldura."); return 120;
      case "ajuste": status("ajuste", d.mensagem, ""); return 80;
      case "analisando": status("analisando", "Reconhecendo…", "Fique parado(a) um instante."); return 0;
      case "varias_pessoas": status("ajuste", "Uma pessoa por vez", "Peça para quem está atrás aguardar."); return 200;
      case "proximo":
        status("concluido", d.liberado ? `✔ ${d.nome}, retirada registrada` : `${d.nome}, atendimento encerrado`,
          "Próximo, por favor! Saia da frente da câmera.", { semAlternativa: true });
        return 250;
      case "nao_reconhecido": status("alerta", "Não reconhecemos você", "Procure a organização do evento."); return 250;
      case "desafio":
        if (d.fase === "girar") {
          status("desafio", `Olá, ${d.nome}!`, `Vire o rosto devagar para a sua ${d.direcao === "esquerda" ? "ESQUERDA" : "DIREITA"}.`,
            { direcao: d.direcao, progresso: d.progresso, semAlternativa: true });
        } else {
          status("desafio", "Isso! Agora olhe para a câmera", "Volte o rosto para a frente.", { progresso: 1, semAlternativa: true });
        }
        return 0;
      case "falha_desafio": resultado("erro", "Vamos tentar de novo", "", MOTIVOS[d.motivo] || "", 1800); return 0;
      case "bloqueado": resultado("erro", "Aguarde um momento", "", `Muitas tentativas. Tente em ${d.segundos} s ou procure a organização.`, Math.min(d.segundos, 30) * 1000); return 0;
      case "liberado": {
        const restam = d.limite - d.numero;
        const detalhe = d.limite === 1 ? `Retirada registrada às ${d.hora}`
          : `Retirada ${d.numero} de ${d.limite} · ${restam ? `ainda pode retirar ${restam}` : "esta foi a última"}`;
        resultado("ok", "Brinde liberado!", d.nome, detalhe, 3500);
        return 0;
      }
      case "limite":
        resultado("bloqueio", "Limite atingido", d.nome,
          `Você já retirou ${d.usadas} de ${d.limite}. Se for um engano, procure a organização.`, 4000);
        return 0;
      case "aguarde":
        resultado("info", "Retirada já registrada", d.nome, `Aguarde ${d.segundos} s para a próxima (${d.usadas} de ${d.limite}).`, 3000);
        return 0;
      case "ja_registrado": resultado("info", "Você já fez check-in", d.nome, `Registrado às ${d.hora}. Não precisa repetir.`, 3000); return 0;
      default: return 300;
    }
  }

  const fns = (evAtual) => ({
    vetor: (rosto) => F.vetor(canvas, rosto),
    qualidade: (rosto) => F.qualidade(canvas, rosto, cfg.tamanho_minimo),
    colab: (id) => D.colaborador(id),
    verificar: (colab) => D.verificarRetirada(evAtual, colab),
    bloqueio: (colab, v) => D.registrarBloqueio(evAtual, colab, v, "facial"),
    registrar: (colab, dist) => D.registrarRetirada(evAtual, colab, "facial", { distancia: dist }),
  });

  async function ciclo() {
    if (!ativo) return;
    let espera = 200;
    try {
      const evAtual = await D.eventoAberto();
      const rotulo = $(".totem-evento", raiz);
      if (rotulo && rotulo.dataset.id !== String(evAtual ? evAtual.id : "")) {
        rotulo.dataset.id = evAtual ? evAtual.id : "";
        rotulo.innerHTML = String(html`${evAtual ? evAtual.nome : "Nenhum evento aberto"}${evAtual && evAtual.brinde ? html`<small>${evAtual.brinde}</small>` : ""}`);
      }
      if (Date.now() < pausadoAte || video.readyState < 2) {
        espera = 150;
      } else if (!evAtual) {
        status("parado", "Nenhum evento aberto", "A organização precisa abrir um evento no painel.", { semAlternativa: true });
        espera = 2000;
      } else {
        F.capturarQuadro(video, canvas);
        const r = await ctrl.processar(await F.detectar(canvas), fns(evAtual));
        if (!ativo) return;
        espera = tratar(r);
      }
    } catch (e) {
      console.error(e);
      status("alerta", "Erro no reconhecimento", String(e.message || e), { semAlternativa: true });
      espera = 2000;
    }
    if (ativo) setTimeout(ciclo, espera);
  }

  async function manterTela() {
    try { if ("wakeLock" in navigator) travaTela = await navigator.wakeLock.request("screen"); } catch (e) { /* opcional */ }
  }
  const aoVoltar = () => { if (document.visibilityState === "visible" && ativo) manterTela(); };
  document.addEventListener("visibilitychange", aoVoltar);

  let encerrado = false;
  async function sair() {
    if (encerrado) return;
    encerrado = true;
    ativo = false;
    clearInterval(timerRelogio);
    document.removeEventListener("visibilitychange", aoVoltar);
    F.fecharCamera(video);
    try { if (travaTela) await travaTela.release(); } catch (e) { /* ok */ }
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { /* ok */ }
    aoSair();
  }

  // Saída protegida: 5 toques rápidos no canto superior esquerdo + senha
  let toques = [];
  el("canto").addEventListener("click", async () => {
    const t = Date.now();
    toques = toques.filter((x) => t - x < 2500);
    toques.push(t);
    if (toques.length < 5) return;
    toques = [];
    const senha = await dialogo({ titulo: "Sair do modo totem", texto: "Digite a senha do administrador.",
      campo: { tipo: "password", autocomplete: "current-password" }, ok: "Sair" });
    if (senha === null) return;
    const r = await A.conferirSenha(senha);
    if (r.ok) { await A.auditar("totem_encerrado"); sair(); }
    else aviso(r.espera ? `Muitas tentativas. Aguarde ${r.espera} s.` : "Senha incorreta.", "erro");
  });

  // Início (o navegador exige um toque para som/tela cheia)
  status("espera", "Preparando…", "");
  try {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
    try { if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); } catch (e) { /* opcional */ }
    await manterTela();
    await F.abrirCamera(video);
    await A.auditar("totem_iniciado", cfg.aparelho);
    ciclo();
  } catch (e) {
    status("alerta", "Câmera indisponível", `Permita o acesso à câmera nas configurações do navegador. (${e.name || e.message})`, { semAlternativa: true });
  }
  return { sair };
}
