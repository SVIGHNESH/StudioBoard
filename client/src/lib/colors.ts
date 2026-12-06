// Presence colours: distinct from each other at cursor size, and dark enough to carry white label text.
export const userColors = [
  "#C2255C",
  "#2B3FF0",
  "#1F7A45",
  "#B4540A",
  "#7A3FE0",
  "#0E7C86",
  "#8A6A00",
  "#111111",
];

export const pickUserColor = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % userColors.length;
  return userColors[index];
};
