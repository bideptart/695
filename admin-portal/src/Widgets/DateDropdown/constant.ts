//@ts-nocheck
import moment from "moment";
// export const handleDate = (value, customDate = {}, timeRange) => {
//   const todayDate = moment().format("YYYY-MM-DD");
//   const yesterdayDate = moment().subtract(1, "days").format("YYYY-MM-DD");
//   switch (value) {
//     case "Today":
//       return {
//         from: moment(todayDate + " 00:00", "YYYY-MM-DD HH:mm")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//         to: moment(todayDate + " 23:59", "YYYY-MM-DD HH:mm")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//       };

//     case "Yesterday":
//       return {
//         from: moment(yesterdayDate + " 00:00", "YYYY-MM-DD HH:mm")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//         to: moment(yesterdayDate + " 23:59", "YYYY-MM-DD HH:mm")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//       };

//     case "Last 7 Days":
//       return {
//         from: moment()
//           .subtract(7, "days")
//           .startOf("day")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//         to: moment().endOf("day").utc().format("YYYY-MM-DD HH:mm"),
//       };

//     case "Last 30 Days":
//       return {
//         from: moment()
//           .subtract(30, "days")
//           .startOf("day")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//         to: moment().endOf("day").utc().format("YYYY-MM-DD HH:mm"),
//       };

//     case "This Month":
//       return {
//         from: moment().startOf("month").utc().format("YYYY-MM-DD HH:mm"),
//         to: moment().endOf("month").utc().format("YYYY-MM-DD HH:mm"),
//       };

//     case "Last Month":
//       return {
//         from: moment()
//           .subtract(1, "month")
//           .startOf("month")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//         to: moment()
//           .subtract(1, "month")
//           .endOf("month")
//           .utc()
//           .format("YYYY-MM-DD HH:mm"),
//       };

//     case "Custom":
//       return {
//         from: customDate?.from
//           ? moment(
//               `${moment(customDate.from).format("YYYY-MM-DD")} 00:00`,
//               "YYYY-MM-DD HH:mm"
//             )
//               .utc()
//               .format("YYYY-MM-DD HH:mm")
//           : "",
//         to: customDate?.to
//           ? moment(
//               `${moment(customDate.to).format("YYYY-MM-DD")} 23:59`,
//               "YYYY-MM-DD HH:mm"
//             )
//               .utc()
//               .format("YYYY-MM-DD HH:mm")
//           : "",
//       };

//     case "Custom Date/Time":
//       return {
//         from: customDate?.from
//           ? moment(
//               `${moment(customDate.from).format("YYYY-MM-DD")} ${
//                 timeRange.from
//               }`,
//               "YYYY-MM-DD HH:mm"
//             )
//               .utc()
//               .format("YYYY-MM-DD HH:mm")
//           : "",
//         to: customDate?.to
//           ? moment(
//               `${moment(customDate.to).format("YYYY-MM-DD")} ${timeRange.to}`,
//               "YYYY-MM-DD HH:mm"
//             )
//               .utc()
//               .format("YYYY-MM-DD HH:mm")
//           : "",
//       };

//     default:
//       return { from: "", to: "" };
//   }
// };


export const handleDate = (value: any, customDate: any = {}, timeRange: any = {}) => {
  const todayDate = moment().format('YYYY-MM-DD');
  const yesterdayDate = moment().subtract(1, 'days').format('YYYY-MM-DD');
  switch (value) {
    case 'Today':
      return {
        from: moment(todayDate, 'YYYY-MM-DD').format('YYYY-MM-DD'),
        to: moment(todayDate, 'YYYY-MM-DD').format('YYYY-MM-DD'),
      };

    case 'Yesterday':
      return {
        from: moment(yesterdayDate, 'YYYY-MM-DD').format('YYYY-MM-DD'),
        to: moment(yesterdayDate, 'YYYY-MM-DD').format('YYYY-MM-DD'),
      };

    case 'Last 7 Days':
      return {
        from: moment().subtract(6, 'days').startOf('day').format('YYYY-MM-DD'),
        to: moment().endOf('day').format('YYYY-MM-DD'),
      };

    case 'Last 30 Days':
      return {
        from: moment().subtract(29, 'days').startOf('day').format('YYYY-MM-DD'),
        to: moment().endOf('day').format('YYYY-MM-DD'),
      };

    case 'This Month':
      return {
        from: moment().startOf('month').format('YYYY-MM-DD'),
        to: moment().endOf('month').format('YYYY-MM-DD'),
      };

    case 'Last Month':
      return {
        from: moment().subtract(1, 'month').startOf('month').format('YYYY-MM-DD'),
        to: moment().subtract(1, 'month').endOf('month').format('YYYY-MM-DD'),
      };

    case 'Custom':
      return {
        from: customDate?.from
          ? moment(`${moment(customDate.from).format('YYYY-MM-DD')}`, 'YYYY-MM-DD').format(
              'YYYY-MM-DD',
            )
          : '',
        to: customDate?.to
          ? moment(`${moment(customDate.to).format('YYYY-MM-DD')}`, 'YYYY-MM-DD').format(
              'YYYY-MM-DD',
            )
          : '',
      };

    case 'Custom Date/Time':
      return {
        from: customDate?.from
          ? moment(
              `${moment(customDate.from).format('YYYY-MM-DD')} ${timeRange.from}`,
              'YYYY-MM-DD',
            ).format('YYYY-MM-DD')
          : '',
        to: customDate?.to
          ? moment(
              `${moment(customDate.to).format('YYYY-MM-DD')} ${timeRange.to}`,
              'YYYY-MM-DD',
            ).format('YYYY-MM-DD')
          : '',
      };

    default:
      return { from: '', to: '' };
  }
};