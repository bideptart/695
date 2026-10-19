import { Button } from '@/components/ui/button';

/* Why "Add New" under Proofs or Supporting Documents cannot be pressed.
 *
 * The kinds of document come from the number supplier. When that list could
 * not be read, "Add New" was simply grey with nothing said, which read as a
 * broken button; underneath, the form then insisted "At least one proof is
 * required". This says which of the three it is - still loading, could not be
 * loaded (with a way to try again), or every kind is already added - so the
 * person knows whether to wait, retry or carry on. */
const DocumentListNote = ({
  what,
  failed,
  loading,
  count,
  used,
  chooseTypeFirst = false,
  onRetry,
}: {
  what: string;
  failed: boolean;
  loading: boolean;
  count: number;
  used: number;
  chooseTypeFirst?: boolean;
  onRetry: () => void;
}) => {
  if (chooseTypeFirst) {
    return <p className="text-xs text-gray-500">Choose the identity type first to see which {what}s are accepted.</p>;
  }
  if (loading && !count) {
    return <p className="text-xs text-gray-500">Loading the {what} types our number supplier accepts…</p>;
  }
  if (failed && !count) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
      >
        <span className="flex-1 min-w-[12rem]">
          The {what} types could not be loaded from our number supplier, so a {what} cannot be added yet.
          This is a problem on our side; what you have typed is kept.
        </span>
        <Button type="button" variant="outline" className="min-h-9" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (!count) {
    return <p className="text-xs text-gray-500">Our number supplier lists no {what} types for this identity.</p>;
  }
  if (used >= count) {
    return <p className="text-xs text-gray-500">Every accepted {what} type has been added.</p>;
  }
  return null;
};

export default DocumentListNote;
