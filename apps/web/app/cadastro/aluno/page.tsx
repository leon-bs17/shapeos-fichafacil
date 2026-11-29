import { redirect } from 'next/navigation'

export default function CadastroAlunoPage() {
  redirect('/login?perfil=aluno')
}
