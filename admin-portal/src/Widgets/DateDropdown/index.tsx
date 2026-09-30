// //@ts-nocheck
// import { useState } from "react";
// import ReactDatePicker from "react-datepicker";
// import moment from "moment";
// import { CustomSelect } from "../../components";
// import { CloseIcon } from "../../assets/Icons";
// import CommonButton from "../../components/CommonButton";
// import { handleDate, handleDateWithoutTime } from "./constant";

// const DateDropdown = ({
//   dropdownVal,
//   setDropdownVal = () => {},
//   isTimeRange = false,
// }) => {
//   const [dateRange, setDateRange] = useState({
//     from: moment().format("YYYY-MM-DD"),
//     to: moment().format("YYYY-MM-DD"),
//   });

//   const [timeRange, setTimeRange] = useState({
//     from: "",
//     to: "",
//   });

//   const { dateOptions = [], date_type = "" } = dropdownVal;

//   const updateDateState = (value) => {
//     setDropdownVal((prev) => ({
//       ...prev,
//       date_type: value,
//       value: ["Custom", "Custom Date/Time"].includes(value)
//         ? prev.value
//         : handleDate(value),
//     }));
//     if (value === "Custom Date/Time") {
//       setDateRange((prev) => ({
//         ...prev,
//         from: moment().format("YYYY-MM-DD"),
//         to: moment().format("YYYY-MM-DD"),
//       }));
//       setTimeRange((prev) => ({ ...prev, from: "", to: "" }));
//     }
//   };

//   const isValidTime = (time) => {
//     return moment(time, "HH:mm", true).isValid();
//   };

//   return (
//     <div className="flex justify-center gap-1 max-w-400">
//       <div>
//         <CustomSelect
//           options={dateOptions.map(({ label, value }) => ({ label, value }))}
//           value={dateOptions?.find((opt) => opt.value === date_type) || null}
//           onChange={(selectedOption) => {
//             updateDateState(selectedOption?.value || "today");
//           }}
//           mainWidth="min-w-44 h-full"
//           extraClasses="bg-white h-full"
//           positionClasses="h-full"
//           widthClasses="h-full"
//           hideCloseIcon={true}
//         />
//       </div>
//       {date_type && date_type === "Custom" ? (
//         <div className="flex gap-1">
//           <div className="flex">
//             <div className="relative flex items-center">
//               <ReactDatePicker
//                 placeholderText="Select date"
//                 selectsRange={true}
//                 onChange={(dates) => {
//                   const [from, to] = dates;
//                   setDateRange((prev) => ({ ...prev, from, to }));
//                 }}
//                 startDate={
//                   dateRange.from ? new Date(dateRange.from) : undefined
//                 }
//                 endDate={dateRange.to ? new Date(dateRange.to) : undefined}
//                 monthsShown={2}
//                 className="border border-grey-400 rounded-lg pr-8 text-sm focus:outline-none focus:border-primary shadow-none px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5"
//                 showMonthDropdown
//                 showYearDropdown
//                 peekNextMonth
//                 dropdownMode="select"
//                 dateFormat="yyyy-MM-dd"
//                 maxDate={moment().toDate()}
//               />
//               <div
//                 className="flex items-center justify-center cursor-pointer absolute rounded right-2 bg-transparent"
//                 onClick={() =>
//                   setDateRange((prev) => ({ ...prev, from: "", to: "" }))
//                 }
//               >
//                 <CloseIcon className="w-4 h-4 bg-grey-500 hover:bg-grey-500/80 rounded-full text-white" />
//               </div>
//             </div>
//           </div>
//           <CommonButton
//             submitText="Apply"
//             btnType="button"
//             bgColor="bg-primary"
//             border="border border-primary"
//             hoverBgColor="hover:bg-primary/90"
//             textColor="text-white"
//             contentClasses="flex-row-reverse"
//             onClick={() =>
//               setDropdownVal((prev) => ({
//                 ...prev,
//                 value: handleDate(date_type, dateRange),
//               }))
//             }
//             disabled={!dateRange?.to}
//           />
//         </div>
//       ) : date_type && date_type === "Custom Date/Time" ? (
//         <div className="flex gap-1">
//           <div className="">
//             <ReactDatePicker
//               placeholderText="Select time"
//               selected={dateRange.from ? new Date(dateRange.from) : undefined}
//               onChange={(date) => {
//                 setDateRange((prev) => ({
//                   ...prev,
//                   from: date,
//                   to: date,
//                 }));
//               }}
//               className="border border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5"
//               showMonthDropdown
//               showYearDropdown
//               peekNextMonth
//               dropdownMode="select"
//               dateFormat="yyyy-MM-dd"
//               maxDate={moment().toDate()}
//             />
//           </div>
//           <div className="flex">
//             <ReactDatePicker
//               placeholderText="Start"
//               selected={
//                 isValidTime(timeRange.from)
//                   ? moment(timeRange.from, "HH:mm").toDate()
//                   : null
//               }
//               onChange={(time) => {
//                 const formattedStartTime = moment(time).format("HH:mm");
//                 const newEndTime = moment(time)
//                   .add(15, "minutes")
//                   .format("HH:mm");
//                 setTimeRange((prev) => ({
//                   ...prev,
//                   from: formattedStartTime,
//                   to: newEndTime,
//                 }));
//               }}
//               className="border border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5"
//               showTimeSelect
//               showTimeSelectOnly
//               timeFormat="HH:mm"
//               timeIntervals={15}
//               timeCaption="Start Time"
//               dateFormat="HH:mm"
//             />
//             <ReactDatePicker
//               placeholderText="End"
//               selected={
//                 isValidTime(timeRange.to)
//                   ? moment(timeRange.to, "HH:mm").toDate()
//                   : null
//               }
//               onChange={(time) => {
//                 setTimeRange((prev) => ({
//                   ...prev,
//                   to: moment(time).format("HH:mm"),
//                 }));
//               }}
//               className="border border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none ml-1 px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5"
//               showTimeSelect
//               showTimeSelectOnly
//               timeFormat="HH:mm"
//               timeIntervals={15}
//               timeCaption="End Time"
//               minTime={
//                 timeRange.from
//                   ? moment(timeRange.from, "HH:mm").add(1, "minute").toDate()
//                   : undefined
//               }
//               maxTime={
//                 timeRange.from
//                   ? moment(timeRange.from, "HH:mm")
//                       .hours(23)
//                       .minutes(59)
//                       .toDate()
//                   : undefined
//               }
//               dateFormat="HH:mm"
//               disabled={!timeRange.from}
//             />
//           </div>

//           <CommonButton
//             submitText="Apply"
//             btnType="button"
//             bgColor="bg-primary"
//             border="border border-primary"
//             hoverBgColor="hover:bg-primary/90"
//             textColor="text-white"
//             contentClasses="flex-row-reverse"
//             onClick={() =>
//               setDropdownVal((prev) => ({
//                 ...prev,
//                 value: handleDateWithoutTime(date_type, dateRange, "saved"),
//               }))
//             }
//             disabled={!dateRange.from}
//           />
//         </div>
//       ) : null}
//     </div>
//   );
// };

// export default DateDropdown;
//@ts-nocheck
import { useState } from "react";
import ReactDatePicker from "react-datepicker";
import moment from "moment";
import { CommonButton, CustomSelect } from "@/components";
import { Icon } from "@/assets";
import { handleDate } from "./constant";
import { X } from "lucide-react";

const DateDropdown = ({ dropdownVal, setDropdownVal = () => {} }) => {
  const [dateRange, setDateRange] = useState({
    from: moment().format("YYYY-MM-DD"),
    to: moment().format("YYYY-MM-DD"),
  });

  const [timeRange, setTimeRange] = useState({
    from: "",
    to: "",
  });

  const { dateOptions = [], date_type = "" } = dropdownVal;

  const updateDateState = (value) => {
    setDropdownVal((prev) => ({
      ...prev,
      date_type: value,
      value: ["Custom", "Custom Date/Time"].includes(value)
        ? prev.value
        : handleDate(value),
    }));
    if (value === "Custom Date/Time") {
      setDateRange((prev) => ({
        ...prev,
        from: moment().format("YYYY-MM-DD"),
        to: moment().format("YYYY-MM-DD"),
      }));
      setTimeRange((prev) => ({ ...prev, from: "", to: "" }));
    }
  };

  const isValidTime = (time) => {
    return moment(time, "HH:mm", true).isValid();
  };

  return (
    <div className="flex justify-center gap-3 w-full max-w-400">
      <div className="w-full">
        <CustomSelect
          options={dateOptions.map(({ label, value }) => ({ label, value }))}
          value={dateOptions?.find((opt) => opt.value === date_type) || null}
          onChange={(selectedOption) => {
            updateDateState(selectedOption?.value);
          }}
          mainWidth="w-36 h-full"
          extraClasses="bg-white h-full"
          positionClasses="h-full"
          widthClasses="h-full"
          hideCloseIcon={true}
          placeholder="Select Date"
        />
      </div>
      {date_type && date_type === "Custom" ? (
        <div className="flex gap-1">
          <div className="flex">
            <div className="relative flex items-center">
              <ReactDatePicker
                placeholderText="Select date"
                selectsRange={true}
                onChange={(dates) => {
                  const [from, to] = dates;
                  setDateRange((prev) => ({ ...prev, from, to }));
                }}
                startDate={
                  dateRange.from ? new Date(dateRange.from) : undefined
                }
                endDate={dateRange.to ? new Date(dateRange.to) : undefined}
                monthsShown={2}
                className="border-grey-400 rounded-lg pr-8 text-sm focus:outline-none focus:border-primary shadow-none"
                showMonthDropdown
                showYearDropdown
                peekNextMonth
                dropdownMode="select"
                dateFormat="yyyy-MM-dd"
                maxDate={moment().toDate()}
              />
              <div
                className="flex items-center justify-center cursor-pointer absolute rounded right-2 bg-transparent"
                onClick={() =>
                  setDateRange((prev) => ({ ...prev, from: "", to: "" }))
                }
              >
                <X className="w-5 h-5  text-red-600"
                />
              </div>
            </div>
          </div>
          <CommonButton
            submitText="Apply"
            btnType="button"
            bgColor="bg-primary"
            border="border border-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-white"
            contentClasses="flex-row-reverse"
            onClick={() =>
              setDropdownVal((prev) => ({
                ...prev,
                value: handleDate(date_type, dateRange),
              }))
            }
            disabled={!dateRange?.to}
          />
        </div>
      ) : date_type && date_type === "Custom Date/Time" ? (
        <div className="w-full flex gap-1">
          {/* <div className="w-100 min-w-100"> */}
          <div className="w-full">
            <ReactDatePicker
              placeholderText="Select time"
              selected={dateRange.from ? new Date(dateRange.from) : undefined}
              onChange={(date) => {
                setDateRange((prev) => ({
                  ...prev,
                  from: date,
                  to: date,
                }));
              }}
              className="border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none"
              showMonthDropdown
              showYearDropdown
              peekNextMonth
              dropdownMode="select"
              dateFormat="yyyy-MM-dd"
              maxDate={moment().toDate()}
            />
          </div>
          <div className="flex">
            <ReactDatePicker
              placeholderText="Start"
              selected={
                isValidTime(timeRange.from)
                  ? moment(timeRange.from, "HH:mm").toDate()
                  : null
              }
              onChange={(time) => {
                const formattedStartTime = moment(time).format("HH:mm");
                const newEndTime = moment(time)
                  .add(15, "minutes")
                  .format("HH:mm");
                setTimeRange((prev) => ({
                  ...prev,
                  from: formattedStartTime,
                  to: newEndTime,
                }));
              }}
              className="border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none"
              showTimeSelect
              showTimeSelectOnly
              timeFormat="HH:mm"
              timeIntervals={15}
              timeCaption="Start Time"
              dateFormat="HH:mm"
            />
            <ReactDatePicker
              placeholderText="End"
              selected={
                isValidTime(timeRange.to)
                  ? moment(timeRange.to, "HH:mm").toDate()
                  : null
              }
              onChange={(time) => {
                setTimeRange((prev) => ({
                  ...prev,
                  to: moment(time).format("HH:mm"),
                }));
              }}
              className="border-grey-400 rounded-lg text-sm focus:outline-none focus:border-primary shadow-none ml-1"
              showTimeSelect
              showTimeSelectOnly
              timeFormat="HH:mm"
              timeIntervals={15}
              timeCaption="End Time"
              minTime={
                timeRange.from
                  ? moment(timeRange.from, "HH:mm").add(1, "minute").toDate()
                  : undefined
              }
              maxTime={
                timeRange.from
                  ? moment(timeRange.from, "HH:mm")
                      .hours(23)
                      .minutes(59)
                      .toDate()
                  : undefined
              }
              dateFormat="HH:mm"
              disabled={!timeRange.from}
            />
          </div>

          <CommonButton
            submitText="Apply"
            btnType="button"
            bgColor="bg-primary"
            border="border border-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-white"
            contentClasses="flex-row-reverse"
            onClick={() =>
              setDropdownVal((prev) => ({
                ...prev,
                value: handleDate(date_type, dateRange, timeRange),
              }))
            }
            disabled={
              !dateRange.from ||
              !timeRange.from ||
              !timeRange.to ||
              [timeRange.from, timeRange.to].includes("Invalid date")
            }
          />
        </div>
      ) : null}
    </div>
  );
};

export default DateDropdown;
