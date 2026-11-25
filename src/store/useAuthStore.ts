import { create } from "zustand";
import type { User } from "@supabase/supabase-js";

interface AuthState {
  user: User | null;
  pronto: boolean;
  dialogAberto: boolean;
  setUser: (u: User | null) => void;
  abrirLogin: (v: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  pronto: false,
  dialogAberto: false,
  setUser: (user) => set({ user, pronto: true }),
  abrirLogin: (dialogAberto) => set({ dialogAberto }),
}));
