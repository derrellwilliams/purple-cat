import { icons, type IconName } from "./icons.gen";

/** A Phosphor Duotone icon in the current text colour. */
export function Icon({ name, size }: { name: IconName; size: number }) {
  const { faint, solid } = icons[name];
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
      <path d={faint} opacity="0.2" />
      <path d={solid} />
    </svg>
  );
}
