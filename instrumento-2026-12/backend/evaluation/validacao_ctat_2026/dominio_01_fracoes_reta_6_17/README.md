# Domínio 01 — Identificação de frações na reta numérica (MathTutor 6.17)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                               |
| ------------------------------------------------ | --------------------------------------------- |
| Unidade CTAT                                     | `6.17` — 6.17 Fraction Identification         |
| Chave para `--domain`                            | `6_17`                                        |
| Problemas                                        | 24                                            |
| Erros conceituais distintos por problema (\|R\|) | **3.5** · mínimo 3 · 0 problema(s) sem nenhum |
| Erros mecânicos de interface por problema        | 3.4                                           |
| Passos corretos por problema                     | 5                                             |
| Níveis de dica por problema                      | 26                                            |
| Componentes distintos na interface               | 5                                             |
| KCs declarados no manifesto                      | 6                                             |
| Interfaces                                       | 1 (6.17.html)                                 |

## O que este STI ensina

> Given a contextual problem, student will partition a number line on which they will locate a fraction.

_(descrição oficial do `package.xml`, traduzida livremente: Identificação de frações na reta numérica.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **6-17_Fraction_Identification** — `DivNumLine`, `FindValueNumLine`, `IdenNumerator`, `IdenDenominator`, `FracLess1`, `FracGreater1`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/6.17.html`, a mesma para todos os 24 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
numline, f2, denom, done, f1
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 24 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 3     | 16        |
| 4     | 5         |
| 5     | 3         |

**Qualidade da mensagem de erro do especialista:** 192 arestas de erro no pacote, 192 com mensagem preenchida, **76 mensagens distintas**, e a mais repetida cobre 19% delas.

Isso é remediação **específica**: o especialista escreveu diagnóstico por erro, não uma frase única de template. É o mesmo padrão do 6.17 e é o que permite comparar a qualidade do feedback do robô contra a de um humano.

### Erros reais catalogados neste pacote

- entrada `0/5` no componente `numline` → _"You counted the tickmarks incorrectly. Currently, you counted only 0 divided parts. 1/5 means '1 out of 5 divided parts'. So start at "0" and then move over 1 divided parts to the right."_
- entrada `1` no componente `denom` → _"This is not correct because 1 is the numerator. Which part of the fraction represents the number of divisions, the numerator or the denominator?"_
- entrada `5` no componente `f1` → _"Oops! 5 should have been placed as a denominator instead. Numerator is pieces or parts that you need to count or you are looking for."_
- entrada `0/4` no componente `numline` → _"You counted the tickmarks incorrectly. Currently, you counted only 0 divided parts. 1/4 means '1 out of 4 divided parts'. So start at "0" and then move over 1 divided parts to the right."_

### Escada de dicas real (um passo)

1. Think about how many pieces of bread to count .
2. Enter 1 into the box.

## Os 24 problemas

| #   | arquivo `.brd`          | título           | resposta correta extraída | \|R\| | passos |
| --- | ----------------------- | ---------------- | ------------------------- | ----- | ------ |
| 1   | `00bubble.brd`          | Load of Bread    | `1/5`                     | 3     | 5      |
| 2   | `01watermelon.brd`      | Watermelon       | `1/4`                     | 3     | 5      |
| 3   | `02watermelon.brd`      | Watermelon 2     | `3/4`                     | 3     | 5      |
| 4   | `03summerBooks.brd`     | Summer Books     | `3/5`                     | 3     | 5      |
| 5   | `04soccerSeason.brd`    | Soccer Season    | `3/4`                     | 3     | 5      |
| 6   | `05flu.brd`             | Flu              | `3/5`                     | 3     | 5      |
| 7   | `06lemonade.brd`        | Lemonade         | `2/7`                     | 3     | 5      |
| 8   | `07pizza.brd`           | Pizza            | `5/8`                     | 3     | 5      |
| 9   | `08dentists.brd`        | Dentists         | `4/5`                     | 3     | 5      |
| 10  | `09mathCompetition.brd` | Math Competition | `9/14`                    | 3     | 5      |
| 11  | `10children.brd`        | Children         | `2/3`                     | 3     | 5      |
| 12  | `11project.brd`         | Project          | `5/7`                     | 3     | 5      |
| 13  | `12apples.brd`          | Bags of Apples   | `15/12`                   | 3     | 5      |
| 14  | `13cleanRoom.brd`       | Clean Room       | `5/4`                     | 3     | 5      |
| 15  | `14centimeter.brd`      | Centimeter       | `13/10`                   | 3     | 5      |
| 16  | `15fishStick.brd`       | Fish Stick       | `10/7`                    | 5     | 5      |
| 17  | `16bonusQuestion.brd`   | Bonus Question   | `7/6`                     | 3     | 5      |
| 18  | `17pencils.brd`         | Pencils          | `17/12`                   | 5     | 5      |
| 19  | `18gum.brd`             | Packs of Gum     | `11/6`                    | 4     | 5      |
| 20  | `19painting.brd`        | Painting         | `5/4`                     | 4     | 5      |
| 21  | `20birthday.brd`        | Birthday Party   | `15/8`                    | 4     | 5      |
| 22  | `21mnm.brd`             | Bag of M&M       | `4/3`                     | 4     | 5      |
| 23  | `22biscuit.brd`         | Biscuits         | `3/2`                     | 4     | 5      |
| 24  | `23textbookPack.brd`    | Textbook Pack    | `13/8`                    | 5     | 5      |

### Enunciado de exemplo — Painting

> Brittany is moving the location of her painting on the wall. She moved it one foot to the right, but it was not enough. So Brittany moved it yet another foot to the right, but decided that was too much. Finally Brittany relocated the painting so that it was a quarter of a foot to the right of the 1 foot mark. This means the painting has moved 1 foot plus 1/4 foot. Use the number line to show this fraction. What is the fraction in the problem?

Origem do enunciado no Envelope A: o próprio `.brd`, em `startNodeMessages` (mesmo caminho do 6.17). Dos 24 enunciados, **22 contêm algum número**; nos outros 2 o dado do problema está na figura, e o robô é cego a imagem.

## Veredito para o experimento

| Porta | Critério                                                   | Situação |
| ----- | ---------------------------------------------------------- | -------- |
| G1    | catálogo de erros conceituais (\|R\| ≥ 2 em todo problema) | passa    |
| G2    | enunciado textual que carrega os números do problema       | passa    |
| G3    | resposta correta extraível e significativa                 | passa    |
| G4    | interface única, sem placeholder `%(…)%` não instanciado   | passa    |
| G5    | remediação específica do especialista (não é frase única)  | passa    |

> G5 não bloqueia a métrica de cobertura, que ancora no **valor** errado e não no texto. Ele bloqueia só as comparações de **qualidade de feedback**.

**Pode entrar em campanha.** O `parse-ctat-brd.js` extrai enunciado, componentes, resposta e KCs sem nenhuma mudança, e o Envelope B sai com os erros ancorados em `wrongAnswer`.

As métricas foram reconstruídas em 21/08/2026 (`src/metrics.js`) e estão travadas pelo teste-oráculo: um robô que copia o especialista tem que tirar 1,00, e um robô sem erro nenhum não pode tirar 1,00. O protocolo de análise congelado está em [PROTOCOLO.md](../PROTOCOLO.md).

## Proveniência e licença

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/6.17_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** a versão da equipe EducaOFF, com enunciados traduzidos para o português. É obra derivada; os originais em inglês estão no espelho local.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 6_17 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/ ou pastas por problema   grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 24 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
