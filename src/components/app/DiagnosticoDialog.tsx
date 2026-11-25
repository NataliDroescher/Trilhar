import { AlertTriangle, CheckCircle2, FileSpreadsheet, Info, XCircle } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

const ICONE = {
  erro: <XCircle className="h-4 w-4 shrink-0 text-destructive" />,
  aviso: <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />,
  info: <Info className="h-4 w-4 shrink-0 text-muted-foreground" />,
};

export function DiagnosticoDialog() {
  const aberto = useAppStore((s) => s.diagnosticoAberto);
  const setAberto = useAppStore((s) => s.setDiagnosticoAberto);
  const d = useAppStore((s) => s.diagnostico);
  if (!d) return null;
  const r = d.resumo;
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Diagnóstico de dados</DialogTitle>
          <DialogDescription>
            {d.podeSeguir
              ? "Os dados podem ser usados. Registros inválidos foram ignorados."
              : "Corrija os erros abaixo e clique em Recarregar dados."}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {d.arquivos.map((a) => (
              <div
                key={a.tipo}
                className={cn(
                  "rounded-md border p-2 text-xs",
                  !a.arquivo && a.obrigatorio && "border-destructive/50 bg-destructive/5",
                )}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
                  {a.tipo}
                </div>
                <div className="mt-1 text-muted-foreground">
                  {a.arquivo ? (
                    <span className="tabular">{a.linhas} linhas</span>
                  ) : a.obrigatorio ? (
                    "não encontrado"
                  ) : (
                    "opcional"
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Resumo
              rotulo="Equipamentos válidos"
              valor={`${r.equipamentosValidos}/${r.equipamentos}`}
            />
            <Resumo
              rotulo="Notas pendentes válidas"
              valor={`${r.notasValidas}/${r.notasPendentes}`}
            />
            <Resumo rotulo="Pontos no mapa" valor={`${r.paradas}`} />
          </div>
          {d.itens.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md bg-success/10 p-3 text-sm">
              <CheckCircle2 className="h-4 w-4 text-success" /> Tudo certo: todas as tabelas
              cruzaram sem problemas.
            </div>
          ) : (
            <Accordion type="multiple" className="rounded-md border">
              {d.itens.map((item, i) => (
                <AccordionItem key={i} value={String(i)} className="px-3 last:border-0">
                  <AccordionTrigger
                    className="py-2.5 text-sm hover:no-underline"
                    disabled={!item.registros?.length}
                  >
                    <span className="flex items-start gap-2 text-left">
                      {ICONE[item.severidade]}
                      <span>
                        <span className="font-medium">{item.titulo}</span>
                        {item.detalhe && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {item.detalhe}
                          </span>
                        )}
                      </span>
                    </span>
                  </AccordionTrigger>
                  {item.registros?.length ? (
                    <AccordionContent>
                      <div className="tabular flex max-h-40 flex-wrap gap-1 overflow-y-auto text-[11px]">
                        {item.registros.map((reg) => (
                          <span key={reg} className="rounded bg-muted px-1.5 py-0.5">
                            {reg}
                          </span>
                        ))}
                      </div>
                    </AccordionContent>
                  ) : null}
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => setAberto(false)}>
            {d.podeSeguir ? "Seguir com os dados" : "Fechar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Resumo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-md bg-muted px-2 py-2">
      <div className="tabular text-lg font-semibold">{valor}</div>
      <div className="text-[11px] text-muted-foreground">{rotulo}</div>
    </div>
  );
}
