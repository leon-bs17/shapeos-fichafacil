import type { ReactNode } from 'react'
import './student-theme.css'

export default function PainelLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-background text-foreground">{children}</div>
}
