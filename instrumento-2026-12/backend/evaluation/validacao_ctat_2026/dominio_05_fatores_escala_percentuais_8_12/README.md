# Domínio 05 — Fatores, escala e porcentagens (MathTutor 8.12)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                               |
| ------------------------------------------------ | --------------------------------------------- |
| Unidade CTAT                                     | `8.12` — 8.12 Factors, Scaling, and Percents  |
| Chave para `--domain`                            | `8_12`                                        |
| Problemas                                        | 19                                            |
| Erros conceituais distintos por problema (\|R\|) | **4.4** · mínimo 4 · 0 problema(s) sem nenhum |
| Erros mecânicos de interface por problema        | 0                                             |
| Passos corretos por problema                     | 25                                            |
| Níveis de dica por problema                      | 73                                            |
| Componentes distintos na interface               | 25                                            |
| KCs declarados no manifesto                      | 5                                             |
| Interfaces                                       | 1 (8.12.html)                                 |

## O que este STI ensina

> Uses scale factors to relate parts of the whole and convert to percents.

_(descrição oficial do `package.xml`, traduzida livremente: Fatores, escala e porcentagens.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **8-12-factors-scaling-and-percents** — `Apply-scale-factor-to-ratio`, `Enter-given-quantities`, `identify-percent`, `Indentify-operation-needed`, `Identify-scale-factor`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/8.12.html`, a mesma para todos os 19 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
totalorigdenomareainput, totalpercentareainput, part1orignumareainput, part1percentareainput
part2orignumareainput, totalorignumareainput, done, part2percentareainput
part1origdenomareainput, part2origdenomareainput, totalnumscalefactorareainput
totalpercentnumareainput, part1numscalefactorareainput, part1percentnumareainput
part2numscalefactorareainput, part2percentnumareainput, part2operatordenompulldownmenu
part2operatornumpulldownmenu, totaloperatornumpulldownmenu, part2denomscalefactorareainput
part1operatordenompulldownmenu, part1operatornumpulldownmenu, part1denomscalefactorareainput
totaloperatordenompulldownmenu, totaldenomscalefactorareainput
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 19 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 4     | 12        |
| 5     | 7         |

**Qualidade da mensagem de erro do especialista:** 209 arestas de erro no pacote, 209 com mensagem preenchida, **33 mensagens distintas**, e a mais repetida cobre 36% delas.

Isso é remediação **específica**: o especialista escreveu diagnóstico por erro, não uma frase única de template. É o mesmo padrão do 6.17 e é o que permite comparar a qualidade do feedback do robô contra a de um humano.

### Erros reais catalogados neste pacote

- entrada `100` no componente `totalorigdenomareainput` → _"No, this is not correct. You are meant to use the number before any scaling to make it into a percentage and not the final percentage."_
- entrada `0.5` no componente `part1orignumareainput` → _"No, this is not correct. You are meant to use the number before any scaling to make it into a percentage and not the final percentage."_
- entrada `0.08` no componente `part2orignumareainput` → _"No, this is not correct. You are meant to use the number before any scaling to make it into a percentage and not the final percentage."_
- entrada `*` no componente `part2operatornumpulldownmenu` → _"No, this is not correct. Which operation do you have to use to scale 5000 to 100? Remember, it should be the same operation as for the total."_

### Escada de dicas real (um passo)

1. Use the total amount given in the question.
2. How many CD copies sold in the first hour after release?
3. Please enter '5000' in the highlighted field.

## Os 19 problemas

| #   | arquivo `.brd`            | título              | resposta correta extraída | \|R\| | passos |
| --- | ------------------------- | ------------------- | ------------------------- | ----- | ------ |
| 1   | `CD sales.brd`            | CD sales            | `50`                      | 4     | 25     |
| 2   | `animal shelter.brd`      | Animal shelter      | `2`                       | 5     | 25     |
| 3   | `bands collection.brd`    | Bands collection    | `1.75`                    | 4     | 25     |
| 4   | `bracelets.brd`           | Bracelets           | `2.5`                     | 5     | 25     |
| 5   | `chemical solution.brd`   | Chemical solution   | `8.7`                     | 4     | 25     |
| 6   | `concert.brd`             | Concert             | `60`                      | 4     | 25     |
| 7   | `cookies.brd`             | Cookies             | `2`                       | 4     | 25     |
| 8   | `deer in garden.brd`      | Deer In garden      | `4`                       | 5     | 25     |
| 9   | `double-booked plane.brd` | Double-booked plane | `1.5`                     | 4     | 25     |
| 10  | `kennel.brd`              | Kennel              | `4`                       | 5     | 25     |
| 11  | `mileage.brd`             | Mileage             | `50`                      | 4     | 25     |
| 12  | `office picnic.brd`       | Office picnic       | `4`                       | 4     | 25     |
| 13  | `pizza party.brd`         | Pizza party         | `5`                       | 5     | 25     |
| 14  | `shed.brd`                | Shed                | `4`                       | 5     | 25     |
| 15  | `stick house.brd`         | Stick house         | `40`                      | 4     | 25     |
| 16  | `texting.brd`             | Texting             | `61`                      | 4     | 25     |
| 17  | `toy robot.brd`           | Toy robot           | `2.3`                     | 4     | 25     |
| 18  | `tree height.brd`         | Tree height         | `10`                      | 5     | 25     |
| 19  | `widgets.brd`             | Widgets             | `200`                     | 4     | 25     |

### Enunciado de exemplo — Mileage

> Ivan and Ada have decided to spend their summer driving 5000 miles from Florida to Alaska by car. They periodically checked their odometer to see how far they traveled. Please help them calculate the percent of their trip completed.

Origem do enunciado no Envelope A: o atributo `description` do `package.xml`, porque este pacote não grava o enunciado no `.brd`. Dos 19 enunciados, **19 contêm algum número**.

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

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/8.12_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** cópia byte-a-byte do espelho local, sem tradução nem edição.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 8_12 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/     19 grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 19 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
