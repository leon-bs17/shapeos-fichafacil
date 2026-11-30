'use client'

export function PrintConfirmation() {
  return <button type="button" onClick={() => window.print()}>Imprimir / salvar em PDF</button>
}
