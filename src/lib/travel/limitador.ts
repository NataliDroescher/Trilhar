import { ErroCota } from "./provedores";

export interface EstadoCota {
  /** Dia (AAAA-MM-DD) a que `usadas` se refere. */
  dia: string;
  usadas: number;
}

/**
 * Respeita a cota de um serviço gratuito: espera quando o limite por minuto é atingido
 * e recusa (ErroCota) quando a cota diária acaba. O estado diário é persistido pelo chamador.
 */
export class LimitadorCota {
  private janela: number[] = [];

  constructor(
    readonly porMinuto: number,
    readonly porDia: number,
    public estado: EstadoCota,
    private readonly agora: () => number = Date.now,
    private readonly dormir: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  private hoje(): string {
    const d = new Date(this.agora());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  restantesHoje(): number {
    if (this.estado.dia !== this.hoje()) return this.porDia;
    return Math.max(0, this.porDia - this.estado.usadas);
  }

  async consumir(): Promise<void> {
    const hoje = this.hoje();
    if (this.estado.dia !== hoje) this.estado = { dia: hoje, usadas: 0 };
    if (this.estado.usadas >= this.porDia)
      throw new ErroCota(
        `Cota diária esgotada (${this.porDia} requisições). Usando a estimativa em linha reta até amanhã.`,
      );
    for (;;) {
      const t = this.agora();
      this.janela = this.janela.filter((x) => t - x < 60_000);
      if (this.janela.length < this.porMinuto) break;
      await this.dormir(60_000 - (t - this.janela[0]!) + 50);
    }
    this.janela.push(this.agora());
    this.estado.usadas++;
  }
}
