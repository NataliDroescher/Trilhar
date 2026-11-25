import { useEffect, useState } from "react";

const CHAVE = "roteirizador-notas:tema";

export function aplicarTemaSalvo() {
  if (typeof window === "undefined") return;
  const salvo = localStorage.getItem(CHAVE);
  const escuro = salvo
    ? salvo === "escuro"
    : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", !!escuro);
}

export function useTema() {
  const [escuro, setEscuro] = useState(false);
  useEffect(() => {
    setEscuro(document.documentElement.classList.contains("dark"));
  }, []);
  const alternar = () => {
    const novo = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", novo);
    localStorage.setItem(CHAVE, novo ? "escuro" : "claro");
    setEscuro(novo);
  };
  return { escuro, alternar };
}
