import { useCallback } from "react";
import { toast } from "sonner";
import { construirDataset } from "@/lib/excel/buildDataset";
import {
  arquivosDaPasta,
  baixarExemplo,
  lerArquivos,
  suportaSeletorPasta,
} from "@/lib/excel/readFiles";
import { useAppStore, type FonteDados } from "@/store/useAppStore";

async function processar(files: File[], fonte: FonteDados, silencioso = false) {
  const st = useAppStore.getState();
  st.setCarregando("Lendo planilhas…");
  try {
    // dá um respiro para o indicador aparecer antes do trabalho pesado
    await new Promise((r) => setTimeout(r, 30));
    const { planilhas, ignorados } = await lerArquivos(files);
    const { dataset, diagnostico } = construirDataset(planilhas);
    if (ignorados.length)
      diagnostico.itens.push({
        severidade: "info",
        titulo: `${ignorados.length} arquivo(s) ignorado(s) pelo nome`,
        registros: ignorados,
      });
    st.setDados(dataset, diagnostico, fonte);
    const problemas = diagnostico.itens.filter((i) => i.severidade !== "info").length;
    if (!diagnostico.podeSeguir || (!silencioso && problemas)) st.setDiagnosticoAberto(true);
    if (diagnostico.podeSeguir)
      toast.success(
        `${diagnostico.resumo.notasValidas} notas em ${dataset.paradas.length} equipamentos carregadas`,
      );
  } catch (e) {
    console.error(e);
    toast.error("Não foi possível ler as planilhas", {
      description: e instanceof Error ? e.message : String(e),
    });
  } finally {
    st.setCarregando(null);
  }
}

export function useFonteDados() {
  const fonte = useAppStore((s) => s.fonte);

  const abrirPasta = useCallback(async (fallback: () => void) => {
    if (!suportaSeletorPasta()) {
      fallback();
      return;
    }
    try {
      const handle = await (
        window as unknown as { showDirectoryPicker: (o?: unknown) => Promise<{ name: string }> }
      ).showDirectoryPicker({ mode: "read" });
      const files = await arquivosDaPasta(handle);
      await processar(files, { tipo: "pasta", nome: handle.name, handle });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      fallback();
    }
  }, []);

  const usarArquivos = useCallback(async (lista: FileList | File[]) => {
    const files = Array.from(lista);
    if (!files.length) return;
    const pasta = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath?.split(
      "/",
    )[0];
    await processar(files, {
      tipo: "arquivos",
      nome: pasta || `${files.length} arquivo(s)`,
      files,
    });
  }, []);

  const usarExemplo = useCallback(async () => {
    useAppStore.getState().setCarregando("Baixando planilhas de exemplo…");
    try {
      const files = await baixarExemplo();
      await processar(files, { tipo: "exemplo", nome: "Exemplo · Porto Alegre-RS" });
    } catch (e) {
      useAppStore.getState().setCarregando(null);
      toast.error("Falha ao carregar o exemplo", {
        description: e instanceof Error ? e.message : String(e),
      });
    }
  }, []);

  const recarregar = useCallback(async () => {
    const f = useAppStore.getState().fonte;
    if (!f) return;
    try {
      if (f.tipo === "pasta") {
        const files = await arquivosDaPasta(f.handle);
        await processar(files, f, true);
      } else if (f.tipo === "exemplo") {
        await processar(await baixarExemplo(), f, true);
      } else {
        // Arquivos enviados: relê os mesmos arquivos (o navegador pode exigir nova seleção se mudaram).
        await processar(f.files, f, true);
      }
    } catch (e) {
      toast.error("Não foi possível reler a pasta", {
        description: "Selecione a pasta novamente para recarregar os dados.",
      });
      console.error(e);
    }
  }, []);

  return { fonte, abrirPasta, usarArquivos, usarExemplo, recarregar };
}
