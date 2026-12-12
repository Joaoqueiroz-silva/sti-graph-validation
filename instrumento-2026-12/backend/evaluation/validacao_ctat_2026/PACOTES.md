# Corpus do experimento — 9 pacotes instalados

Auditoria de 21/08/2026 sobre os **54 pacotes públicos do MathTutor** (CMU), **710 grafos de especialista**, parseados com `backend/evaluation/parse-ctat-brd.js`, o mesmo adaptador que o experimento usa. Zero falha de parse, zero vazamento Envelope A → Envelope B.

Ficaram na pasta apenas os **9 que passam nas quatro portas de aceitação**. Os outros 45 estão catalogados em [`_pacotes_nao_instalados/`](_pacotes_nao_instalados/README.md), com os dados no espelho local `/root/ctat-pacotes-mathtutor/`.

## As portas

| porta  | exige                                                     | por que                                                                                         |
| ------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **G1** | catálogo de erros conceituais, \|R\| ≥ 2 em todo problema | \|R\| é o denominador real do Q2. Sem ele não há cobertura para medir                           |
| **G2** | enunciado textual carregando os números do problema       | o robô é cego a imagem. Se o dado está na figura, ele não resolve                               |
| **G3** | resposta correta extraível e significativa                | `deriveCorrectAnswer` foi escrita para a reta numérica do 6.17 e devolve `-1` em vários pacotes |
| **G4** | interface única, sem `%(…)%` não instanciado              | quebra o estímulo fixo, ou entrega template não materializado ao robô                           |
| **G5** | remediação específica, não frase única de template        | não bloqueia cobertura (que ancora no valor), bloqueia comparação de qualidade de feedback      |

## Os 9 instalados

| #   | pasta                                                                                                          | pacote | unidade                                   | probs | \|R\| | G5  | observação                                               |
| --- | -------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------- | ----- | ----- | --- | -------------------------------------------------------- |
| 01  | [`dominio_01_fracoes_reta_6_17`](dominio_01_fracoes_reta_6_17/README.md)                                       | `6.17` | Identificação de frações na reta numérica | 24    | 3.5   | ok  | base histórica, enunciados em PT-BR (obra derivada)      |
| 02  | [`dominio_02_fracoes_decimais_percentuais_ii_6_21`](dominio_02_fracoes_decimais_percentuais_ii_6_21/README.md) | `6.21` | Frações, decimais e porcentagens II       | 11    | 5.5   | —   | remediação em template (9 msgs distintas em 132 arestas) |
| 03  | [`dominio_03_revisao_percentuais_8_11`](dominio_03_revisao_percentuais_8_11/README.md)                         | `8.11` | Revisão de porcentagens                   | 17    | 5.2   | —   | remediação em template (9 msgs distintas em 204 arestas) |
| 04  | [`dominio_04_fracoes_decimais_percentuais_i_6_05`](dominio_04_fracoes_decimais_percentuais_i_6_05/README.md)   | `6.05` | Frações, decimais e porcentagens I        | 8     | 5     | —   | remediação em template (2 msgs distintas em 96 arestas)  |
| 05  | [`dominio_05_fatores_escala_percentuais_8_12`](dominio_05_fatores_escala_percentuais_8_12/README.md)           | `8.12` | Fatores, escala e porcentagens            | 19    | 4.4   | ok  | passa nas cinco portas                                   |
| 06  | [`dominio_06_raciocinio_proporcional_7_15`](dominio_06_raciocinio_proporcional_7_15/README.md)                 | `7.15` | Raciocínio proporcional                   | 11    | 3.9   | ok  | passa nas cinco portas                                   |
| 07  | [`dominio_07_fatores_escala_6_27`](dominio_07_fatores_escala_6_27/README.md)                                   | `6.27` | Fatores e escala                          | 16    | 3     | ok  | passa nas cinco portas                                   |
| 08  | [`dominio_08_fatores_conversao_7_12`](dominio_08_fatores_conversao_7_12/README.md)                             | `7.12` | Fatores de conversão                      | 18    | 3     | ok  | passa nas cinco portas                                   |
| 09  | [`dominio_09_fracoes_equivalentes_6_18`](dominio_09_fracoes_equivalentes_6_18/README.md)                       | `6.18` | Frações equivalentes                      | 20    | 2.5   | ok  | passa nas cinco portas                                   |

Total: **144 problemas** de especialista com catálogo de erros, em 9 interfaces distintas, sobre 5 tópicos (frações, porcentagens, fatores de escala, conversão de unidades, raciocínio proporcional).

## Ordem sugerida de campanha

1. **8.12** (`dominio_05`) é o mais limpo: 19 problemas, \|R\| 4,4 sem nenhum abaixo de 4, zero erro mecânico, zero placeholder, respostas numéricas e 33 mensagens de erro distintas. Passa nas cinco portas.
2. **6.21 e 8.11** (`dominio_02` e `dominio_03`) têm o maior \|R\|, 5,5 e 5,2. Junto com o 6.05 (`dominio_04`) dividem a mesma interface, então formam uma família com o mesmo estímulo em três séries.
3. **7.12 e 6.27** (`dominio_08` e `dominio_07`) têm perfil idêntico entre si e conteúdo diferente: testam se o resultado se sustenta quando só o tópico muda.
4. **6.17** (`dominio_01`) continua como base histórica e comparação com as campanhas anteriores, mas é o de menor \|R\| (3,5): cada erro achado ou perdido move a cobertura em quase 30 pontos.

> **Estado do instrumento:** as métricas foram reconstruídas em 21/08/2026 (`src/metrics.js`, `src/stats.js`, `src/judge.js`), com 38 testes travando o comportamento, incluindo o oráculo. O protocolo congelado está em [PROTOCOLO.md](PROTOCOLO.md) e a justificativa datada na Emenda 3 do pré-registro. O veredito de RQ1 segue **recusado** até existir um segundo autor no CTAT.

## Licença dos dados

Os pacotes são servidos sem login em `https://mathtutor.web.cmu.edu/tutors/packages/`, o que **não é licença de redistribuição**. Autoria nominal, data de autoria e direito de redistribuição continuam pendentes (ver `DATA-LICENSE.md` do repositório `sti-graph-validation`). Usar para análise é uma coisa; publicar o corpus é outra, e depende de autorização escrita da CMU.
