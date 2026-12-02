import { cn } from "@/lib/utils";

export const SLOGAN = "Mais controle. Mais fluxo. Mais resultado.";

/**
 * Marca Trilhar: símbolo (imagem) + nome em texto. O nome é desenhado em texto (e não com a
 * imagem do logo) para ficar legível no tema claro e no escuro: "Tril" na cor do texto e "har"
 * no degradê verde-azulado da marca.
 */
export function Marca({
  tamanho = "sm",
  slogan = false,
  className,
}: {
  tamanho?: "sm" | "lg";
  slogan?: boolean;
  className?: string;
}) {
  const grande = tamanho === "lg";
  return (
    <div className={cn("flex items-center", grande ? "gap-3" : "gap-2", className)}>
      <img
        src="/marca/trilhar-simbolo.png"
        alt=""
        aria-hidden
        className={cn("shrink-0 select-none drop-shadow-sm", grande ? "h-14 w-14" : "h-8 w-8")}
        draggable={false}
      />
      <div className="leading-none">
        <div
          className={cn(
            "font-display font-extrabold tracking-tight",
            grande ? "text-4xl" : "text-[19px]",
          )}
        >
          Tril<span className="marca-degrade">har</span>
        </div>
        {slogan && (
          <div
            className={cn(
              "mt-1 uppercase tracking-[0.16em] opacity-70",
              grande ? "text-[10.5px]" : "text-[8.5px]",
            )}
          >
            {SLOGAN}
          </div>
        )}
      </div>
    </div>
  );
}
