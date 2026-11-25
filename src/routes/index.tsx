import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Workspace } from "@/components/app/Workspace";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Roteirizador de Notas · Programação de equipes de campo" },
      {
        name: "description",
        content: "Leia planilhas Excel, veja no mapa os equipamentos com notas pendentes e roteirize por equipe e prioridade, respeitando serviços, KM e jornada.",
      },
      { property: "og:title", content: "Roteirizador de Notas" },
      {
        property: "og:description",
        content: "Programe o atendimento de notas de serviço do dia seguinte: mapa, prioridades e roteiros por equipe.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <ClientOnly
      fallback={
        <div className="grid h-dvh place-items-center bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <Workspace />
    </ClientOnly>
  );
}
