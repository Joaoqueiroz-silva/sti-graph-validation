# Domínio 04 — Frações, decimais e porcentagens I (MathTutor 6.05)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                                   |
| ------------------------------------------------ | ------------------------------------------------- |
| Unidade CTAT                                     | `6.05` — 6.05 Fractions, Decimals, and Percents I |
| Chave para `--domain`                            | `6_05`                                            |
| Problemas                                        | 8                                                 |
| Erros conceituais distintos por problema (\|R\|) | **5** · mínimo 5 · 0 problema(s) sem nenhum       |
| Erros mecânicos de interface por problema        | 0                                                 |
| Passos corretos por problema                     | 37                                                |
| Níveis de dica por problema                      | 151                                               |
| Componentes distintos na interface               | 29                                                |
| KCs declarados no manifesto                      | 7                                                 |
| Interfaces                                       | 1 (6.05.html)                                     |

## O que este STI ensina

> Uses images to demonstrate ratios and asks student to determine corresponding fractions, percents, and decimals.

_(descrição oficial do `package.xml`, traduzida livremente: Frações, decimais e porcentagens I.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **Fractions-Decimals-Percents** — `Enter-As-Decimal`, `Enter-Reduced-Fraction`, `Enter-As-Fraction-Out-100`, `Enter-Unreduced-Ratio`, `Count-Target-Items`, `Count-Total-Items`, `Enter-As-Percent`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/6.05.html`, a mesma para todos os 8 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
total1, unreduced1, ratio1001, percent1, decimal1, reduced1, target2, total2, unreduced2
ratio1002, percent2, decimal2, reduced2, target3, total3, unreduced3, ratio1003, percent3
decimal3, reduced3, target4, total4, unreduced4, ratio1004, percent4, decimal4, reduced4
done, target1
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 8 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 5     | 8         |

**Qualidade da mensagem de erro do especialista:** 96 arestas de erro no pacote, 96 com mensagem preenchida, **2 mensagens distintas**, e a mais repetida cobre 67% delas.

Isso indica remediação **majoritariamente genérica ou incompleta**. Consequência: este pacote serve para medir **cobertura de erros** (Q2, que usa o valor errado como âncora), mas **não** serve como referência humana de qualidade de feedback.

### Erros reais catalogados neste pacote

- entrada `simplify(100/100*10)` no componente `decimal1` → _"Oops! You divided the percent number only by 10. Remember, percents are out of 100, so you should divide them by 100!"_
- entrada `simplify(20/100*10)` no componente `decimal2` → _"Oops! You divided the percent number only by 10. Remember, percents are out of 100, so you should divide them by 100!"_
- entrada `simplify(60/100*10)` no componente `decimal3` → _"Oops! You divided the percent number only by 10. Remember, percents are out of 100, so you should divide them by 100!"_
- entrada `simplify(5/100*10)` no componente `decimal4` → _"Oops! You divided the percent number only by 10. Remember, percents are out of 100, so you should divide them by 100!"_

### Escada de dicas real (um passo)

1. To work through question 1, you must first find the number of shapes that are squares.
2. How many shapes are squares?
3. Try entering 100.

## Os 8 problemas

| #   | arquivo `.brd` | título   | resposta correta extraída | \|R\| | passos |
| --- | -------------- | -------- | ------------------------- | ----- | ------ |
| 1   | `Problem1.brd` | Problem1 | `100/100`                 | 5     | 37     |
| 2   | `Problem2.brd` | Problem2 | `1/20`                    | 5     | 37     |
| 3   | `Problem3.brd` | Problem3 | `5/50`                    | 5     | 37     |
| 4   | `Problem4.brd` | Problem4 | `10/25`                   | 5     | 37     |
| 5   | `Problem5.brd` | Problem5 | `7/10`                    | 5     | 37     |
| 6   | `Problem6.brd` | Problem6 | `38/40`                   | 5     | 37     |
| 7   | `Problem7.brd` | Problem7 | `2/5`                     | 5     | 37     |
| 8   | `Problem8.brd` | Problem8 | `3/15`                    | 5     | 37     |

### Enunciado de exemplo — Problem1

> Using the set of shapes in the picture, answer questions 1 through 4 in the worksheet provided.

Origem do enunciado no Envelope A: o próprio `.brd`, em `startNodeMessages` (mesmo caminho do 6.17). Dos 8 enunciados, **8 contêm algum número**.

## Veredito para o experimento

| Porta | Critério                                                   | Situação                                              |
| ----- | ---------------------------------------------------------- | ----------------------------------------------------- |
| G1    | catálogo de erros conceituais (\|R\| ≥ 2 em todo problema) | passa                                                 |
| G2    | enunciado textual que carrega os números do problema       | passa                                                 |
| G3    | resposta correta extraível e significativa                 | passa                                                 |
| G4    | interface única, sem placeholder `%(…)%` não instanciado   | passa                                                 |
| G5    | remediação específica do especialista (não é frase única)  | **não** — 2 mensagens distintas em 96 arestas de erro |

> G5 não bloqueia a métrica de cobertura, que ancora no **valor** errado e não no texto. Ele bloqueia só as comparações de **qualidade de feedback**.

**Pode entrar em campanha.** O `parse-ctat-brd.js` extrai enunciado, componentes, resposta e KCs sem nenhuma mudança, e o Envelope B sai com os erros ancorados em `wrongAnswer`.

As métricas foram reconstruídas em 21/08/2026 (`src/metrics.js`) e estão travadas pelo teste-oráculo: um robô que copia o especialista tem que tirar 1,00, e um robô sem erro nenhum não pode tirar 1,00. O protocolo de análise congelado está em [PROTOCOLO.md](../PROTOCOLO.md).

## Proveniência e licença

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/6.05_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** cópia byte-a-byte do espelho local, sem tradução nem edição.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 6_05 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/     8 grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 8 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
