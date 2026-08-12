/**
 * Class-name join. Deliberately three lines rather than a dependency.
 *
 * There is no `clsx`, no `tailwind-merge` and no `cva` here. Plan §12 lists supply-chain
 * compromise as a critical risk with the mitigation "dependency budget"; a string join is not
 * worth a package in an application whose threat model includes the bundle it ships.
 */
export function cn(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ');
}
