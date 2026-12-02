/**
 * Adaptador das duas regras originais ("prioridade" e "menor_roteiro") ao motor novo.
 *
 * 1. Visitas que nenhuma equipe pode atender (habilidade, raio, material, sincronismo) saem antes.
 * 2. A distribuição original (src/lib/routing/autoAssign.ts), limitada à região de cada nota,
 *    monta as rotas.
 * 3. As rotas são validadas com TODAS as restrições duras; visitas que violam saem da rota
 *    (a de menor valor primeiro) e o motor tenta reinseri-las onde couberem.
 *
 * Sem os dados novos (habilidades, janelas, almoço…), os passos 1 e 3 não alteram nada e o
 * resultado é o do passo 2 — caracterizado por src/test/lib/legado.snapshot.test.ts.
 */
import type { NaoAtendida, Parada } from "@/lib/domain/types";
import { roteirizar } from "@/lib/routing/autoAssign";
import { valorVisita } from "../objetivos";
import { diagnosticarNaoAtendida } from "./diagnostico";
import type { AvaliacaoRota, EstadoSolucao } from "./estado";
import { custoRotaPonderado, montarResultado, ordemPrioridade, prepararEstado } from "./otimizador";
import { melhoresInsercoes } from "./estado";
import type { EntradaMotor, ResultadoMotor, Solver } from "./solver";

/** Remove visitas não travadas até a rota não violar nada (ou só restarem travadas). */
function repararRota(estado: EstadoSolucao, recursoId: string, removidas: Parada[]): void {
  const r = estado.porId.get(recursoId)!;
  let visitas = estado.rota(recursoId);
  const incompat = visitas.filter((v) => !estado.travadas.has(v.id) && !estado.podeIr(v, r));
  if (incompat.length) {
    removidas.push(...incompat);
    visitas = visitas.filter((v) => !incompat.includes(v));
  }
  let a: AvaliacaoRota = estado.avaliar(r, visitas);
  while (a.violacoes.length) {
    const livres = a.visitas.filter((v) => !estado.travadas.has(v.id));
    if (!livres.length) break;
    const citada = a.violacoes.map((x) => livres.find((v) => v.id === x.visitaId)).find((v) => !!v);
    const sai =
      citada ??
      [...livres].sort((x, y) => valorVisita(x) - valorVisita(y) || -ordemPrioridade(x, y))[0]!;
    removidas.push(sai);
    a = estado.avaliar(
      r,
      a.visitas.filter((v) => v !== sai),
    );
  }
  estado.aplicar(new Map([[recursoId, a]]));
}

export const solverLegado: Solver = {
  id: "legado",
  resolver(entrada: EntradaMotor): ResultadoMotor {
    const { ctx, perfil } = entrada;
    const estado = prepararEstado(entrada);
    const porId = new Map(entrada.visitas.map((v) => [v.id, v]));

    // 1. Sem nenhuma equipe compatível.
    const candidatas = entrada.visitas.filter((v) =>
      estado.recursos.some((r) => estado.podeIr(v, r)),
    );

    // 2. Regra original.
    const leg = roteirizar({
      paradas: candidatas,
      equipes: entrada.equipes,
      fixas: entrada.fixas,
      cfg: ctx.cfg,
      dist: ctx.dist,
      criterio: perfil.criterioLegado ?? "prioridade",
      regiao: ctx.regiao,
    });
    const fixasPorId = new Map(
      Object.values(entrada.fixas)
        .flat()
        .map((v) => [v.id, v]),
    );
    const novas = new Map<string, AvaliacaoRota>();
    for (const r of estado.recursos) {
      const visitas = (leg.rotas[r.id] ?? [])
        .map((id) => porId.get(id) ?? fixasPorId.get(id))
        .filter((v): v is Parada => !!v);
      visitas.forEach((v) => estado.naoAtribuidas.delete(v.id));
      novas.set(r.id, estado.avaliar(r, visitas));
    }
    estado.aplicar(novas);

    // 3. Validação com as restrições novas + reinserção do que saiu.
    const removidas: Parada[] = [];
    for (const r of estado.recursos) repararRota(estado, r.id, removidas);
    for (let i = 0; i < 10 && estado.temDependencias; i++) {
      const dep = estado
        .violacoes()
        .filter(
          (x) => x.codigo === "DEPENDENCIA" && x.visitaId && !estado.travadas.has(x.visitaId),
        );
      if (!dep.length) break;
      for (const x of dep) {
        const dono = estado.recursos.find((r) =>
          estado.rota(r.id).some((v) => v.id === x.visitaId),
        );
        if (!dono) continue;
        const v = estado.rota(dono.id).find((p) => p.id === x.visitaId)!;
        removidas.push(v);
        estado.aplicar(
          new Map([
            [
              dono.id,
              estado.avaliar(
                dono,
                estado.rota(dono.id).filter((p) => p !== v),
              ),
            ],
          ]),
        );
      }
    }
    removidas.forEach((v) => estado.naoAtribuidas.set(v.id, v));
    for (const v of [...removidas].sort(ordemPrioridade)) {
      const [melhor] = melhoresInsercoes(
        estado,
        v,
        (a, r) =>
          custoRotaPonderado(a.custos, perfil) -
          custoRotaPonderado(estado.rotas.get(r.id)!.custos, perfil),
      );
      if (!melhor) continue;
      const antes = estado.instantaneo();
      estado.naoAtribuidas.delete(v.id);
      if (estado.aplicar(new Map([[melhor.recurso.id, melhor.avaliacao]])).length)
        estado.restaurar(antes);
    }

    // Motivos: os da regra original são mantidos; os novos vêm do diagnóstico.
    const naoLegado: NaoAtendida[] = leg.naoAtendidas.filter((n) =>
      estado.naoAtribuidas.has(n.idEquipamento),
    );
    const semEquipe = entrada.visitas
      .filter((v) => !candidatas.includes(v))
      .map((v) => diagnosticarNaoAtendida(estado, v));
    return montarResultado(estado, [...naoLegado, ...semEquipe]);
  },
};
