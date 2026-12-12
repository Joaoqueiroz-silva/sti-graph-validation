## Q4: leitura de sensibilidade do critério de endereçamento

O Q4 registrado não muda. As colunas S1 e S2 releem as mesmas mensagens com um critério mais largo para "fala com o aluno": S1 acrescenta imperativos que a lista do instrumento não tem; S2 acrescenta também a abertura dirigida ao aluno e a pergunta direta. Leitura post hoc, definida depois de ver o Q4 da rodada.

| modelo | problemas | mensagens | sem substância (%) | Q4 registrado (%) | Q4 em S1 (%) | Q4 em S2 (%) | especialista: registrado / S1 / S2 (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| claude-haiku-5.5 | 98 | 4125 | 0 | 85,4 | 89,1 | 97,3 | 75,9 / 75,9 / 87,5 |
| claude-sonnet-5.5 | 18 | 562 | 13,9 | 46,2 | 60,4 | 80,9 | 71,1 / 71,1 / 82,2 |
| gemini-4-neon | 18 | 462 | 0 | 77,5 | 79,4 | 87,5 | 71,1 / 71,1 / 82,2 |
| gemma-4-26b | 95 | 695 | 0 | 61,4 | 65,5 | 71,4 | 76 / 76 / 88 |
| gpt-6-luna | 98 | 7477 | 0 | 91,5 | 92,7 | 94,7 | 75,9 / 75,9 / 87,5 |
| qwen4-35b | 98 | 6429 | 0 | 69,7 | 71,1 | 78,8 | 75,9 / 75,9 / 87,5 |

"Sem substância" é a parte das mensagens com menos de 20 caracteres (critério C1), que nenhuma leitura aprova. A leitura "registrado" foi conferida contra o valor gravado em 1155 réplicas, com 0 divergências.

| par | problemas | registrado (p.p.) | S1 (p.p.) | S2 (p.p.) |
| --- | --- | --- | --- | --- |
| claude-haiku-5.5 − gpt-6-luna | 98 | −6,1 [−9,1; −3,4] | −3,6 [−6,5; −0,8] | +2,6 [+0,5; +4,5] |
| qwen4-35b − gemma-4-26b | 95 | +8,2 [+0,9; +16,1] | +5,5 [−1,8; +13,2] | +7,2 [+0,1; +14,8] |
| qwen4-35b − gpt-6-luna | 98 | −21,8 [−25,3; −18,4] | −21,6 [−25,2; −18,2] | −15,9 [−19; −12,9] |
| claude-sonnet-5.5 − claude-haiku-5.5 | 18 | −40,7 [−50,5; −30,6] | −30,5 [−40; −20,9] | −17,3 [−26,3; −9,4] |
| gemini-4-neon − gemma-4-26b | 18 | +21,7 [+6,5; +37,4] | +19,9 [+5,1; +35,8] | +21,5 [+5,2; +38,9] |
