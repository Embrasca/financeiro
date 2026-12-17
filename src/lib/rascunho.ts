/**
 * Alterações ainda não salvas: (1) o navegador pergunta antes de fechar a aba;
 * (2) o rascunho de um formulário fica guardado por 7 dias e volta se a aba fechar sem querer.
 */
import { useEffect } from "react";

const PREFIXO = "financeiro:rascunho:";
const SETE_DIAS = 7 * 24 * 60 * 60 * 1000;

export function useAvisoAoSair(ativo: boolean) {
  useEffect(() => {
    if (!ativo) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [ativo]);
}

export function lerRascunho<T>(chave: string): T | null {
  try {
    const bruto = localStorage.getItem(PREFIXO + chave);
    if (!bruto) return null;
    const { v, em } = JSON.parse(bruto) as { v: T; em: number };
    if (Date.now() - em > SETE_DIAS) {
      localStorage.removeItem(PREFIXO + chave);
      return null;
    }
    return v;
  } catch {
    return null;
  }
}

export function guardarRascunho(chave: string, valor: unknown) {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify({ v: valor, em: Date.now() }));
  } catch {
    /* sem espaço ou bloqueado: segue sem rascunho */
  }
}

export function apagarRascunho(chave: string) {
  try {
    localStorage.removeItem(PREFIXO + chave);
  } catch {
    /* ignora */
  }
}
