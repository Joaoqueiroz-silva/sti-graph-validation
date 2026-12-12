/**
 * agents/ontology-client.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Na plataforma este módulo consulta o serviço de ontologia e devolve vazio
 * quando ele não responde. O experimento de validação não usa a ontologia: o
 * montador do grafo recebe as propostas dos três agentes e é determinístico. As
 * três funções existem para o import do `graphforge.js` espelhado resolver, e
 * devolvem o mesmo formato do caminho sem serviço: listas vazias.
 */
export async function getPrerequisites() {
  return [];
}
export async function getRelationships() {
  return [];
}
export async function getMisconceptions() {
  return [];
}
