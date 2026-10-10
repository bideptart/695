import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/assets/icons/icon';
import SelectGreeting from '@/components/custom/greeting-select';
import { Switch } from '@/components/ui/switch';
import { GreetingItem } from '@/hooks/common';
import { useIsStarterPlan } from '@/hooks/use-is-starter-plan';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { capitalizeFirstLetter } from '@/lib/utils';
import { FC, useRef } from 'react';
import { useFormContext } from 'react-hook-form';

interface IGREETINGPROPS {
  optionsData: Record<string, GreetingItem[]>;
  mediaOptionsGreetingNotifications: Array<any>;
  formParentKey?: string;
  customClass?: string;
  /* `account` draws the rows as the My Account redesign's slot list (3 Oct
     2026): a coloured icon tile, a title and one sentence, the source and lock
     chips, the switch, and the picker in a panel under the row once the slot
     is on. Only the person's own Greetings page asks for it. Every admin
     screen leaves it out and gets exactly the markup it had before. The
     behaviour - what the switch writes, the stock recording picked on enable,
     the form kept across the upload drawer - is the same code either way. */
  variant?: 'default' | 'account';
}

const CommonGreetingNotification: FC<IGREETINGPROPS> = ({
  optionsData,
  mediaOptionsGreetingNotifications,
  formParentKey = 'greetings',
  customClass = 'h-[calc(100vh_-_17rem)]',
  variant = 'default',
}) => {
  const isStarterPlan = useIsStarterPlan();
  const greetingFormSnapshotRef = useRef<{
    value: any;
    wasDirty: boolean;
  } | null>(null);
  const {
    formState: { dirtyFields, errors },
    getValues,
    watch,
    setValue,
  } = useFormContext<any>();

  const watchMedia = watch(formParentKey);
  const visibleMediaOptions = mediaOptionsGreetingNotifications.filter(
    ({ name }) => !isStarterPlan || !['hold', 'on_hold_music'].includes(name),
  );

  /* Turning a slot on picks its stock recording, rather than leaving an empty
     box above a switch that says the slot is in use. Every tenant is seeded
     with the same defaults, so there is always one to reach for - except ring
     tone, which has no stock recording, and is simply left blank.
     A recording already chosen is never overwritten. */
  const defaultForSlot = (name: string): ISELECTVALUE | null => {
    const stock = (optionsData?.[name] ?? []).find((item) => Boolean(item?.is_default));
    if (!stock) return null;
    return {
      label: stock.name,
      value: stock.filename,
      uuid: stock.uuid,
      is_default: stock.is_default,
    } as ISELECTVALUE;
  };

  const onChangeMedia = (name: string, status: boolean) => {
    setValue(`${formParentKey}.${name}.enabled`, status, {
      shouldDirty: true,
      shouldTouch: true,
    });

    const current = watch(`${formParentKey}.${name}.value`);
    const alreadyChosen = Boolean(current?.value);
    const next = status && !alreadyChosen ? defaultForSlot(name) : null;

    setValue(
      `${formParentKey}.${name}.value`,
      (next ?? ({ label: '', value: '' } as ISELECTVALUE)),
      {
        shouldDirty: true,
        shouldTouch: true,
        // shouldValidate: true,
      },
    );
  };

  const preserveGreetingForm = () => {
    const currentGreetings = getValues(formParentKey);
    let snapshot = currentGreetings;

    try {
      snapshot = JSON.parse(JSON.stringify(currentGreetings));
    } catch {
      // Greeting form values are plain data; retain the current object if cloning ever fails.
    }

    greetingFormSnapshotRef.current = {
      value: snapshot,
      wasDirty: Boolean((dirtyFields as any)?.[formParentKey]),
    };
  };

  const restoreGreetingForm = () => {
    const snapshot = greetingFormSnapshotRef.current;
    if (!snapshot) return;

    setValue(formParentKey, snapshot.value, {
      shouldDirty: snapshot.wasDirty,
      shouldTouch: snapshot.wasDirty,
      shouldValidate: snapshot.wasDirty,
    });
    greetingFormSnapshotRef.current = null;
  };

  /* The recording picker for one slot. One definition for both layouts so the
     two cannot drift: same field name, same upload rule (none for ring tone),
     same option shape. `layout` only carries width classes. */
  const pickerFor = (
    name: string,
    label: string,
    layout: {
      selectCustomClass?: string;
      selectCustomClassSecond?: string;
      audioCustomClass?: string;
    } = {},
  ) => (
    <SelectGreeting
      name={
        name === 'voicemail'
          ? 'voicemail'
          : name === 'menu'
            ? 'prompt'
            : 'greeting'
      }
      isShowUpload={name !== 'ring_tone'}
      {...layout}
      onGreetingUploadStart={preserveGreetingForm}
      onGreetingUploadSuccess={restoreGreetingForm}
      onChangeMedia={(e) =>
        setValue(`${formParentKey}.${name}.value`, e as ISELECTVALUE, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        })
      }
      /* `is_default` matters as much as the uuid: it is what
         tells the player to fetch from the shared default
         path instead of this company's folder, where a stock
         file does not exist. Without it a stock recording
         resolved to a 404 and the row read "Unable to load
         this audio." */
      options={optionsData[name]?.map((item: GreetingItem) => ({
        label: item.name,
        value: item.filename,
        uuid: item.uuid,
        is_default: item.is_default,
      }))}
      value={watch(`${formParentKey}.${name}.value`) || null}
      errors={
        (errors as any)?.[formParentKey]?.[name]?.value?.value?.message ||
        (errors as any)?.[formParentKey]?.[name]?.value?.message
          ? `${label} is required`
          : ''
      }
    />
  );

  if (variant === 'account') {
    /* The same rows, drawn for My Account. Same switch (same id, same
       `disabled`, same handler), same chips with the same accessible text, and
       the picker only once the slot is on - exactly when the default layout
       shows it. A locked slot keeps the greyed, unclickable picker and the
       `aria-describedby` pointing at the full lock sentence. */
    return (
      <div className="acct-slots">
        {visibleMediaOptions.map(
          (
            { name, label, icon, disabled, lockNote, lockLabel, sourceNote, sourceTone, title, blurb, tone },
            index,
          ) => {
            const heading = title || `${capitalizeFirstLetter(label)} message`;
            return (
              <div key={`${name}-${index}`} className="acct-slot">
                <div className="acct-slot-t">
                  <span className={`acct-slot-i${tone ? ` ${tone}` : ''}`} aria-hidden="true">
                    <Icon name={icon} />
                  </span>
                  <div className="acct-slot-x">
                    <b id={`greeting-title-${name}`}>{heading}</b>
                    {blurb ? <p>{blurb}</p> : null}
                  </div>
                  <div className="acct-slot-ctl">
                    {sourceNote ? (
                      <span
                        className={`acct-chip${sourceTone ? ` ${sourceTone}` : ''}`}
                        aria-label={`Where this recording comes from: ${sourceNote}`}
                      >
                        {sourceNote}
                      </span>
                    ) : null}
                    {lockNote ? (
                      <>
                        <Tooltip>
                          <TooltipTrigger
                            type="button"
                            className="acct-chip acct-slot-lock"
                            aria-describedby={`greeting-lock-${name}`}
                          >
                            {lockLabel || 'Set by your company'}
                          </TooltipTrigger>
                          <TooltipContent side="left" className="mcm-infotip">
                            {lockNote}
                          </TooltipContent>
                        </Tooltip>
                        <span id={`greeting-lock-${name}`} className="sr-only">
                          {lockNote}
                        </span>
                      </>
                    ) : null}
                    {name === 'waiting' ? null : (
                      <Switch
                        id={`switch-${name}`}
                        aria-labelledby={`greeting-title-${name}`}
                        checked={watchMedia?.[name]?.enabled ?? false}
                        onCheckedChange={(checked) => onChangeMedia(name, checked)}
                        className="cursor-pointer"
                        disabled={disabled || Boolean(lockNote)}
                      />
                    )}
                  </div>
                </div>
                {watchMedia?.[name]?.enabled ? (
                  <div
                    className={`acct-slot-b${lockNote ? ' pointer-events-none opacity-60' : ''}`}
                    aria-disabled={lockNote ? true : undefined}
                    aria-describedby={lockNote ? `greeting-lock-${name}` : undefined}
                  >
                    <span className="acct-slot-l">Recording</span>
                    <div className="acct-slot-pick">
                      {pickerFor(name, label, {
                        selectCustomClass: 'w-full',
                        selectCustomClassSecond: 'min-w-0 flex-1',
                        audioCustomClass: 'w-full',
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          },
        )}
      </div>
    );
  }

  return (
    <div className={`w-full ${customClass} overflow-y-auto`}>
      <div className="flex flex-col gap-4 p-4 rounded-xl bg-white border border-gray-200 ">
        <div className="w-full">
          {/* `lockNote` marks a row the company rule has frozen on a person's
              own Greetings page: the switch and the picker are greyed out and
              the sentence says why, so a disabled control is not mistaken for
              a broken one. Admin screens never pass it. */}
          {visibleMediaOptions.map(({ name, label, icon, iconClass, disabled, lockNote, lockLabel, sourceNote }, index) => (
            <div
              key={`${name}-${index}`}
              className="flex flex-col gap-4 w-full py-2 first:pt-0 last:pb-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center flex-wrap gap-1">
                  <Icon name={icon} className={iconClass} />
                  <p className="text-gray-900 text-sm font-medium">{`Do you want to add "${capitalizeFirstLetter(label)} message" ?`}</p>
                </div>

                <div className="flex flex-none items-center gap-2">
                  {/* Which level decided this one. A person looking at a slot
                      they did not set has no other way to tell whose recording
                      is playing. Only a person's own Greetings page passes it. */}
                  {sourceNote ? (
                    <span
                      className="inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 text-[11px] font-medium leading-none text-gray-600"
                      aria-label={`Where this recording comes from: ${sourceNote}`}
                    >
                      {sourceNote}
                    </span>
                  ) : null}
                  {/* The lock used to be a sentence on its own line under every
                      row - "Set by your company, so you cannot change it here."
                      four times down one short page, taking more room than the
                      settings themselves. A chip beside the switch it disables
                      says the same thing where the reason is actually wanted,
                      with the full sentence on hover. Only a person's own
                      Greetings page passes `lockNote`; admin screens never do,
                      so nothing else changes.

                      The sentence is ALSO rendered where a screen reader can
                      reach it, and the picker below points `aria-describedby`
                      at it: a tooltip nobody has hovered is not an explanation,
                      and "Set by your company" on its own does not say who or
                      when. */}
                  {lockNote ? (
                    <>
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          className="cursor-default rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600"
                          aria-describedby={`greeting-lock-${name}`}
                        >
                          {lockLabel || 'Set by your company'}
                        </TooltipTrigger>
                        <TooltipContent side="left" className="mcm-infotip">
                          {lockNote}
                        </TooltipContent>
                      </Tooltip>
                      <span id={`greeting-lock-${name}`} className="sr-only">
                        {lockNote}
                      </span>
                    </>
                  ) : null}
                  {name === 'waiting' ? null : (
                    <Switch
                      id={`switch-${name}`}
                      checked={watchMedia?.[name]?.enabled ?? false}
                      onCheckedChange={(checked) => onChangeMedia(name, checked)}
                      className="cursor-pointer"
                      disabled={disabled || Boolean(lockNote)}
                    />
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 w-1/2 template-greeting-control-wrap">
                <div
                  className={`w-80 template-greeting-control${lockNote ? ' pointer-events-none opacity-60' : ''}`}
                  aria-disabled={lockNote ? true : undefined}
                  aria-describedby={lockNote ? `greeting-lock-${name}` : undefined}
                >
                  {watchMedia?.[name]?.enabled && (
                    <>
                      {pickerFor(name, label)}
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CommonGreetingNotification;
