// Primary colours plus purple (orange and green as extra crayons), for the dots (WebGL needs numbers, so they live here as well as in
// tokens.css; keep the two in step).
export const palette = {
  red: [0.894, 0.2, 0.169], // #e4332b
  orange: [0.949, 0.471, 0.047], // #f2780c
  yellow: [0.98, 0.741, 0.0], // #fabd00
  green: [0.125, 0.647, 0.282], // #20a548
  blue: [0.122, 0.341, 0.863], // #1f57dc
  purple: [0.478, 0.243, 0.878], // #7a3ee0
} as const;

export type ColorName = keyof typeof palette;
