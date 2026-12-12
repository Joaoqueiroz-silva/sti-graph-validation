# Domínio 06 — Raciocínio proporcional (MathTutor 7.15)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                               |
| ------------------------------------------------ | --------------------------------------------- |
| Unidade CTAT                                     | `7.15` — 7.15 Proportional Reasoning          |
| Chave para `--domain`                            | `7_15`                                        |
| Problemas                                        | 11                                            |
| Erros conceituais distintos por problema (\|R\|) | **3.9** · mínimo 3 · 0 problema(s) sem nenhum |
| Erros mecânicos de interface por problema        | 24                                            |
| Passos corretos por problema                     | 72                                            |
| Níveis de dica por problema                      | 134                                           |
| Componentes distintos na interface               | 55                                            |
| KCs declarados no manifesto                      | 4                                             |
| Interfaces                                       | 1 (7.15.html)                                 |

## O que este STI ensina

> The student is asked to compare two options using different scaled amounts to determine which is better.

_(descrição oficial do `package.xml`, traduzida livremente: Raciocínio proporcional.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **Proportional-Reasoning** — `Enter-correct-Multiplier/Divisor`, `Choose-Correct-Option`, `Calculate-Y-Given-X`, `Choose-correct-Operator`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/7.15.html`, a mesma para todos os 11 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
row2_1_operationTickets1_2, row2_1_multiplierDivisorTickets1_2, row2_1_operationCost1_2
row2_1_multiplierDivisorCost1_2, row2_1_totalCost1_2, secondMid1, row3_1_operationTickets1_3
row3_1_multiplierDivisorTickets1_3, row3_1_operationCost1_3, row3_1_multiplierDivisorCost1_3
row3_1_totalCost1_3, thirdMid1, row4_1_operationTickets1_4
row4_1_multiplierDivisorTickets1_4, row4_1_operationCost1_4, row4_1_multiplierDivisorCost1_4
row4_1_totalCost1_4, row2_2_operationTickets2_2, row2_2_multiplierDivisorTickets2_2
row2_2_operationCost2_2, row2_2_multiplierDivisorCost2_2, row2_2_totalCost2_2, secondMid2
row3_2_operationTickets2_3, row3_2_multiplierDivisorTickets2_3, row3_2_operationCost2_3
row3_2_multiplierDivisorCost2_3, row3_2_totalCost2_3, thirdMid2, row4_2_operationTickets2_4
row4_2_multiplierDivisorTickets2_4, row4_2_operationCost2_4, row4_2_multiplierDivisorCost2_4
row4_2_totalCost2_4, chooseOption, done, nextButton1_1, nextButton2_1, nextButton3_1
nextButton2_2, nextButton3_2, row1_1, row2_1, row3_1, row4_1, _root, nextButton4_1
nextButton1_2, row1_2, row2_2, row3_2, row4_2, nextButton4_2, fourthMid1, fourthMid2
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 11 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 3     | 1         |
| 4     | 10        |

**Qualidade da mensagem de erro do especialista:** 539 arestas de erro no pacote, 539 com mensagem preenchida, **268 mensagens distintas**, e a mais repetida cobre 24% delas.

Isso é remediação **específica**: o especialista escreveu diagnóstico por erro, não uma frase única de template. É o mesmo padrão do 6.17 e é o que permite comparar a qualidade do feedback do robô contra a de um humano.

### Erros reais catalogados neste pacote

- entrada `/` no componente `row2_1_operationTickets1_2` → _"60 is greater than 12, so you can not use division to get from the original number of tickets (12) to the new number of tickets (60)."_
- entrada `/` no componente `row2_1_operationCost1_2` → _"To keep the problem the same, the operator must be the same for the number of tickets you buy and the cost of the tickets. Look at the row labeled "Tickets" to figure out the correct operat…"_
- entrada `*` no componente `row3_1_operationTickets1_3` → _"4 is less than 12, so you can not use multiplication to get from the original number of tickets (12) to the new number of tickets (4)."_
- entrada `*` no componente `row3_1_operationCost1_3` → _"To keep the problem the same, the operator must be the same for the number of tickets you buy and the cost of the tickets. Look at the row labeled "Tickets" to figure out the correct operat…"_

### Escada de dicas real (um passo)

1. The current "Show Your Work Area" in Option 1 displays a sample worksheet. Please Click on the ">>" Button to get to the worksheet for the next problem.
2. Please click on the highlighted button.

## Os 11 problemas

| #   | arquivo `.brd` | título           | resposta correta extraída | \|R\| | passos |
| --- | -------------- | ---------------- | ------------------------- | ----- | ------ |
| 1   | `1.brd`        | Tickets          | `1.25`                    | 4     | 72     |
| 2   | `10.brd`       | Macaroni         | `0.20`                    | 4     | 72     |
| 3   | `11.brd`       | Paint sprayer    | `0.70`                    | 4     | 72     |
| 4   | `2.brd`        | Cellular service | `15`                      | 4     | 72     |
| 5   | `3.brd`        | Theme park pass  | `4`                       | 4     | 72     |
| 6   | `4.brd`        | Work money       | `4`                       | 4     | 72     |
| 7   | `5.brd`        | Lollipops        | `0.33`                    | 3     | 72     |
| 8   | `6.brd`        | Soda             | `1.20`                    | 4     | 72     |
| 9   | `7.brd`        | Cereal           | `0.60`                    | 4     | 72     |
| 10  | `8.brd`        | Cookies          | `86.40`                   | 4     | 72     |
| 11  | `9.brd`        | Gas millage      | `2.02`                    | 4     | 72     |

### Enunciado de exemplo — Cellular service

> You are deciding cellular telephone plan to choose. Which phone company offers a better deal? Option 1: Phones-R-Us charges $60 for 3 months of basic service; Option 2: Tel-E-Phone charges $200 for a year of basic service

Origem do enunciado no Envelope A: o atributo `description` do `package.xml`, porque este pacote não grava o enunciado no `.brd`. Dos 11 enunciados, **11 contêm algum número**.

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

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/7.15_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** cópia byte-a-byte do espelho local, sem tradução nem edição.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 7_15 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/     11 grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 11 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
