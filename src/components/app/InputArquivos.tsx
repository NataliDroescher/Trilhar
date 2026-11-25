import { forwardRef, useImperativeHandle, useRef } from "react";
import { useFonteDados } from "@/hooks/useFonteDados";

export interface InputArquivosHandle {
  abrirPasta: () => void;
  abrirArquivos: () => void;
}

/** Inputs ocultos de fallback: pasta (webkitdirectory) e múltiplos arquivos. */
export const InputArquivos = forwardRef<InputArquivosHandle>(function InputArquivos(_, ref) {
  const pasta = useRef<HTMLInputElement>(null);
  const arquivos = useRef<HTMLInputElement>(null);
  const { usarArquivos } = useFonteDados();
  useImperativeHandle(ref, () => ({
    abrirPasta: () => pasta.current?.click(),
    abrirArquivos: () => arquivos.current?.click(),
  }));
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) void usarArquivos(Array.from(e.target.files));
    e.target.value = "";
  };
  return (
    <>
      <input
        ref={pasta}
        type="file"
        className="hidden"
        multiple
        onChange={onChange}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        aria-hidden
        tabIndex={-1}
      />
      <input
        ref={arquivos}
        type="file"
        className="hidden"
        multiple
        accept=".xlsx,.xls,.xlsm,.csv"
        onChange={onChange}
        aria-hidden
        tabIndex={-1}
      />
    </>
  );
});
