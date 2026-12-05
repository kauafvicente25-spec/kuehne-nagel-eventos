# Eventos KN: retirada de brindes por reconhecimento facial

App para celular/tablet. Cada colaborador **cadastra o rosto uma vez**. Em cada evento, ele **“bate o facial” para retirar o brinde**, e você define **quantas vezes cada pessoa pode retirar** (1, 2, 3…). Passou do limite, **o totem bloqueia**.

Sem papel, **sem servidor e sem instalar nada no computador da empresa**.

O site é só o “programa”. O **reconhecimento roda dentro do próprio celular ou tablet**, e os dados (pessoas, biometria, presenças) ficam **guardados e criptografados no aparelho**. Nada é enviado para a internet. Depois de aberto pela primeira vez, **funciona até sem internet**.

---

## 0. App Android (APK)

Toda vez que o código muda, o GitHub gera o app Android sozinho (aba **Actions**) e publica em **Releases**.

- **Baixar a versão mais nova:** `https://github.com/kauafvicente25-spec/kuehne-nagel-eventos/releases/latest/download/eventos-kn.apk`
- **Instalar:** abra o arquivo no celular e permita “instalar apps desta fonte” (o app não está na Play Store).
- **Atualizar:** baixe e instale o APK novo **por cima**. Os dados continuam, porque todas as versões são assinadas com o mesmo certificado.
- O certificado (`app-android/acesso-facial.keystore`) é protegido por senha, guardada no secret **ANDROID_KEYSTORE_PASSWORD** do repositório. **Não perca essa senha**: sem ela, não dá para gerar atualizações que instalem por cima.

O mesmo app continua funcionando também pelo navegador (GitHub Pages), conforme abaixo.

## 1. Publicar o site (grátis, uma vez só): GitHub Pages

Você precisa de uma conta no GitHub (grátis). Ela ainda vira portfólio para a sua carreira.

1. Entre em **github.com** → botão **New** (novo repositório).
   - Nome: `acesso-facial` · marque **Public** · **Create repository**.
2. Na página do repositório, clique em **“uploading an existing file”**.
3. Abra a pasta `acesso-facial-web` no computador, **selecione tudo o que está dentro dela** (as pastas `css`, `js`, `modelos`… e os arquivos `index.html`, `sw.js`…) e **arraste** para a página. Espere subir tudo → **Commit changes**.
   > O `index.html` precisa ficar na **raiz** do repositório, não dentro de uma subpasta.
4. Vá em **Settings → Pages**. Em *Source*, escolha **Deploy from a branch**, *Branch* **main**, pasta **/ (root)** → **Save**.
5. Em 1–2 minutos o endereço aparece no topo dessa página, algo como:
   **`https://SEU-USUARIO.github.io/acesso-facial/`**

Pronto: esse é o link do sistema, já com **HTTPS de verdade** (o navegador libera a câmera sem instalar certificado).

> Se a rede da empresa bloquear o site, abra a primeira vez pelo **4G** do aparelho. Depois disso ele fica salvo e funciona offline.

## 2. Preparar o aparelho (celular ou tablet)

1. Abra o link no **Chrome** (Android) ou **Safari** (iPhone/iPad).
2. **Instale como app:** Chrome → menu ⋮ → **Instalar app** / *Adicionar à tela inicial*; Safari → Compartilhar → **Adicionar à Tela de Início**. Assim ele abre em tela cheia e o navegador protege melhor os dados.
3. Na primeira tela, confirme o **nome da empresa** e dê um **nome ao aparelho** → **Começar**.
   A **senha de administrador** já vem definida: **`Kn_eventos!`**. Ela é pedida para entrar no painel e para sair do totem, e pode ser trocada em *Mais → Ajustes → Trocar senha*.
   ⚠️ Como este repositório é público, essa senha padrão fica visível no código. Se o aparelho ficar em lugar de acesso livre, troque a senha nele.
4. Em **Mais → Backup**, toque em **Proteger dados**.

## 3. Usar

| Quando | O que fazer |
|---|---|
| Antes | **Pessoas → + Cadastrar**: só o **nome completo** (ou importe uma planilha CSV com um nome por linha) |
| Antes | Imprima o **termo** (Mais → Termo de consentimento), colete a assinatura e faça o **cadastro facial** (a câmera tira 6 fotos em 3 segundos; nenhuma é guardada) |
| Antes | **Mais → Backup → Salvar backup**, e guarde o arquivo no Drive/OneDrive da empresa |
| Antes | **Eventos → + Novo evento**: nome, brinde, **quantas vezes cada pessoa pode pegar** e o tempo mínimo entre retiradas |
| No dia | **Abrir evento → ▶ Iniciar totem** |
| No dia | Prenda o aparelho num suporte, na altura do rosto, na tomada. Use **Fixar app** (Android) ou **Acesso Guiado** (iPhone) |
| Para sair do totem | Toque **5 vezes rápido no canto superior esquerdo** e digite a senha |
| Durante | Acompanhe ao vivo em **Eventos → seu evento**: quem já pegou (ex.: 1/2, 2/2), quem está no limite e as **tentativas bloqueadas** |
| Exceções | **Registrar retirada manualmente** (motivo obrigatório; marque *Exceção* para liberar acima do limite) ou **↺ estornar** a última retirada de alguém |
| Depois | **Encerrar → Exportar (CSV)**: uma linha por retirada, com nº da retirada, horário e método. Abre no Excel |

**Como funciona no totem:**
1. A pessoa olha para a câmera e o app a reconhece.
2. **Já atingiu o limite?** A tela fica **vermelha, “Limite atingido”** (ex.: “Você já retirou 2 de 2”) e a tentativa vai para a lista de bloqueios.
3. Se ainda tem direito, o app pede para **virar o rosto para um lado sorteado** e voltar (prova de vida, que barra foto impressa ou na tela).
4. Tela **verde, “Brinde liberado!”**, com “Retirada 1 de 2 · ainda pode retirar 1”.
5. Se a pessoa continuar parada na frente, o **tempo mínimo entre retiradas** (padrão: 1 minuto) impede contar de novo sem querer.

Quem não tem cadastro facial (ou não quis cadastrar) retira com a organização, pelo **registro manual** no painel do evento. Ele segue **o mesmo limite**, e o motivo fica na auditoria.

**Cadastro de todo mundo rápido:** em *Pessoas → + Cadastrar*, deixe marcado “Depois de salvar, já abrir o cadastro do próximo”. Digite o nome completo, toque em **Capturar** (3 segundos) e o formulário já volta limpo para o próximo colaborador. O topo mostra quantos já têm facial.

### Mais de um totem
Cada aparelho tem os próprios dados. Para usar 2 ou mais aparelhos com os mesmos cadastros:
1. No aparelho principal: **Mais → Backup → Salvar backup**.
2. No outro aparelho: abra o link e, na primeira tela, toque em **Restaurar de um backup** (use a senha do backup).
3. No fim do evento, exporte o CSV de **cada** aparelho e junte no Excel.

> ⚠️ O limite é controlado **por aparelho**. Com 2 totens, uma pessoa poderia pegar o limite em cada um. Para o limite valer de verdade, use **um totem só** por evento (ou um aparelho por fila, cada um com a sua lista de pessoas).

> Para eventos pequenos e médios, **um totem só** é o mais simples.

## 4. Segurança e LGPD

- **Nenhuma foto é guardada.** Do rosto fica só um código de 128 números.
- O código é **criptografado (AES-256-GCM)**. A chave só abre com a senha do administrador (**PBKDF2-SHA256, 310 mil iterações**). Errou a senha 5 vezes, a espera fica cada vez maior.
- **Nada sai do aparelho.** O site no GitHub só entrega o programa; dados não são enviados para lugar nenhum (dá para conferir: funciona em modo avião).
- **Prova de vida** com direção sorteada e reconfirmação da pessoa no final.
- O painel **bloqueia sozinho** após alguns minutos sem uso; sair do totem exige a senha.
- O **backup** é um arquivo criptografado que só abre com a senha.
- **Auditoria** de tudo (Mais → Auditoria), inclusive tentativas de fraude e senhas erradas.
- **Política de segurança de conteúdo (CSP)** bloqueia scripts de fora e qualquer envio de dados para outros sites.
- **LGPD:** biometria é dado sensível (art. 5º, II). O sistema registra o consentimento (art. 11, I), permite revogar e apagar na hora (art. 8º, §5º; art. 18) e apaga a biometria de quem é desligado. O registro manual pela organização é a alternativa sem prejuízo para quem não quiser o facial. **Valide o termo com o Jurídico/DPO antes de usar.**

## 5. Cuidados importantes

- **Não limpe os dados do navegador** nem use aba anônima nesse aparelho: isso apaga tudo. Faça **backup** sempre que cadastrar gente nova.
- Use um aparelho **só para isso**, com bloqueio de tela.
- A prova de vida **não é certificada**: um vídeo da pessoa girando o rosto poderia enganar. Para eventos internos o risco é baixo; para catraca ou área restrita, use equipamento próprio.
- Aparelhos muito antigos podem ficar lentos. Em **Ajustes**, mantenha o detector **Rápido**.

## 6. Problemas comuns

| Sintoma | Solução |
|---|---|
| “Câmera indisponível” | Permita a câmera para o site (cadeado ao lado do endereço → Permissões) e recarregue |
| Muitos “Não reconhecemos você” | Iluminação. Refaça o cadastro no local do evento, ou em Ajustes aumente a rigidez para 0,52–0,55 |
| Confunde pessoas | Em Ajustes, diminua a rigidez para 0,45 |
| “Você virou para o outro lado” sempre | Em Ajustes, marque “Inverter direção do desafio” |
| Lento | Ajustes → Detector **Rápido**; feche outros apps |
| Atualizei o site e não mudou | Feche e abra o app duas vezes (o app guarda a versão antiga até a nova baixar) |

## 7. Para desenvolvedores

- Site 100% estático (HTML/CSS/JS, sem build). Testar no PC: `python -m http.server 8000` na pasta e abrir `http://localhost:8000`.
- `js/armazenamento.js`: IndexedDB + WebCrypto (cofre de chaves, biometria cifrada, backup cifrado).
- `js/facial.js`: face-api.js (TensorFlow.js), qualidade, giro da cabeça, galeria.
- `js/totem.js`: máquina de estados do check-in e prova de vida.
- `js/app.js`: telas. `sw.js`: cache offline. **Ao publicar mudanças, aumente `VERSAO` no `sw.js`.**
- Licenças de terceiros: `docs/LICENCAS.md`.
