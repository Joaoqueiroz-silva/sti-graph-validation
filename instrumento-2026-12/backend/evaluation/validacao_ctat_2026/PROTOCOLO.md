# Protocolo de análise congelado — validação CTAT × EducaOFF (v2)

**Congelado em 21 de agosto de 2026, antes de qualquer campanha confirmatória com o instrumento reconstruído.**
Companheiro de `docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md` (Emenda 3). Este arquivo descreve
o que o código faz hoje; qualquer divergência entre os dois é defeito do código.

**Atualizado em 12 de dezembro de 2026 pela Emenda 6** (§4, §5, §6 e §12): a referência
passa a ser o ramo aplicável ao problema, e o Q3a ganha uma leitura pela ordem que o
tutor do especialista aceita. As campanhas até 24/08/2026 foram medidas ANTES disso; o
arquivo de cada campanha nova registra `manifesto.referencia = "emenda-6"`.

---

## 1. Pergunta e o que o desenho pode responder

**Pergunta.** Dada uma interface fixa, o grafo de comportamento que os agentes do EducaOFF
autoram sozinhos, sem ver o grafo do especialista, é comparável ao que um autor humano
produziu no CTAT para a mesma interface?

**O que este desenho sustenta:** integridade estrutural dos grafos gerados; que fração do
catálogo de erros de um especialista real o sistema recupera às cegas, com intervalo de
confiança; que fração dos erros excedentes é pedagogicamente plausível segundo um juiz
calibrado; e custo de autoria.

**O que este desenho NÃO sustenta**, e o relatório precisa dizer:

- **que os grafos ensinam** tão bem quanto os do especialista. Isso é o critério 6 da
  metodologia e exige quase-experimento pré/pós com alunos. Concordância com um `.brd`
  não é desfecho de aprendizagem;
- **não-inferioridade em sentido estatístico**, enquanto não houver um segundo autor no
  CTAT para estabelecer a banda humano-humano e derivar δ dela;
- **generalização para fora** dos 9 pacotes e 5 tópicos instalados;
- **que a diferença entre modelos é do modelo**, se as réplicas forem poucas ou se houver
  contaminação por fallback (ambos são medidos e reportados).

## 2. Objeto medido, e onde a cadeia é cortada

O robô autora com os agentes **reais** de produção (3a caminho correto, 3b erros, 3c
dicas), o catálogo de erros é montado pela **mesma** função da produção
(`buildMisconceptionCatalog`, que une o canal legado das tentativas com o canal por-passo
`stepDiagnostics`), e o grafo é compilado pelo `graphForge` determinístico.

**A cadeia para aqui, e isso é uma limitação declarada.** Em produção o grafo que o aluno
recebe é recompilado depois, a partir das alternativas concretas materializadas pelo
Agente 6 (`buildConcreteGraphWithGraphForge`). Levar o experimento até lá exigiria deixar o
Agente 6 inventar a própria interface, o que destrói a premissa de estímulo fixo. Portanto:

> O que se mede é **o catálogo de erros e o grafo-plano que os agentes autoram para uma
> interface dada**, não o grafo pós-materialização entregue ao aluno.

Para tornar a diferença auditável, cada corrida reporta quantas misconceptions o
`graphForge` descartou por serem template não resolvido ou por não terem valor concreto.
Esse número separa "não cobriu" de "cobriu num formato que a compilação rejeita".

## 3. Anti-contaminação

O `.brd` é dividido em dois envelopes disjuntos e a separação é **barreira, não aviso**:
`construirEnvelopes` lança se qualquer campo do Envelope B aparecer no A.

|          | Envelope A (vai para os agentes)                                                                                                              | Envelope B (só comparação)                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| conteúdo | enunciado, componentes da tela, resposta correta, KCs                                                                                         | passos, misconceptions com `wrongAnswer`, transições, dicas |
| origem   | `startNodeMessages` do `.brd` **ou** `description` do `package.xml`; `Selection`s distintas; regra de resposta da §4; `<Skills>` do manifesto | arestas corretas, arestas de erro, dicas por aresta         |

A fonte do enunciado e a da resposta ficam **declaradas** em cada resultado
(`fonteEnunciado`, `fonteResposta`), porque nem todo pacote guarda o enunciado no `.brd`.

## 4. Regras de extração declaradas antes da coleta

**Enunciado.** `.brd` primeiro; `package.xml` como fallback. Problema sem enunciado em
nenhuma das duas fontes é **inapto**.

**Resposta correta.** (1) o valor derivado pelo parser, se não for sentinela; (2) senão o
último input de aresta correta que não seja sentinela nem clique de botão; (3) senão
**inapto**. São sentinelas do CTAT, nunca respostas: `""`, `"-"`, `"-1"`, `"NA"`,
`"hidden"`, `"true"`, `"false"`, qualquer JSON e qualquer caminho de imagem.

**Misconception mecânica.** `""`, `"-"`, `"-1"` seguem classificadas como artefato de
interação com o widget e saem do denominador conceitual, com a cobertura crua reportada ao
lado. Símbolo de operação escolhido em menu (`+`, `-`, `*`, `/`) **não** é mecânico: é
escolha de operação, portanto erro conceitual.

**Âncora.** `canonAnswer` (frações e decimais reduzidos à mesma forma). Inalterada desde
27/06/2026.

**Caminho de referência (Emenda 6).** É o do **ramo aplicável** ao problema. Numa
bifurcação do grafo, vale o único ramo em que nenhum passo do aluno age sobre um
componente que ele não vê naquele momento (escondido no estado inicial por
`addClass hidden` e não revelado até ali). Se a regra não decide, segue-se a primeira
aresta do arquivo e a bifurcação fica registrada no resultado. Nada do que ficou fora do
caminho é anexado a ele. Erros que saem de um estado fora do ramo, ou que agem sobre
componente escondido naquele estado, não entram no catálogo de referência; os dois
totais ficam no resultado. O Envelope A lista só os componentes do ramo aplicável.

**Ordem aceita (Emenda 6).** A precedência obrigatória entre passos vem de
`<EdgesGroups>` pela regra do menor grupo comum (dois passos têm ordem obrigatória se e
somente se o menor grupo que contém os dois é ordenado), mais uma barreira em cada ação
de tutor que muda a visibilidade da tela. Sem `<EdgesGroups>` no arquivo, tudo é
ordenado, que é o padrão do CTAT.

## 5. Critério de inclusão por problema

Cada problema termina em um de três estados, e os três aparecem no relatório:

- **ok** — medido;
- **inapto** — o corpus não permite medir (sem enunciado, sem resposta extraível, ou o
  especialista não catalogou erro conceitual que o aluno daquele problema possa cometer;
  é o caso dos dez problemas `1frac` do 6.18 desde a Emenda 6). Sai do denominador **com
  o motivo escrito**;
- **falha** — o robô não produziu grafo utilizável em nenhuma réplica. **Conta contra o
  braço**, nunca é excluído em silêncio (Emenda 1.3).

Um grafo barrado pelos sinais DUROS do detector de alucinação estrutural conta como falha
de integridade naquele exercício, não como exclusão.

## 6. Métricas

|         | o que mede                                                                                                                                                | não-aplicável quando                         |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Q1**  | integridade estrutural: start alcança goal, sem aresta pendurada, backbone canônico, scaffold com entrada e retorno certos, zero sinal duro de alucinação | nunca (grafo ausente = 0)                    |
| **Q2**  | **primária.** recall direcional conceitual dos erros do especialista (Tversky α=0 β=1), por âncora                                                        | o especialista não catalogou erro conceitual |
| **Q3a** | inclusão do caminho do especialista no do robô, insensível a granularidade, NA ORDEM EM QUE O ESPECIALISTA DEMONSTROU                                     | o especialista não tem passo com âncora      |
| ↳ ordem | a mesma pergunta, por passo e em ALGUMA ordem que o tutor do especialista aceita (`q3aOrdem`, Emenda 6); reportada ao lado do Q3a, nunca no lugar         | o especialista não tem passo com âncora      |
| **Q3b** | dos erros cobertos, quantos no estado equivalente                                                                                                         | o robô não cobriu nenhum erro                |
| **Q3c** | dos passos que o especialista julgou merecer dica, quantos têm dica no robô                                                                               | o especialista não tem dica ancorada         |
| **Q4**  | remediação: tem substância, é específica (não é a mesma frase repetida), é dirigida ao erro do aluno, não entrega a resposta                              | o grafo não tem misconception conceitual     |
| **Q5**  | fração dos erros EXCEDENTES do robô que o juiz cego considera válidos                                                                                     | o robô não previu nenhum excedente           |

O Q3a mede contra UMA ordem, a da demonstração, e o próprio gabarito percorrido em outra
ordem aceita não tira 1,00 nele (66,7% no 8.12). A leitura por ordem aceita tira. Q3b e
Q3c continuam alinhados pela ordem da demonstração e devem ser lidos como piso.

**Nenhuma métrica pontua por vacuidade.** Caso não-aplicável devolve `null` e sai do
denominador com o motivo. Contar caso vazio como 1,00 foi o defeito que fez um pacote sem
ramo de erro produzir "não-inferior" a partir de zero informação.

Q4 é uma **triagem determinística**, não um juízo pedagógico: sem anotação humana ela mede
propriedades verificáveis do texto, não qualidade de ensino. Os itens ficam exportados para
anotação humana. O mesmo instrumento é aplicado ao especialista, então a régua daquele
problema é o próprio humano.

## 7. Réplicas

k réplicas por problema (padrão 3), porque os agentes rodam com temperatura acima de zero e
uma corrida é uma amostra arbitrária. Reporta-se:

- a **mediana** das réplicas válidas como valor do problema (não a primeira, que é
  arbitrária, nem a melhor, que é seleção pós-hoc);
- os valores de cada réplica, para variância intra-item;
- a **união das réplicas** em Q2, que responde "quanto o sistema cobre se puder tentar k
  vezes" e é uma propriedade diferente de "quanto cobre numa tentativa".

O `skip3c` da produção é **desligado** na medição (`always3c`): ele pula o agente de dicas
quando o 3b devolve muitos erros, o que faria os braços diferirem em número de dicas por um
caminho que não é o modelo.

## 8. Contaminação de braço

O `pipeline-core` reexecuta em `fallback_emergency` (outro modelo) quando a chamada
primária falha. Cada réplica zera e lê os sinais de fallback da própria sessão; réplica
contaminada é marcada e **não entra** na atribuição daquele braço. O modelo efetivamente
usado fica no JSON, ao lado do pretendido.

## 9. Inferência

- **Bootstrap de cluster semeado** (mulberry32, semente 42, 10.000 iterações), reamostrando
  **problemas**, porque os problemas de um mesmo pacote de mass production compartilham
  interface e KCs e não são independentes.
- **IC unilateral a 95%** para não-inferioridade, declarado como tal. O bicaudal segue
  reportado ao lado.
- **Correção de Holm** (step-down) sobre a família de comparações entre braços (Emenda 2.2).
- **Taxas do juiz agregadas pooled com IC de Wilson** sobre o corpus, nunca média por
  exercício (Emenda 1.1).
- **δ não é fixado.** Sai da banda humano-humano direcional quando ela existir. Enquanto não
  existir, o executor devolve `inconclusivo_sem_banda_hh` e reporta apenas o descritivo.
  Isso é regra, não opção: o `0,10` que estava no código era placeholder de smoke test e,
  contra um teto de 1,0, equivalia a exigir 90% de recall.

## 10. Validade do juiz de Q5

Cada problema envia ao juiz, embaralhados com semente fixa e sem marca de origem:

- os erros **excedentes do robô**;
- os erros **conceituais do próprio especialista** (controle positivo, a régua do "válido");
- **quatro distratores**: a resposta certa, a forma não canônica dela (fronteira fina), um
  valor absurdo e um valor impossível no contexto.

Todos os itens recebem o **mesmo** contexto de interface, derivado do Envelope A (campos da
tela e KCs). Contexto por item denunciaria a origem e quebraria o cegamento; sem contexto
nenhum, o juiz reprova erros legítimos do especialista por falta de informação, o que foi
medido em 21/08/2026 (aprovação de 25% subiu para 100% ao dar o contexto).

**Guarda determinística** (Emenda 2.3): candidato com a mesma âncora canônica da resposta
certa é `na_verdade_correta` sem consultar o LLM, porque é exatamente ali que o LLM erra
(auditoria de 10/07/2026: 24 de 24 aprovados). Registram-se os dois vereditos, o cru do LLM
e o guardado, porque medem coisas diferentes.

**O relatório publica a taxa de rejeição dos distratores em toda rodada.** Se o juiz não
rejeitar os controles negativos, o Q5 daquela rodada não deve ser lido.

**Qual modelo julga** (Emenda 7, 12/12/2026): `z-ai/glm-4.5`, pela OpenRouter, lido da
configuração do experimento (`config.js`, bloco `judge`). Até essa data o juiz herdava a
configuração de um agente do produto, que o preset de tier trocava por um Gemini
Flash-Lite, da mesma família do gerador de 24/08. O Q5 daquela campanha foi julgado, pelo
código, por esse modelo, e não pelo GLM-4.5 que o manifesto declarava. O arquivo de cada
grupo grava o uso por modelo (`manifesto.uso.porModelo`), que mostra qual juiz rodou.

**Desde 12/12/2026 (Emenda 8)** o Q5 pode ser julgado depois da geração
(`julgar-campanha.mjs`): cada resposta errada de um problema recebe um veredito só, que
vale para todo modelo que a propôs. Na rodada de 12/12/2026 o juiz principal é o Claude
Opus 5.5, da mesma família de dois geradores (Haiku 5.5 e Sonnet 5.5). O desvio é
declarado e vem com um segundo juiz de outra família (GLM-4.5 raciocinando) nos 18
problemas da sondagem, com a concordância entre os dois e uma checagem de favorecimento
de família. Regra de leitura: o Q5 de um juiz só vale se ele, sozinho, rejeitar pelo
menos 90% dos distratores absurdo e impossível e aprovar pelo menos 50% dos erros do
especialista.

**Pendente:** concordância juiz × anotador humano (κ). Sem ela, Q5 é reprodutível mas não
validado. O pacote de anotação está exportado.

## 11. Proveniência

Cada campanha grava: SHA-256 de todo `.brd` usado, hash do registro de agentes, versão do
Node, semente, número de réplicas, modelo pretendido e modelos de fallback efetivamente
acionados, estado e motivo de cada problema, e o diagnóstico de compilação.

`--dry-run` grava em `results/_dryrun/` com `dryRun: true` no JSON, e nunca no caminho de
resultado real.

## 12. Pendências que este protocolo não resolve

1. **Segundo especialista no CTAT.** É o único caminho para banda HH, margem δ e veredito de
   não-inferioridade. Não é código.
2. **Anotação humana do juiz.** κ juiz × humano para validar Q5.
3. **Desfecho de aprendizagem.** Critério 6, exige alunos.
4. **Licença do corpus.** Autorização escrita da CMU antes de publicar os `.brd`.
5. **Reanálise da campanha de 24/08 na Emenda 6.** `src/reanalisar-ordem-variante.mjs`
   está pronto e testado com campanha fabricada; falta rodá-lo sobre os registros por
   problema daquela campanha, que não foram versionados.
6. **Q3b e Q3c pela ordem aceita.** Exige ancorar erro e dica pelo campo, não pelo valor.
7. **Resposta correta do 6.18** e **respostas alternativas do mesmo passo** (Emenda 6,
   limites 4 e 5).

---

_Instrumento reconstruído em 21/08/2026 após auditoria que encontrou quatro métricas com
sinal invertido, um teste de não-inferioridade sem grupo de controle e um juiz sem
cegamento. O teste-oráculo em `__tests__/oraculo.test.mjs` trava os quatro defeitos: robô
que copia o especialista tem que tirar 1,00, robô vazio não pode tirar 1,00._
