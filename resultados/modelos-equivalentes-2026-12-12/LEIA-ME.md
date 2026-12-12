# Rodada de 12/12/2026: comparação entre modelos equivalentes

Seis modelos geraram grafos de comportamento para os mesmos problemas, com a
mesma configuração, e os grafos foram comparados com os do especialista do CTAT.
A pergunta: **trocar o modelo por outro da mesma faixa muda a qualidade do
grafo?**

Por decisão registrada na Emenda 8 do pré-registro, esta rodada é a base da
análise a partir de 12/12/2026. As campanhas de agosto ficam como histórico:
foram medidas com o instrumento anterior à Emenda 6.

## O que foi rodado

| Modelo | Como rodou |
| --- | --- |
| GPT-6 Luna, Claude Haiku 5.5, Qwen4 35B, Gemma 4 26B | 98 problemas, 3 réplicas |
| Claude Sonnet 5.5, Gemini 4 Neon | 18 problemas sorteados (3 por pacote), 1 réplica |

Seis pacotes do Mathtutor: 6.17, 6.18, 6.27, 7.12, 7.15 e 8.12. São 36 grupos e
1.212 gerações, só com o grupo que recebe a tela. O critério de escolha dos
modelos, os pares, a configuração e a análise foram fixados antes dos resultados,
nas Emendas 7 e 8 de
[`PRE-REGISTRO-VALIDACAO-GRAFOS.md`](../../instrumento-2026-12/docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md).

## O que há nesta pasta

| Arquivo | O que é |
| --- | --- |
| `<pacote>-tela-<modelo>.json` | Um arquivo por grupo: cada problema, cada réplica, as métricas e o resumo do grafo gerado |
| `MANIFESTO.json` | Os 36 grupos, com o SHA-256 de cada arquivo, o commit do código que gerou, os tokens e o custo |
| `juiz/opus-5.5/vereditos.jsonl` | Os 4.550 vereditos do juiz principal do Q5, um por linha |
| `juiz/glm-4.5-raciocinando/` | Os vereditos do segundo juiz, de outra família, na sondagem: 762 das 956 perguntas, em 16 dos 18 problemas. Ele parou no teto de custo, e `falhas.jsonl` traz as 58 perguntas que voltaram sem veredito |
| `juiz/*/MANIFESTO.json` | Qual juiz, com que código, quantos tokens e quanto custou |
| `juiz/referencia-do-corpus.json` | O que o juiz viu de cada problema além do arquivo de grupo: os erros que o especialista catalogou e a descrição da tela |
| `tabelas/RESULTADOS.md` e `resultados.json` | Q1 a Q4 por pacote e por modelo, e os pares fixados |
| `tabelas/Q5.md` e `q5.json` | Q5 por modelo, a validade do juiz, os pares e a concordância entre os dois juízes |
| `tabelas/Q4-SENSIBILIDADE.md` e `q4-sensibilidade.json` | Releitura do Q4 com um critério mais largo de endereçamento, declarada como post hoc |

Ficaram de fora, de propósito: os registros de execução, os ensaios de custo (que
por regra do pré-registro não entram em tabela) e o estado dos lotes do juiz.

## Como conferir

```bash
npm ci
npm run rodada-2026-12:verify
```

O comando confere o SHA-256 de cada arquivo de grupo e dos vereditos contra os
manifestos, e refaz as três tabelas com o código espelhado em
[`instrumento-2026-12/`](../../instrumento-2026-12/), exigindo igualdade byte a
byte com as tabelas desta pasta. Não usa chave de API nem o corpus do
especialista.

## As medidas

| Medida | O que mede |
| --- | --- |
| Q1 | O grafo é íntegro: não tem defeito estrutural |
| Q2 | Que parte dos erros conceituais que o especialista catalogou aparece no grafo gerado. É a medida principal |
| Q3a | Que parte dos passos do especialista aparece, na ordem demonstrada e na ordem que o tutor dele aceita |
| Q3b e Q3c | Os erros e as dicas estão no passo certo |
| Q4 | A mensagem de erro tem substância, fala com o aluno e não entrega a resposta |
| Q5 | Que parte dos erros que o modelo propõe ALÉM do catálogo do especialista um juiz cego considera válida |

## Limites declarados

1. **Um especialista por exercício.** O corpus tem um único grafo de referência
   por problema. Sem um segundo autor não há medida de desacordo entre
   especialistas, e nenhum resultado permite afirmar equivalência com o
   especialista.
2. **O juiz do Q5 é da mesma família de dois geradores.** O Claude Opus 5.5 julga
   erros que o Haiku 5.5 e o Sonnet 5.5 propuseram. O desvio está declarado na
   Emenda 8, com as salvaguardas: juiz cego, um veredito por resposta escrita
   valendo para todos os modelos, e um segundo juiz de outra família na sondagem.
3. **O segundo juiz não julgou tudo.** O GLM-4.5 parou no teto de custo com 762
   das 956 perguntas da sondagem. O que faltou é quase todo do pacote 8.12, o
   último da fila, então a cobertura é parcial e não é aleatória (Emenda 8,
   E8.9). A concordância entre os juízes e a checagem de favorecimento valem
   para os itens que os dois julgaram.
4. **Respostas cortadas.** O teto de saída de 24.000 tokens cortou 18,5% das
   respostas do Qwen4 e 5,1% das do Haiku. Resposta cortada é aproveitada até o
   último item completo.
5. **A sondagem é pequena.** Sonnet e Neon rodaram 18 problemas com uma réplica.
6. **Sem anotação humana.** O Q4 é uma triagem determinística e o Q5 depende de um
   juiz que é um modelo. Nenhum dos dois foi validado contra anotador humano.
7. **Decisões de escopo tomadas com resultados à vista.** Ficar só com os seis
   modelos desta rodada e só com o grupo com a tela foi decidido depois de vistos
   Q1 a Q4 (Emenda 8, E8.2).

## Material de terceiros

Os arquivos desta pasta citam enunciados, respostas e mensagens dos problemas do
CTAT/Mathtutor, porque é sobre eles que as medidas são calculadas. Isso vale para
os seis pacotes, inclusive 6.27 e 7.15, cujos arquivos de origem não estão neste
repositório. A licença MIT do repositório não cobre esse material. Leia
[`DATA-LICENSE.md`](../../DATA-LICENSE.md) e
[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
