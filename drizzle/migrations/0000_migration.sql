CREATE TABLE public.programacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  nome text NOT NULL,
  data_programacao date NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  nao_atendidas jsonb NOT NULL DEFAULT '[]'::jsonb,
  resumo jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.programacoes TO authenticated;
GRANT ALL ON public.programacoes TO service_role;
ALTER TABLE public.programacoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário vê suas programações" ON public.programacoes FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Usuário cria suas programações" ON public.programacoes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário altera suas programações" ON public.programacoes FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário exclui suas programações" ON public.programacoes FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX programacoes_user_idx ON public.programacoes (user_id, data_programacao DESC);

CREATE TABLE public.equipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programacao_id uuid NOT NULL REFERENCES public.programacoes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  id_equipe text NOT NULL,
  nome text NOT NULL,
  base_lat double precision NOT NULL,
  base_lng double precision NOT NULL,
  jornada_horas numeric NOT NULL DEFAULT 8,
  max_servicos integer NOT NULL DEFAULT 10,
  km_max numeric NOT NULL DEFAULT 120,
  cor integer NOT NULL DEFAULT 1,
  ativa boolean NOT NULL DEFAULT true,
  manual boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.equipes TO authenticated;
GRANT ALL ON public.equipes TO service_role;
ALTER TABLE public.equipes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário vê suas equipes" ON public.equipes FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Usuário cria suas equipes" ON public.equipes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário altera suas equipes" ON public.equipes FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário exclui suas equipes" ON public.equipes FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX equipes_programacao_idx ON public.equipes (programacao_id);

CREATE TABLE public.atribuicoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programacao_id uuid NOT NULL REFERENCES public.programacoes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  id_equipe text NOT NULL,
  id_equipamento text NOT NULL,
  ordem integer NOT NULL,
  travada boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.atribuicoes TO authenticated;
GRANT ALL ON public.atribuicoes TO service_role;
ALTER TABLE public.atribuicoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário vê suas atribuições" ON public.atribuicoes FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Usuário cria suas atribuições" ON public.atribuicoes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário altera suas atribuições" ON public.atribuicoes FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Usuário exclui suas atribuições" ON public.atribuicoes FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX atribuicoes_programacao_idx ON public.atribuicoes (programacao_id);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER programacoes_updated_at BEFORE UPDATE ON public.programacoes
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();