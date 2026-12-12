# Experimento de Validação: Grafos de Comportamento (EducaOFF vs. CTAT)

Ambiente isolado, autocontido e padronizado para auditoria internacional e replicação experimental dos Grafos de Comportamento gerados por IA (EducaOFF) contra os Grafos de Referência de Especialistas Humanos (CTAT / MathTutor).

---

## 📁 Estrutura de Domínios

Auditoria de 21/08/2026 sobre os 54 pacotes públicos do MathTutor (710 grafos).
Ficaram na pasta apenas os **9 que passam nas quatro portas de aceitação**; os outros 45
estão catalogados em [`_pacotes_nao_instalados/`](_pacotes_nao_instalados/README.md),
com os dados no espelho local `/root/ctat-pacotes-mathtutor/`.
O índice com o veredito de cada porta está em **[PACOTES.md](PACOTES.md)**, e cada pasta
`dominio_NN_*` tem um `README.md` com a ficha completa daquele STI.

```
backend/evaluation/validacao_ctat_2026/
│
├── 📄 PACOTES.md                                     índice + veredito por porta
│
├── 📁 dominio_01_fracoes_reta_6_17/                  24 probs · |R| 3,5  (base, PT-BR)
├── 📁 dominio_02_fracoes_decimais_percentuais_ii_6_21/ 11 probs · |R| 5,5
├── 📁 dominio_03_revisao_percentuais_8_11/           17 probs · |R| 5,2
├── 📁 dominio_04_fracoes_decimais_percentuais_i_6_05/  8 probs · |R| 5,0
├── 📁 dominio_05_fatores_escala_percentuais_8_12/    19 probs · |R| 4,4  ← passa nas 5 portas
├── 📁 dominio_06_raciocinio_proporcional_7_15/       11 probs · |R| 3,9
├── 📁 dominio_07_fatores_escala_6_27/                16 probs · |R| 3,0
├── 📁 dominio_08_fatores_conversao_7_12/             18 probs · |R| 3,0
├── 📁 dominio_09_fracoes_equivalentes_6_18/          20 probs · |R| 2,5
│
├── 📁 _pacotes_nao_instalados/                       catálogo dos 45 que ficaram fora
├── 📁 results/                                       resultados por domínio e modelo
│
├── 📄 config.js                     # domínios, modelos (RQ2) e juiz cego
├── 📄 metrics-q1-q5.js              # cálculo das métricas Q1 a Q5
├── 📄 stats-analysis.js             # bootstrap de não-inferioridade
├── 📄 run-benchmark.mjs             # executor multi-domínio
└── 📄 README.md                     # este documento
```

São **144 problemas** de especialista com catálogo de erros, em 9 interfaces distintas,
sobre 5 tópicos. Cada pasta segue o layout do pacote CTAT original: `FinalBRDs/` (grafos do
especialista), `HTML/` (interface do aluno), `Assets/`, `package.xml` (manifesto com
enunciados e KCs) e `README.md` (a ficha). O `dominio_01` mantém o layout antigo, com uma
pasta por problema contendo `expert.brd`.

## 🎯 Perguntas de Pesquisa

- **RQ1**: dada uma interface fixa, o grafo que os agentes autoram sozinhos é comparável ao
  que um autor humano produziu no CTAT para a mesma interface?
- **RQ2**: quanto dessa qualidade depende do modelo de linguagem? (`Gemini Flash Lite`,
  `Qwen 3 Max`, `Gemini 3.5 Flash`, cada braço isolado, com Holm na família de comparações.)

> **Sobre o veredito de RQ1.** O executor **recusa** emitir não-inferioridade enquanto não
> houver um segundo autor no CTAT. Sem banda humano-humano não existe régua de desacordo e a
> margem δ não pode ser derivada — é a regra do próprio pré-registro (§6 e Emenda 1.2), que a
> implementação anterior violava ao comparar com a constante 1,0 e usar δ=0,10 fixo. Até lá o
> que se reporta é o descritivo com IC.

---

## 📊 As métricas (Q1–Q5)

1. **Q1 — Integridade estrutural.** Start alcança goal, sem aresta pendurada, backbone
   canônico, scaffold com entrada e retorno certos, zero sinal duro de alucinação estrutural.
2. **Q2 — Cobertura de erros (primária).** Recall direcional conceitual, $|I|/|R|$, com
   âncora `canonAnswer` ($0{,}2 \equiv 1/5 \equiv 0.20$). Cobertura crua reportada ao lado.
3. **Q3 — Elementos no lugar certo.** 3a estados presentes (inclusão de traços, insensível a
   granularidade); 3b erros no estado equivalente; 3c dicas no passo equivalente.
4. **Q4 — Remediação.** Tem substância, é específica (não é a mesma frase repetida), é
   dirigida ao erro do aluno, não entrega a resposta. Aplicada ao robô **e** ao especialista,
   então a régua daquele problema é o próprio humano.
5. **Q5 — Riqueza contra ruído.** Juiz cego cross-family sobre os excedentes, calibrado com
   os erros do próprio especialista e quatro distratores, mais guarda determinística por
   âncora. A taxa de rejeição dos distratores é publicada em toda rodada.

> **Nenhuma métrica pontua por vacuidade.** Quando o problema não permite medir, a métrica
> devolve `null`, sai do denominador e o motivo aparece no relatório. Contar caso vazio como
> 1,00 foi o defeito que fez um pacote sem ramo de erro produzir "não-inferior" a partir de
> zero informação. O teste-oráculo em `__tests__/oraculo.test.mjs` trava isso.

Metodologia dos três níveis: **[METODOLOGIA.md](METODOLOGIA.md)**. Protocolo de análise congelado: **[PROTOCOLO.md](PROTOCOLO.md)**. Emenda ao pré-registro:
`docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md`, Emenda 3.

---

## 🚀 Comandos de Execução

O executor carrega o `.env` sozinho e **aborta** se faltar chave. Antes, sem variáveis de
ambiente ele rodava até o fim e gravava uma campanha vazia com números plausíveis.

```bash
cd backend/evaluation/validacao_ctat_2026

# fumaça: um problema, uma réplica
node run-benchmark.mjs --domain 8_12 --model gemini-flash-lite --case "CD sales" --replicas 1

# campanha de um braço (padrão: 3 réplicas por problema)
node run-benchmark.mjs --domain 8_12 --model gemini-flash-lite

# RQ2: os três braços, com Holm na comparação
node run-benchmark.mjs --domain 8_12 --all-models --replicas 3

# sem gastar LLM de juiz
node run-benchmark.mjs --domain 8_12 --model qwen-3-max --skip-judge
```

Domínios disponíveis: `6_17`, `6_21`, `8_11`, `6_05`, `8_12`, `7_15`, `6_27`, `7_12`, `6_18`.

## 🧪 Testes

```bash
cd backend && npx vitest run evaluation/validacao_ctat_2026/__tests__
```

38 testes: o oráculo (robô-cópia tira 1,00; robô-vazio não tira 1,00), a inferência
(reprodutibilidade semeada, cluster, unilateralidade, Holm, recusa de veredito sem banda HH)
e o juiz (distratores, guarda por âncora, cegamento, Wilson pooled).

## 📐 Estrutura do código

```
src/envelopes.js   Envelope A e B por problema, com fonte declarada e barreira anti-vazamento
src/metrics.js     Q1 a Q5, com regra de não-aplicável
src/judge.js       juiz cego calibrado + guarda determinística
src/stats.js       bootstrap de cluster semeado, IC unilateral, Holm, Wilson
src/run.js         orquestração, réplicas, proveniência, contaminação de braço
run-benchmark.mjs  CLI
```
