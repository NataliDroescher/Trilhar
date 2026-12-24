import { useState, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { useAppStore } from "@/store/useAppStore";

/**
 * Arrastar notas da lista (ou blocos do cronograma) para a linha de uma equipe. Se a nota
 * arrastada faz parte da seleção, vai a seleção inteira. Pelo teclado, o caminho é o botão
 * "Destinar para equipe".
 */
export function ArrastarNotas({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  const iniciar = (e: DragStartEvent) => {
    const id = e.active.data.current?.["visita"] as string | undefined;
    if (!id) return;
    const { selecao } = useAppStore.getState();
    setIds(selecao.includes(id) ? selecao : [id]);
  };

  const soltar = (e: DragEndEvent) => {
    const equipeId = e.over?.data.current?.["equipeId"] as string | undefined;
    const arrastadas = ids;
    setIds([]);
    if (!equipeId || !arrastadas.length) return;
    const s = useAppStore.getState();
    const jaNaEquipe = new Set(s.rotas[equipeId] ?? []);
    const novas = arrastadas.filter((id) => !jaNaEquipe.has(id));
    if (!novas.length) return;
    s.atribuir(novas, equipeId);
    if (arrastadas.length > 1) s.limparSelecao();
    const nome = s.equipes.find((x) => x.id === equipeId)?.nome ?? equipeId;
    toast.success(
      novas.length === 1 ? `${novas[0]} foi para ${nome}` : `${novas.length} foram para ${nome}`,
      { action: { label: "Desfazer", onClick: () => useAppStore.getState().desfazer() } },
    );
  };

  return (
    <DndContext
      sensors={sensores}
      collisionDetection={pointerWithin}
      onDragStart={iniciar}
      onDragEnd={soltar}
      onDragCancel={() => setIds([])}
    >
      {children}
      <DragOverlay dropAnimation={null} zIndex={1050}>
        {ids.length > 0 && (
          <div className="w-max rounded-md border bg-card px-3 py-2 text-xs font-semibold shadow-float">
            {ids.length === 1 ? ids[0] : `${ids.length} equipamentos`}
            <span className="block font-normal text-muted-foreground">
              Solte na linha de uma equipe
            </span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
