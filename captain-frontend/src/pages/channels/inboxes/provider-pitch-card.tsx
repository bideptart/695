import { Check, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';

/**
 * Shared "connect this provider" pitch card — icon, title, description,
 * a short checklist of what the provider does for you, and one wide CTA
 * button. Used by whatsapp-cloud-step.tsx (before the Meta popup is
 * launched) and whatsapp-infobip-step.tsx (before continuing to the
 * phone-number field), both of which are gated on a GET .../*_status
 * config check — `helperText` is where each step surfaces that check's
 * result (loading/not-configured/error) without falling back to the
 * loud colored notice boxes the rest of this wizard intentionally
 * dropped (see create-inbox-step.tsx and friends).
 */
interface ProviderPitchCardProps {
  icon: IconType;
  title: string;
  description: string;
  checklist: string[];
  buttonLabel: string;
  onButtonClick: () => void;
  buttonDisabled?: boolean;
  /** True while the Meta popup / token exchange is in flight — swaps the
   * button's leading icon to a spinner instead of the disabled lock. */
  isConnecting?: boolean;
  /** Small muted line under the button — e.g. "Checking configuration…"
   * or "Ask an admin to set INFOBIP_BASE_URL / INFOBIP_API_KEY". Not a
   * colored banner — just quiet, secondary text, matching this wizard's
   * other steps. */
  helperText?: string;
  /** True while `helperText` is reporting an in-flight config check
   * (e.g. "Checking configuration…") rather than a final state
   * (not-configured / error) — shows a small spinner next to the text
   * instead of leaving it looking like a static, possibly-stuck
   * message. */
  helperLoading?: boolean;
}

export const ProviderPitchCard = ({
  icon,
  title,
  description,
  checklist,
  buttonLabel,
  onButtonClick,
  buttonDisabled,
  isConnecting,
  helperText,
  helperLoading,
}: ProviderPitchCardProps) => (
  <div className="rounded-2xl border border-gray-100 p-8 dark:border-gray-800">
    <div className="mb-5 flex size-14 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
      <Icon name={icon} className="size-6" />
    </div>
    <div className="text-lg font-bold text-gray-950 dark:text-white">{title}</div>
    <p className="mt-1 text-sm text-gray-500">{description}</p>

    <div className="mt-5 flex flex-col gap-2.5">
      {checklist.map((item) => (
        <div key={item} className="flex items-start gap-2.5 text-sm text-gray-500">
          <Check className="mt-0.5 size-4 shrink-0 text-gray-400" />
          <span>{item}</span>
        </div>
      ))}
    </div>

    <Button
      type="button"
      variant="default"
      size="lg"
      className="mt-6 w-full"
      disabled={buttonDisabled}
      onClick={onButtonClick}
    >
      {isConnecting ? (
        <Loader2 className="size-4 animate-spin" />
      ) : buttonDisabled ? (
        <Lock className="size-4" />
      ) : null}
      {buttonLabel}
    </Button>
    {helperText && (
      <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-gray-400">
        {helperLoading && <Loader2 className="size-3 shrink-0 animate-spin" />}
        {helperText}
      </p>
    )}
  </div>
);
