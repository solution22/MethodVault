/**
 * Ordinary, non-secret text input.
 *
 * Kept strictly separate from <SecretField>. A single "Input" component with an `isSecret` prop
 * is how a secret ends up controlled, in React state, and in a devtools component tree — the two
 * have different requirements and the type system should not let them be confused.
 */
import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/lib/cn';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  /** Visually hide the label but keep it for assistive tech (search boxes, filter rows). */
  readonly labelHidden?: boolean;
  readonly className?: string;
  readonly ref?: Ref<HTMLInputElement>;
}

export function TextField({
  label,
  hint,
  error,
  labelHidden = false,
  className,
  ref,
  ...rest
}: TextFieldProps): ReactNode {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint !== undefined ? hintId : null, error !== undefined ? errorId : null]
    .filter((value): value is string => value !== null)
    .join(' ');

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cn('text-compact font-medium text-fg-secondary', labelHidden && 'mv-sr-only')}>
        {label}
      </label>
      <input
        id={id}
        ref={ref}
        // border-strong, not the decorative hairline: SC 1.4.11 requires 3:1 for the boundary of
        // a control the user has to find. See tokens.css correction 5.
        className={cn(
          'h-9 rounded-[var(--radius-control)] border bg-canvas-sunken px-3 text-body text-fg',
          'placeholder:text-fg-disabled',
          error !== undefined ? 'border-danger-fg' : 'border-border-strong',
        )}
        aria-describedby={describedBy.length > 0 ? describedBy : undefined}
        aria-invalid={error !== undefined ? true : undefined}
        {...rest}
      />
      {hint !== undefined ? (
        <p id={hintId} className="text-label text-fg-muted">
          {hint}
        </p>
      ) : null}
      {error !== undefined ? (
        // Not role="alert": on a field the user is editing, an assertive announcement on every
        // keystroke is hostile. The message is associated via aria-describedby and announced when
        // focus reaches the field, which is SC 3.3.1's actual requirement.
        <p id={errorId} className="text-label text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
