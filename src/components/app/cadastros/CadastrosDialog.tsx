import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppStore } from "@/store/useAppStore";
import { Clima } from "./Clima";
import { Deslocamento } from "./Deslocamento";
import { EquipesRestricoes } from "./EquipesRestricoes";
import { TiposServico } from "./TiposServico";

/**
 * Cadastros do planejador. Ficam guardados no navegador (rascunho da store) até haver banco.
 * O estado de abertura fica na store para o mapa poder reabrir o diálogo após desenhar uma área.
 */
export function CadastrosDialog() {
  const aba = useAppStore((s) => s.cadastrosAberto);
  const abrir = useAppStore((s) => s.abrirCadastros);
  return (
    <Dialog open={aba !== null} onOpenChange={(v) => abrir(v ? "equipes" : null)}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col">
        <DialogHeader>
          <DialogTitle>Cadastros</DialogTitle>
          <DialogDescription>
            Restrições das equipes, requisitos dos serviços, deslocamento e clima usados pelo motor
            de programação.
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={aba ?? "equipes"}
          onValueChange={abrir}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="equipes">Equipes</TabsTrigger>
            <TabsTrigger value="tipos">Tipos de serviço</TabsTrigger>
            <TabsTrigger value="deslocamento">Deslocamento</TabsTrigger>
            <TabsTrigger value="clima">Clima</TabsTrigger>
          </TabsList>
          <div className="-mx-6 mt-3 min-h-0 flex-1 overflow-y-auto px-6 pb-1">
            <TabsContent value="equipes" className="mt-0">
              <EquipesRestricoes />
            </TabsContent>
            <TabsContent value="tipos" className="mt-0">
              <TiposServico />
            </TabsContent>
            <TabsContent value="deslocamento" className="mt-0">
              <Deslocamento />
            </TabsContent>
            <TabsContent value="clima" className="mt-0">
              <Clima />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
