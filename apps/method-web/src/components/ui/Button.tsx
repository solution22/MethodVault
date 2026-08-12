import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';
import type { IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly iconLeft?: IconName;
  readonly iconRight?: IconName;
  readonly className?: string;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children?: ReactNode;
}

/**
 * `primary` uses --color-accent-strong (#6E4BF0), NOT the mockup's #7C5CFF.
 *
 * White on #7C5CFF measures 4.42:1 and fails SC 1.4.3. #6E4BF0 measures 5.38:1 and is
 * indistinguishable at a glance. The brand violet survives untouched everywhere it is not
 * carrying text — the active nav bar, the progress arcs, the focus glow. See tokens.css
 * correction 2.
 */
const VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary:
    'bg-accent-strong text-white hover:bg-accent-hover active:bg-accent-strong border border-transparent',
  secondary:
    'bg-surface-raised text-fg border border-border-strong hover:bg-surface-hover',
  ghost: 'bg-transparent text-fg-secondary border border-transparent hover:bg-surface-hover hover:text-fg',
  danger: 'bg-transparent text-danger-fg border border-danger-border hover:bg-danger-bg',
};

/**
 * Minimum height 32px at `sm`, not 24px.
 *
 * SC 2.5.8 asks for 24×24. Plan §8 raises it to 32px for the copy and reveal controls in dense
 * rows, and having two minimum sizes in one design system is how the smaller one ends up on the
 * reveal button. One floor, 32px, everywhere.
 */
const SIZES: Readonly<Record<ButtonSize, string>> = {
  sm: 'h-8 min-w-8 px-2.5 text-compact gap-1.5',
  md: 'h-9 px-3.5 text-body gap-2',
  lg: 'h-11 px-5 text-body gap-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  iconLeft,
  iconRight,
  className,
  children,
  type = 'button',
  ref,
  ...rest
}: ButtonProps): ReactNode {
  return (
    <button
      // Defaults to "button". A bare <button> inside a <form> submits it, and CSP
      // form-action 'none' would then turn a missed prop into a broken page rather than a
      // navigation — better, but still a bug. Explicit is safer.
      type={type}
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center rounded-[var(--radius-control)] font-medium',
        'transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:text-fg-disabled',
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {iconLeft !== undefined ? <Icon name={iconLeft} size={16} /> : null}
      {children}
      {iconRight !== undefined ? <Icon name={iconRight} size={16} /> : null}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'iconLeft' | 'iconRight'> {
  readonly icon: IconName;
  /** Required. An icon-only control with no accessible name is a WCAG 4.1.2 failure. */
  readonly label: string;
}

/**
 * Icon-only button. 32×32 minimum — these are exactly the dense-row controls plan §8 singles out.
 */
export function IconButton({ icon, label, className, size = 'sm', ...rest }: IconButtonProps): ReactNode {
  return (
    <Button
      aria-label={label}
      size={size}
      className={cn('w-8 min-w-8 px-0', className)}
      {...rest}
    >
      <Icon name={icon} size={16} />
    </Button>
  );
}
