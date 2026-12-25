// Urutan antrean, dipisah dari tampilan supaya bisa dites.

export const nextIndex = (index, length, repeat) =>
  index + 1 < length ? index + 1 : repeat === 'all' && length ? 0 : -1;

// Lagu yang sedang diputar jadi yang pertama, sisanya diacak. `n` mengingat urutan asli.
export function shuffled(queue, index) {
  queue.forEach((track, i) => { track.n = i; });
  const rest = queue.filter((_, i) => i !== index);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return { queue: [queue[index], ...rest], index: 0 };
}

// Lagu yang ditambahkan selama mode acak belum punya `n`, jadi ditaruh di akhir.
export function unshuffled(queue, index) {
  const sorted = queue.toSorted((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9));
  return { queue: sorted, index: sorted.indexOf(queue[index]) };
}
