# Pré-registro — Validação dos Grafos de Comportamento (CTAT × EducaOFF)

> **Status:** rascunho para revisão do pesquisador (João). Pré-registrar **antes** de coletar
> grafos de especialistas humanos adicionais. Evidência do objetivo **OE-A** da dissertação / §5.3
> do artigo. Implementação: `backend/evaluation/` (ver `docs/HANDOFF-VALIDACAO-GRAFOS.md`).

## 1. Pergunta e hipótese

**Pergunta.** Dado uma interface fixa, o grafo de comportamento que os agentes da EducaOFF
autoram **sozinhos** é tão bom quanto o que um especialista autora no CTAT para a mesma interface?

**Hipótese de não-inferioridade (H1).** A semelhança robô↔especialista (RH) não é inferior à
semelhança especialista↔especialista (HH), dentro de uma margem δ pré-registrada:
`média(RH) − média(HH) > −δ`.

A comparação é por **não-inferioridade** (não por igualdade) porque não existe um "grafo certo"
único: dois especialistas competentes divergem entre si. A régua é o próprio desacordo humano (HH).

## 2. Desenho

- **Estímulo fixo:** a interface 6.17 (identificação de frações na reta numérica), 24 questões
  "mass production" sobre a MESMA interface (`backend/evaluation/cases/ctat-6.17/`).
- **Unidade de análise:** o problema (exercício). N = 24 (alvo metodológico ≥20).
- **Condições comparadas por problema:**
  - **B (especialista):** grafo extraído do `.brd` do CTAT.
  - **Robô:** grafo autorado pelos agentes da EducaOFF a partir **apenas** da interface (cego).
- **Pareamento:** quando houver ≥2 `expert*.brd` por interface, computa-se HH (todos os pares
  de especialistas) e RH (robô × cada especialista). Hoje há 1 especialista/interface → só RH.

## 3. As duas salvaguardas (não-negociáveis)

### 3.1 Anti-contaminação — o robô autora CEGO

O `.brd` é dividido por `parse-ctat-brd.js` em dois envelopes disjuntos:

|          | **Envelope A** (→ agentes)                                                                                                           | **Envelope B** (→ só comparação)                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Conteúdo | `problem`, `components[]`, `correctAnswer`, `knowledgeComponents[]`                                                                  | `steps`, `misconceptions` (com `wrongAnswer`), `transitions`, `hints` |
| Origem   | `startNodeMessages` (enunciado), `Selection`s distintas (componentes), inputs corretos (resposta), `productionRule`/`ruleName` (KCs) | arestas corretas / arestas-erro / dicas do especialista               |

Garantia **no código:** funções separadas (`parseBrdToRobotInput` vs `parseBrdToExpertNeutral`);
`author-from-ctat.js` só chama a primeira; `findLeaksInRobotInput()` + teste com **controle
negativo** falham se o Envelope A contiver qualquer campo de B. Validado nos 24 problemas: 0 vazamentos.

### 3.2 Comparação sempre no esquema NEUTRO

Nunca se compara XML (CTAT) com JSON (EducaOFF) diretamente. Ambos passam por `schema.js`
(`normalizeNeutral`/`normalizeEducaoff`) e a comparação ocorre lá (`metrics.js`).

## 4. Ancoragem (como os nós casam) — dissolve a subjetividade do pareamento

- **Passo (step):** chave = `canonAnswer(answer)` ou, na falta, o KC, ou a ordem.
- **Misconception:** chave = `canonAnswer(wrongAnswer)` ← **âncora objetiva primária**.
- **Aresta:** `(chaveDe → chavePara, papel)`; só o backbone correto entra (a estrutura de erro
  é capturada nos nós-misconception, não nas arestas).

`canonAnswer` é uma **âncora semântica**: normaliza frações/decimais para forma reduzida, de modo
que valores conceitualmente iguais casem independentemente da grafia (`0/4`≡`0`, `2/8`≡`1/4`≡`0.25`).
Para inteiros e texto é idêntico a `canon()`. **Pré-registrado:** a âncora é semântica, fixada antes
da coleta humana; sua confiabilidade (κ entre 2 codificadores) será medida quando entrarem grafos
humanos reais.

## 5. Métricas

- **Primária:** `nodeF1` (F1 sobre o conjunto de nós: passos ∪ misconceptions), simétrico → o mesmo
  número serve para pares HH e RH. Secundárias: `edgeF1`, precisão/recall, Jaccard, GED.
- **Secundária (Tarefa 7, fase 2):** **equivalência funcional** — rodar uma bateria de respostas de
  aluno pelos dois grafos (player de example-tracing) e comparar os veredictos (certo/errado/qual
  dica) → concordância (%) + **κ**. É a métrica que mede _comportamento_, robusta à granularidade.

## 6. Inferência

- `nonInferiority(pairs, {margin: δ})` — IC 95% da diferença `média(RH) − média(HH)` por **bootstrap
  de cluster** (reamostra problemas, RNG semeado). Veredito vs δ: `não-inferior` / `superior` /
  `inferior` / `inconclusivo`.
- **Margem δ (pré-registrada):** derivar da **banda HH** (ex.: δ = desvio-padrão das semelhanças HH,
  ou metade da banda) quando houver ≥2 especialistas. Provisório: δ = 0,10.
- **Confiabilidade:** `reliable` exige ≥10 problemas **E** banda HH presente. Sem HH, o veredito é
  **inconclusivo por construção** — o sinal disponível é o F1 RH por problema.

## 7. Tamanho de amostra

N ≥ 20 problemas (o 6.17 já entrega 24). Especialistas: ≥2 grafos `expert*.brd` por interface para
estabelecer a banda HH (recrutamento externo; o código já suporta múltiplos).

## 8. Achados preliminares (transparência — corrida-piloto 2026-06-26, robô cego, N=24)

> Resultados de **uma** corrida (LLM estocástico, sem banda HH) — ilustrativos, não confirmatórios.

- Integridade: 24/24 grafos do robô íntegros. **média(RH) nodeF1 ≈ 0,17** (faixa ~0,00–0,30).
- **Achado metodológico (motiva refino antes da coleta humana):** os grafos "mass production" do
  CTAT contêm **misconceptions mecânicas de interface** — em quase todo problema o especialista lista
  `-1` (clicar no ponto errado da reta) e `-` (campo em branco), que são **artefatos da interação com
  o widget**, não erros conceituais sobre frações. O robô, raciocinando conceitualmente, não os prevê.
  Soma-se a **diferença de granularidade** (≈8 micro-passos de widget no especialista vs ≈4 passos
  conceituais no robô). Parte relevante do F1 baixo é, portanto, **descasamento de representação**,
  não qualidade pedagógica.

### Decisões de análise pré-registradas em resposta ao achado

1. **Classificar misconceptions** em _conceituais_ vs _mecânicas-de-interface_ e reportar o F1 nas
   duas formas (com e sem as mecânicas), declarando a regra **antes** da coleta humana.
2. Tratar a **equivalência funcional (§5)** como a métrica de decisão quando a granularidade divergir,
   já que compara comportamento, não topologia.
3. Só emitir veredito de não-inferioridade **com ≥2 especialistas** (banda HH) — até lá, reportar
   apenas o F1 descritivo por problema.

## 9. Fora de escopo (deste pré-registro)

- Coleta de dados de alunos reais; alterações em produção/Supabase; mudanças no pipeline de geração.

## 10. Materiais

- Código: `backend/evaluation/{parse-ctat-brd,author-from-ctat,run-ctat-eval,simulate-students,schema,metrics,stats}.js`.
- Corpus: `backend/evaluation/cases/ctat-6.17/` (24 `.brd` + `_interface/`).
- Reprodução: `DOTENV_CONFIG_PATH=../.env node -r dotenv/config evaluation/run-ctat-eval.mjs cases/ctat-6.17`.

---

## EMENDA 1 — 2026-07-02 (antes da coleta de dados humanos)

_Pré-registros não se reescrevem em silêncio: esta emenda registra, datada e justificada, a revisão
da métrica primária decidida na análise de 2026-06-28/30 (verificação adversarial + handoff de
metodologia). Nenhum dado de especialista humano foi coletado até aqui — a emenda antecede a coleta._

### E1.1 Métrica primária: `nodeF1` → **completude (recall direcional de misconceptions)**

O F1 simétrico (§6 original) foi rebaixado a **linha auditável**. Motivo: para uma ferramenta
**generativa**, cujo valor é enriquecer a cobertura de erros, a precision pune o candidato por
misconceptions a mais — conflando "extra válido não-catalogado" com "extra errado". É a função de
perda errada para a pergunta do experimento. A primária passa a ser:

- **Completude** = recall direcional (Tversky 1977; α=0, β=1) das misconceptions da referência
  cobertas pelo candidato, por âncora `canonAnswer` (inalterada). Cru e conceitual (§8 mantido).
- **Recall de passos reportado SEPARADO** da completude de misconceptions (falhas independentes;
  um robô pode cobrir todos os erros e perder um passo, e vice-versa).
- **Veredito 2D** = (completude, validade-dos-extras), onde a validade dos extras vem do juiz cego
  cross-family (cada extra julgado individualmente; extra ≠ alucinação por definição — é candidato).
  Canto bom = (alto, alto). Agregação da validade SEMPRE pooled com IC de Wilson sobre o corpus,
  nunca por exercício (n≈3/exercício é ruído).
- **Definição oficial do eixo X** _(fixada 2026-07-02, pós-verificação adversarial)_: a completude
  do veredito 2D é a **CONCEITUAL** (exclui misconceptions mecânicas de interface do denominador),
  idêntica nos dois runners; a crua é reportada ao lado como linha auditável. A âncora de
  misconception é **uma só** em todos os fluxos (`miscKey` em `schema.js`:
  `canonAnswer(wrongAnswer)` com fallback para descrição/id).

### E1.2 Banda HH direcional e margem δ

Recall é assimétrico (recall(Ei→Ej) ≠ recall(Ej→Ei)): a banda humano–humano será computada nas
**duas direções de cada par** de especialistas. A margem δ **será derivada da banda HH direcional**
(ex.: δ = desvio-padrão da banda) quando houver **≥3 especialistas por exercício** (G-theory,
Shavelson & Webb 1991 — com 2 há uma só medida de discordância por direção, insuficiente).
O δ provisório 0,10 segue valendo apenas como placeholder de smoke test; **o δ definitivo será
fixado a partir da banda HH ANTES de qualquer veredito confirmatório**.

### E1.3 Gate estrutural prévio (Nível 1)

Antes de qualquer comparação, cada grafo do robô passa pelo detector de alucinação estrutural
(`graph-hallucination.js`): sinais DUROS (ciclo patológico, nó inalcançável, beco sem saída,
scaffold/aresta órfã, backbone cíclico) **barram o grafo** — grafo barrado conta como falha do
robô no exercício, não é silenciosamente excluído. Sinais MOLES (over-branching, self-loop,
aresta paralela, misconception sem scaffold) são reportados como `hallucination_score`.

### E1.4 O que NÃO muda

Anti-contaminação (Envelopes A/B; teste de leak), âncora `canonAnswer`, corpus 6.17, a regra
conceitual-vs-mecânica (§8/1), o bootstrap de cluster semeado e a equivalência funcional (§5 —
que ganha a inclusão de traços _stutter-insensitive_ como sub-métrica, colapsando nós no-op antes
de medir inclusão, para não medir granularidade).

---

## EMENDA 2 — 2026-07-10 (pós-parecer interno, antes da coleta humana)

### E2.1 Cronologia completa das decisões (blindagem do pré-registro)

| Data          | Evento                                                                                  | Natureza                                                        |
| ------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 2026-06-26    | Pré-registro original (F1 primário, δ provisório 0,10)                                  | pré-dados                                                       |
| 2026-06-27    | Âncora semântica `canonAnswer` fixada; equivalência funcional definida                  | pré-dados humanos                                               |
| 2026-07-02    | EMENDA 1: primária F1 → completude direcional; veredito 2D; banda HH direcional         | antes da campanha 1 oficial                                     |
| 2026-07-02    | Campanha 1 executada (3 réplicas eval + 3 juiz)                                         | coleta automatizada                                             |
| 2026-07-08/09 | Campanha 2 multimodelo (4 braços × 6 corridas, juiz neutro único)                       | coleta automatizada                                             |
| 2026-07-10    | EMENDA 2 (esta): correção de Holm adotada; distratores difíceis; guarda de equivalência | pós-parecer, ANTES de qualquer coleta com especialistas humanos |

Nenhum dado de especialista humano (banda HH) ou de anotador humano (kappa do juiz)
foi coletado até a data desta emenda.

### E2.2 Correção para comparações múltiplas (adotada a partir da campanha 2)

Toda família de comparações pareadas entre braços de modelo é corrigida por
Holm (step-down) sobre p-valores bootstrap bicaudais, com α=0,05. Reanálise da
campanha 2 sob esta regra: sobrevivem apenas as três inferioridades do braço
DeepSeek (passos, F1 estrutural e F1 conceitual, todas p-Holm=0,0105); a melhora
de inclusão de traços do braço Sonnet 5, significativa sem correção (p=0,003),
não sobrevive (p-Holm=0,054) e passa a ser reportada como sugestiva.

### E2.3 Controles negativos endurecidos e guarda de equivalência

Aos dois distratores originais somam-se dois DIFÍCEIS por exercício: a forma
não-canônica da resposta correta (ex.: 6/8 quando a resposta é 3/4) e o valor
impossível no contexto (fração negativa de grandeza física). Auditoria de
2026-07-10 (juiz Mistral, 24 exercícios): correta 0/24 aprovados, absurdo 0/24,
impossível 1/24, e **equivalente 24/24 aprovados (falha total na fronteira
fina)**. Verificação retrospectiva: a falha não contaminou as campanhas (dos 669
excedentes julgados, 6 eram equivalentes à resposta correta e nenhum foi
aprovado). Mitigação por construção: guarda determinística pela âncora semântica
(candidato com a mesma âncora da resposta correta → "na_verdade_correta", sem
consultar o LLM), coberta por teste. O relatório de validade do juiz passa a
reportar a taxa de rejeição dos quatro distratores por rodada.

### E2.4 Pacote de anotação humana congelado

O conjunto de 370 itens únicos para a anotação humana (kappa juiz-humano) foi
gerado e congelado nesta data a partir dos julgamentos das duas campanhas,
embaralhado com semente fixa (20260710) e deduplicado por âncora; o anotador
não tem acesso aos vereditos do juiz antes de concluir (`anotacao-humana/` no
repositório do experimento).

### E2.5 Estatuto exploratório versus confirmatório (esclarecimento de cronologia)

Para eliminar ambiguidade apontada em revisão: a troca da métrica primária
(F1 → completude, Emenda 1) foi decidida APÓS corridas exploratórias de junho de
2026 (nas quais resultados de agentes já haviam sido observados) e ANTES das
campanhas confirmatórias de julho. As campanhas 1 e 2 são confirmatórias sob a
métrica vigente; a escolha da métrica, porém, não foi cega aos dados
exploratórios, e o relatório declara isso textualmente (Seção 3.8). A única
decisão integralmente cega remanescente é o teste de não-inferioridade, cuja
margem será derivada da banda interespecialistas ainda não coletada.

### E2.6 Equivalência entre juízes candidatos

Bancada de 2026-07-10 (45 itens estratificados, semente 77): κ de Cohen par a
par entre Mistral Large, Mistral Medium e Qwen3.7-plus entre 0,644 e 0,700
(concordância substancial), com taxas de aprovação de 67 a 69%. A escolha do
juiz por latência/custo não introduz viés de veredito detectável na amostra.
Dados em `resultados/bancada-juizes-2026-07-10/` no repositório.

---

## EMENDA 3 — 2026-08-21 (reconstrução do instrumento, antes de campanha confirmatória)

_Pré-registros não se reescrevem em silêncio. Esta emenda registra, datada e justificada, a
reconstrução do instrumento de medida após uma auditoria que encontrou o próprio instrumento
defeituoso. Nenhum dado de especialista humano (banda HH) e nenhum dado de anotador humano
(kappa do juiz) foi coletado até aqui; a emenda antecede a coleta._

### E3.1 O que a auditoria encontrou

O módulo `backend/evaluation/validacao_ctat_2026` foi auditado em 21/08/2026 com um
teste-oráculo: um robô cujo grafo é cópia do grafo do especialista deve tirar nota máxima, e
um robô que não prevê erro nenhum não pode tirar nota máxima. **O instrumento reprovava nos
dois casos.** Com robô-cópia dava Q1 = falso, Q3b = 0,00 e Q4 = 0,00; com robô-vazio dava
Q3b = 1,00, Q3c = 1,00 e Q4 = 1,00. Três das sete métricas andavam ao contrário da qualidade.

As causas eram independentes e cada uma de uma linha:

|     | causa                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------- |
| Q1  | testava `audit.fatal`, campo que `auditBehaviorGraph` não devolve; `undefined === false` reprovava todo grafo         |
| Q3b | o parser gravava `stepKey: null` em toda misconception do especialista, então o mapa de estados nunca resolvia        |
| Q3c | lia `expertNeutral.hints`, que nunca existiu (o parser guardava em `hintsPerCorrectStep`), e o robô nem tinha o campo |
| Q4  | lia `feedback` no esquema neutro, e o normalizador descartava esse campo                                              |

Além disso: o teste de não-inferioridade comparava com a constante 1,0 em vez de com uma
banda humano-humano; o bootstrap usava `Math.random()` sem semente e sem cluster; não havia
correção de Holm; o juiz de Q5 recebia só os extras do robô, sem itens do especialista e sem
distratores, o que anulava cegamento e controle negativo; e o executor não carregava as
variáveis de ambiente, de modo que uma campanha inteira podia rodar sem chave de API e
gravar resultado vazio com números plausíveis.

### E3.2 Correções adotadas

Todas implementadas e travadas por teste (`__tests__/oraculo.test.mjs`,
`__tests__/inferencia.test.mjs`, `__tests__/juiz.test.mjs`). O protocolo de análise
congelado está em `backend/evaluation/validacao_ctat_2026/PROTOCOLO.md`.

1. **Âncora de posição.** O Envelope B passa a ancorar cada aresta de erro e cada dica no
   estado de origem (`sourceID`) do `.brd`. É o que torna "erro no lugar certo" mensurável.
2. **Nenhuma métrica pontua por vacuidade.** Caso não-mensurável devolve `null`, sai do
   denominador e o motivo é reportado. Antes, `R.size === 0 ? 1.0` fazia um pacote sem ramo
   de erro produzir cobertura 100% em todos os problemas.
3. **Três estados por problema:** `ok`, `inapto` (o corpus não permite medir, com motivo) e
   `falha` (conta contra o braço). Nada mais sai do denominador em silêncio (reafirma E1.3).
4. **Réplicas.** k corridas por problema, mediana como valor do problema, variância
   intra-item reportada, e a união das k reportada ao lado. O `skip3c` da produção é
   desligado na medição, porque fazia os braços diferirem em dicas por um caminho que não é
   o modelo.
5. **Contaminação de braço.** Cada réplica zera e lê os sinais de `fallback_emergency`;
   réplica contaminada é marcada e sai da atribuição do braço.
6. **Inferência.** Bootstrap de cluster semeado (mulberry32, semente 42, 10.000 iterações),
   IC unilateral declarado, Holm sobre a família de comparações entre braços, taxas do juiz
   pooled com Wilson.
7. **δ deixa de ser fixado em código.** O executor **recusa** emitir veredito de
   não-inferioridade enquanto não houver banda HH, devolvendo `inconclusivo_sem_banda_hh`.
   Isso é a aplicação literal de §6 e E1.2, que a implementação anterior violava.
8. **Juiz cego de verdade.** Extras do robô + erros conceituais do especialista + quatro
   distratores (resposta certa, forma equivalente, absurdo, impossível), embaralhados com
   semente, mais a guarda determinística por âncora de E2.3. A taxa de rejeição dos
   distratores passa a ser publicada em toda rodada como evidência de validade.

### E3.3 Contexto de interface no juiz (decisão nova, com o dado que a motivou)

Medido em 21/08/2026 no pacote 8.12: o juiz **sem** contexto de interface reprovou 3 dos 4
erros conceituais do próprio especialista, com justificativas que não são pedagógicas mas de
falta de informação ("o símbolo '_' não representa um valor numérico"; "não há relação
aritmética óbvia entre 5000 e 100"). O 8.12 tem 25 campos e um menu de operação, então `_`é
uma escolha de operação e`100` é valor de célula de porcentagem.

Decisão: todos os itens passam a receber o **mesmo** contexto de interface, derivado apenas
do Envelope A (campos da tela e KCs). Contexto por item denunciaria a origem e quebraria o
cegamento. Com a mudança, a aprovação dos erros do especialista foi de 25% para 100% no
mesmo problema, mantendo 100% de rejeição dos distratores.

### E3.4 Corpus

O corpus deixa de ser um pacote e passa a ser **nove**, todos do MathTutor (CMU), escolhidos
por quatro portas declaradas antes da coleta: catálogo de erros conceituais com `|R| ≥ 2` em
todo problema; enunciado textual que carrega os números do problema; resposta correta
extraível e não-sentinela; interface única sem placeholder não instanciado. Uma quinta porta
(remediação específica do especialista) é medida e reportada, mas não exclui: ela limita a
comparação de qualidade de feedback, não a de cobertura.

Dos 54 pacotes públicos auditados (710 grafos), 9 passam, 20 exigem adaptação declarada e 25
não têm ramo de erro autorado. O pacote **6.01**, que estava no experimento, é um dos 25 e
foi retirado: com `|R| = 0` ele produzia cobertura 1,00 por vacuidade em todos os 25
problemas e veredito favorável a partir de zero informação.

Regra de inclusão pré-registrada: pacote sem ramo de erro **não entra** em RQ1; problema
individual com `|R| = 0` sai do denominador de Q2 declarado como inapto.

### E3.5 Estatuto e limites do que a Emenda 3 permite afirmar

As correções acima são de **instrumento**, não de hipótese: a métrica primária segue sendo a
completude conceitual de E1.1 e a âncora segue sendo `canonAnswer`. Nenhum resultado
observado com o instrumento defeituoso é usado para escolher métrica, corpus ou margem.

Permanecem fora do alcance deste desenho, e o relatório deve dizê-lo: desfecho de
aprendizagem (critério 6); veredito de não-inferioridade enquanto não houver segundo
especialista; validação do juiz por concordância com anotador humano; e generalização para
fora dos nove pacotes.

### E3.6 Versionamento do artefato e o ciclo build→evaluate (22/08/2026)

_Registrado ANTES da campanha confirmatória. O piloto descrito aqui é
**exploratório** e seus números não entram como resultado._

A avaliação do Nível 2c detectou a fragilidade **F1** já catalogada em
`backend/evaluation/validacao_ctat_2026/METODOLOGIA.md` §1.1 ("ancoragem misconception↔passo por índice
inteiro; 3a e 3b são chamadas LLM independentes → scaffold pode pousar no passo
errado"). Medida no piloto do pacote 8.12: **23,5% dos erros cobertos pousaram no
estado equivalente ao do especialista**, e em 23 de 24 casos o estado equivalente
existia no grafo do robô.

Isso motivou uma correção no artefato. Como a correção nasceu da medição, o
registro segue as regras abaixo, que valem para qualquer correção futura da mesma
natureza.

**1. O artefato passa a ser versionado na proveniência.** Cada campanha grava a
versão do gerador medida, junto do hash do registro de agentes e da semente. Sem
isso, duas campanhas com números diferentes viram discussão sem resolução.

| versão | ancoragem do erro ao passo                                                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1     | índice inteiro declarado pelo agente 3b (`stepIdx = t.step − 1`), com fallback no passo 1                                                                     |
| v2     | componente de conhecimento declarado por ambos os agentes; índice apenas como desempate; erro cujo valor seja igual à resposta certa do passo é **rejeitado** |

**2. O efeito da correção é medido por A/B interno, não entre campanhas.** Cada
réplica compila os MESMOS traces com as duas ancoragens e as duas são medidas.
Comparar campanhas diferentes confundiria o efeito da regra com o ruído entre
corridas, que este piloto mostrou ser grande (ver E3.7).

**3. As duas versões são reportadas.** O artigo não substitui v1 por v2: reporta
as duas e a diferença. Reportar só a versão pós-correção, sem dizer que houve
correção, é o que tornaria o resultado indefensável.

**4. Enquadramento.** Isto é o ciclo _build → evaluate_ de Design Science
(March & Smith 1995; Peffers et al. 2007), com avaliação **artificial formativa**
na classificação FEDS (Venable et al. 2016) que o `ARCABOUCO-RIGOR-ACADEMICO.md`
já adota para os Níveis 1 e 2c. Encontrar defeito localizável e corrigível no
artefato é a avaliação funcionando, e é do mesmo tipo do achado já reportado no
artigo sobre integridade estrutural (18,7% de grafos desconexos).

**5. O que continua vedado.** Alterar métrica, âncora ou margem para melhorar o
resultado. Um teste feito em 21/08/2026 ilustra o padrão a seguir: levantou-se a
hipótese de que a cobertura baixa era artefato de grafia (o agente escrevendo
`campo = valor` em vez do valor atômico). Em vez de trocar a âncora, aplicaram-se
as DUAS âncoras sobre os mesmos grafos. A permissiva não resgatou nenhum erro em
18 problemas (obediência ao formato: 98,0%), a hipótese foi descartada e a âncora
permaneceu como estava. Toda hipótese sobre a régua será testada assim.

### E3.7 Métrica de decisão entre réplicas (22/08/2026)

Duas campanhas na configuração IDÊNTICA (mesmo pacote, mesmo modelo, mesma
semente, 3 réplicas) produziram:

|                                    | campanha A | campanha B |
| ---------------------------------- | ---------- | ---------- |
| cobertura, mediana por réplica     | 20,3%      | 12,5%      |
| **cobertura, união de 3 réplicas** | **30,5%**  | **30,3%**  |
| erro no estado certo               | 28,1%      | 14,7%      |
| dica no estado certo               | 16,6%      | 36,1%      |

A união das réplicas reproduz; a mediana por réplica não. Fica pré-registrado que
**a métrica de decisão é a união de k réplicas**, com a mediana por réplica
reportada ao lado como linha auditável e a variação entre réplicas reportada
explicitamente. É a leitura que corresponde à pergunta do estudo ("quanto o
sistema cobre do catálogo do especialista"), e é a que tem estabilidade
suficiente para sustentar comparação entre braços.

---

## EMENDA 4 — 2026-08-23 (o instrumento reprovou no próprio oráculo)

_Esta emenda é desconfortável de escrever e por isso é escrita. As correções abaixo
foram decididas DEPOIS de ver resultados, o que é exatamente a situação em que um
pré-registro existe para proteger o leitor. A defesa não é "não olhamos": é que cada
correção se justifica por um DEFEITO verificável, com critério de aceite objetivo
declarado antes de aplicar, e que os números antigo e novo são reportados lado a
lado. Nenhum dado humano (banda HH, kappa de anotador) foi coletado até aqui._

### E4.1 O critério de aceite, declarado antes das correções

**Um instrumento que não dá nota máxima a um grafo IDÊNTICO ao gabarito não mede o
que diz medir.** Rodando o grafo do especialista contra ele mesmo nos 43 problemas
dos dois domínios efetivamente medidos (8.12, n=19; 6.17, n=24):

| métrica | antes                           | exigido  |
| ------- | ------------------------------- | -------- |
| Q3a     | 1,000 em 43/43                  | 1,00     |
| Q3c     | 1,000 em 43/43                  | 1,00     |
| **Q3b** | **0,995 (8.12) e 0,979 (6.17)** | **1,00** |

O oráculo que já existia (`__tests__/oraculo.test.mjs`, Emenda 3) passava porque roda
sobre uma fixture sintética de três passos com respostas TODAS DISTINTAS: num caso de
chaves únicas, uma métrica ancorada em chave e uma ancorada em posição produzem o
mesmo número. O corpus real não é assim. O oráculo sobre o corpus
(`__tests__/oraculo-corpus-real.test.mjs`) é agora o critério, e é executável.

### E4.2 As quatro correções, cada uma pelo defeito

**E4.2.a — Q3b e Q3c mediam VALOR acreditando medir POSIÇÃO.** `alinharPassos`
devolvia `Map<chave,chave>`, e a chave é o valor canônico da resposta do passo. Duas
consequências medidas: o mapa era a IDENTIDADE em 1097 de 1097 entradas nas cinco
campanhas (o LCS casa por âncora, e a âncora É a chave); e `Map` colapsa chave
repetida — no 8.12, 88,6% dos passos do especialista têm chave repetida (o valor "50"
ocupa quatro campos da mesma tela) e 83,3% dos erros conceituais estão ancorados
neles. Passa a viajar `stepIndex`, derivado do `sourceID` do `.brd`, nos dois lados.

**E4.2.b — o sentinela de conclusão contava como estado.** O projeto já declarava
"-1" como não-resposta em dois lugares (`SENTINELAS` em `envelopes.js`,
`MECHANICAL_SENTINELS` em `parse-ctat-brd.js`); só o Q3a discordava e contava o
clique no botão Done como estado do caminho. É o último elemento em 19/19 casos do
8.12 e 24/24 do 6.17, com casamento ZERO em 311 corridas: 7,7 pontos por caso no 8.12
e 16,9 no 6.17, perdidos por convenção de notação.

**E4.2.c — ações do TUTOR entravam no caminho do aluno.** O CTAT declara o `Actor` de
cada aresta e o parser nunca o lia. São 72 de 192 arestas corretas no 6.17 (37,5%) e
38 de 475 no 8.12 (8,0%). O denominador do 6.17 cai de 5,92 para 3,00 estados de
aluno. Um estado que o aluno não executa não pode ser cobrado do robô.

**E4.2.d — o Envelope A entregava informação ERRADA, não apenas ausente.**
`correctAnswer` era um valor INTERMEDIÁRIO em 19 de 19 casos do 8.12 (o "animal
shelter" recebia "2", o fator de escala, quando o enunciado pergunta a porcentagem,
152% e 88%). A barreira anti-contaminação só verifica informação a MAIS; não havia
nenhuma verificação de que o que está no Envelope A é verdade.

### E4.3 Efeito declarado, nos dois sentidos

Recalculado offline sobre os traces salvos, régua antiga contra régua nova:

| braço               | Q3a antes | Q3a novo  | Q3b antes | Q3b novo |
| ------------------- | --------- | --------- | --------- | -------- |
| 8.12 controle       | 38,1%     | 41,5%     | 17,4%     | **3,5%** |
| 8.12 só tela        | 39,7%     | 44,1%     | 38,6%     | **2,6%** |
| 8.12 tela+orçamento | 39,3%     | 42,6%     | 40,7%     | **4,5%** |
| 6.17 sem tela       | 53,2%     | **88,9%** | 55,8%     | 13,0%    |
| 6.17 com tela       | 49,3%     | **88,9%** | 58,9%     | 39,5%    |

**A correção move os números nos DOIS sentidos, e isso é a evidência de que ela não
foi escolhida pela direção.** O Q3a sobe muito no 6.17 porque mais de um terço do
caminho eram ações que o aluno nunca executa. O Q3b DESABA em todos os braços porque
a régua antiga dava crédito por coincidência de valor: os 40,7% que a campanha de
22/08 reportou como ganho da tela eram TETO, não piso. Fica registrado que qualquer
número de Q3b anterior a esta data está superestimado.

### E4.4 Q3c sai das métricas primárias

Q3c mede o HARNESS, não o tutor. No experimento, quem injeta dica é apenas a
hesitação declarada pelo agente 3c; o agente 6, que materializa a escada de 4 níveis,
não roda na avaliação. Medido: mediana de **1 passo com dica em 25** no experimento,
contra **4 dicas em 100% dos passos** em 958 problemas de produção, com densidade por
estado de 4,00 contra 4,56 do especialista — ou seja, PARIDADE no produto.

Reportar 1,1% como "o robô não põe dica no lugar certo" seria reportar uma
propriedade do instrumento como propriedade do objeto. Q3c passa a **limitação
declarada**, não métrica. Instrumentá-lo exigiria que o harness executasse o agente 6,
o que muda a pergunta do estudo (de "o grafo que os agentes de autoria produzem" para
"o produto final da pipeline") e fica como trabalho futuro explícito.

### E4.5 Ameaça à validade externa, registrada e não resolvida

O experimento mede o valor que o **agente 3a** escreve em cada passo. Em produção esse
valor é descartado (`graphforge.js`, `expectedInput.value = null`) e quem escreve o
valor do passo é o worker do **agente 6**, com outro prompt e outro modelo. São canais
distintos, com zero sobreposição. Isto não invalida a medida — o objeto declarado do
estudo é a autoria do grafo, não o texto final — mas limita a generalização para o
produto e precisa constar de qualquer afirmação sobre "o tutor gerado".

### E4.6 Linha de base refeita

As seis campanhas anteriores a esta data não são comparáveis com as posteriores: a
régua mudou (E4.2) e os agentes mudaram (commits `2cbcc4a` e `5926f22`). Fica
pré-registrado que a linha de base é **refeita integralmente**, em cinco braços
(8.12 e 6.17, com e sem tela, mais um braço de modelo forte no 8.12), e que nenhum
número anterior é usado como controle.

Fica também registrado um defeito do harness corrigido junto: as campanhas rodavam
com teto de saída de 16000 tokens enquanto a produção usa 24000, e 11 de 171 chamadas
da campanha de 23/08 terminaram truncadas sem recuperação. Um teto que morde faz a
medida ser do teto, não do agente.

### E4.7 Limite honesto que NÃO será consertado

No domínio 8.12, cerca de 22 dos pontos percentuais que faltam ao Q3a correspondem a
um único estado: o fator de escala. O robô resolve por `(parte ÷ total) × 100` e o
especialista por `parte × fator`. São dois métodos algebricamente válidos. Fazer o
número subir aí exigiria informar ao agente qual método usar, o que é entregar o
gabarito e destrói a validade da comparação. **Este teto é reportado como diferença de
método, não como erro do robô**, e nenhuma intervenção do estudo tenta removê-lo.

---

## EMENDA 6 — 2026-12-12 (a referência cobrava o que o tutor do especialista não cobra)

_Esta emenda também é escrita depois de ver resultados, os da campanha de 24/08/2026, e
vale para ela a mesma defesa da Emenda 4: cada correção se justifica por um DEFEITO
verificável, o critério de aceite é declarado antes de aplicar, e a leitura antiga
continua sendo calculada e reportada ao lado da nova. Há uma proteção a mais desta
vez: os dois defeitos estão no lado do ESPECIALISTA (como a referência é montada a
partir do `.brd`) e foram medidos sem usar nenhuma saída de agente. Os registros por
problema da campanha de 24/08 não estavam na máquina em que a emenda foi escrita, de
modo que, no momento em que ela é registrada, NÃO se sabe em que direção os números
dos agentes vão se mover. A numeração pula a Emenda 5, reservada em
`RESTRICOES-DE-INTERFACE.md` para o braço de restrições de tela, ainda não escrita._

### E6.1 O critério de aceite, declarado antes das correções

O oráculo da Emenda 4 exige 1,00 do gabarito contra ELE MESMO. Ele passava, e segue
passando, com dois defeitos ativos, porque os dois somem quando os dois lados da
comparação são o mesmo objeto. O critério desta emenda são dois oráculos novos sobre
o corpus real, mais o negativo que impede a correção de virar indulgência
(`__tests__/oraculo-ordem-e-variante.test.mjs`):

| oráculo                                                                 | antes                                                         | exigido       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- | ------------- |
| o gabarito percorrido em OUTRA ordem que o tutor do especialista aceita | Q3a de 66,7% (8.12), 79,0% (7.15), 75,1% (6.27), 77,1% (7.12) | 1,00          |
| o caminho da variante que o problema pede (6.18)                        | Q3a de 43,3% (50,0% em `1frac`, 36,7% em `tf`)                | 1,00          |
| negativo: contrariar uma ordem que o especialista declarou OBRIGATÓRIA  | não existia                                                   | menos de 1,00 |

### E6.2 As correções, cada uma pelo defeito

**E6.2.a — a referência costurava ramos que nenhum aluno percorre junto.**
`orderCorrectPath` terminava com "se algum ficou de fora (grafo ramificado), anexa na
ordem do arquivo". No 6.18 cada `.brd` traz DUAS variantes do problema atrás de um
seletor (`shield` = `1frac`, achar a fração equivalente, ou `tf`, marcar as duas
frações e corrigir o sinal), e a referência saía com as duas: 8,8 âncoras em média
contra 4,8 do caminho de fato. Passa a valer o **ramo aplicável**
(`caminhoAplicavel`): numa bifurcação, o único ramo em que nenhum passo do aluno age
sobre um componente que ele não vê naquele momento. Sem constante por pacote: no 6.18
o estado inicial esconde `line2_1` ou `line2_2`, e isso decide 20 de 20 problemas, dez
de cada variante. Um sinal independente, o texto do enunciado, concorda nos 20. Quando
a regra não decide, segue-se a primeira aresta do arquivo, como antes, e a bifurcação
fica registrada; em nenhum caso se anexa o que ficou de fora. Nos três pacotes fora do
desenho (6.21, 8.11, 6.05) o que se anexava eram respostas alternativas do mesmo passo
("40" e "40%"), contadas como passos a mais: 28,5 âncoras viram 20,5 no 6.21.

**E6.2.b — o catálogo de erros cobrava erros que o aluno não tem como cometer.** Dois
tipos saem do denominador do Q2, contados em cada resultado: o erro que sai de um
estado fora do ramo aplicável, e o erro que age sobre um componente escondido naquele
estado. O segundo existe nos dez problemas `1frac` do 6.18: o único erro conceitual
catalogado é "marcar o ponto em `numline2`", a reta que a própria tela esconde nessa
variante, e com o MESMO valor da resposta certa do passo, que o compilador do robô
rejeita por construção. Cobrá-lo era Q2 = 0 garantido. **Consequência declarada:**
esses dez problemas ficam sem erro conceitual de referência e, pela regra de inclusão
que já existia (PROTOCOLO §5), passam a INAPTOS, com o motivo escrito. O 6.18 mede dez
problemas, não vinte.

**E6.2.c — o Envelope A entregava a soma das telas das duas variantes.** No 6.18 o
robô recebia 12 campos, e a regra "um passo por campo" pedia então passos para campos
que o aluno daquele problema nem vê. Passam a entrar só os componentes do ramo
aplicável, fora os escondidos: 9 campos.

**E6.2.d — o Q3a só conhecia a ordem da demonstração.** O `.brd` declara em
`<EdgesGroups>` quais passos têm ordem obrigatória, e o tutor por rastreamento de
exemplo aceita qualquer ordem que respeite a declaração (documentação do CTAT,
_Example-tracing Tutors_, seção _Ordering Constraints_: "Unordered: The student can
perform the steps in any order for the behavior to be considered correct"). Os nove
pacotes declaram grupos, e no 8.12 o grafo inteiro é `ordered="false"`. Entra uma
leitura nova, **Q3a por ordem aceita** (`q3aOrdemAceita`): quantos passos do
especialista cabem no caminho do robô em ALGUMA ordem aceita. Ela difere do Q3a em
duas coisas, e para as duas não se confundirem o resultado traz as duas contas:

1. cobra a ordem declarada, não a demonstrada;
2. conta o passo, não a sequência de valores distintos: o colapso de repetições
   consecutivas do Q3a depende da ordem da demonstração e não tem definição quando a
   ordem é livre (`naOrdemDaDemonstracao` é a mesma conta por passo, com a ordem fixa).

A conta é exata, não aproximada: dois algoritmos, cada um comparado com a força bruta
sobre todas as ordens aceitas em 400 casos sorteados (`__tests__/ordem-aceita.test.mjs`);
se algum dia nenhum dos dois couber no limite, o resultado sai marcado como piso.

**E6.2.e — a tela também impõe ordem, e isso entra como barreira.** No 7.15 o topo do
grafo é não ordenado, mas a tabela aparece uma linha por vez: o aluno aperta
"próximo", o tutor esconde a linha feita e revela a seguinte (24 ações de tutor
`addClass`/`removeClass hidden` no caminho de cada problema). Ler só os grupos
creditaria ordens que nenhum aluno consegue executar. Toda ação do tutor que muda a
visibilidade vira uma barreira: o que veio antes não pode ser feito depois, e
vice-versa. É a leitura conservadora, que erra para o lado de cobrar ordem.

### E6.3 Efeito medido, só com o gabarito

Duzentas ordens aceitas sorteadas por problema, semente 42. "Gabarito em outra ordem"
é o caminho do próprio especialista, com os passos reordenados dentro do que o tutor
dele aceita.

| pacote | problemas aptos | âncoras do Q3a | campos no Envelope A | Q3a do gabarito em outra ordem (média / pior) | por passo, ordem da demonstração | por passo, ordem aceita |
| ------ | --------------- | -------------- | -------------------- | --------------------------------------------- | -------------------------------- | ----------------------- |
| 6.17   | 24 → 24         | 3,0 → 3,0      | 7 → 7                | 100,0% / 100,0%                               | 87,1%                            | 100%                    |
| 6.18   | **20 → 10**     | **8,8 → 4,8**  | **12 → 9**           | 92,9% / 86,7%                                 | 92,8%                            | 100%                    |
| 6.27   | 16 → 16         | 8,9 → 8,9      | 11 → 11              | 75,1% / 55,3%                                 | 79,0%                            | 100%                    |
| 7.12   | 18 → 18         | 8,9 → 8,9      | 11 → 11              | 77,1% / 55,3%                                 | 84,1%                            | 100%                    |
| 7.15   | 11 → 11         | 30,9 → 30,9    | 55 → 55              | 79,0% / 65,0%                                 | 73,9%                            | 100%                    |
| 8.12   | 19 → 19         | 12,0 → 12,0    | 25 → 25              | 66,7% / 49,1%                                 | 50,0%                            | 100%                    |

Nos cinco pacotes sem bifurcação a referência (passos, erros, dicas) e o Envelope A
são IDÊNTICOS aos de antes, byte a byte; o teste trava isso. A emenda só muda a
referência onde havia o defeito, e acrescenta uma leitura.

No 6.18, contra a referência legada, quem cobrisse todos os erros que saem do ramo
aplicável tinha teto de 58,3% em Q2.

### E6.4 O que não muda, e o que continua piso

- **O Q3a continua sendo calculado e reportado como sempre foi.** A leitura por ordem
  aceita entra ao lado, com nome próprio (`q3aOrdem`), nunca no lugar.
- **Q3b e Q3c NÃO são corrigidos quanto à ordem.** Eles ancoram erro e dica na posição
  do passo, e com valores repetidos em passos sem ordem obrigatória o valor não
  identifica a posição: seria preciso ancorar pelo campo. Seguem lidos como piso, e
  esse é o próximo conserto natural do instrumento.
- Q1, Q4 e Q5 não mudam.

### E6.5 Efeito sobre a campanha de 24/08: ainda não medido

`src/reanalisar-ordem-variante.mjs` recalcula Q2 e Q3a de uma campanha gravada nas
duas referências, a partir do resumo do robô que cada réplica guarda, sem chamar
modelo. Ele está testado com uma campanha fabricada a partir do gabarito, não com a
de 24/08: os 44 MB de registros por problema não foram versionados, e os de dois
grupos (8.12 e 6.17 com tela) foram sobrescritos. Enquanto a reanálise não rodar,
vale o seguinte sobre os números publicados:

- as linhas do **6.18** foram medidas com referência e Envelope A das duas variantes
  juntas e não devem ser lidas;
- a diferença média de Q2 entre os grupos com e sem o bloco de interface, 19,1 pontos
  nos seis pacotes, inclui os −5,0 do 6.18; nos cinco restantes é 23,9. Retirar o 6.18
  FAVORECE o resultado, e por isso os dois números têm de aparecer juntos;
- o Q3a de 8.12, 7.15, 6.27 e 7.12 foi medido numa escala em que o próprio gabarito,
  em outra ordem aceita, fica entre 67% e 79%.

### E6.6 Limites declarados

1. A documentação do CTAT não descreve grupo ordenado dentro de grupo não ordenado. A
   leitura adotada é a do menor grupo comum (dois passos têm ordem obrigatória se e
   somente se o menor grupo que contém os dois é ordenado). Com todos os grupos
   reentráveis, 464 de 464 no corpus, isso é "ordem dentro do subgrupo, intercalação
   livre com os irmãos". Um teste falha se aparecer grupo não reentrável.
2. As barreiras de visibilidade são conservadoras, e só a visibilidade é modelada.
   Ordem imposta por outro mecanismo da tela (campo desabilitado, por exemplo) não é.
3. O modelo de visibilidade só interpreta `addClass`/`removeClass hidden`, e só é
   usado para excluir alguma coisa quando é coerente com a demonstração (nenhum passo
   que o especialista executou pode cair em componente "escondido"). No 7.15 ele não
   é coerente, porque o HTML reaproveita ids, e ali nada é excluído por visibilidade.
4. Respostas alternativas do mesmo passo (pacotes fora do desenho) ficam com a
   primeira alternativa do arquivo. Casar com qualquer uma delas é conserto futuro.
5. No 6.18 a "resposta correta" do Envelope A continua saindo da regra do primeiro
   ponto marcado, que ali devolve um dado do enunciado e não a resposta. Não foi
   consertado nesta emenda; afeta a anti-revelação do Q4 e os distratores do Q5.
6. A regra de inclusão tira um problema INAPTO da campanha inteira. Os dez `1frac` do
   6.18 teriam Q1 e Q3a mensuráveis. Medi-los exigiria separar "apto para Q2" de "apto
   para o resto", o que é decisão de desenho e não foi tomada aqui.
7. Com dez problemas aptos e metade do pacote sem erro catalogado alcançável, cabe
   rever se o 6.18 ainda atende ao critério de seleção de pacotes (catálogo de erros
   em todo problema).

---

## EMENDA 7 — 2026-12-12 (comparação entre modelos equivalentes, e o juiz que não era o declarado)

Escrita antes de qualquer execução com os modelos novos. Nenhum resultado de qualidade
desses modelos tinha sido visto quando as escolhas abaixo foram fixadas. A numeração
continua pulando a Emenda 5.

### E7.1 Por que muda

Orientação de 12/12/2026: a rodada nova deve comparar modelos **equivalentes entre si**
(mesma faixa, laboratórios diferentes; aberto e fechado; ocidental e oriental), e não
repetir os modelos de agosto. Repetir agosto também deixou de ser possível: o
`qwen/qwen3-max`, usado no 8.12, saiu do catálogo do provedor.

### E7.2 Critério de escolha, fixado antes de rodar

Fonte única: o catálogo público da OpenRouter (`openrouter.ai/api/v1/models`) lido em
12/12/2026, 466 modelos. Dele saem o preço por milhão de tokens e o índice de
capacidade da Artificial Analysis, como o catálogo o reproduz. A cópia usada está
guardada fora do repositório (SHA-256 começando em `de9fcc1dcfd593e2`). O índice não
foi conferido no site da Artificial Analysis; o artigo deve citar a fonte direta.

| modelo                       | índice | preço (entrada / saída) | pesos    | origem    | catálogo desde |
| ---------------------------- | ------ | ----------------------- | -------- | --------- | -------------- |
| `openai/gpt-6-luna`          | 28     | 0,10 / 0,50             | fechados | ocidental | 22/09/2026     |
| `anthropic/claude-haiku-5.5` | 37     | 0,10 / 0,50             | fechados | ocidental | 07/10/2026     |
| `qwen/qwen4-35b-a3b`         | 25     | 0,024 / 0,144           | abertos  | oriental  | 03/12/2026     |
| `google/gemma-4-26b-a4b-it`  | 4      | 0,0675 / 0,2025         | abertos  | ocidental | 03/04/2026     |
| `anthropic/claude-opus-5.5`  | 59     | 4 / 20                  | fechados | ocidental | 22/09/2026     |
| `google/gemini-4-neon`       | 62     | 3 / 15                  | fechados | ocidental | 18/11/2026     |

Em que cada par é equivalente, e em que não é:

- **Luna e Haiku**: mesmo preço, mesmo papel (o menor modelo de cada laboratório),
  duas semanas de diferença. Em capacidade o Haiku está 9 pontos acima. É comparação
  de **mesma faixa de preço**, não de mesma capacidade.
- **Qwen4 35B e Gemma 4 26B**: os dois abertos, com cerca de 30 bilhões de parâmetros.
  Equivalentes em **tamanho e licença**. Em capacidade não são (25 contra 4), e o Gemma
  é oito meses mais antigo. A diferença entre os dois mistura origem com geração.
- **Qwen4 35B e Luna**: aberto oriental e fechado ocidental com índice próximo (25 e
  28). É o par que isola melhor o contraste aberto e fechado.
- **Opus 5.5 e Neon**: 3 pontos de índice, preço próximo. Par de topo.

Não existe par oriental e ocidental no topo: o melhor modelo oriental do catálogo fica
12 pontos abaixo do Opus.

### E7.3 Desenho

Só o grupo com a tela, que é o sistema como ele é usado. Seis pacotes do desenho.

- **Bloco principal**: os quatro modelos pequenos, em todos os problemas que o corpus
  mede (98), com três réplicas. 1.176 gerações.
- **Sondagem do topo**: Opus e Neon em `N` problemas sorteados por pacote, com uma
  réplica. O sorteio usa a semente da campanha (42), só entre os problemas que o
  corpus mede, e não depende do modelo: os dois recebem os mesmos problemas. O pacote
  inteiro dos dois custaria de US$ 60 a 140 e não cabe no orçamento.

`N` é 3 por padrão. Pode ser mudado depois do ensaio **apenas com base no custo
medido**, e antes de qualquer resultado de qualidade dos modelos de topo ser lido. O
valor usado fica no manifesto de cada grupo.

O ensaio (um problema, uma réplica, por modelo) serve para medir consumo e validar a
chamada. Seus resultados ficam numa pasta à parte e não entram em nenhuma tabela.

### E7.4 Configuração igual, até onde o provedor deixa

- Mesmo prompt, mesmo teto de saída (24.000 tokens), mesma semente de análise.
- **Raciocínio**: nível `low` para os cinco modelos que raciocinam. É o único nível
  que os cinco aceitam, e Opus e Neon não deixam desligar. Sem fixar, cada um usaria o
  padrão do fabricante (médio no Luna e no Haiku, alto no Qwen4 e no Opus). O Gemma 4
  não tem raciocínio.
- **Temperatura**: a dos agentes (0,2, 0,7 e 0,4) vale para Qwen4, Gemma e Neon. Luna,
  Haiku e Opus não aceitam o parâmetro, e ele não é enviado. **Não há como igualar
  isso**, e é um limite desta comparação.

### E7.5 O juiz não era o declarado (defeito do instrumento)

O manifesto de toda campanha declara o juiz do Q5 como GLM-4.5. Desde 23/08/2026 o
juiz lia a configuração do agente `agent9_review` do produto, e desde 05/08/2026 o
preset de tier que vale fora de uma requisição põe esse agente em
`google/gemini-3.1-flash-lite`. Pelo código, a campanha de 24/08 julgou o Q5 com um
Gemini Flash-Lite, **da mesma família do gerador daquele dia**, e não com o GLM-4.5.
O resultado bruto de agosto não está disponível para confirmar pelo registro de uso.

Consequências:

- o Q5 de 24/08 não pode ser apresentado como julgado por modelo de outra família. Ou
  o artigo declara o juiz que rodou, ou o Q5 é refeito;
- Q1 a Q4 não usam juiz e não são afetados.

Correção: o provedor e o modelo do juiz passam a vir da configuração do experimento
(`z-ai/glm-4.5`, pela OpenRouter), e nenhum preset do produto os troca. É de família
diferente dos seis geradores. O arquivo de cada grupo passa a gravar o uso por modelo,
o que deixa conferir qual juiz rodou. Esse modelo sai do catálogo em 31/12/2026.

### E7.6 Análise, fixada antes de rodar

Por modelo: média de cada métrica entre os problemas medidos, cada problema com o
mesmo peso.

Por par: diferença do primeiro menos o segundo, **só nos problemas que os dois
mediram**, com intervalo de 95% por reamostragem dos problemas (10.000 iterações,
semente 42). Os pares são estes seis, e nenhum outro:

1. Haiku menos Luna
2. Qwen4 35B menos Gemma 4 26B
3. Qwen4 35B menos Luna
4. Opus menos Neon (sondagem)
5. Opus menos Haiku (sondagem, mesmo laboratório)
6. Neon menos Gemma 4 26B (sondagem, mesmo laboratório)

Leitura descritiva: sem teste de hipótese e sem correção para comparações múltiplas.
Intervalo que cruza o zero não separa os dois modelos. Nos pares de sondagem a amostra
é pequena e um lado tem uma réplica contra a mediana de três do outro: servem para
mostrar onde fica o teto, não para afirmar diferença.

### E7.7 Orçamento e ordem

Teto de US$ 15 para a rodada inteira. O roteiro para de abrir grupos quando o custo
acumulado chega ao teto. O custo é o que o provedor informa sobre a chave; quando ele
não responde, vale a estimativa pela tabela de preços, que agora tem o preço exato de
cada modelo. A fila roda o bloco principal antes do topo, pacote a pacote, com os
modelos de cada pacote em seguida: se a rodada parar no meio, os modelos comparados
entre si têm os mesmos pacotes medidos.

### E7.8 O que esta emenda não faz

1. Não há grupo sem a tela. O efeito do bloco de interface não é medido de novo nesta
   rodada; continua valendo o de 24/08, com as ressalvas da Emenda 6.
2. Não permite afirmar equivalência com o especialista. Isso continua dependendo de um
   segundo especialista.
3. Não corrige o que a Emenda 6 deixou declarado como limite.
4. Os modelos são acessados por um intermediário, que escolhe o servidor de cada
   chamada. Para modelos abertos, servidores diferentes podem usar quantizações
   diferentes. Não foi fixado servidor.

### E7.9 O que o ensaio mostrou, e o que mudou por causa dele (12/12/2026)

O ensaio rodou um problema sorteado do 8.12 (`texting`) em cada um dos seis modelos e
custou US$ 1,11. Ele existe para medir consumo e validar a chamada, e foi isso que as
mudanças abaixo usaram. Transparência: o registro do ensaio mostra as métricas desse
único problema para dois modelos (Haiku e Luna). Nenhuma decisão abaixo foi tomada com
base nelas, e os modelos de topo não chegaram a ter resultado.

O que falhou:

1. **Tempo limite.** O agente 3b fixa 150 s por chamada. Opus, Neon e Qwen4 passaram
   disso, a chamada caiu no modelo reserva e a réplica foi descartada depois de paga.
2. **O juiz raciocinava.** O GLM-4.5 gastou de 500 a 16.000 tokens por veredito. Um
   veredito bateu no teto de saída e voltou cortado; outro passou de 150 s e foi dado
   pelo modelo reserva, sem registro. Custo medido: cerca de US$ 0,09 por problema, o
   que daria perto de US$ 35 só de juiz no bloco principal.
3. **Um veredito cortado derrubou um grupo inteiro**, junto com as gerações já pagas.
4. **Uma resposta vazia** do Opus (200 com corpo vazio) descartou a réplica.

O que mudou, igual para todos os modelos:

- cada chamada dos agentes passa a ter dez minutos. Um tempo limite que morde mede o
  tempo limite, não o modelo;
- o juiz dá o veredito **sem raciocínio**, com saída de até 2.000 tokens e um minuto
  de tempo limite. Continua sendo o GLM-4.5, com temperatura 0,1. A validade do juiz
  segue medida em toda rodada pela rejeição dos distratores e pela aprovação dos erros
  do especialista, e é por esses dois números que essa configuração deve ser julgada;
- item que o juiz não consegue julgar, ou cuja resposta vem do modelo reserva, sai como
  **não julgado**: fica fora do Q5 e é contado à parte. Não derruba o grupo;
- réplica que falha por infraestrutura (tempo limite, corpo vazio, erro do provedor,
  resposta do modelo reserva) é **refeita uma vez**. O arquivo guarda quantas
  tentativas cada réplica teve.

O consumo medido ficou acima do estimado antes do ensaio (o Haiku gerou 33 mil tokens
de saída numa geração do 8.12). O desenho da E7.3 pode não caber no teto da E7.7; se for
reduzido, a redução é registrada aqui antes de a rodada começar.

**Segundo ensaio (12/12/2026, US$ 0,10).** Os quatro modelos pequenos, um problema do
8.12 e um do 6.17. As correções funcionaram: oito grupos sem falha, nenhuma resposta do
modelo reserva, nenhum item sem julgamento, e o custo estimado ficou a 20% do cobrado.

O juiz sem raciocínio, porém, **discriminou pior**. No mesmo problema (`texting`),
raciocinando ele rejeitou os três distratores. Sem raciocinar, aprovou o valor
impossível (−1019) e a forma equivalente da resposta certa; esta a guarda determinística
pega, aquele não. Com um problema só, isso é indício e não medida, mas é o indício que o
protocolo manda levar a sério (seção 10: se o juiz não rejeita os controles negativos, o
Q5 da rodada não deve ser lido).

Por isso a configuração do juiz fica **em aberto**, e a rodada pode gerar sem julgar
(`--sem-juiz`). Os erros extras de cada problema ficam gravados no arquivo do grupo, e o
Q5 pode ser julgado depois, sem gerar de novo, com o juiz que for decidido. Raciocinando,
o juiz custa cerca de US$ 0,09 por problema; sem raciocinar, cerca de US$ 0,01.

Para o tempo de relógio, as réplicas de um mesmo problema podem rodar ao mesmo tempo
(`--replicas-em-paralelo`). Não muda o que é medido.

### E7.10 Modelos Claude chamados direto na Anthropic, e o Sonnet como degrau do meio (12/12/2026)

Escrita antes de qualquer resultado de qualidade do Sonnet ou do Opus.

**O que muda.** Haiku 5.5, Sonnet 5.5 e Opus 5.5 passam a ser chamados direto na API
da Anthropic, pela biblioteca oficial, e não pela OpenRouter. Os outros modelos e o
juiz continuam na OpenRouter. O motivo é de orçamento: o preço por token é o mesmo
nos dois caminhos, mas o saldo é outro, e com isso o desenho da E7.3 volta a caber.

**O que fica igual.** O modelo, o prompt, o teto de saída (24.000 tokens), o tempo
limite (dez minutos) e o nível de raciocínio `low`. Pela API direta o nível vai no
parâmetro próprio dela (`output_config.effort`), com raciocínio adaptativo, que é o
único modo que os três modelos aceitam. A temperatura não é enviada, como já não era.

**O que é diferente, e fica declarado.**

- O caminho de acesso: três modelos direto no fabricante, quatro por um intermediário.
  Para os modelos Claude isso tira a dúvida sobre qual servidor respondeu.
- Sem troca de modelo embutida. A API oferece responder com outro modelo quando o
  pedido é recusado; numa medição isso entregaria a resposta de outro modelo com o
  nome deste, então a opção fica desligada. Uma recusa vira falha da réplica, com a
  categoria registrada, e entra na regra de refazer uma vez (E7.9).
- O gasto na Anthropic é estimado pelos tokens e pela tabela de preços, com teto
  próprio (US$ 25). O da OpenRouter continua sendo o cobrado pelo provedor.

**O Sonnet 5.5** (índice 55, US$ 2 / 10 por milhão) entra na sondagem do topo, nos
mesmos problemas sorteados de Opus e Neon, com uma réplica. Ele não tem par de outro
laboratório nesta rodada: o papel dele é ser o degrau do meio da escada de um mesmo
laboratório (Haiku 37, Sonnet 55, Opus 59), para ver se o modelo mais capaz da mesma
família monta grafos melhores. A fila roda Opus e Neon antes do Sonnet em cada pacote.

**Pares acrescentados à E7.6**, com a mesma leitura descritiva dos pares de sondagem:

7. Opus menos Sonnet
8. Sonnet menos Haiku

Os resultados de Haiku e de Opus obtidos pela OpenRouter nos ensaios não entram em
nenhuma tabela, como nenhum resultado de ensaio entra.

**Ensaio direto na Anthropic (12/12/2026, cerca de US$ 1,39).** Um problema do 8.12 em
cada um dos três modelos, sem o juiz. Haiku e Sonnet responderam sem falha. O **Opus 5.5
recusou o agente 3a nas duas tentativas**, com a categoria `reasoning_extraction`: o
prompt desse agente pede o "pensamento explícito" de cada passo, num campo chamado
`thinking`, e o filtro do modelo lê isso como tentativa de extrair o raciocínio dele. É
a mesma chamada que tinha voltado com corpo vazio pela OpenRouter no primeiro ensaio
(E7.9, item 4): agora a causa está identificada. Os agentes 3b e 3c do Opus responderam.

Duas consequências, as duas decididas antes de qualquer resultado do Opus:

- **recusa não é refeita.** É resposta do modelo, e não falha de infraestrutura:
  refazer dá a mesma recusa e paga de novo os outros dois agentes. A regra de refazer
  uma vez (E7.9) fica só para tempo limite, corpo vazio e erro do provedor. Isto
  corrige a frase da E7.10 que punha a recusa nessa regra;
- **o Opus 5.5 não roda o sistema como ele está.** Com o prompt atual do agente 3a, o
  modelo recusa. Mudar o prompt mudaria o sistema avaliado, para todos os modelos, e
  não é feito nesta emenda. Se o Opus fica fora da rodada, se entra só para registrar
  a recusa, ou se o prompt muda numa rodada futura, é decisão a registrar aqui antes
  de a rodada começar.

### E7.11 O que a rodada de 12/12/2026 roda (decidido antes de começar)

1. **O Opus 5.5 fica fora desta rodada.** A recusa do agente 3a (E7.10) é registrada
   como achado: com o prompt atual, o modelo de topo da Anthropic não roda o sistema.
   Não foi feita sondagem em outros pacotes; a recusa foi observada em um problema do
   8.12, três vezes em três chamadas (uma pela OpenRouter, duas direto).
2. **A sondagem do topo fica com Sonnet 5.5 e Neon**, nos 3 problemas sorteados de
   cada pacote, com uma réplica. Os dois não são um par de equivalentes (índice 55 e
   62): cada um é o modelo mais capaz do seu laboratório que roda nesta rodada. Os
   pares da E7.6 e da E7.10 que envolvem o Opus saem vazios.
3. **O bloco principal não muda**: Luna, Haiku, Qwen4 35B e Gemma 4 26B, nos 98
   problemas, com três réplicas.
4. **Sem o juiz nesta rodada** (`--sem-juiz`). O Q5 fica pendente da decisão sobre a
   configuração do juiz (E7.9); os erros extras ficam gravados.
5. Tetos: US$ 11,50 na OpenRouter (cobrado) e US$ 25 na Anthropic (estimado). Já
   gastos nos ensaios: cerca de US$ 1,25 e US$ 1,39.

---

## EMENDA 8 — 2026-12-12 (o Q5 da rodada de 12/12, com o Opus 5.5 como juiz, e o que sai do desenho)

Escrita depois de conhecidos os resultados de Q1 a Q4 da rodada de 12/12/2026 e
**antes de qualquer veredito do juiz**. As decisões de escopo (E8.2) são do
responsável pelo projeto e foram tomadas nesse mesmo dia, com Q1 a Q4 já vistos.
Nenhuma delas usa informação do Q5, que ainda não existe.

### E8.1 Por que muda

A rodada de 12/12/2026 gerou sem o juiz (E7.11) e guardou os erros que cada modelo
previu além do catálogo do especialista: 5.928 nos 36 grupos. Sem o Q5 não se sabe
quanto disso é enriquecimento e quanto é ruído, e os modelos propõem de 7 a 13
erros a mais por grafo (o Gemma, 1,7). Esta emenda fixa como o Q5 é medido, o que
sai do desenho e uma leitura de sensibilidade do Q4.

### E8.2 O que sai do desenho

1. **Só os seis modelos da rodada de 12/12/2026 entram na análise.** Os modelos de
   24/08 não são repetidos. Os resultados de 24/08 ficam como histórico: foram
   medidos antes da Emenda 6, os dados brutos não estão disponíveis e o juiz do Q5
   daquele dia não era o declarado (E7.5).
2. **Só o grupo com a tela.** O efeito do bloco de interface não é medido de novo
   nem reivindicado com estes modelos.
3. **O Opus 5.5 não entra como gerador.** Com o prompt atual ele recusa o agente 3a
   (E7.10), e nesta emenda ele passa a ser o juiz: um modelo não julga os erros que
   ele mesmo propôs. Os pares da E7.6 e da E7.10 que envolvem o Opus ficam vazios
   por desenho.

### E8.3 O juiz é o Opus 5.5, e isso é um desvio declarado

A regra do pré-registro é juiz de família diferente da do gerador (E7.5). O Opus
5.5 é da Anthropic, **a mesma família de dois dos seis geradores** (Haiku 5.5 e
Sonnet 5.5). Para Luna, Qwen4, Gemma e Neon ele é de outra família.

Por que aceitar o desvio: o GLM-4.5 sem raciocínio não discriminou no único caso
comparado (E7.9), raciocinando ele custa mais do que o orçamento da OpenRouter
comporta para os 4.550 vereditos, e ele sai do catálogo em 31/12/2026.

O que acompanha o desvio:

1. **Juiz cego, e sem texto do gerador.** O juiz recebe o enunciado, a descrição da
   tela, a resposta certa e UMA resposta errada. Não recebe a origem nem nenhuma
   frase escrita pelo modelo que propôs o erro.
2. **Um veredito por resposta escrita.** A mesma resposta errada proposta por
   vários modelos é julgada uma vez, e o veredito vale para todos. O juiz não tem
   como tratar dois modelos de jeito diferente no mesmo item. Dos 5.928 erros
   extras, 3.913 são distintos por problema.
3. **Segundo juiz, de outra família, na sondagem.** O GLM-4.5 raciocinando julga
   todos os itens dos 18 problemas sorteados na E7.3 (956 perguntas). Mede a
   concordância com o Opus e se o Opus favorece o que os modelos Claude propõem
   (E8.5).
4. **Os controles continuam** (Emenda 2.3): os erros conceituais do próprio
   especialista, os quatro distratores por problema e a guarda determinística por
   âncora.

O que o juiz responde, ao todo: 4.550 perguntas. São 3.913 erros extras, 330 erros
do especialista e 307 distratores (98 absurdos, 40 respostas certas, 83 formas
equivalentes e 86 impossíveis; nem todo problema admite os quatro).

### E8.4 Configuração

- **Opus 5.5** (`claude-opus-5-5`), direto na Anthropic. Raciocínio adaptativo, que
  o modelo não deixa desligar, com esforço `low`, o mesmo nível dos geradores
  (E7.4). Teto de saída de 4.000 tokens. Sem temperatura, que o modelo não aceita.
  Sem modelo reserva.
- **Texto do pedido**: o do juiz com contexto de interface da Emenda 3
  (`judgeComContexto`), sem mudar uma letra. O julgamento em lote monta a
  requisição com a mesma função da chamada ao vivo.
- **Em lote** (Message Batches API), pela metade do preço. O modo não muda o
  pedido. Antes, um ensaio de até 50 perguntas ao vivo mede o custo e confere se o
  modelo aceita o pedido. Os vereditos do ensaio ficam numa pasta à parte e não
  entram em tabela.
- **GLM-4.5 raciocinando** (`z-ai/glm-4.5`, pela OpenRouter): raciocínio no padrão
  do provedor, como no ensaio de E7.9, teto de saída de 20.000 tokens e 5 minutos
  por chamada.
- **Item sem veredito não vira "inválido".** Recusa, erro, resposta do modelo
  reserva ou texto sem o campo `valid` deixam o item NÃO JULGADO. Ele fica fora do
  denominador e é contado à parte, com o motivo.

### E8.5 Análise, fixada antes de rodar

**Q5 por modelo.** Taxa pooled (Emenda 1.1): erros extras julgados válidos sobre
erros extras julgados, somando os problemas do modelo, com intervalo de Wilson de
95% e com a guarda por âncora. Reporta-se também o número médio de erros extras
válidos por problema, só como descrição: nos quatro modelos com três réplicas os
extras são a união das réplicas, e em Sonnet e Neon vêm de uma réplica. As taxas
se comparam; as contagens, não.

**Pares.** Os da E7.6 e da E7.10 que têm problemas em comum. Diferença das taxas
pooled, primeiro menos o segundo, só nos problemas que os dois mediram, com
intervalo de 95% por reamostragem dos problemas (10.000 iterações, semente 42).
Leitura descritiva, como na E7.6.

**Validade do juiz.** Medida nos controles, cada controle uma vez por problema:
aprovação dos erros do especialista e rejeição dos distratores, pelo juiz sozinho
e com a guarda. **Regra de leitura**: o Q5 de um juiz só é lido como resultado se
ele, sozinho, rejeitar pelo menos 90% dos distratores absurdo e impossível (os dois
que a guarda não cobre) e aprovar pelo menos 50% dos erros do especialista. Abaixo
disso o Q5 é reportado como não confiável.

**Concordância entre os dois juízes**, nos itens da sondagem que os dois julgaram:
acordo simples e kappa de Cohen sobre o veredito do juiz sozinho, com intervalo
por reamostragem dos problemas, e as taxas de aprovação por tipo de item.

**O Opus favorece a própria família?** Entre os erros extras da sondagem, cada
item é classificado por quem o propôs: só modelos Claude, só modelos de outras
famílias, ou os dois. A estatística é a diferença de diferenças

    (Opus aprova os de Claude − Opus aprova os de fora)
      − (GLM aprova os de Claude − GLM aprova os de fora)

com intervalo de 95% por reamostragem dos problemas. O GLM desconta o caso de os
erros de Claude serem de fato melhores. **Regra de leitura**: se o intervalo ficar
inteiro acima de zero, o Q5 de Haiku e de Sonnet é reportado com essa ressalva e
acompanhado do Q5 que o GLM dá na sondagem.

### E8.6 Q4: leitura de sensibilidade do critério de endereçamento

Achado na leitura das mensagens de erro do Sonnet 5.5, que tirou 46,2% no Q4 contra
85,4% do Haiku. O critério C3 ("fala com o aluno") reconhece a segunda pessoa por
pronome ou por uma lista fechada de 13 imperativos. Das 562 mensagens do Sonnet,
292 são reprovadas no C3. Numa amostra sistemática de 36 dessas, lida uma a uma,
27 falam com o aluno com palavras que a lista não tem ("Boa tentativa! Veja quanto
vale cada espaço", "Pense em multiplicar", "Releia a pergunta") e 9 são notas
impessoais ("O preço acompanha", "Escalar é multiplicar"). A leitura foi feita
pelo assistente de IA que opera o instrumento; não é anotação humana.

O Sonnet também escreve curto: mediana de 45 caracteres por mensagem, contra 106 a
124 em Haiku, Luna e Neon nos mesmos 18 problemas, e 13,9% das mensagens têm menos
de 20 caracteres e são reprovadas no critério de substância (C1). Essa parte é do
modelo, não da régua.

**O Q4 registrado não muda.** Acrescenta-se uma releitura das mesmas mensagens,
que já estão guardadas, aplicada igual a todos os modelos e ao especialista
(`src/q4-enderecamento.mjs`):

- **S1**: C3 do instrumento, ou um imperativo de uma lista maior;
- **S2**: S1, ou uma abertura dirigida ao aluno ("Boa tentativa!", "Quase!"), ou
  uma pergunta direta.

As listas foram escritas depois de ver o Q4 da rodada. É leitura de sensibilidade
**post hoc**, declarada como tal, e não substitui o Q4.

| modelo                       | Q4 registrado | S1   | S2   |
| ---------------------------- | ------------- | ---- | ---- |
| GPT-6 Luna                   | 91,5          | 92,7 | 94,7 |
| Claude Haiku 5.5             | 85,4          | 89,1 | 97,3 |
| Gemini 4 Neon (sondagem)     | 77,5          | 79,4 | 87,5 |
| Qwen4 35B                    | 69,7          | 71,1 | 78,8 |
| Gemma 4 26B                  | 61,4          | 65,5 | 71,4 |
| Claude Sonnet 5.5 (sondagem) | 46,2          | 60,4 | 80,9 |

O par Sonnet menos Haiku passa de −40,7 [−50,5; −30,6] no registrado para −17,3
[−26,3; −9,4] em S2. Entre os pequenos, o par Haiku menos Luna muda de sinal: de
−6,1 [−9,1; −3,4] no registrado para +2,6 [+0,5; +4,5] em S2. Qwen4 e Gemma
continuam atrás dos dois nas três leituras. As mensagens do especialista vão de
75,9% no registrado para 87,5% em S2. A releitura reproduz o valor gravado nas
1.155 réplicas conferidas, sem divergência.

### E8.7 Orçamento

- **Anthropic**: teto de US$ 30 para o juiz, ensaio incluído. A estimativa em lote
  é de US$ 12 a 25. Se o custo medido no ensaio projetar mais que o teto, o lote
  não é enviado.
- **OpenRouter**: teto de US$ 6,50 para o GLM na sondagem. A estimativa é de cerca
  de US$ 5.
- Já gastos antes desta emenda: US$ 13,01 na OpenRouter (cobrado) e US$ 9,91 na
  Anthropic (estimado).

### E8.8 O que esta emenda não faz

1. Não há anotação humana. A concordância entre juiz e humano continua pendente.
2. O desvio da E8.3 continua sendo um limite mesmo que a checagem não mostre
   favorecimento: ela tem 18 problemas.
3. Não julga de novo o Q5 de 24/08.
4. As decisões da E8.2 foram tomadas com Q1 a Q4 já conhecidos. O artigo deve dizer
   isso.

### E8.9 Registro da execução (12/12/2026)

Escrito depois de os dois juízes rodarem. Registra o que foi feito e onde a
execução se afastou do plano. Os resultados estão nas tabelas da rodada
(`tabelas/Q5.md` e `tabelas/Q4-SENSIBILIDADE.md`).

**Juiz principal.** O ensaio julgou 50 perguntas ao vivo, sem recusa, por US$ 0,45
estimados. O lote levou as 4.550 perguntas e devolveu 4.550 vereditos, sem
recusa nem falha, em seis minutos. Consumo: 4,08 milhões de tokens de entrada e
1,14 milhão de saída, US$ 19,61 estimados pela metade do preço. Código do ensaio
e do lote: `e9dcfd56`, com a árvore limpa.

**Segundo juiz.** O GLM-4.5 raciocinando julgou ao vivo, com o mesmo código. A
execução **parou no teto de custo** posto na linha de comando (US$ 5,30 de
estimativa, abaixo dos US$ 6,50 da E8.7): US$ 5,30 cobrados pelo provedor. Das
956 perguntas da sondagem, 762 têm veredito, 58 voltaram sem veredito em JSON e
136 não chegaram a ser feitas.

**Desvio declarado: a cobertura do segundo juiz é parcial e não é aleatória.** A
fila segue a ordem dos pacotes, e o que ficou sem fazer é quase todo do 8.12, o
último. Os 762 itens cobrem 16 dos 18 problemas da sondagem. A concordância e a
checagem de favorecimento da E8.5 valem para esses itens. As 58 perguntas sem
veredito não foram pedidas de novo.

**Regras de leitura.** Os dois juízes passam na regra da E8.5 (rejeição dos
distratores absurdo e impossível e aprovação dos erros do especialista). O
intervalo da diferença de diferenças cruza o zero, então a ressalva de
favorecimento da E8.5 não é acionada. O limite da E8.8, item 2, continua valendo.

**O que mudou no código depois dos vereditos.** Quatro commits, nenhum deles muda
um veredito ou uma métrica:

- `7d0d0831`: a referência que o juiz viu passa a ficar guardada ao lado dos
  vereditos, para as tabelas do Q5 se refazerem sem o corpus;
- `2ab6accf`: a leitura de JSON sai de `pipeline-core.js` para
  `extract-json.js`, sem mudar uma linha da função (conferido byte a byte contra
  o commit `7ebd23a5`, que gerou a rodada);
- `19ef4614`: um teste que lê o corpus passa a ser pulado quando o corpus não
  está presente;
- `402953d3`: a tabela do Q5 deixa de guardar o nome da pasta, para a mesma
  rodada dar a mesma tabela em qualquer lugar.

**Custo do Q5.** Anthropic: US$ 20,06 estimados (ensaio e lote), dentro do teto de
US$ 30. OpenRouter: US$ 5,30 cobrados, dentro do teto de US$ 6,50.
