# Teste dos adaptadores públicos com chamadas reais (12/12/2026)

Este teste responde a uma pergunta só: o pacote público consegue gerar um grafo
de ponta a ponta, com chamadas reais aos provedores, sem a infraestrutura
privada da plataforma? A resposta é sim, nos dois caminhos de chamada que os
adaptadores oferecem (OpenRouter e Anthropic).

**Os dois arquivos desta pasta são um ensaio. Eles não entram em nenhuma tabela
da rodada de 12/12/2026**, que foi gerada pela plataforma. O que são os
adaptadores está em [`../LEIA-ME.md`](../LEIA-ME.md).

## O que foi rodado

| Item | Valor |
| --- | --- |
| Código | este repositório, commit `c7e062be`, árvore limpa |
| Corpus | montado com `node scripts/montar-corpus-instrumento.mjs --copiar`, só com o que este repositório traz. O pacote 8.12 ficou completo; os pacotes 6.27 e 7.15 ficaram de fora |
| Problema | `texting`, do pacote 8.12: o sorteado pelo ensaio, com a semente 42 |
| Modelos | Gemma 4 26B pela OpenRouter e Claude Haiku 5.5 direto na Anthropic, uma réplica cada |
| Quando | 12/12/2026, das 19h37 às 19h39, horário de Brasília |

O comando, como está no guia, com o filtro de modelos e os tetos de custo:

```bash
cd instrumento-2026-12/backend/evaluation/validacao_ctat_2026
node rodar-campanha.mjs --plano equivalentes --executar --ensaio --so 8_12 --sem-juiz \
  --modelos gemma-4-26b,claude-haiku-5.5 --teto-usd 0.25 --teto-anthropic-usd 0.25 \
  --destino <pasta fora do repositório> --chave-em <arquivo> --chave-anthropic-em <arquivo>
```

## O que saiu

As duas gerações terminaram na primeira tentativa: três chamadas cada (uma por
agente), sem modelo reserva, sem resposta truncada e sem recusa. O grafo foi
montado e as medidas Q1 a Q4 foram calculadas.

A tabela põe a geração do pacote público ao lado das três réplicas que a rodada
de 12/12/2026 tem para o mesmo problema e o mesmo modelo. Valores em %.

| Medida | Gemma, pacote público | Gemma, rodada | Haiku, pacote público | Haiku, rodada |
| --- | --- | --- | --- | --- |
| Q1 estrutura do grafo | 100 | 100 · 100 · 100 | 100 | 100 · 100 · 100 |
| Q2 cobertura do catálogo de erros | 0,0 | 0,0 · 0,0 · 25,0 | 50,0 | 75,0 · 50,0 · 50,0 |
| Caminho, na ordem aceita pelo tutor | 45,5 | 59,1 · 45,5 · 45,5 | 100,0 | 77,3 · 100,0 · 100,0 |
| Q3c dicas no passo certo | 16,7 (1 de 6) | 0,0 · 0,0 · 0,0 | 36,4 | 11,1 · 90,9 · 18,2 |
| Q4 mensagem de erro adequada | 100 (1 de 1) | 33,3 (1 de 3) · 50,0 (1 de 2) · 83,3 (5 de 6) | 88,0 | 95,8 · 86,7 · 59,1 |
| Passos no grafo (contagem) | 25 | 25 · 25 · 25 | 25 | 25 · 25 · 25 |
| Erros propostos (contagem) | 2 | 5 · 2 · 7 | 50 | 24 · 46 · 39 |
| Tempo (segundos) | 17 | 23 · 14 · 24 | 122 | 97 · 118 · 100 |
| Tokens de entrada por chamada | 5.484 | 5.471, média do pacote 8.12 | 7.807 | 7.815, média do pacote 8.12 |
| Tokens de saída por chamada | 2.455 | 2.419, média do pacote 8.12 | 12.415 | 11.560, média do pacote 8.12 |

## Como ler

- **Haiku.** Ficou dentro da faixa das três réplicas da rodada em todas as medidas.
- **Gemma.** Ficou dentro da faixa no Q2 e no caminho. No Q3c e no Q4 ficou fora,
  por um item em cada medida: uma dica coberta em seis passos, e uma única
  mensagem avaliada, que foi adequada.
- **Tamanho da requisição.** Os tokens de entrada por chamada ficam a menos de
  0,3% da média da rodada no mesmo pacote. A rodada não guarda os tokens por
  problema, então a comparação é com a média do pacote, e não com o mesmo
  problema.
- **O que o teste não mostra.** Uma réplica por modelo, num problema, mostra que
  o caminho funciona. Não é uma comparação estatística entre o adaptador e a
  plataforma.

## Custo

US$ 0,021 na Anthropic e US$ 0,003 na OpenRouter, estimados pelos tokens e pelo
preço de tabela. Lido minutos depois, o uso da chave da OpenRouter tinha subido
cerca de US$ 0,004.

O manifesto traz `custoRealUSD: 0` nos dois grupos. No grupo do Haiku o valor
está certo, porque ele não passa pela OpenRouter. No grupo do Gemma, o roteiro
leu o uso da chave segundos depois das chamadas, antes de o provedor atualizar o
valor. Para quantias pequenas, vale o custo estimado.

## Arquivos

| Arquivo | O que é |
| --- | --- |
| `8_12-tela-gemma-4-26b.json` | Resultado do grupo do Gemma, no mesmo formato dos arquivos da rodada |
| `8_12-tela-claude-haiku-5.5.json` | Resultado do grupo do Haiku, no mesmo formato |
| `MANIFESTO.json` | SHA-256 de cada arquivo, tokens, custo e o commit com que rodou |

Nos dois arquivos de grupo, o campo `registryHash` vale
`adaptador-publico-2026-12`. É a marca de que a geração passou pelos
adaptadores. Nos arquivos da rodada ele vale `045567a2`, a configuração da
plataforma.

Os enunciados e as respostas citados nesses arquivos são do pacote 8.12 do
Mathtutor. Leia [`DATA-LICENSE.md`](../../DATA-LICENSE.md) e
[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) antes de redistribuir.
