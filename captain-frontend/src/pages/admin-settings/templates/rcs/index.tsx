import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import CustomSelect from '@/components/custom/custom-select';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon, IconName } from '@/assets/icons/icon';
import { formatDate, handleAlert } from '@/lib/utils';
import useDebounce from '@/hooks/use-debounce';
import {
  deleteInboxApiRcsTemplate,
  getInboxApiRcsTemplateBrands,
  getInboxApiRcsTemplates,
  type InboxApiRcsTemplate,
} from '@/services/api/inbox-api';
import { TEMPLATE_TYPE_META } from './types';
import TextTemplateForm from './text-template-form';
import RichCardTemplateForm from './rich-card-template-form';
import CarouselTemplateForm from './carousel-template-form';
import { RcsTemplateContentPreview } from './preview';
import DiscardConfirmDialog from '../discard-confirm-dialog';
import { useDiscardConfirm } from '../use-discard-confirm';
import Loader from '@/components/custom/loader';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

type RcsTemplateType = 'text' | 'rich_card' | 'carousel';
type View = 'list' | 'choose-type' | 'form';

const CATEGORY_TABS: { label: string; value: RcsTemplateType | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Text', value: 'text' },
  { label: 'Rich Card', value: 'rich_card' },
  { label: 'Carousel', value: 'carousel' },
];

const TYPE_CHOICES: { type: RcsTemplateType; title: string; desc: string; icon: string; iconClass: string }[] = [
  {
    type: 'text',
    title: 'Text',
    desc: 'Send a text message to your customers. Optionally add up to 11 suggested replies or actions.',
    icon: 'MessageStrokIcon',
    iconClass: 'bg-blue-500',
  },
  {
    type: 'rich_card',
    title: 'Rich Card',
    desc: 'A single rich card with image or video, title, description, and up to 4 in-card buttons.',
    icon: 'ImageLine',
    iconClass: 'bg-emerald-500',
  },
  {
    type: 'carousel',
    title: 'Carousel',
    desc: 'Up to 10 swipeable rich cards in one message — great for product showcases.',
    icon: 'VideoLine',
    iconClass: 'bg-purple-500',
  },
];

const RcsTemplates = () => {
  const queryClient: any = useQueryClient();
  const [view, setView] = useState<View>('list');
  const [activeType, setActiveType] = useState<RcsTemplateType>('text');
  const [editingTemplate, setEditingTemplate] = useState<InboxApiRcsTemplate | null>(null);
  const [viewingTemplate, setViewingTemplate] = useState<InboxApiRcsTemplate | null>(null);
  const [deletingTemplate, setDeletingTemplate] = useState<InboxApiRcsTemplate | null>(null);

  const [activeTab, setActiveTab] = useState<RcsTemplateType | 'all'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [searchedText, setSearchedText] = useState('');
  const debouncedSearch = useDebounce(searchedText || '', 600);

  const { data: brandsData } = useQuery({
    queryKey: ['getRcsTemplateBrands'],
    queryFn: () => getInboxApiRcsTemplateBrands(),
  });
  const brands = brandsData?.data?.data || [];

  const { data: templatesData, isLoading } = useQuery({
    queryKey: ['getRcsTemplates', activeTab, brandFilter, debouncedSearch],
    queryFn: () =>
      getInboxApiRcsTemplates({
        template_type: activeTab === 'all' ? undefined : activeTab,
        channel_rcs_infobip_id: brandFilter || undefined,
        search: debouncedSearch || undefined,
      }),
  });
  const templates: InboxApiRcsTemplate[] = templatesData?.data?.data || [];

  const { mutate: mutateDelete, isPending: isDeleting } = useMutation({
    mutationFn: (id: number) => deleteInboxApiRcsTemplate(id),
    onSuccess: () => {
      handleAlert({ text: 'Template deleted successfully', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getRcsTemplates'] });
      setDeletingTemplate(null);
    },
    onError: (error: any) => {
      handleAlert({ text: error?.response?.data?.error?.message || 'Failed to delete template', type: 'error' });
    },
  });

  const brandOptions = useMemo(
    () => [{ label: 'All brands', value: '' }, ...brands.map((b) => ({ label: b.name, value: String(b.channel_rcs_infobip_id) }))],
    [brands],
  );

  const backToList = () => {
    setView('list');
    setEditingTemplate(null);
  };

  // "Discard template?" gate — only prompts when the form actually has
  // unsaved changes (react-hook-form's own isDirty, reported up by each
  // builder form's onDirtyChange). A pristine or already-saved form just
  // goes straight back, matching the reference app's own behavior.
  const discard = useDiscardConfirm(backToList);

  const openCreateFlow = (type: RcsTemplateType) => {
    setActiveType(type);
    setEditingTemplate(null);
    discard.reset();
    setView('form');
  };

  const openEditFlow = (template: InboxApiRcsTemplate) => {
    setActiveType(template.template_type);
    setEditingTemplate(template);
    discard.reset();
    setView('form');
  };

  if (view === 'choose-type') {
    return (
      <BroadcastPage
        title="Choose an RCS template type"
        description="Pick the kind of RCS message you want to build."
        actions={
          <Button type="button" variant={'transparent'} onClick={() => setView('list')}>
            <Icon name="ChevronIcon" className="w-4 h-4 rotate-90" /> Back
          </Button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {TYPE_CHOICES.map((choice) => (
            <button
              key={choice.type}
              type="button"
              onClick={() => openCreateFlow(choice.type)}
              className="text-left card p-5 hover:border-primary transition-colors flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className={`w-10 h-10 rounded-lg ${choice.iconClass} text-white flex items-center justify-center`}>
                  <Icon name={choice.icon as IconName} className="w-5 h-5" />
                </div>
                <Icon name="ChevronIcon" className="w-4 h-4 text-gray-400 -rotate-90" />
              </div>
              <div>
                <p className="font-semibold text-gray-900 dark:text-foreground">{choice.title}</p>
                <p className="text-xs text-gray-500 dark:text-muted-foreground mt-1">{choice.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </BroadcastPage>
    );
  }

  if (view === 'form') {
    const commonProps = {
      brands,
      initialData: editingTemplate,
      onDone: backToList,
      onCancel: discard.requestLeave,
      onDirtyChange: discard.setIsDirty,
    };
    return (
      <>
        <BroadcastPage
          title={editingTemplate ? 'Edit RCS template' : 'New RCS template'}
          actions={
            <Button type="button" variant={'transparent'} onClick={discard.requestLeave}>
              <Icon name="ChevronIcon" className="w-4 h-4 rotate-90" /> Back
            </Button>
          }
        >
          {activeType === 'text' && <TextTemplateForm {...commonProps} />}
          {activeType === 'rich_card' && <RichCardTemplateForm {...commonProps} />}
          {activeType === 'carousel' && <CarouselTemplateForm {...commonProps} />}
        </BroadcastPage>

        <DiscardConfirmDialog
          open={discard.showConfirm}
          onContinue={discard.continueEditing}
          onDiscard={discard.discardAndLeave}
        />
      </>
    );
  }

  return (
    <>
      <BroadcastPage
        title="RCS Templates"
        description="Rich RCS templates — text, rich cards and carousels."
        actions={
          <Button type="button" variant={'outline'} onClick={() => setView('choose-type')} className="min-h-9">
            <Icon name="Plus" className="w-3 h-3" /> New template
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <Input
              type="search"
              placeholder="Search templates..."
              className="w-full sm:w-64 min-h-9 rounded-lg"
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith(' ')) return;
                setSearchedText(value);
              }}
            />
            <div className="w-full sm:w-56">
              <CustomSelect
                options={brandOptions}
                value={brandOptions.find((o) => o.value === brandFilter) || brandOptions[0]}
                handleChange={(option: any) => setBrandFilter(option?.value || '')}
              />
            </div>
            <div className="flex-1" />
            <span className="text-sm text-gray-500 dark:text-muted-foreground whitespace-nowrap">
              {templates.length} template{templates.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex gap-2">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setActiveTab(tab.value)}
                className={`px-4 py-1.5 rounded-full text-sm font-medium ${
                  activeTab === tab.value
                    ? 'bg-primary text-white'
                    : 'bg-gray-100 dark:bg-muted text-gray-700 dark:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="panel-card">
            {isLoading && <div className="p-6 flex w-full items-center justify-center"><Loader variant="blue" size="sm" /></div>}
            {!isLoading && templates.length === 0 && (
              <div className="p-10 text-center text-sm text-gray-500 dark:text-muted-foreground">
                No RCS templates yet. Click "New template" to create one.
              </div>
            )}
            {templates.map((template, index) => {
              const meta = TEMPLATE_TYPE_META[template.template_type] || TEMPLATE_TYPE_META.text;
              return (
                <div
                  key={template.id}
                  className={`flex items-center gap-3 p-3 hover:bg-gray-50 dark:hover:bg-muted/40 transition-colors ${index !== templates.length - 1 ? 'border-b border-gray-100 dark:border-border' : ''}`}
                >
                  <div className={`w-9 h-9 rounded-lg ${meta.iconClass} text-white flex items-center justify-center shrink-0`}>
                    <Icon name={meta.icon as IconName} className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className="font-semibold text-gray-900 dark:text-foreground truncate cursor-pointer hover:text-primary"
                      onClick={() => openEditFlow(template)}
                    >
                      {template.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-muted-foreground">
                      {meta.label} · Updated {formatDate(template.updated_at)}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700 flex items-center gap-1 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-600" /> Approved
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <CustomTooltip text="View" side="top">
                      <button
                        type="button"
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted"
                        onClick={() => setViewingTemplate(template)}
                      >
                        <Icon name="Eye" className="w-4 h-4" />
                      </button>
                    </CustomTooltip>
                    <CustomTooltip text="Edit" side="top">
                      <button
                        type="button"
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted"
                        onClick={() => openEditFlow(template)}
                      >
                        <Icon name="EditStrokIcon" className="w-4 h-4" />
                      </button>
                    </CustomTooltip>
                    <CustomTooltip text="Delete" side="top">
                      <button
                        type="button"
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-50 text-destructive"
                        onClick={() => setDeletingTemplate(template)}
                      >
                        <Icon name="TrashBin" className="w-4 h-4" />
                      </button>
                    </CustomTooltip>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </BroadcastPage>

      {viewingTemplate && (() => {
        const meta = TEMPLATE_TYPE_META[viewingTemplate.template_type] || TEMPLATE_TYPE_META.text;
        const content = viewingTemplate.content || {};
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={() => setViewingTemplate(null)}
          >
            <div
              className="bg-white dark:bg-card rounded-xl max-w-md w-full max-h-[85vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-border shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className={`w-9 h-9 rounded-lg ${meta.iconClass} text-white flex items-center justify-center shrink-0`}>
                    <Icon name={meta.icon as IconName} className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-gray-900 dark:text-foreground">{viewingTemplate.name}</h3>
                    <p className="text-xs text-gray-500 dark:text-muted-foreground">RCS Template</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingTemplate(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500 shrink-0"
                >
                  <Icon name="CloseIcon" className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 py-4 flex flex-col gap-4 overflow-y-auto">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium bg-green-100 text-green-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-600" /> Approved
                  </span>
                  <span>{meta.label}</span>
                  <span>· Updated {formatDate(viewingTemplate.updated_at)}</span>
                </div>

                <RcsTemplateContentPreview templateType={viewingTemplate.template_type} content={content} fallbackName={viewingTemplate.name} />
              </div>

              <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100 dark:border-border shrink-0">
                <Button type="button" variant={'transparent'} onClick={() => setViewingTemplate(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  variant={'primary'}
                  onClick={() => {
                    openEditFlow(viewingTemplate);
                    setViewingTemplate(null);
                  }}
                >
                  Edit
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {deletingTemplate && (
        <AlertConfirm
          {...{
            apiLoading: isDeleting,
            onConfirm: () => mutateDelete(deletingTemplate.id),
            open: Boolean(deletingTemplate),
            setOpen: () => setDeletingTemplate(null),
            headerText: 'Delete Confirmation',
            descriptionTextComp: 'Are you sure, you want to delete this template?',
          }}
        />
      )}
    </>
  );
};

export default RcsTemplates;
