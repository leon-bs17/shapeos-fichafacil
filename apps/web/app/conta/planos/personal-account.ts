import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export async function requirePersonalAccount() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile, error } = await db.from('usuarios')
    .select('tipo,status_conta').eq('id', user.id).single()
  if (error || !profile || profile.status_conta !== 'ATIVO') redirect('/login')
  if (profile.tipo === 'ALUNO') redirect('/painel')
  if (profile.tipo === 'ADMIN') redirect('/admin')
  if (profile.tipo !== 'PERSONAL') redirect('/login')

  return { db, user }
}
