export function saludo(nombre: string | undefined | null, genero: string | undefined | null, profesional = false): string {
  const normalizado = (genero ?? '').trim().toLowerCase();
  const inicio = normalizado === 'femenino' ? 'Bienvenida' : normalizado === 'masculino' ? 'Bienvenido' : 'Hola';
  const destinatario = nombre?.trim() || '';
  return destinatario ? inicio + ' ' + destinatario : inicio;
}
