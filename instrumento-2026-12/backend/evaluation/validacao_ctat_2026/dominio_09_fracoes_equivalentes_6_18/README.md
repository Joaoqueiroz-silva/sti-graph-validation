# Domínio 09 — Frações equivalentes (MathTutor 6.18)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                               |
| ------------------------------------------------ | --------------------------------------------- |
| Unidade CTAT                                     | `6.18` — 6.18 Equivalent Fractions            |
| Chave para `--domain`                            | `6_18`                                        |
| Problemas                                        | 20                                            |
| Erros conceituais distintos por problema (\|R\|) | **2.5** · mínimo 2 · 0 problema(s) sem nenhum |
| Erros mecânicos de interface por problema        | 4.5                                           |
| Passos corretos por problema                     | 22                                            |
| Níveis de dica por problema                      | 53                                            |
| Componentes distintos na interface               | 12                                            |
| KCs declarados no manifesto                      | 6                                             |
| Interfaces                                       | 1 (6.18.html)                                 |

## O que este STI ensina

> Student will use number lines to compare equivalent fractions.

_(descrição oficial do `package.xml`, traduzida livremente: Frações equivalentes.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **6-17_Fraction_Identification** — `DivNumLine`, `FindValueNumLine`, `FracLess1`, `FracGreater1`
- **6-18_Equivalent_Fractions** — `IdenEquivFrac`, `IdenNoneEquivFrac`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/6.18.html`, a mesma para todos os 20 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
numline2_noLabel, numline1, numline2, equals_combo, R1_user, done, numline2_noLabel_denom
numline1_denom, numline2_denom, shield, R1, equals
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 20 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 2     | 10        |
| 3     | 10        |

**Qualidade da mensagem de erro do especialista:** 140 arestas de erro no pacote, 140 com mensagem preenchida, **36 mensagens distintas**, e a mais repetida cobre 57% delas.

Isso é remediação **específica**: o especialista escreveu diagnóstico por erro, não uma frase única de template. É o mesmo padrão do 6.17 e é o que permite comparar a qualidade do feedback do robô contra a de um humano.

### Erros reais catalogados neste pacote

- entrada `2/8` no componente `numline2` → _"Wrong. Place the dot so that it is equivalent to the fraction in Line 1!"_
- entrada `1/8` no componente `numline2` → _"Wrong! You placed 1/8. 2/8 means '2 out of 8 divided parts'. So start at "0" and then move over 2 divided parts to the right."_
- entrada `4/12` no componente `numline2` → _"Wrong. Place the dot so that it is equivalent to the fraction in Line 1!"_
- entrada `3/12` no componente `numline2` → _"Wrong! You placed 3/12. 4/12 means '4 out of 12 divided parts'. So start at "0" and then move over 4 divided parts to the right."_

### Escada de dicas real (um passo)

1. What fraction are you displaying on Line 2? What is its denominator? Enter it and press OK.
2. Fraction on Line 2 should be in "eighths". That means its denominator would be what number?
3. Fractions in "eighths" have denominator of 8. Enter 8 and press OK.

## Os 20 problemas

| #   | arquivo `.brd` | título                       | resposta correta extraída | \|R\| | passos |
| --- | -------------- | ---------------------------- | ------------------------- | ----- | ------ |
| 1   | `01_1.brd`     | 1/4 in eights                | `2/8`                     | 2     | 22     |
| 2   | `02_2.brd`     | Equivalence of 1/3 and 4/12  | `4/12`                    | 3     | 22     |
| 3   | `03_1.brd`     | Equivalence of 4/6 and 1/3   | `1/3`                     | 3     | 22     |
| 4   | `04_2.brd`     | 1/2 in sixths                | `3/6`                     | 2     | 22     |
| 5   | `05_1.brd`     | 8/8 in fifths                | `5/5`                     | 2     | 22     |
| 6   | `06_1.brd`     | 5/10 in fourths              | `2/4`                     | 2     | 22     |
| 7   | `07_2.brd`     | Equivalence of 5/6 and 6/7   | `4/9`                     | 3     | 22     |
| 8   | `08_2.brd`     | Equivalence of 6/10 and 4/5  | `4/5`                     | 3     | 22     |
| 9   | `09_1.brd`     | 6/18 in twelfths             | `4/12`                    | 2     | 22     |
| 10  | `10_2.brd`     | Equivalence of 3/9 and 2/6   | `2/6`                     | 3     | 22     |
| 11  | `11_1.brd`     | 20/10 in sevenths            | `14/7`                    | 2     | 22     |
| 12  | `12_1.brd`     | 3/2 in sixths                | `9/6`                     | 2     | 22     |
| 13  | `13_2.brd`     | Equivalence of 3/4 and 12/16 | `12/16`                   | 3     | 22     |
| 14  | `14_2.brd`     | Equivalence of 14/8 and 7/4  | `7/4`                     | 3     | 22     |
| 15  | `15_1.brd`     | 8/6 in thirds                | `4/3`                     | 2     | 22     |
| 16  | `16_1.brd`     | 8/6 in ninths                | `12/9`                    | 2     | 22     |
| 17  | `17_2.brd`     | Equivalence of 12/8 and 3/2  | `3/2`                     | 3     | 22     |
| 18  | `18_2.brd`     | Equivalence of 7/4 and 21/12 | `21/12`                   | 3     | 22     |
| 19  | `19_1.brd`     | 9/6 in ninths                | `6/4`                     | 2     | 22     |
| 20  | `20_2.brd`     | Equivalence of 12/9 and 10/6 | `10/6`                    | 3     | 22     |

### Enunciado de exemplo — 6/18 in twelfths

> 6/18 is marked on Line 1. Find another fraction that shows the same amount in twelfths. Use Line 2 to find the answer. Six eighteenths equals how many twelfths?

Origem do enunciado no Envelope A: o próprio `.brd`, em `startNodeMessages` (mesmo caminho do 6.17). Dos 20 enunciados, **20 contêm algum número**.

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

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/6.18_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** cópia byte-a-byte do espelho local, sem tradução nem edição.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 6_18 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/     20 grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 20 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
