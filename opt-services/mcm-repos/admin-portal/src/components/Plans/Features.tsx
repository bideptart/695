//@ts-nocheck
import React, { useEffect, useState } from "react";
import { EXPANDED_CATEGORIES, TAB } from "./constant";
import Tab from "../Tab";
import { Chevron } from "@/assets/Icons";
import { INITIAL_FEATURES } from "@/constants";

const normalizeFeatureMap = (payloadData: any, fallbackPayloadData?: any) => {
  const selectedPayload = [payloadData, fallbackPayloadData].find(
    (payload) =>
      payload?.plan_features && Object.keys(payload.plan_features).length,
  );

  return selectedPayload ? selectedPayload.plan_features : INITIAL_FEATURES;
};

const FeatureWithTrialTab = ({
  payloadProp,
  setPayloadProp,
  initialData = {},
  setFeaturesDrawer = () => {},
  isInputViewOnly = false,
  fromAccess = false,
  accessType = 0,
}) => {
  const [selectedTab, setSelectedTab] = useState<string>(TAB.PLAN_FEATURES);

  const tabArray = [
    {
      id: 1,
      name: TAB.PLAN_FEATURES,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
  ];

  const [features, setFeatures] = useState(() =>
    normalizeFeatureMap(payloadProp, initialData?.trial_features),
  );
  const hasSavedFeatures = [payloadProp, initialData?.features, initialData?.trial_features].some(
    (payload) => payload?.plan_features && Object.keys(payload.plan_features).length,
  );
  const [expandedCategories, setExpandedCategories] =
    useState(EXPANDED_CATEGORIES);

  const toggleCategory = (category) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  const checkDeepBoolean = (val: any): boolean => {
    if (typeof val === "boolean") return val;
    if (typeof val === "object" && val !== null) {
      return Object.values(val).some(checkDeepBoolean);
    }
    return false;
  };

  // Categories that should be hidden from UI but included in payload
  const hiddenCategories = [
    "billing",
    "contact",
    "reports",
    "settings",
    "calling_rates",
    "monitoring",
    "advance_call_management",
    "account_setting",
  ];

  const getCategoryCheckState = (category: string) => {
    const categoryData = features[category];
    if (!categoryData) return { allChecked: false, someChecked: false };

    // Only check access object, not action or IS_SHOW
    const accessData = categoryData?.access;
    if (!accessData) return { allChecked: false, someChecked: false };

    const allChecked = checkDeepBoolean(accessData);
    const someChecked = allChecked; // Simplified for now
    return { allChecked, someChecked };
  };

  const handleParentCheckboxChange = (category: string) => {
    const categoryData = features[category];
    const accessData = categoryData?.access;
    if (!accessData) return;

    const isChecked = checkDeepBoolean(accessData);

    const toggleAllBooleans = (obj: any, value: boolean): any => {
      if (typeof obj === "boolean") return value;
      if (typeof obj === "object" && obj !== null) {
        const result: any = {};
        for (const key in obj) {
          result[key] = toggleAllBooleans(obj[key], value);
        }
        return result;
      }
      return obj;
    };

    setFeatures((prev) => ({
      ...prev,
      [category]: {
        ...prev[category],
        access: toggleAllBooleans(prev[category]?.access, !isChecked),
      },
    }));
  };

  const toggleFeature = (path: string[]) => {
    const updateFeatures = (prevFeatures: any) => {
      const newFeatures = { ...prevFeatures };
      let current = newFeatures;

      for (let i = 0; i < path.length - 1; i++) {
        current[path[i]] = { ...current[path[i]] };
        current = current[path[i]];
      }

      const lastKey = path[path.length - 1];

      const toggleAllNested = (obj: any, value: boolean): any => {
        if (typeof obj === "boolean") return value;
        if (typeof obj === "object" && obj !== null) {
          const result: any = {};
          for (const key in obj) {
            result[key] = toggleAllNested(obj[key], value);
          }
          return result;
        }
        return obj;
      };

      const existingVal = current[lastKey];
      const isChecked = checkDeepBoolean(existingVal);
      current[lastKey] = toggleAllNested(existingVal, !isChecked);

      return newFeatures;
    };

    setFeatures((prev) => updateFeatures(prev));
  };



  const hasAtLeastOneTrue = (obj: any): boolean => {
    if (obj === true) return true;
    if (!obj || typeof obj !== "object") return false;

    return Object.values(obj).some(val =>
      val === true || (val && typeof val === "object" && hasAtLeastOneTrue(val))
    );
  };

  // Transform features to the desired payload format
  const transformFeaturesToPayload = (featuresData: any) => {
    const transformed: any = { plan_features: {} };

    Object?.entries(featuresData)?.forEach(([category, categoryData]: [string, any]) => {
      if (category === "plan_features") return; // Skip if already wrapped

      const transformedCategory: any = {};

      // If categoryData already has access, action structure, preserve it
      if (categoryData?.access !== undefined) {
        transformedCategory.access = categoryData.access;

        // Include action if it exists (keep as-is, user said actions will go as true)
        if (categoryData?.action !== undefined) {
          transformedCategory.action = categoryData.action;
        }


        // Calculate IS_SHOW from access (overwrite existing IS_SHOW)
        transformedCategory.IS_SHOW = hasAtLeastOneTrue(categoryData.access);
      } else {
        // Categories without access (only action) - preserve action and IS_SHOW
        if (categoryData?.action !== undefined) {
          transformedCategory.action = categoryData.action;
        }

        // Preserve other properties that might exist
        Object.entries(categoryData).forEach(([key, value]: [string, any]) => {
          if (key !== "IS_SHOW" && key !== "action") {
            // If no access object exists, create one from other properties
            if (!transformedCategory.access) {
              transformedCategory.access = {};
            }
            transformedCategory.access[key] = value;
          }
        });

        // Calculate IS_SHOW from access if it exists, otherwise use existing or default to true
        if (transformedCategory.access && Object.keys(transformedCategory.access).length > 0) {
          transformedCategory.IS_SHOW = hasAtLeastOneTrue(transformedCategory.access);
        } else if (categoryData?.IS_SHOW !== undefined) {
          transformedCategory.IS_SHOW = categoryData.IS_SHOW;
        } else {
          transformedCategory.IS_SHOW = true;
        }
      }

      transformed.plan_features[category] = transformedCategory;
    });

    return transformed;
  };

  const handleSave = () => {
    const { plan_features: feature, ...rest_features } = features || {};
    const transformedFeatures = transformFeaturesToPayload(rest_features);
    setPayloadProp(transformedFeatures);
    setFeaturesDrawer(false);
  };

  useEffect(() => {
    setFeatures(
      normalizeFeatureMap(
        payloadProp || initialData?.features,
        initialData?.trial_features,
      ),
    );
  }, [initialData, payloadProp]);

  const renderFeatureItem = (
    label: string,
    checked: boolean,
    onChange: () => void,
    level: number = 0
  ) => {
    const isAction = label.startsWith("action");
    const name = label.replace(/_/g, " ");
    return (
      <label
        key={label}
        className={`flex items-center gap-2.5 rounded-lg transition-colors ${
          isAction
            ? "ml-8 py-0.5 text-[12px] text-grey-600"
            : level > 0
            ? "ml-8 cursor-pointer px-2 py-1.5 text-[13px] text-grey-800 hover:bg-grey-100"
            : "cursor-pointer bg-grey-100/70 px-3 py-2 text-[13px] font-medium text-secondary hover:bg-grey-100"
        } ${isInputViewOnly ? "cursor-default" : ""}`}
      >
        {isAction ? (
          <input checked={checked} disabled={isInputViewOnly} onChange={onChange} className="h-4 w-4 appearance-none" />
        ) : (
          <input
            type="checkbox"
            checked={checked}
            disabled={isInputViewOnly}
            onChange={onChange}
            className="h-4 w-4 shrink-0 rounded border-grey-400 accent-primary disabled:opacity-60"
          />
        )}
        <span className="capitalize">{name}</span>
      </label>
    );
  };

  const renderNestedFeatures = (
    data: any,
    path: string[] = [],
    level: number = 0
  ) => {
    if (typeof data !== "object" || data === null) return null;

    return Object.entries(data).map(([key, value]) => {
      const currentPath = [...path, key];

      if (typeof value === "object" && value !== null) {
        const isChecked = checkDeepBoolean(value);

        return (
          <React.Fragment key={currentPath.join(".")}>
            {renderFeatureItem(
              key,
              isChecked,
              () => toggleFeature(currentPath),
              level
            )}
            {renderNestedFeatures(value, currentPath, level + 1)}
          </React.Fragment>
        );
      }

      if (typeof value === "boolean") {
        return renderFeatureItem(
          key,
          value,
          () => toggleFeature(currentPath),
          level
        );
      }

      return null;
    });
  };

  /* How many switches in a category are on, so the header can say so
     without the operator opening it. */
  const countLeaves = (obj: any): { on: number; total: number } => {
    if (typeof obj === "boolean") return { on: obj ? 1 : 0, total: 1 };
    if (obj && typeof obj === "object") {
      return Object.values(obj).reduce(
        (acc: any, value) => {
          const inner = countLeaves(value);
          return { on: acc.on + inner.on, total: acc.total + inner.total };
        },
        { on: 0, total: 0 },
      );
    }
    return { on: 0, total: 0 };
  };

  const visibleCategories = Object.entries(features || {})
    .filter(([category]) => !hiddenCategories.includes(category))
    .filter(([, categoryFeatures]) => categoryFeatures?.access);

  return (
    <div className="flex h-full w-full flex-col">
      <div className="border-b border-hairline px-5 py-3">
        <Tab tabArray={tabArray} tabName={selectedTab} bgColor="bg-white" border="border-0" />
        <p className="mt-1 text-[12px] text-grey-600">
          {isInputViewOnly
            ? "What this plan switches on. Edit the plan to change it."
            : "Tick a category to switch everything in it on; open it to pick individual features."}
        </p>
        {/* A plan with no saved features (Basic, inserted by hand on 11 Sep)
            used to show the new-plan defaults here as if they were its own.
            The defaults are still shown - that is what it would get - but the
            screen says so. */}
        {isInputViewOnly && !hasSavedFeatures ? (
          <p role="status" className="mt-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[12px] text-secondary">
            No features are saved for this plan yet. The defaults a new plan gets are shown; open Edit and save once to store them.
          </p>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-canvas px-5 py-4">
        {visibleCategories.map(([category, categoryFeatures]) => {
          const isExpanded = expandedCategories[category] ?? true;
          const { allChecked } = getCategoryCheckState(category);
          const { on, total } = countLeaves(categoryFeatures.access);
          const title = category?.length === 2 ? category?.toUpperCase() : category.replace(/_/g, " ");

          return (
            <section key={category} className="rounded-xl border border-hairline bg-white shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <label className={`flex min-w-0 items-center gap-3 ${isInputViewOnly ? "" : "cursor-pointer"}`} onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={allChecked}
                    disabled={isInputViewOnly}
                    onChange={(e) => {
                      e.stopPropagation();
                      handleParentCheckboxChange(category);
                    }}
                    className="h-4 w-4 shrink-0 rounded border-grey-400 accent-primary disabled:opacity-60"
                  />
                  <span className="truncate text-sm font-semibold capitalize text-secondary">{title}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${on === 0 ? "bg-grey-300 text-grey-700" : on === total ? "bg-green/10 text-green" : "bg-primary/10 text-primary-900"}`}>
                    {on === 0 ? "off" : on === total ? "all on" : `${on} of ${total} on`}
                  </span>
                </label>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} ${title}`}
                  onClick={() => toggleCategory(category)}
                  className={`shrink-0 rounded-md p-1 text-grey-700 transition-transform duration-[var(--duration-base)] hover:bg-grey-100 ${isExpanded ? "rotate-0" : "-rotate-90"}`}
                >
                  <Chevron className="h-5 w-5" />
                </button>
              </div>

              {isExpanded && (
                <div className="flex flex-col gap-1.5 border-t border-hairline px-4 py-3">
                  {renderNestedFeatures(categoryFeatures.access, [category, "access"])}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {!isInputViewOnly && (
        <div className="flex items-center justify-end gap-2 border-t border-hairline bg-white px-5 py-3">
          <button
            type="button"
            onClick={() => setFeaturesDrawer(false)}
            className="rounded-lg border border-grey-400 bg-white px-4 py-2 text-sm font-semibold text-grey-800 transition-colors hover:bg-grey-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-800"
          >
            {initialData?.uuid ? "Apply features" : "Apply features"}
          </button>
        </div>
      )}
    </div>
  );
};

export default FeatureWithTrialTab;
