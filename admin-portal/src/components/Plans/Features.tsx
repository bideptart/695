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
    return (
      <div
        key={label}
        className={`flex items-center p-2 rounded-lg ${level > 0
          ? label.startsWith("action")
            ? "ml-6 py-0.5 cursor-default"
            : "ml-12 text-grey-700 hover:text-primary cursor-pointer py-1"
          : "ml-5 bg-grey-100"
          }`}
      >
        {label.startsWith("action") ? (
          <input
            checked={checked}
            disabled={isInputViewOnly}
            onChange={onChange}
            className="h-4 w-4 appearance-none"
          />
        ) : (
          <input
            type="checkbox"
            checked={checked}
            disabled={isInputViewOnly}
            onChange={onChange}
            className="bg-white border-grey-400 focus:border-primary focus:ring-white checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary rounded"
          />
        )}

        <label className="ml-2 text-sm capitalize">
          {label.replace(/_/g, " ")}
        </label>
      </div>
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

  return (
    <div className="px-3 mx-auto w-full h-full">
      <Tab
        tabArray={tabArray}
        tabName={selectedTab}
        bgColor="bg-white"
        border="border-b border-grey-400"
      />
      <div className="flex flex-col py-3 h-[calc(100vh_-_13.8rem)] overflow-auto">
        {Object.entries(features || {})
          .filter(([category]) => {
            // Filter out hidden categories from UI
            return !hiddenCategories.includes(category);
          })
          .filter(([category, categoryFeatures]) => {
            // Only show categories that have 'access' object
            return categoryFeatures?.access;
          })
          .map(([category, categoryFeatures]) => {
            const isExpanded = expandedCategories[category] ?? true;
            const { allChecked } = getCategoryCheckState(category);

            return (
              <div key={category} className="mb-4">
                <div
                  className="flex justify-between items-center cursor-pointer"
                  onClick={() => toggleCategory(category)}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      disabled={isInputViewOnly}
                      onChange={(e) => {
                        e.stopPropagation();
                        handleParentCheckboxChange(category);
                      }}
                    />
                    <h5 className="font-medium text-grey-900 capitalize">
                      {category?.length === 2
                        ? category?.toUpperCase()
                        : category.replace(/_/g, " ")}
                    </h5>
                  </div>
                  <div
                    role="button"
                    className={`text-black hover:text-black/80 transform ${isExpanded ? "rotate-0" : "-rotate-90"
                      } transition-transform duration-300 cursor-pointer`}
                  >
                    <Chevron className="w-7 h-7" />
                  </div>
                </div>

                {isExpanded && (
                  <div className="flex flex-col mt-2 gap-2">
                    {renderNestedFeatures(categoryFeatures.access, [category, "access"])}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {!isInputViewOnly && (
        <div className="mt-6 flex justify-end space-x-3">
          <button
            onClick={handleSave}
            className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-blue-700"
          >
            {initialData?.uuid ? "Update" : "Save"}
          </button>
        </div>
      )}
    </div>
  );
};

export default FeatureWithTrialTab;
