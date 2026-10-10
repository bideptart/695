import { Grid } from '@/assets/icons';

/* The option row (name, then extension) used by the people pickers in chat
   and call forwarding. */
export const ExtensionListView = ({ option }: any) => {
  const { showExtension = true } = option || {};
  return (
    <div className="flex w-full items-center justify-between">
      <div>{option?.label}</div>
      {showExtension && (
        <div className="flex items-center">
          <Grid className="w-4 h-4 " />
          {option?.value}
        </div>
      )}
    </div>
  );
};
