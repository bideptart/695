//@ts-nocheck
import React, { useEffect, useState } from "react";
import { addFeatures, updateRoleAccessFeatures } from "./action";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCESS_TAB, EXPANDED_CATEGORIES, TAB } from "./constant";
import Tab from "../Tab";
import { Chevron } from "@/assets/Icons";
import { showSuccessToast } from "@/Widgets/Toaster";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import { INITIAL_FEATURES } from "@/constants";

const FeaturesForAccess = ({
  initialData = {},
  isInputViewOnly = false,
  setShowFeatures,
}) => {
  const [selectedTab, setSelectedTab] = useState<string>(
    ACCESS_TAB.AGENT_FEATURES,
  );
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const tabArray = [
    {
      id: 1,
      name: ACCESS_TAB.AGENT_FEATURES,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 2,
      name: ACCESS_TAB.SUB_ADMIN_FEATURES,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 3,
      name: ACCESS_TAB.MANAGER_FEATURES,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
  ];

  const [features, setFeatures] = useState({});
  const [expandedCategories, setExpandedCategories] =
    useState(EXPANDED_CATEGORIES);
  const [expandedActions, setExpandedActions] = useState({});

  const toggleCategory = (category) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  const toggleActionSection = (category) => {
    setExpandedActions((prev) => ({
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
    "virtual_numbers",
  ];

  const getCategoryCheckState = (
    category: string,
    type: "access" | "action",
  ) => {
    const categoryData = features[category];
    if (!categoryData) return { allChecked: false, someChecked: false };

    const targetData = categoryData?.[type];
    if (!targetData) return { allChecked: false, someChecked: false };

    const allChecked = checkDeepBoolean(targetData);
    const someChecked = allChecked; // Simplified for now
    return { allChecked, someChecked };
  };

  const { mutate: mutateAddFeatures, isPending: isPendingAddFeatures } =
    useMutation({
      mutationFn: updateRoleAccessFeatures,
      onSuccess: (data) => {
        showSuccessToast(data?.data?.message || data?.message || "Role features updated successfully");
        queryClient.invalidateQueries({ queryKey: ["planList"] });
        dispatch(setCloseDrawer());
        setShowFeatures(false);
      },
    });

  const handleParentCheckboxChange = (
    category: string,
    type: "access" | "action",
  ) => {
    const categoryData = features[category];
    const targetData = categoryData?.[type];
    if (!targetData) return;

    const isChecked = checkDeepBoolean(targetData);

    const toggleAllBooleans = (obj: any, value: boolean): any => {
      if (typeof obj === "boolean") return value;
      if (typeof obj === "object" && obj !== null) {
        const result: any = {};
        for (const key in obj) {
          // If setting to false and this object has a view key, ensure view is also set to false
          if (key === "view" && !value) {
            result[key] = false;
          } else {
            result[key] = toggleAllBooleans(obj[key], value);
          }
        }
        return result;
      }
      return obj;
    };

    setFeatures((prev) => ({
      ...prev,
      [category]: {
        ...prev[category],
        [type]: toggleAllBooleans(prev[category]?.[type], !isChecked),
      },
    }));
  };

  const toggleFeature = (path: string[]) => {
    setFeatures((prev) => {
      const updateFeatures = (features: any) => {
        const newFeatures = { ...features };
        let current = newFeatures;

        // Navigate to the parent object
        for (let i = 0; i < path.length - 1; i++) {
          current[path[i]] = { ...current[path[i]] };
          current = current[path[i]];
        }

        const lastKey = path[path.length - 1];
        const existingVal = current[lastKey];
        const isChecked = checkDeepBoolean(existingVal);
        const newValue = !isChecked;

        // Toggle the value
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

        current[lastKey] = toggleAllNested(existingVal, newValue);

        // If we're toggling "view" to false, set all other properties in the same object to false
        if (lastKey === "view" && !newValue) {
          const parentObject = current;
          if (parentObject && typeof parentObject === "object") {
            Object.keys(parentObject).forEach((key) => {
              if (key !== "view") {
                // Disable all sibling features when view is turned off
                const existingSiblingValue = parentObject[key];
                if (existingSiblingValue !== undefined) {
                  parentObject[key] = toggleAllNested(
                    existingSiblingValue,
                    false,
                  );
                }
              }
            });
          }
        }

        return newFeatures;
      };

      return updateFeatures(prev);
    });
  };

  const hasAtLeastOneTrue = (obj: any): boolean => {
    if (obj === true) return true;
    if (!obj || typeof obj !== "object") return false;

    return Object.values(obj).some(
      (val) =>
        val === true ||
        (val && typeof val === "object" && hasAtLeastOneTrue(val)),
    );
  };

  // Transform features to the desired payload format
  const transformFeaturesToPayload = (featuresData: any) => {
    const transformed: any = { plan_features: {} };

    Object?.entries(featuresData)?.forEach(
      ([category, categoryData]: [string, any]) => {
        if (category === "plan_features") return; // Skip if already wrapped

        const transformedCategory: any = {};

        // Preserve access if it exists
        if (categoryData?.access !== undefined) {
          transformedCategory.access = categoryData.access;
        }

        // Preserve action if it exists
        if (categoryData?.action !== undefined) {
          transformedCategory.action = categoryData.action;
        }

        // Preserve other properties that might exist
        Object.entries(categoryData).forEach(([key, value]: [string, any]) => {
          if (key !== "IS_SHOW" && key !== "action" && key !== "access") {
            if (!transformedCategory.access) {
              transformedCategory.access = {};
            }
            transformedCategory.access[key] = value;
          }
        });

        // Calculate IS_SHOW based on access
        if (
          transformedCategory.access &&
          Object.keys(transformedCategory.access).length > 0
        ) {
          transformedCategory.IS_SHOW = hasAtLeastOneTrue(
            transformedCategory.access,
          );
        } else if (categoryData?.IS_SHOW !== undefined) {
          transformedCategory.IS_SHOW = categoryData.IS_SHOW;
        } else {
          transformedCategory.IS_SHOW = true;
        }

        transformed.plan_features[category] = transformedCategory;
      },
    );

    return transformed;
  };

  const handleSave = () => {
    const { plan_features: feature, ...rest_features } = features || {};
    const transformedFeatures = transformFeaturesToPayload(rest_features);

    const payload = {
      role:
        selectedTab == ACCESS_TAB.AGENT_FEATURES
          ? "AGENT"
          : selectedTab == ACCESS_TAB.MANAGER_FEATURES
            ? "MANAGER"
            : "SUB-ADMIN",
      features: transformedFeatures,
      ...(initialData?.uuid && { plan_uuid: initialData?.uuid }),
    };

    mutateAddFeatures(payload);
  };

  // Transform API payload format back to initial format for UI
  const transformPayloadToFeatures = (payloadData: any) => {
    const transformed: any = {};
    const planFeatures = payloadData?.plan_features || {};

    Object.entries(planFeatures).forEach(
      ([category, categoryData]: [string, any]) => {
        transformed[category] = {
          ...(categoryData.access && { access: categoryData.access }),
          ...(categoryData.action && { action: categoryData.action }),
          ...(categoryData.IS_SHOW !== undefined && {
            IS_SHOW: categoryData.IS_SHOW,
          }),
        };
      },
    );

    return transformed;
  };

  useEffect(() => {
    if (initialData?.features?.plan_features) {
      const convertedFeatures = transformPayloadToFeatures(
        initialData?.features,
      );
      setFeatures((prev) => ({
        ...prev,
        ...convertedFeatures,
      }));
    }
  }, [initialData]);

  const renderFeatureItem = (
    label: string,
    checked: boolean,
    onChange: () => void,
    disabled: boolean = false,
    isAction: boolean = false,
    level: number = 0,
  ) => {
    return (
      <div
        key={label}
        className={`flex items-center p-2 rounded-lg ${
          level > 0
            ? isAction
              ? "ml-6 py-0.5"
              : "ml-12 text-grey-700 hover:text-primary py-1"
            : "ml-5 bg-grey-100"
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled || isInputViewOnly}
          onChange={onChange}
          className={`${
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
          } bg-white border-grey-400 focus:border-primary focus:ring-white checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary rounded`}
        />
        <label
          className={`ml-2 text-sm capitalize ${disabled ? "text-grey-500" : ""}`}
        >
          {label.replace(/_/g, " ")}
        </label>
      </div>
    );
  };

  const renderNestedFeatures = (
    data: any,
    path: string[] = [],
    disabled: boolean = false,
    isAction: boolean = false,
    level: number = 0,
  ) => {
    if (typeof data !== "object" || data === null) return null;

    // Check if current object has a "view" key that is false
    const hasViewKey = data.hasOwnProperty("view");
    const isViewEnabled = hasViewKey ? data.view : true;
    const viewIsDisabled = hasViewKey && !data.view;

    return Object.entries(data).map(([key, value]) => {
      const currentPath = [...path, key];

      // Skip if it's view and we're in a disabled state due to parent view
      if (viewIsDisabled && key !== "view") {
        // Still render but disabled
      }

      if (typeof value === "object" && value !== null) {
        const isChecked = checkDeepBoolean(value);

        return (
          <React.Fragment key={currentPath.join(".")}>
            {renderFeatureItem(
              key,
              isChecked,
              () => toggleFeature(currentPath),
              disabled || (key !== "view" && viewIsDisabled), // Disable non-view keys when view is false
              isAction,
              level,
            )}
            {renderNestedFeatures(
              value,
              currentPath,
              disabled || (key !== "view" && viewIsDisabled), // Pass down disabled state
              isAction,
              level + 1,
            )}
          </React.Fragment>
        );
      }

      if (typeof value === "boolean") {
        return renderFeatureItem(
          key,
          value,
          () => toggleFeature(currentPath),
          disabled || (key !== "view" && viewIsDisabled), // Disable non-view keys when view is false
          isAction,
          level,
        );
      }

      return null;
    });
  };

  /* Which role the open tab edits. */
  const roleName =
    selectedTab == ACCESS_TAB.AGENT_FEATURES
      ? "AGENT"
      : selectedTab == ACCESS_TAB.MANAGER_FEATURES
        ? "MANAGER"
        : "SUB-ADMIN";

  /* The saved permission row for that role, if the plan has one. A plan that
     was inserted straight into the database (Basic, 11 Sep) has no
     role_features rows at all, and a plan created before a role existed can
     miss one row. */
  const savedRoleRow = initialData?.role_features?.find(
    (item) => item?.role?.name == roleName,
  );
  const hasSavedRole = Boolean(savedRoleRow?.permission?.plan_features);

  useEffect(() => {
    /* Nothing saved for this role yet: start from what the plan itself
       switches on, so the operator can review it and press Save, which
       creates the row (admin/plan/role-features upserts). The old code set
       `features` to undefined here and the render below then threw on
       Object.entries(undefined), which took the whole page down the moment
       "Role access" was opened on such a plan. */
    const source =
      savedRoleRow?.permission?.plan_features ||
      initialData?.features?.plan_features ||
      INITIAL_FEATURES;
    setFeatures(applyViewLogic(source) || {});
  }, [initialData, selectedTab]);

  // Helper function to apply view logic to initial data
  const applyViewLogic = (data: any): any => {
    if (!data || typeof data !== "object") return data;

    const processObject = (obj: any): any => {
      if (typeof obj === "boolean") return obj;
      if (typeof obj === "object" && obj !== null) {
        const result: any = {};

        // Check if this object has a view key set to false
        const hasView = obj.hasOwnProperty("view");
        const viewIsFalse = hasView && obj.view === false;

        for (const key in obj) {
          if (viewIsFalse && key !== "view") {
            // If view is false, set all other keys to false
            result[key] = processObjectToFalse(obj[key]);
          } else {
            result[key] = processObject(obj[key]);
          }
        }
        return result;
      }
      return obj;
    };

    const processObjectToFalse = (obj: any): any => {
      if (typeof obj === "boolean") return false;
      if (typeof obj === "object" && obj !== null) {
        const result: any = {};
        for (const key in obj) {
          result[key] = processObjectToFalse(obj[key]);
        }
        return result;
      }
      return obj;
    };

    return processObject(data);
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
        {!hasSavedRole ? (
          <p role="status" className="mb-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[12px] text-secondary">
            Nothing is saved for the {roleName === "SUB-ADMIN" ? "sub-admin" : roleName.toLowerCase()} role on this plan yet.
            {initialData?.features?.plan_features ? " The plan's own features are shown; " : " The defaults a new plan gets are shown; "}
            press Save to store them for this role.
          </p>
        ) : null}
        {Object.entries(features || {})
          .filter(([category]) => {
            // Filter out hidden categories from UI
            return !hiddenCategories.includes(category);
          })
          .filter(
            ([category, categoryFeatures]) => categoryFeatures?.IS_SHOW == true,
          )
          .map(([category, categoryFeatures]) => {
            const isExpanded = expandedCategories[category] ?? true;
            const isActionsExpanded = expandedActions[category] ?? true;
            const hasAccess = categoryFeatures?.access;
            const hasAction = categoryFeatures?.action;
            const accessCheckState = getCategoryCheckState(category, "access");
            const actionCheckState = getCategoryCheckState(category, "action");

            return (
              <div key={category} className="mb-4">
                {/* Category Header */}
                <div
                  className="flex justify-between items-center cursor-pointer"
                  onClick={() => toggleCategory(category)}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={accessCheckState.allChecked}
                      disabled={true} // Disable access checkbox
                      onChange={(e) => {
                        e.stopPropagation();
                        handleParentCheckboxChange(category, "access");
                      }}
                      className="opacity-50 cursor-not-allowed"
                    />
                    <h5 className="font-medium text-grey-900 capitalize">
                      {category?.length === 2
                        ? category?.toUpperCase()
                        : category.replace(/_/g, " ")}
                    </h5>
                  </div>
                  <div
                    role="button"
                    className={`text-black hover:text-black/80 transform ${
                      isExpanded ? "rotate-0" : "-rotate-90"
                    } transition-transform duration-300 cursor-pointer`}
                  >
                    <Chevron className="w-7 h-7" />
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2">
                    {/* Access Section */}
                    {hasAccess && (
                      <div className="mb-4">
                        <h6 className="text-sm font-medium text-grey-700 mb-2 ml-5">
                          Access
                        </h6>
                        <div className="flex flex-col gap-2">
                          {renderNestedFeatures(
                            categoryFeatures.access,
                            [category, "access"],
                            true,
                            false,
                          )}
                        </div>
                      </div>
                    )}

                    {/* Actions Section */}
                    {hasAction && (
                      <div className="mb-4">
                        <div className="flex justify-between items-center mb-2 ml-5">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={actionCheckState.allChecked}
                              disabled={isInputViewOnly}
                              onChange={(e) => {
                                e.stopPropagation();
                                handleParentCheckboxChange(category, "action");
                              }}
                              className="cursor-pointer"
                            />
                            <h6 className="text-sm font-medium text-grey-700">
                              Actions
                            </h6>
                          </div>
                          <div
                            role="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleActionSection(category);
                            }}
                            className={`text-black hover:text-black/80 transform ${
                              isActionsExpanded ? "rotate-0" : "-rotate-90"
                            } transition-transform duration-300 cursor-pointer`}
                          >
                            <Chevron className="w-5 h-5" />
                          </div>
                        </div>

                        {isActionsExpanded && (
                          <div className="flex flex-col gap-2">
                            {renderNestedFeatures(
                              categoryFeatures.action,
                              [category, "action"],
                              false,
                              true,
                            )}
                          </div>
                        )}
                      </div>
                    )}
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
            disabled={isPendingAddFeatures}
            className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isPendingAddFeatures
              ? "Please wait..."
              : initialData?.uuid
                ? "Update"
                : "Save"}
          </button>
        </div>
      )}
    </div>
  );
};

export default FeaturesForAccess;
