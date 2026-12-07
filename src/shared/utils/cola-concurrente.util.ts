/**
 * EG4 — ejecuta `fn` sobre cada elemento con un máximo de `limite` tareas a la vez, respetando el orden
 * de arranque (los primeros elementos —los que se ven en pantalla— se firman/cargan primero). Nunca lanza:
 * un fallo en un elemento no frena a los demás (la pantalla queda sin esa miniatura, no en blanco).
 */
export async function conConcurrencia<T>(items: readonly T[], limite: number, fn: (item: T, indice: number) => Promise<void>): Promise<void> {
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < items.length) {
      const i = siguiente++;
      try {
        await fn(items[i], i);
      } catch {
        /* best-effort */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limite, items.length)) }, trabajador));
}
