const triangles = [
  [2, 15],
  [15, 28],
] as const;

export const rewindMarkPath = triangles
  .map(([tip, edge]) => `M${tip} 16 L${edge} 5 V27 Z`)
  .join(" ");

export function containsRewindMark(x: number, y: number) {
  const distance = Math.abs(y - 16) / 11;
  return (
    distance <= 1 &&
    triangles.some(
      ([tip, edge]) => x >= tip + (edge - tip) * distance && x <= edge,
    )
  );
}
