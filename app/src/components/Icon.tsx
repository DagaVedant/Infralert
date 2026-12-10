type IconProps = {
  name: string;
  filled?: boolean;
  size?: number;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
};

export function Icon({
  name,
  filled = false,
  size = 24,
  className = '',
  'aria-hidden': ariaHidden = true,
}: IconProps) {
  return (
    <span
      className={`icon${filled ? ' filled' : ''}${className ? ` ${className}` : ''}`}
      style={{ fontSize: size }}
      aria-hidden={ariaHidden}
    >
      {name}
    </span>
  );
}
