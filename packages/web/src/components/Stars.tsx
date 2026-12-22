import { StarIcon } from './Icons';

interface StarsProps {
  value: number;
  size?: number;
}

/** Small 5-star rating display. Purely visual (aria-hidden); pair with a text label. */
export function Stars({ value, size = 13 }: StarsProps) {
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span className="stars" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <StarIcon key={i} size={size} filled={i < rounded} strokeWidth={1.5} />
      ))}
    </span>
  );
}
