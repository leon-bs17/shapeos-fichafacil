export function StudentAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR')

  return <span className="personal-avatar" aria-hidden="true">{initials || '?'}</span>
}
