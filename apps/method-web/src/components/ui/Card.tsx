import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';
import type { IconName } from './Icon';

export function Card({
  children,
  className,
  as: As = 'div',
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article' | 'li';
}): ReactNode {
  return <As className={cn('mv-card', className)}>{children}</As>;
}

export function CardHeader({
  title,
  icon,
  actions,
  description,
  headingLevel = 2,
  id,
}: {
  title: string;
  icon?: IconName;
  actions?: ReactNode;
  description?: string;
  /**
   * Explicit, because the mockups nest cards inside sections and an auto-chosen level produces
   * the classic h2→h4 skip. SC 1.3.1 and 2.4.10 both care; screen-reader users navigate by
   * heading far more than by landmark.
   */
  headingLevel?: 2 | 3 | 4;
  id?: string;
}): ReactNode {
  const Heading = `h${String(headingLevel)}` as 'h2' | 'h3' | 'h4';
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {icon !== undefined ? (
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[var(--radius-control)] bg-accent-soft text-accent-text">
            <Icon name={icon} size={15} />
          </span>
        ) : null}
        <div className="min-w-0">
          <Heading id={id} className="truncate text-section font-semibold text-fg">
            {title}
          </Heading>
          {description !== undefined ? (
            <p className="mt-0.5 text-compact text-fg-muted">{description}</p>
          ) : null}
        </div>
      </div>
      {actions !== undefined ? <div className="shrink-0">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ children, className }: { children: ReactNode; className?: string }): ReactNode {
  return <div className={cn('px-4 pb-4', className)}>{children}</div>;
}
