/**
 * evaluation/ordem-aceita.js — a ORDEM que o tutor do especialista aceita.
 *
 * 2026-12-12 (Emenda 6): até aqui o instrumento comparava o caminho do robô com
 * UMA linearização do caminho do especialista, a ordem em que ele demonstrou os
 * passos. Só que o `.brd` declara, em `<EdgesGroups>`, quais passos têm ordem
 * obrigatória e quais não têm, e o tutor por rastreamento de exemplo ACEITA
 * qualquer ordem que respeite essa declaração. Medido nos nove pacotes: todos
 * declaram grupos, e no 8.12 o grafo inteiro é `ordered="false"`.
 *
 * Consequência medida com o próprio gabarito: percorrido em outra ordem que o
 * tutor dele aceita, o caminho do especialista tirava em Q3a cerca de 66% no
 * 8.12, 79% no 7.15, 75% no 6.27 e 77% no 7.12. Um instrumento que reprova o
 * gabarito por ele ter sido digitado em outra ordem válida mede a ordem da
 * demonstração, não o caminho.
 *
 * A semântica usada aqui é a da documentação do CTAT
 * (github.com/CMUCTAT/CTAT/wiki/Example-tracing-Tutors, "Ordering Constraints"):
 *   - grupo ORDENADO: os passos têm de ser feitos na ordem em que aparecem no
 *     grafo, do estado inicial em direção ao done;
 *   - grupo NÃO ORDENADO: os passos podem ser feitos em qualquer ordem;
 *   - grupos podem ser aninhados; o nível de topo é ele mesmo um grupo, e todo
 *     passo fora de um grupo explícito pertence a ele;
 *   - grupo REENTRÁVEL: o aluno pode sair do grupo e voltar depois.
 *
 * A documentação não descreve o caso de um grupo ordenado dentro de um não
 * ordenado. A leitura adotada, e DECLARADA, é a do menor grupo comum: dois passos
 * têm ordem obrigatória entre si se e somente se o menor grupo que contém os dois
 * é ordenado. Com todos os grupos reentráveis (464 de 464 no corpus) isso é
 * exatamente "ordem dentro do subgrupo, intercalação livre com os irmãos". Se
 * algum dia aparecer um grupo NÃO reentrável, esta leitura fica mais permissiva
 * que o tutor (ela deixaria intercalar), e `precedenciaDoCaminho` avisa.
 *
 * BARREIRAS DE VISIBILIDADE. Os grupos não são a única coisa que impõe ordem: a
 * tela também impõe. No 7.15 o topo é não ordenado, mas a tabela aparece UMA
 * LINHA POR VEZ: o aluno aperta "próximo", o tutor esconde a linha feita e revela
 * a seguinte (24 ações de tutor `addClass`/`removeClass hidden` no caminho de um
 * problema). Os campos da linha 3 nem existem na tela enquanto a linha 2 está
 * aberta, e os da linha 2 somem quando ela fecha. Ler só os grupos creditaria
 * ordens que nenhum aluno consegue executar. Por isso toda ação do TUTOR que
 * muda o que está visível é uma barreira: o que veio antes dela não pode ser
 * feito depois, e o que veio depois não pode ser feito antes. É a leitura
 * conservadora (uma revelação que não esconde nada talvez deixasse algum campo
 * antigo para depois), e erra para o lado de cobrar ordem, nunca de perdoá-la.
 * Dentro de cada trecho entre barreiras valem os grupos.
 *
 * Tudo aqui é puro, determinístico e sem I/O.
 */

/** Cadeia de grupos de cada aresta: id da aresta → [raiz, …, grupo que a contém]. */
function cadeiasDeGrupo(raiz) {
  const out = new Map();
  (function anda(grupo, acima) {
    const cadeia = [...acima, grupo];
    for (const f of grupo.filhos || []) {
      if (f.aresta != null) out.set(String(f.aresta), cadeia);
      else anda(f, cadeia);
    }
  })(raiz, []);
  return out;
}

/**
 * Relação de precedência obrigatória entre os passos de um caminho.
 *
 * @param {{id:string}[]} caminho  arestas corretas, na ordem da demonstração
 * @param {object|null} grupos     árvore de `<EdgesGroups>` (parseBrd().grupos)
 * @param {{ barreiras?: number[] }} opts índices (no caminho) das ações de tutor
 *   que mudam a visibilidade
 * @returns {{ precede:number[][], declarada:boolean, livre:boolean, naoReentraveis:number, barreiras:number }}
 *   `precede[j]` = índices (no caminho) que têm de vir ANTES de j, com fecho
 *   transitivo. Sem `<EdgesGroups>` no arquivo vale o padrão do CTAT: tudo
 *   ordenado.
 */
export function precedenciaDoCaminho(caminho, grupos, opts = {}) {
  const n = caminho.length;
  const antes = Array.from({ length: n }, () => new Set());
  const barreiras = [...new Set(opts.barreiras || [])].filter((b) => b >= 0 && b < n);
  let naoReentraveis = 0;
  if (!grupos) {
    for (let j = 0; j < n; j++) for (let i = 0; i < j; i++) antes[j].add(i);
    return {
      precede: antes.map((s) => [...s]),
      declarada: false,
      livre: false,
      naoReentraveis,
      barreiras: barreiras.length,
    };
  }
  (function conta(g) {
    for (const f of g.filhos || []) {
      if (f.aresta != null) continue;
      if (f.reentravel === false) naoReentraveis++;
      conta(f);
    }
  })(grupos);
  const cadeias = cadeiasDeGrupo(grupos);
  const cadeiaDe = (e) => cadeias.get(String(e.id)) || [grupos];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ci = cadeiaDe(caminho[i]);
      const cj = cadeiaDe(caminho[j]);
      let comum = grupos;
      for (let d = 0; d < Math.min(ci.length, cj.length) && ci[d] === cj[d]; d++) comum = ci[d];
      if (comum.ordenado) antes[j].add(i);
    }
  }
  // Barreiras: a própria barreira fica entre o que veio antes e o que veio
  // depois dela, e os dois lados ficam ordenados entre si.
  if (barreiras.length) {
    const ehBarreira = new Array(n).fill(false);
    for (const b of barreiras) ehBarreira[b] = true;
    const trecho = new Array(n);
    let t = 0;
    for (let i = 0; i < n; i++) {
      if (ehBarreira[i]) t++;
      trecho[i] = t;
      if (ehBarreira[i]) t++;
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < j; i++) if (trecho[i] < trecho[j]) antes[j].add(i);
  }
  // Fecho transitivo. A ordem da demonstração é uma extensão linear da relação
  // (toda restrição aponta de um índice menor para um maior), então uma passada
  // em ordem crescente basta.
  for (let j = 0; j < n; j++) {
    for (const k of [...antes[j]]) for (const x of antes[k]) antes[j].add(x);
  }
  let livre = false;
  for (let j = 0; j < n && !livre; j++) if (antes[j].size < j) livre = true;
  return {
    precede: antes.map((s) => [...s].sort((a, b) => a - b)),
    declarada: true,
    livre,
    naoReentraveis,
    barreiras: barreiras.length,
  };
}

/** Restringe a relação a um subconjunto de índices e renumera de 0 a k-1. */
export function restringirPrecedencia(precede, indices) {
  const novo = new Map(indices.map((idx, pos) => [idx, pos]));
  return indices.map((idx) =>
    (precede[idx] || []).filter((p) => novo.has(p)).map((p) => novo.get(p))
  );
}

/** Há algum par de passos sem ordem obrigatória entre si? */
export function temParLivre(precede) {
  for (let j = 0; j < precede.length; j++) if ((precede[j] || []).length < j) return true;
  return false;
}

/** Maior subsequência comum entre duas listas de rótulos. */
export function lcsDeRotulos(a, b) {
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const curr = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    prev = curr;
  }
  return prev[b.length];
}

function intersecaoDeMulticonjuntos(a, b) {
  const disp = new Map();
  for (const v of b) disp.set(v, (disp.get(v) || 0) + 1);
  let c = 0;
  for (const v of a) {
    const r = disp.get(v) || 0;
    if (r) {
      c++;
      disp.set(v, r - 1);
    }
  }
  return c;
}

/**
 * Maior número de passos do especialista que cabem no caminho do robô em ALGUMA
 * ordem que o tutor do especialista aceita.
 *
 * Formalmente: o maior conjunto de pares (passo do especialista ↔ passo do robô)
 * com o mesmo rótulo, um-para-um, tal que a ordem em que o robô os executa não
 * contraria nenhuma precedência obrigatória. Um conjunto assim sempre se estende
 * a uma ordem completa aceita (a relação é fechada por transitividade), então o
 * resultado é o máximo, sobre todas as ordens aceitas L, de LCS(L, robô). Quando
 * a ordem é total isso é o LCS de sempre; quando nada tem ordem é a interseção de
 * multiconjuntos.
 *
 * Dois algoritmos EXATOS, escolhidos pelo formato do problema (o teste compara
 * cada um com a força bruta sobre todas as ordens aceitas):
 *
 *   - por IDEAIS: percorre o caminho do robô guardando, para cada ideal (os
 *     passos já casados mais tudo que tem de vir antes deles), o melhor número
 *     de casamentos. Rápido quando há poucos ideais: caminhos curtos ou muito
 *     ordenados.
 *   - pelos NÃO MÍNIMOS: escolhe primeiro onde casa cada passo que tem algum
 *     antecessor obrigatório; isso fixa, para cada passo sem antecessor, até
 *     onde ele ainda pode ser casado (antes do primeiro sucessor dele que foi
 *     casado), e o resto é um emparelhamento por rótulo com prazo, resolvido de
 *     forma ótima do prazo mais curto para o mais longo. Rápido quando poucos
 *     passos têm antecessor, que é o caso do 7.15: 37 passos em seis blocos
 *     independentes de "cinco campos em qualquer ordem, depois o resultado",
 *     onde os ideais passam de 40 milhões.
 *
 * Se nenhum dos dois couber no limite, devolve um PISO declarado (`exato:
 * false`), nunca um número inventado. Não aconteceu no corpus.
 *
 * @param {string[]} rotulosE  rótulos dos passos do especialista
 * @param {number[][]} precede relação sobre esses passos (precede[j] = antecessores de j)
 * @param {string[]} rotulosR  rótulos dos passos do robô, na ordem dele
 * @param {{ metodo?: "ideais"|"nao-minimos", limiteDeEstados?: number, limiteDeEscolhas?: number }} opts
 * @returns {{ casados:number, exato:boolean, metodo:string }}
 */
export function casamentoNaOrdemAceita(rotulosE, precede, rotulosR, opts = {}) {
  const n = rotulosE.length;
  if (!n || !rotulosR.length) return { casados: 0, exato: true, metodo: "vazio" };
  const limiteDeEstados = opts.limiteDeEstados ?? 400000;
  const limiteDeEscolhas = opts.limiteDeEscolhas ?? 300000;

  let pares = 0;
  for (let j = 0; j < n; j++) pares += (precede[j] || []).length;
  if (!opts.metodo && pares === (n * (n - 1)) / 2) {
    return { casados: lcsDeRotulos(rotulosE, rotulosR), exato: true, metodo: "ordem-total" };
  }
  if (!opts.metodo && pares === 0) {
    return {
      casados: intersecaoDeMulticonjuntos(rotulosE, rotulosR),
      exato: true,
      metodo: "sem-ordem",
    };
  }

  const tentativas =
    opts.metodo === "ideais"
      ? [porIdeais]
      : opts.metodo === "nao-minimos"
        ? [porNaoMinimos]
        : n <= 16
          ? [porIdeais, porNaoMinimos]
          : [porNaoMinimos, porIdeais];
  for (const tenta of tentativas) {
    const r = tenta(rotulosE, precede, rotulosR, { limiteDeEstados, limiteDeEscolhas });
    if (r) return r;
  }
  // A ordem da demonstração é uma das ordens aceitas, então o LCS com ela é piso.
  return { casados: lcsDeRotulos(rotulosE, rotulosR), exato: false, metodo: "piso" };
}

/** Exato por ideais; devolve `null` se passar do limite de estados. */
function porIdeais(rotulosE, precede, rotulosR, { limiteDeEstados }) {
  const n = rotulosE.length;
  const bit = (i) => 1n << BigInt(i);
  const antes = new Array(n).fill(0n);
  const depois = new Array(n).fill(0n);
  for (let j = 0; j < n; j++) {
    for (const i of precede[j] || []) {
      antes[j] |= bit(i);
      depois[i] |= bit(j);
    }
  }
  // Passos gêmeos (mesmo rótulo, mesmos antecessores, mesmos sucessores) são
  // intercambiáveis: usa-se sempre o de menor índice ainda livre.
  const classes = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${rotulosE[i]}\u0000${antes[i]}\u0000${depois[i]}`;
    if (!classes.has(k)) classes.set(k, { rotulo: rotulosE[i], membros: [] });
    classes.get(k).membros.push(i);
  }
  const porRotulo = new Map();
  for (const c of classes.values()) {
    if (!porRotulo.has(c.rotulo)) porRotulo.set(c.rotulo, []);
    porRotulo.get(c.rotulo).push(c.membros);
  }

  const estados = new Map([[0n, 0]]);
  for (const r of rotulosR) {
    const candidatas = porRotulo.get(r);
    if (!candidatas) continue;
    const novos = [];
    for (const [ideal, qtd] of estados) {
      for (const membros of candidatas) {
        const x = membros.find((m) => (ideal & bit(m)) === 0n);
        if (x === undefined) continue;
        novos.push([ideal | antes[x] | bit(x), qtd + 1]);
      }
    }
    for (const [ideal, qtd] of novos) {
      if ((estados.get(ideal) ?? -1) < qtd) estados.set(ideal, qtd);
    }
    if (estados.size > limiteDeEstados) return null;
  }
  let melhor = 0;
  for (const v of estados.values()) if (v > melhor) melhor = v;
  return { casados: melhor, exato: true, metodo: "ideais" };
}

/** Exato pelos não mínimos; devolve `null` se as escolhas passarem do limite. */
function porNaoMinimos(rotulosE, precede, rotulosR, { limiteDeEscolhas }) {
  const n = rotulosE.length;
  const posicoes = new Map(); // rótulo → posições no caminho do robô, crescentes
  rotulosR.forEach((r, p) => {
    if (!posicoes.has(r)) posicoes.set(r, []);
    posicoes.get(r).push(p);
  });
  const naoMinimos = [];
  const minimos = [];
  for (let j = 0; j < n; j++) ((precede[j] || []).length ? naoMinimos : minimos).push(j);

  let escolhas = 1;
  for (const h of naoMinimos) {
    escolhas *= (posicoes.get(rotulosE[h]) || []).length + 1;
    if (escolhas > limiteDeEscolhas) return null;
  }

  // sucessores de cada passo sem antecessor (todos não mínimos, por definição)
  const sucessores = new Map(minimos.map((m) => [m, []]));
  for (const h of naoMinimos) {
    for (const a of precede[h]) if (sucessores.has(a)) sucessores.get(a).push(h);
  }
  const minimosPorRotulo = new Map();
  for (const m of minimos) {
    if (!minimosPorRotulo.has(rotulosE[m])) minimosPorRotulo.set(rotulosE[m], []);
    minimosPorRotulo.get(rotulosE[m]).push(m);
  }
  // teto trivial: por rótulo, não dá para casar mais do que há dos dois lados
  const contE = new Map();
  for (const r of rotulosE) contE.set(r, (contE.get(r) || 0) + 1);
  let teto = 0;
  for (const [r, q] of contE) teto += Math.min(q, (posicoes.get(r) || []).length);

  const posDe = new Array(n).fill(-1);
  const usada = new Array(rotulosR.length).fill(false);
  let melhor = 0;

  // Dadas as posições dos não mínimos, casa os mínimos: cada um tem prazo (antes
  // do primeiro sucessor casado) e só serve posição com o rótulo dele. Do prazo
  // mais curto para o mais longo, cada um fica com a menor posição livre; como
  // todas as janelas começam no início do caminho, isso é ótimo.
  const casarMinimos = () => {
    let total = 0;
    for (const [rotulo, membros] of minimosPorRotulo) {
      const livres = (posicoes.get(rotulo) || []).filter((p) => !usada[p]);
      if (!livres.length) continue;
      const prazos = membros
        .map((m) => {
          let prazo = Infinity;
          for (const h of sucessores.get(m))
            if (posDe[h] >= 0 && posDe[h] < prazo) prazo = posDe[h];
          return prazo;
        })
        .sort((a, b) => a - b);
      let usados = 0;
      for (const prazo of prazos) {
        if (usados < livres.length && livres[usados] < prazo) usados++;
      }
      total += usados;
    }
    return total;
  };

  const desce = (k, casadosAteAqui) => {
    if (melhor === teto) return;
    if (k === naoMinimos.length) {
      const total = casadosAteAqui + casarMinimos();
      if (total > melhor) melhor = total;
      return;
    }
    const h = naoMinimos[k];
    // tem de vir depois de todo antecessor não mínimo que já foi casado
    let piso = -1;
    for (const a of precede[h]) if (posDe[a] > piso) piso = posDe[a];
    for (const p of posicoes.get(rotulosE[h]) || []) {
      if (p <= piso || usada[p]) continue;
      posDe[h] = p;
      usada[p] = true;
      desce(k + 1, casadosAteAqui + 1);
      usada[p] = false;
      posDe[h] = -1;
    }
    desce(k + 1, casadosAteAqui); // ou não casa este
  };
  desce(0, 0);
  return { casados: melhor, exato: true, metodo: "nao-minimos" };
}

/**
 * Uma ordem aceita, sorteada. Serve aos testes-oráculo e às auditorias: é assim
 * que se fabrica "o gabarito percorrido em outra ordem que o tutor aceita".
 * A cada passo sorteia uniformemente entre os que já podem ser feitos.
 *
 * @param {number[][]} precede
 * @param {() => number} rnd  gerador em [0,1), semeado por quem chama
 * @returns {number[]} permutação dos índices
 */
export function ordemAceitaSorteada(precede, rnd) {
  const n = precede.length;
  const feito = new Array(n).fill(false);
  const out = [];
  while (out.length < n) {
    const prontos = [];
    for (let j = 0; j < n; j++) {
      if (!feito[j] && (precede[j] || []).every((a) => feito[a])) prontos.push(j);
    }
    const j = prontos[Math.floor(rnd() * prontos.length)];
    feito[j] = true;
    out.push(j);
  }
  return out;
}
