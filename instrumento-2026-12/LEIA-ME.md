# Instrumento da rodada de 12/12/2026

Esta pasta traz o código que mediu a rodada de 12/12/2026 (comparação entre
modelos equivalentes) e a parte do sistema que foi medida: os três agentes que
simulam alunos e o montador do grafo. Os dados da rodada estão em
[`resultados/modelos-equivalentes-2026-12-12/`](../resultados/modelos-equivalentes-2026-12-12/).

Com o que está aqui e lá, qualquer pessoa confere todos os números da rodada sem
chave de API e sem o corpus do especialista:

```bash
npm ci
npm run instrumento:verify      # o espelho está íntegro
npm run instrumento:test        # 107 testes do instrumento que não dependem do corpus
npm run rodada-2026-12:verify   # refaz as tabelas a partir dos dados e exige igualdade byte a byte
```

## O que é espelho e o que é adaptador

| O que | Onde | Origem |
| --- | --- | --- |
| Instrumento: roteiros, métricas, juiz, testes, documentação | `backend/evaluation/validacao_ctat_2026/` | **Espelho** byte a byte |
| Sistema avaliado: agentes 3a, 3b e 3c e o montador do grafo | `backend/agents/nodes/agents3-students.js`, `backend/agents/graphforge.js` e o que eles importam | **Espelho** byte a byte |
| Leitura do JSON das respostas, com recuperação de resposta truncada | `backend/agents/extract-json.js` | **Espelho** byte a byte |
| Cliente da Anthropic | `backend/agents/anthropic-client.js` | **Espelho** byte a byte |
| Pré-registro, com as Emendas 1 a 8 | `docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md` | **Espelho** byte a byte |
| Chamada aos modelos, contexto da requisição, configuração dos agentes, custo, registro de eventos, ontologia | os seis arquivos listados abaixo | **Adaptador público** |

O espelho é feito por [`scripts/espelhar-instrumento.mjs`](../scripts/espelhar-instrumento.mjs),
que só copia e nunca edita. [`ESPELHO.sha256`](ESPELHO.sha256) traz o SHA-256 de
cada arquivo espelhado, e [`COMMIT-FONTE.txt`](COMMIT-FONTE.txt) o commit do
repositório da plataforma de onde eles saíram.

Os seis adaptadores públicos, escritos para este repositório:

- `backend/agents/pipeline-core.js`
- `backend/agents/config/agent-registry.js`
- `backend/agents/config/request-context.js`
- `backend/agents/ontology-client.js`
- `backend/lib/logger.js`
- `backend/lib/llm/cost-tracker.js`

## O que não está aqui, e por quê

**A infraestrutura de acesso a modelo da plataforma.** Na plataforma, um único
módulo serve todos os agentes do produto: vários provedores, contingência entre
eles e conexões por usuário. Nada disso é do experimento, e não é publicado. O
instrumento usa seis funções dele, e os adaptadores as oferecem com o mesmo
contrato.

O que os adaptadores mantêm igual ao que rodou: os parâmetros de cada requisição
(modelo, teto de saída, temperatura do agente, nível de raciocínio e a omissão da
temperatura para quem não a aceita), o cliente da Anthropic, a leitura do JSON e
o tempo limite por chamada. O teste
[`__tests__/instrumento-2026-12.adaptadores.test.mjs`](../__tests__/instrumento-2026-12.adaptadores.test.mjs)
confere a configuração efetiva de cada um dos seis modelos, dos três agentes e
dos três juízes contra [`fixtures/config-efetiva.json`](fixtures/config-efetiva.json),
que foi calculada com o código da plataforma.

O que os adaptadores fazem diferente: não há modelo reserva. Na plataforma, uma
chamada que falha é refeita num modelo de contingência, e o instrumento descarta
a réplica quando isso acontece. Aqui a falha sobe como erro e a réplica é
refeita. O efeito sobre os dados é o mesmo: nenhuma resposta de outro modelo
entra na medida. A chamada pela OpenRouter usa `fetch`, e não a biblioteca
LangChain.

**Os adaptadores não foram o código que gerou os dados publicados.** Eles existem
para a geração poder ser repetida sem a infraestrutura privada. Em 12/12/2026
eles geraram dois grafos com chamadas reais, como ensaio:
[`teste-dos-adaptadores-2026-12-12/`](teste-dos-adaptadores-2026-12-12/LEIA-ME.md).

**O corpus do especialista.** Os grafos de comportamento do CTAT/Mathtutor são
material de terceiros. Nenhum arquivo deles entra no espelho. O arquivo
[`CORPUS.sha256`](CORPUS.sha256) identifica cada um dos 123 arquivos que a rodada
leu (SHA-256, tamanho e caminho), e
[`scripts/montar-corpus-instrumento.mjs`](../scripts/montar-corpus-instrumento.mjs)
monta o corpus no lugar que o instrumento espera:

- os pacotes 6.17, 6.18, 7.12 e 8.12 têm arquivos idênticos em `cases/` e
  `datasets/` deste repositório, e o roteiro os copia com `--copiar`;
- os pacotes 6.27 e 7.15 não estão neste repositório. É preciso obtê-los na
  origem (`https://mathtutor.web.cmu.edu/tutors/packages/`) e apontar a pasta
  com `--de`.

Leia [`DATA-LICENSE.md`](../DATA-LICENSE.md) e
[`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) antes de usar ou
redistribuir qualquer arquivo do corpus.

## Refazer as tabelas

As três análises leem só os dados publicados:

```bash
I=instrumento-2026-12/backend/evaluation/validacao_ctat_2026
R=resultados/modelos-equivalentes-2026-12-12

node $I/src/resumir-campanha.mjs $R                                 # Q1 a Q4 por pacote e por modelo, e os pares
node $I/src/resumir-juiz.mjs $R --segundo glm-4.5-raciocinando      # Q5, validade do juiz e concordância
node $I/src/q4-enderecamento.mjs $R                                 # releitura de sensibilidade do Q4
```

## Gerar de novo

Gerar de novo chama os modelos, custa dinheiro e não reproduz os mesmos grafos:
a temperatura dos agentes é maior que zero. São precisos o corpus montado e as
chaves `OPENROUTER_API_KEY` e `ANTHROPIC_API_KEY`.

```bash
node scripts/montar-corpus-instrumento.mjs --copiar --de <pasta com 6.27 e 7.15>

cd instrumento-2026-12/backend/evaluation/validacao_ctat_2026
node rodar-campanha.mjs --plano equivalentes                 # o plano, sem gastar
node rodar-campanha.mjs --plano equivalentes --executar --ensaio --so 8_12 --sem-juiz \
  --destino <pasta nova> --chave-em <arquivo> --chave-anthropic-em <arquivo>
```

O guia completo, com a rodada inteira e o julgamento do Q5, é o
[`CAMPANHA-EMENDA-6.md`](backend/evaluation/validacao_ctat_2026/CAMPANHA-EMENDA-6.md).
A rodada de 12/12/2026 custou cerca de US$ 12 na OpenRouter e US$ 9 na Anthropic
para gerar. Julgar o Q5 custou cerca de US$ 20 na Anthropic (juiz principal) e
US$ 5 na OpenRouter (segundo juiz, que parou no teto de custo antes do fim).

## Limites

1. O repositório da plataforma é privado. O commit em `COMMIT-FONTE.txt` não
   pode ser conferido de fora; o que se confere de fora é que o código espelhado
   reproduz, byte a byte, as tabelas publicadas a partir dos dados publicados.
2. Parte dos testes espelhados lê o corpus do especialista e só roda com ele
   montado. `npm run instrumento:test` roda os que não dependem dele.
3. Os documentos espelhados citam arquivos da plataforma que não são publicados.
   Esses links aparecem quebrados aqui, de propósito, e a verificação de links
   os conta à parte.
4. Os adaptadores foram conferidos de dois jeitos: por teste, contra a
   configuração que o código da plataforma produziu, e por duas gerações reais
   em 12/12/2026, uma pela OpenRouter e uma pela Anthropic, no mesmo problema
   (veja [`teste-dos-adaptadores-2026-12-12/`](teste-dos-adaptadores-2026-12-12/LEIA-ME.md)).
   As duas terminaram sem erro e ficaram perto das réplicas da rodada. Isso
   mostra que o caminho funciona. Não é uma comparação estatística entre o
   adaptador e a plataforma.
