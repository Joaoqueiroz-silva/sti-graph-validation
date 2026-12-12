# Campanha com o instrumento da Emenda 6

Roteiro para rodar de novo a campanha de 24/08/2026 com a régua corrigida. O desenho é o
mesmo; o que muda é o instrumento (Emenda 6 do pré-registro) e o que fica registrado.

## O desenho

Dezesseis grupos, três réplicas por problema, semente 42, juiz `glm-4.5`:

| grupos                                                | pacotes                            | modelo                |
| ----------------------------------------------------- | ---------------------------------- | --------------------- |
| controle (sem o bloco de interface) e tela, 12 grupos | 6.17, 6.18, 6.27, 7.12, 7.15, 8.12 | gemini-2.5-flash-lite |
| tela, 1 grupo                                         | 8.12                               | qwen3-max             |
| tela, 3 grupos, fora do desenho                       | 6.21, 8.11, 6.05                   | gemini-2.5-flash-lite |

São 753 gerações previstas. O 6.18 mede dez problemas, não vinte (Emenda 6, E6.2.b).

## Como rodar

Tudo a partir desta pasta. Sem `--executar` nada é gasto.

```bash
# 1. ver o plano e conferir o corpus (não chama modelo)
node rodar-campanha.mjs

# 2. ensaio: um problema, uma réplica, para validar chave, modelos e gravação
node rodar-campanha.mjs --executar --ensaio \
  --destino ~/Projetos/campanhas-ctat/2026-12-emenda-6 --chave-em ~/.openrouter_key

# 3. a campanha inteira
node rodar-campanha.mjs --executar \
  --destino ~/Projetos/campanhas-ctat/2026-12-emenda-6 --chave-em ~/.openrouter_key

# 4. se parar no meio, continua de onde parou
node rodar-campanha.mjs --executar --retomar \
  --destino ~/Projetos/campanhas-ctat/2026-12-emenda-6 --chave-em ~/.openrouter_key

# 5. as tabelas do artigo
node src/resumir-campanha.mjs ~/Projetos/campanhas-ctat/2026-12-emenda-6 \
  --md RESULTADOS-EMENDA-6.md --json RESULTADOS-EMENDA-6.json
```

A chave pode vir de `OPENROUTER_API_KEY` no ambiente ou de um arquivo que contém só ela
(`--chave-em`). Ela nunca é impressa nem gravada.

Outras opções: `--so 6_18,8_12` (só alguns pacotes), `--grupos controle` (só um tipo de
grupo), `--replicas N`, `--teto-usd N` (padrão 45).

## Plano dos modelos equivalentes (Emenda 7)

O mesmo roteiro roda um segundo plano, `--plano equivalentes`, que compara modelos
equivalentes entre si em vez de repetir os de agosto. Todos os grupos são com a tela.

| bloco                       | modelos                                              | o que roda                                      |
| --------------------------- | ---------------------------------------------------- | ----------------------------------------------- |
| principal, 24 grupos        | GPT-6 Luna, Claude Haiku 5.5, Qwen4 35B, Gemma 4 26B | os 98 problemas dos seis pacotes, três réplicas |
| sondagem do topo, 18 grupos | Claude Opus 5.5, Gemini 4 Neon, Claude Sonnet 5.5    | 3 problemas sorteados por pacote, uma réplica   |

São 1.230 gerações. Haiku, Sonnet e Opus são chamados **direto na Anthropic**; os outros
modelos e o juiz, pela OpenRouter. São duas chaves, dois saldos e dois tetos.

```bash
# ver o plano (não gasta)
node rodar-campanha.mjs --plano equivalentes

# ensaio: um problema sorteado, uma réplica, de CADA modelo
node rodar-campanha.mjs --plano equivalentes --executar --ensaio --so 8_12 --sem-juiz \
  --destino ~/Projetos/campanhas-ctat/2026-12-equivalentes \
  --chave-em <chave da OpenRouter> --chave-anthropic-em <chave da Anthropic>

# a rodada: oito grupos ao mesmo tempo, as réplicas de cada problema juntas, sem o juiz
node rodar-campanha.mjs --plano equivalentes --executar --paralelo 8 --replicas-em-paralelo \
  --sem-juiz --teto-usd 13 --teto-anthropic-usd 25 \
  --destino ~/Projetos/campanhas-ctat/2026-12-equivalentes \
  --chave-em <chave da OpenRouter> --chave-anthropic-em <chave da Anthropic>

# tabelas, com a comparação entre modelos par a par
node src/resumir-campanha.mjs ~/Projetos/campanhas-ctat/2026-12-equivalentes \
  --md RESULTADOS-EQUIVALENTES.md --json RESULTADOS-EQUIVALENTES.json
```

Opções deste plano: `--por-pacote N` (tamanho da amostra do topo), `--modelos a,b` (só
alguns modelos), `--paralelo N` (grupos ao mesmo tempo), `--replicas-em-paralelo`,
`--sem-juiz` (gera agora, julga o Q5 depois), `--teto-anthropic-usd N`.

O que vale saber:

- **Mesmo nível de raciocínio.** Os seis modelos que raciocinam rodam em `low`. Sem isso
  cada um usaria o padrão do fabricante.
- **Dois saldos.** O gasto da OpenRouter é o que o provedor informa sobre a chave. O da
  Anthropic é estimado pelos tokens e pela tabela de preços, porque ela não informa o
  gasto de uma chave comum. Cada um tem o seu teto, e a fila para quando qualquer um
  dos dois é atingido.
- **Limite na própria chave.** Vale pôr limite de gasto nos dois provedores. É o único
  freio que não depende deste roteiro. Use os tetos um pouco abaixo dele, porque os
  grupos que já estão rodando quando o teto chega terminam.
- **A chave da Anthropic fica num arquivo.** Não a exporte como variável de ambiente do
  terminal: ferramentas como o Claude Code passariam a cobrar o próprio uso nela.
- **Sem troca de modelo.** Se um modelo recusa ou falha, a réplica é refeita uma vez e,
  se falhar de novo, sai como falha. Nunca é respondida por outro modelo.
- **Falha em paralelo não joga resultado fora.** Se um grupo falha, os que já estavam
  rodando terminam e são guardados; depois o roteiro sai com erro, e `--retomar` roda só
  o que faltou.
- **O juiz roda depois** (Emenda 8). Com `--sem-juiz` os erros extras ficam gravados
  e o Q5 é julgado sem gerar de novo. Ver a seção seguinte.

## Julgar o Q5 depois da geração (Emenda 8)

O juiz é o Claude Opus 5.5, chamado direto na Anthropic, em lote (metade do preço).
Cada resposta errada de um problema é julgada uma vez e vale para todos os modelos
que a propuseram. Um segundo juiz, o GLM-4.5 raciocinando, julga só os problemas da
sondagem, para medir a concordância. Os vereditos ficam em
`<pasta>/juiz/<id do juiz>/` e os arquivos de grupo não são tocados.

```bash
PASTA=~/campanhas-ctat/2026-12-equivalentes

# ver o plano: quantas perguntas o juiz responde (não gasta)
node julgar-campanha.mjs $PASTA --juiz opus-5.5

# ensaio: 50 perguntas ao vivo, numa pasta à parte, para medir o custo por veredito
node julgar-campanha.mjs $PASTA --juiz opus-5.5 --ensaio 50 --executar --teto-usd 2 \
  --chave-anthropic-em ~/.anthropic_key_pesquisa

# o juiz principal, em lote. O custo por veredito é o medido no ensaio, pela metade
node julgar-campanha.mjs $PASTA --juiz opus-5.5 --executar --teto-usd 30 \
  --custo-por-veredito 0.004 --chave-anthropic-em ~/.anthropic_key_pesquisa

# o segundo juiz, só na sondagem, ao vivo
node julgar-campanha.mjs $PASTA --juiz glm-4.5-raciocinando --so-amostra --executar \
  --teto-usd 6.5 --chave-em ~/.openrouter_key_pesquisa

# as tabelas do Q5, com a concordância entre os dois juízes
node src/resumir-juiz.mjs $PASTA --segundo glm-4.5-raciocinando --md Q5.md --json q5.json

# a releitura do Q4 (critério de endereçamento), sem chamar modelo
node src/q4-enderecamento.mjs $PASTA --md Q4-SENSIBILIDADE.md --json q4-sensibilidade.json
```

Se o processo cair com um lote enviado, rodar o mesmo comando de novo RETOMA o
lote; ele não é reenviado. Pergunta que falhou (recusa, erro, resposta sem
veredito) fica em `falhas.jsonl` e só volta com `--repetir-falhas`.

## O que o roteiro garante

- **Um arquivo por grupo.** Pacote, grupo e modelo entram no nome, e um teste garante que
  dois grupos nunca caem no mesmo arquivo.
- **Nada é sobrescrito.** Se o arquivo de um grupo já está no destino, o roteiro para.
- **O resultado bruto sai do repositório.** Cada grupo é copiado para `--destino` assim que
  termina; o roteiro recusa um destino dentro de `results/`.
- **Manifesto.** `MANIFESTO.json` no destino lista cada grupo com SHA-256, tamanho, hora,
  problemas medidos, uso, versão do código e referência usada.
- **Versão do código.** Cada arquivo grava o commit e se havia mudança não gravada. O
  roteiro recusa rodar com mudança não gravada, a menos que se passe `--permitir-sujo`.
- **Teto de custo.** O roteiro para antes do próximo grupo quando o custo acumulado chega
  ao teto. O custo é o que o provedor informa sobre a chave; se ele não responder, vale a
  estimativa pela tabela de `lib/llm/cost-tracker.js`.
- **Falha não passa em silêncio.** Se um grupo não termina, o roteiro para ali e aponta o
  log.

## O que esta campanha não inclui

Ela mede o mesmo desenho de agosto com a régua corrigida, e nada além disso. Ficam de fora,
por não terem emenda escrita:

- a descrição ampliada da tela (`--com-restricoes`), o piso do agente-papagaio e o grupo
  placebo (ver `RESTRICOES-DE-INTERFACE.md`);
- a correção da ordem dos campos entregue ao agente;
- o filtro dos campos que só o tutor aciona no 6.17;
- a resposta correta do 6.18 e a ancoragem de erro e dica pelo campo (Emenda 6, limites).

Os dez problemas `1frac` do 6.18 ficam inaptos. Se a decisão for medi-los, é uma rodada à
parte só deles.
