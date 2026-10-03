import { Building2, MapPin, Pencil, Star, Trash2 } from 'lucide-react';
import LocationFacts from './location-facts';

/* One location, the same card for the main location and every other one.
   The main location used to be drawn by its own copy of this markup with a
   heavy blue top border, and the two copies had drifted apart. The actions
   and who may use them are passed in unchanged from the page. */

type Props = {
  site: any;
  isMain: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isTrial: boolean;
  isSettingMain?: boolean;
  onView: (site: any) => void;
  onOfficeRules: (site: any) => void;
  onEdit: (site: any) => void;
  onMakeMain?: (site: any) => void;
  onDelete?: (site: any, isDefault: boolean) => void;
};

const FACTS = [
  ['Country', 'country'],
  ['State', 'state'],
  ['City', 'city'],
  ['Postal code', 'postal_code'],
  ['Timezone', 'timezone'],
] as const;

const iconButton =
  'flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40';

const LocationCard = ({
  site,
  isMain,
  canEdit,
  canDelete,
  isTrial,
  isSettingMain,
  onView,
  onOfficeRules,
  onEdit,
  onMakeMain,
  onDelete,
}: Props) => {
  const siteId = site?.site_id || site?.id || site?.uuid || '---';
  const editable = !isTrial && canEdit;
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 transition-shadow hover:shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ucass-primary-200 text-primary">
            <Building2 className="h-5 w-5" />
            {isMain ? (
              <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-green-500" />
            ) : null}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="cursor-pointer truncate text-left text-sm font-semibold text-gray-900 hover:text-primary"
                onClick={() => onView(site)}
                title="See this location's details"
              >
                {site?.name || '---'}
              </button>
              {isMain ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-ucass-primary-200 px-2 py-0.5 text-[11px] font-semibold text-primary">
                  <Star className="h-3 w-3" />
                  Main location
                </span>
              ) : null}
            </div>
            <p className="text-xs text-gray-500">Location ID {siteId}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {editable ? (
            <button
              type="button"
              className="h-8 cursor-pointer rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
              onClick={() => onOfficeRules(site)}
            >
              Office rules
            </button>
          ) : null}
          {editable && !isMain && onMakeMain ? (
            <button
              type="button"
              disabled={isSettingMain}
              title="Make this the main location"
              className="h-8 cursor-pointer rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => onMakeMain(site)}
            >
              Make main
            </button>
          ) : null}
          {editable ? (
            <button
              type="button"
              aria-label={`Edit ${site?.name || 'location'}`}
              title="Edit location"
              className={iconButton}
              onClick={() => onEdit(site)}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {canDelete && onDelete ? (
            <button
              type="button"
              disabled={isMain}
              aria-label={`Delete ${site?.name || 'location'}`}
              title={isMain ? 'The main location cannot be deleted' : 'Delete location'}
              className={`${iconButton} hover:!border-red-200 hover:!bg-red-50 hover:!text-red-600`}
              onClick={() => onDelete(site, isMain)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {!canEdit && !canDelete ? (
            <span className="text-xs font-medium text-gray-400">---</span>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Address</p>
          <p className="text-sm font-medium text-gray-800">{site?.address || '---'}</p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
        {FACTS.map(([label, key]) => (
          <div key={key} className="min-w-0">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              {label}
            </dt>
            <dd className="truncate text-sm font-semibold text-gray-800">{site?.[key] || '---'}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 border-t border-gray-100 pt-1">
        <LocationFacts site={site} />
      </div>
    </div>
  );
};

export default LocationCard;
