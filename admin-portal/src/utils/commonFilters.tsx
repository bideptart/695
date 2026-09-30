//@ts-nocheck
import { useEffect, useState, useImperativeHandle, forwardRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { CustomSelect, TextInput } from "@/components";
import { dropdownDateInitialVal, dropdownDateInitialValToday } from "@/constants";
import { DateDropdown, Search } from "@/Widgets";

export const transFilterObject = (obj) => {
  //console.log(obj,'obj');

  return Object.entries(obj)
    .map(([key, val]) => {
      if (key === "date" && val?.value) {
        return {
          key: "date",
          value: val.value,
          // date_type: val.date_type,
        };
      }
      return {
        key,
        value:
          typeof val === "object" && val !== null && "value" in val
            ? val.value
            : val,
      };
    })
    .filter((item) => item.value);
};

export const CommonFilter = forwardRef(({ fields, onFilterChange }, ref) => {
  const { register, watch, setValue, reset, control } = useForm();
  const [formData, setFormData] = useState({});
  const [debouncedData, setDebouncedData] = useState({});
  const isDateExist = fields.find((item) => item?.type === "date") || false;
  const [dropdownVal, setDropdownVal] = useState(
    isDateExist && fields.find((item) => item?.key === "date")?.value === "today" ? dropdownDateInitialValToday : isDateExist ? dropdownDateInitialVal : {}
  );
  const watchDate = watch("date");

  useImperativeHandle(ref, () => ({
    resetFilters: () => {
      setFormData({});
      reset();
      setDropdownVal(fields.find((item) => item?.key === "date")?.value === "today" ? dropdownDateInitialValToday : dropdownDateInitialVal);
    },
  }));

  useEffect(() => {
    setValue("date", {
      value: dropdownVal.value,
    });
    setFormData((prev) => ({
      ...prev,
      date: {
        value: dropdownVal.value,
      },
    }));
  }, [dropdownVal]);

  useEffect(() => {
    const subscription = watch((data) => {
      setFormData((prev) => ({
        ...prev,
        ...data,
      }));
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedData(formData);
    }, 500);
    return () => clearTimeout(handler);
  }, [formData]);

  useEffect(() => {
    if (Object.keys(debouncedData).length > 0) {
      onFilterChange(debouncedData);
    }
  }, [debouncedData]);

  return (
    <div className="flex items-center gap-2 w-full">
      {fields.map((field) => {
        if (field.type === "select") {
          return (
            <CustomSelect
              key={field.key}
              label={field.label}
              isSearch={field.search == false ? false : true}
              options={field.options || []}
              onChange={(val) => setValue(field.key, val)}
              className={field?.className || "w-1/6"}
              mainWidth={field.mainWidth || "w-1/6"}
              threshold={0}
              placeholder={field.placeholder}
              value={watch(field.key)}
            />
          );
        } else if (field.type === "date" && isDateExist) {
          if (!field.type === "date") return;
          return (
            <DateDropdown
              {...{
                dropdownVal,
                setDropdownVal,
              }}
            />
          );
        } else if (field.type === "search") {
          return (
            <Search
              placeholder={field.placeholder}
              inputClasses="h-full"
              onChange={(e) => {
                setValue(field.key, e.target.value);
              }}
              extraClasses="h-full"
              value={watch(field.key) || ""}
            />
          );
        } else {
          return (
            <TextInput
              key={field.key}
              label={field.label}
              placeholder={field.placeholder}
              type={field.type}
              maxLengthToValidate={field.maxLength || 40}
              mainClasses={field.mainClasses || "w-1/6"}
              value={watch(field.key) || ""}
              {...register(field.key, {
                minLength: field.minLength,
                onChange: (e) => {
                  if (field.maxLength) {
                    e.target.value = e.target.value.slice(0, field.maxLength);
                  }
                  setValue(field.key, e.target.value);
                },
              })}
            />
          );
        }
      })}
    </div>
  );
});
