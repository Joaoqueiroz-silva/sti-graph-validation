/**
 * misconception-anchoring.js — decide em QUAL passo cada misconception é ancorada.
 *
 * Resolve a fragilidade F1 da metodologia de validação
 * (backend/evaluation/validacao_ctat_2026/METODOLOGIA.md §1.1): "ancoragem misconception↔passo por
 * índice inteiro (`stepIdx = t.step − 1`); 3a e 3b são chamadas LLM independentes
 * → scaffold pode pousar no passo errado".
 *
 * O problema, concretamente: o caminho de solução vem do agente 3a e os erros vêm
 * do agente 3b. Cada um numera os próprios passos. Grudar o erro no passo pelo
 * número cru assume que o "passo 3" de um é o "passo 3" do outro, e nada garante
 * isso. Quando o erro nem traz número, cai no passo 1 por padrão.
 *
 * Por que isso não é detalhe: no CTAT um erro não é um valor, é o par
 * (valor, estado). No 01watermelon, digitar `4` é a resposta CERTA no passo do
 * denominador e é ERRO no passo do numerador. Um erro ancorado no passo errado
 * faz o tutor acusar de errada uma resposta correta.
 *
 * A chave de reconciliação é o COMPONENTE DE CONHECIMENTO. Os dois agentes
 * recebem a mesma lista de KCs no Envelope A, e os dois a devolvem: o 3a em
 * `kcUsed` de cada passo, o 3b em `kcUsed` de cada bloco de diagnóstico. Casar
 * por KC é casar por conteúdo, não por posição.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * RESULTADO DO A/B (22/08/2026, pacote 8.12, mesmos traces, duas compilações):
 * a ancoragem por KC **PIOROU** o posicionamento, de 25,0% para 11,1%. O padrão
 * `conteudo` fica disponível, mas NÃO é o default.
 *
 * A causa é falta de poder discriminante da chave: de 356 ancoragens, apenas 13
 * tiveram KC casando com um único passo. Nas outras 248 o mesmo KC cobria vários
 * passos (os caminhos têm 5 a 8 passos e só 3 ou 4 KCs distintos, porque o agente
 * reutiliza o mesmo KC em passos seguidos), e aí quem decidia era o desempate —
 * que afasta o erro do índice declarado sem ganhar informação. O índice cru é, na
 * prática, o melhor estimador disponível: os dois agentes numeram na ordem
 * natural do problema, então as numerações já são mais correlacionadas do que a
 * leitura de código sugeria.
 *
 * O que SOBREVIVEU do experimento é a REJEIÇÃO: sob ancoragem por índice ela
 * levou o posicionamento de 25,0% para 27,8% custando 1,1 ponto de cobertura, e
 * removeu 39 erros que eram, na verdade, a resposta certa do passo. Esse é um
 * defeito real de tutor, não de medida, e por isso vem ligada por padrão.
 *
 * F1 continua real (o posicionamento é baixo), mas a causa NÃO é uma
 * incompatibilidade de numeração reconciliável. É diferença genuína de
 * decomposição entre o robô e o especialista.
 */

/** Normaliza um identificador de KC para comparação tolerante a caixa e traço. */
function chaveKc(v) {
  return String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

/** Valor comparável de resposta, para detectar erro que na verdade é a resposta certa. */
function chaveValor(v) {
  return String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

/**
 * Ancora cada misconception em um passo, por conteúdo quando possível.
 *
 * Ordem de decisão, declarada e auditável:
 *   1. `kc`         — o KC do erro casa com o KC de exatamente um passo;
 *   2. `kc+indice`  — casa com vários passos; desempata pelo índice declarado;
 *   3. `indice`     — sem KC utilizável, usa o índice declarado se estiver na faixa;
 *   4. `clamp`      — índice fora da faixa, prende no último passo.
 *
 * Cada decisão fica registrada em `diagnostico.porFonte`, para que o relatório
 * possa dizer quanto da ancoragem foi por conteúdo e quanto foi por posição.
 *
 * REJEIÇÃO: se o valor errado for igual à resposta esperada do passo em que ele
 * cairia, o erro é descartado e contado. Compilar isso produziria um tutor que
 * recusa a resposta correta do aluno.
 *
 * @param {Array<{index?:number, kc?:string, result?:string}>} steps  passos do 3a
 * @param {Array<{step?:number, id?:string, kc?:string, wrongAnswer?:string}>} misconceptions  erros do 3b
 * @param {{modo?: "indice"|"conteudo", rejeitarIgualAResposta?: boolean}} opts
 *        `modo` default `indice` (medido como melhor); `conteudo` fica para
 *        reanálise. `rejeitarIgualAResposta` default true.
 */
export function ancorarMisconceptions(steps = [], misconceptions = [], opts = {}) {
  const modo = opts.modo === "conteudo" ? "conteudo" : "indice";
  const rejeitar = opts.rejeitarIgualAResposta !== false;
  const n = steps.length;
  const porPasso = {};
  const diagnostico = {
    modo,
    total: misconceptions.length,
    porFonte: { kc: 0, "kc+indice": 0, indice: 0, clamp: 0 },
    rejeitadasIgualAResposta: 0,
    detalhes: [],
  };
  if (n === 0) return { porPasso, diagnostico };

  // KC → índices de passo que o declaram.
  const passosPorKc = new Map();
  steps.forEach((s, i) => {
    const k = chaveKc(s.kc);
    if (!k) return;
    if (!passosPorKc.has(k)) passosPorKc.set(k, []);
    passosPorKc.get(k).push(i);
  });

  for (const m of misconceptions) {
    const declarado = Number.isFinite(Number(m.step)) ? Math.max(0, Number(m.step) - 1) : null;
    let idx = null;
    let fonte = null;

    if (modo === "conteudo") {
      const candidatos = passosPorKc.get(chaveKc(m.kc)) || [];
      if (candidatos.length === 1) {
        idx = candidatos[0];
        fonte = "kc";
      } else if (candidatos.length > 1) {
        // Desempate: o candidato mais próximo do índice que o 3b declarou. Sem
        // índice declarado, o primeiro, que é o momento em que o KC aparece.
        const alvo = declarado ?? candidatos[0];
        idx = candidatos.reduce((a, b) => (Math.abs(b - alvo) < Math.abs(a - alvo) ? b : a));
        fonte = "kc+indice";
      }
    }

    if (idx === null) {
      if (declarado !== null && declarado < n) {
        idx = declarado;
        fonte = "indice";
      } else {
        idx = Math.min(Math.max(declarado ?? 0, 0), n - 1);
        fonte = "clamp";
      }
    }

    // O erro previsto é, na verdade, a resposta certa daquele passo?
    const esperado = chaveValor(steps[idx]?.result);
    const errado = chaveValor(m.wrongAnswer);
    if (rejeitar && esperado && errado && esperado === errado) {
      diagnostico.rejeitadasIgualAResposta++;
      diagnostico.detalhes.push({
        id: m.id,
        wrongAnswer: m.wrongAnswer,
        passo: idx + 1,
        fonte,
        rejeitada: true,
      });
      continue;
    }

    diagnostico.porFonte[fonte] = (diagnostico.porFonte[fonte] || 0) + 1;
    diagnostico.detalhes.push({
      id: m.id,
      wrongAnswer: m.wrongAnswer,
      passo: idx + 1,
      fonte,
      rejeitada: false,
    });
    (porPasso[idx] ||= []).push(m);
  }

  diagnostico.ancoradas = Object.values(porPasso).reduce((s, a) => s + a.length, 0);
  diagnostico.porConteudo = diagnostico.porFonte.kc + diagnostico.porFonte["kc+indice"];
  return { porPasso, diagnostico };
}
