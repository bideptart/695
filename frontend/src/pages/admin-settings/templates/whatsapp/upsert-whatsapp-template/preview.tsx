import type { FC } from 'react';
import { ArrowLeft, Store } from 'lucide-react';

interface ITemplatePreviewProps {
  components: any[];
}

const TemplatePreview: FC<ITemplatePreviewProps> = ({ components }) => {
  const list = Array.isArray(components) ? components : [];
  const header = list.find((c) => c?.type === 'HEADER');
  const body = list.find((c) => c?.type === 'BODY');
  const footer = list.find((c) => c?.type === 'FOOTER');
  const buttonsGroup = list.find((c) => c?.type === 'BUTTONS');
  const buttons: any[] = Array.isArray(buttonsGroup?.buttons) ? buttonsGroup.buttons : [];

  return (
    <div>
      <p className="mb-2 text-xs font-semibold tracking-wide text-center uppercase text-gray-400 dark:text-muted-foreground">
        Template preview
      </p>
      <div className="mx-auto w-[320px] rounded-[2.2rem] bg-[#0f172a] p-2.5 shadow-xl">
        <div className="flex min-h-[480px] flex-col overflow-hidden rounded-[1.7rem] bg-[#e5ddd5]">
          <div className="flex items-center gap-2 bg-[#075e54] px-4 py-2.5 text-white">
            <ArrowLeft className="size-4 opacity-80" />
            <span className="grid size-7 place-items-center rounded-full bg-white/20">
              <Store className="size-4" />
            </span>
            <span className="text-sm font-semibold">Your Business</span>
          </div>

          <div className="flex-1 p-3">
            <div className="max-w-[250px] overflow-hidden rounded-lg rounded-tl-none bg-white shadow-sm">
              {header?.format && header.format !== 'TEXT' && (
                <div className="grid h-[120px] place-items-center bg-[#cfd8dc] text-xs capitalize text-[#90a4ae]">
                  {header.format.toLowerCase()} attachment
                </div>
              )}
              <div className="px-3 pb-2 pt-2.5">
                {header?.format === 'TEXT' && header?.text && (
                  <p className="mb-1 text-sm font-semibold text-[#111b21]">{header.text}</p>
                )}
                <p className="whitespace-pre-wrap text-sm text-[#111b21]">
                  {body?.text || <span className="text-gray-400">Message body preview will appear here</span>}
                </p>
                {footer?.text && <p className="mt-1.5 text-xs text-[#667781]">{footer.text}</p>}
              </div>
              {buttons.map((button, index) => (
                <div
                  key={index}
                  className="flex items-center justify-center gap-1.5 border-t border-[#e9edef] px-3 py-2.5 text-sm font-medium text-[#027eb5]"
                >
                  {button?.text || 'Button'}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TemplatePreview;
