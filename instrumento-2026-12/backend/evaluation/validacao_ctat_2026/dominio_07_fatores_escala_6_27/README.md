# Domínio 07 — Fatores e escala (MathTutor 6.27)

**PRONTO — passa nas quatro portas do adaptador, roda sem mudança de código**

|                                                  |                                             |
| ------------------------------------------------ | ------------------------------------------- |
| Unidade CTAT                                     | `6.27` — 6.27 Factors and Scaling           |
| Chave para `--domain`                            | `6_27`                                      |
| Problemas                                        | 16                                          |
| Erros conceituais distintos por problema (\|R\|) | **3** · mínimo 3 · 0 problema(s) sem nenhum |
| Erros mecânicos de interface por problema        | 0                                           |
| Passos corretos por problema                     | 11                                          |
| Níveis de dica por problema                      | 39                                          |
| Componentes distintos na interface               | 11                                          |
| KCs declarados no manifesto                      | 6                                           |
| Interfaces                                       | 1 (6.27.html)                               |

## O que este STI ensina

> Asks student to compute factor or scale values using scale factor multiplication.

_(descrição oficial do `package.xml`, traduzida livremente: Fatores e escala.)_

É um tutor **example-tracing** do CTAT, da coleção MathTutor da Carnegie Mellon, para o ensino fundamental II. O aluno resolve um problema contextualizado operando os widgets da tela. A cada ação, o motor compara a tripla `(Selection, Action, Input)` com o grafo autorado por demonstração:

- casou com uma **aresta correta** → o passo é aceito e o tutor avança;
- casou com uma **aresta de erro** → dispara a mensagem de remediação daquele erro específico;
- não casou com nada → rejeita sem diagnóstico ("não é isso"), sem saber o que o aluno pensou.

Essa terceira linha é o motivo de o catálogo de erros ser o objeto central do experimento: é ele que separa um tutor que **diagnostica** de um que apenas **corrige**.

### Componentes de conhecimento (KCs) declarados

- **6-27-factors-and-scaling** — `enter-given-to`, `enter-factor`, `enter-given-from`, `complete-sentence`, `scale-completed`, `enter-per1`

Esses identificadores entram no Envelope A, ou seja, **o robô os recebe**. É a decisão já pré-registrada no 6.17: a decomposição em KCs é dada de graça; o que o robô precisa autorar é o caminho de solução, os erros previstos e as dicas.

## A tela

Interface fixa em `HTML/6.27.html`, a mesma para todos os 16 problemas. Recursos visuais em `Assets/`.

Componentes interativos que o parser extrai das arestas (as `Selection` distintas), que é exatamente a lista que vai para o Envelope A:

```
CV2, A3, done, OV2, CV1, SO1, SF1, SO2, SF2, _root, OV1
```

A tela é o **estímulo fixo** do experimento. O robô autora um grafo para ela sem nunca ver o grafo do especialista (Envelope B). A separação é verificada por teste: nenhum vazamento foi detectado nos 16 arquivos desta pasta.

## O grafo do especialista

Cada `.brd` de `FinalBRDs/` é o grafo de um problema. As arestas trazem a tripla SAI, o `actionType` que separa ação correta de ação com erro, a `buggyMessage` da remediação e a escada de `hintMessage`.

**Erros conceituais por problema** (valores distintos após canonização, já sem os sentinelas mecânicos como `-1` e campo em branco):

| \|R\| | problemas |
| ----- | --------- |
| 3     | 16        |

**Qualidade da mensagem de erro do especialista:** 96 arestas de erro no pacote, 96 com mensagem preenchida, **47 mensagens distintas**, e a mais repetida cobre 13% delas.

Isso é remediação **específica**: o especialista escreveu diagnóstico por erro, não uma frase única de template. É o mesmo padrão do 6.17 e é o que permite comparar a qualidade do feedback do robô contra a de um humano.

### Erros reais catalogados neste pacote

- entrada `10.50` no componente `CV2` → _"Wrong! This number belongs to "They sell" side of the boxes. For this side of the box, try finding the number that can be obtained after scaling."_
- entrada `39` no componente `CV1` → _"Wrong! This number belongs to "They sell" side of the boxes. For this side of the box, try finding the number that can be obtained after scaling."_
- entrada `13` no componente `OV1` → _"Incorrect! This number belongs to "You want" side of the boxes. For this side of the box, try finding the number that is to be scaled."_
- entrada `10.50` no componente `OV1` → _"That number does belong on the left side, but does it really represent the -? Place the number in the box with the correct label!"_

### Escada de dicas real (um passo)

1. Do you remember what the store sells? What was the number of marbles they sell?
2. -
3. Try typing '39' in the highlighted field.

## Os 16 problemas

| #   | arquivo `.brd`          | título                 | resposta correta extraída | \|R\| | passos |
| --- | ----------------------- | ---------------------- | ------------------------- | ----- | ------ |
| 1   | `00bubble.brd`          | Marbles                | `1/3`                     | 3     | 11     |
| 2   | `01vitamin.brd`         | Vitamin containers     | `1/4`                     | 3     | 11     |
| 3   | `02marble.brd`          | Marbles                | `1/2`                     | 3     | 11     |
| 4   | `03sailfish.brd`        | Sailfish               | `3`                       | 3     | 11     |
| 5   | `04pizza.brd`           | Frozen pizza           | `1/4`                     | 3     | 11     |
| 6   | `05notebook.brd`        | Notebooks              | `1/5`                     | 3     | 11     |
| 7   | `06car_trip.brd`        | Car trip               | `50`                      | 3     | 11     |
| 8   | `07defective.brd`       | Defective widgets      | `1/5`                     | 3     | 11     |
| 9   | `08bounce.brd`          | Bouncing ball          | `1/10`                    | 3     | 11     |
| 10  | `09cookie.brd`          | Chocolate chip cookies | `30`                      | 3     | 11     |
| 11  | `10sandwich.brd`        | Sandwiches             | `1/3`                     | 3     | 11     |
| 12  | `11basketball.brd`      | Basketballs            | `1/5`                     | 3     | 11     |
| 13  | `12spring_carnival.brd` | Spring carnival        | `30`                      | 3     | 11     |
| 14  | `13token.brd`           | Video game tokens      | `1/20`                    | 3     | 11     |
| 15  | `14widget.brd`          | Widget manufacturing   | `1/3`                     | 3     | 11     |
| 16  | `15nugget.brd`          | Gold nuggets           | `1/12`                    | 3     | 11     |

### Enunciado de exemplo — Vitamin containers

> Larz and Joey are going to the local store to buy vitamins. Joey likes to buy his vitamins in 9 oz. containers. Larz doesn't like to go to the store that often so he buys a 36 oz. container. If the 36 oz. container costs $8.80, what should the 9 oz. container cost?

Origem do enunciado no Envelope A: o próprio `.brd`, em `startNodeMessages` (mesmo caminho do 6.17). Dos 16 enunciados, **16 contêm algum número**.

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

- **Fonte:** pacote público do MathTutor (CMU), edição HTML, de `https://mathtutor.web.cmu.edu/tutors/packages/`. Espelho local: `/root/ctat-pacotes-mathtutor/6.27_HTML/`.
- **Autoria:** equipe do projeto MathTutor/CTAT (Aleven, McLaren, Sewall e colaboradores). Não há metadado de autor individual nos arquivos, então a classificação honesta é _grafo de referência de autor único não identificado_, e não "especialista identificado".
- **Conteúdo desta pasta:** cópia byte-a-byte do espelho local, sem tradução nem edição.
- **Licença: pendente.** Estar servido sem login não é autorização de redistribuição. Ver `DATA-LICENSE.md` do repositório `sti-graph-validation`. Use para análise; não publique o corpus antes de autorização escrita da CMU.

## Como rodar

```bash
node backend/evaluation/validacao_ctat_2026/run-benchmark.mjs --domain 6_27 --model gemini-flash-lite
```

> Desde 21/08/2026 o executor carrega o `.env` sozinho e **aborta** se faltar chave, então a linha acima também funciona sem o prefixo `DOTENV_CONFIG_PATH`.

## Estrutura da pasta

```
FinalBRDs/     16 grafos do especialista (Envelope B)
HTML/          interface do aluno (estímulo fixo do Envelope A)
Assets/        imagens e CSS da interface
package.xml    manifesto: enunciados, KCs e mapeamento problema → .brd → interface
README.md      esta ficha
```

---

_Ficha gerada em 21/08/2026. Todos os números vieram do parse real dos 16 arquivos `.brd` desta pasta com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa._
