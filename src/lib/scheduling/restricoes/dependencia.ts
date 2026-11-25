import type { Violacao } from "../modelo";
import type { RotaSimulada } from "../simulacao";

/**
 * Dependência/precedência: a visita B só começa depois que todas as visitas de `B.dependeDe`
 * terminarem. É verificada sobre a solução inteira, porque A e B podem estar em equipes diferentes.
 * `programaveis` = ids que o motor poderia programar; dependência fora desse conjunto
 * (ex.: nota já executada) é considerada cumprida.
 */
export function verificarDependencias(
  rotas: RotaSimulada[],
  programaveis: ReadonlySet<string>,
): Violacao[] {
  const fim = fimPorVisita(rotas);
  const violacoes: Violacao[] = [];
  for (const r of rotas) {
    for (const p of r.passos) {
      for (const dep of p.visita.dependeDe ?? []) {
        if (!programaveis.has(dep)) continue;
        const f = fim.get(dep);
        if (f === undefined)
          violacoes.push({
            codigo: "DEPENDENCIA",
            visitaId: p.visita.id,
            mensagem: `Depende de ${dep}, que não foi programada`,
          });
        else if (p.inicioMin < f - 1e-9)
          violacoes.push({
            codigo: "DEPENDENCIA",
            visitaId: p.visita.id,
            mensagem: `Começaria antes de ${dep} terminar`,
          });
      }
    }
  }
  return violacoes;
}

/** Horário mais cedo de início de cada visita, dado o fim das visitas de que ela depende. */
export function calcularLiberacao(rotas: RotaSimulada[]): Map<string, number> {
  const fim = fimPorVisita(rotas);
  const liberacao = new Map<string, number>();
  for (const r of rotas)
    for (const p of r.passos)
      for (const dep of p.visita.dependeDe ?? []) {
        const f = fim.get(dep);
        if (f !== undefined)
          liberacao.set(p.visita.id, Math.max(liberacao.get(p.visita.id) ?? -Infinity, f));
      }
  return liberacao;
}

function fimPorVisita(rotas: RotaSimulada[]): Map<string, number> {
  const fim = new Map<string, number>();
  for (const r of rotas) for (const p of r.passos) fim.set(p.visita.id, p.fimMin);
  return fim;
}
