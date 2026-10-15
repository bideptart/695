import { csvCellText } from '@/lib/csv-download';

export const downloadCSVFile = (jsonData: any) => {
  const headers = [
    'Customer ID',
    'Customer Email',
    'Payment Method ID',
    'Payment Intent ID',
    'Payment Status',
    'Amount',
    'Currency',
    'Type',
    'Created At',
    'Updated At',
  ];
  const values = [
    jsonData.customer_id,
    jsonData.customer_email,
    jsonData.payment_method_id,
    jsonData.payment_intent_id,
    jsonData.payment_status,
    jsonData.amount,
    jsonData.currency,
    jsonData.type,
    jsonData.created_at,
    jsonData.updated_at,
  ];
  /* Each value through the spreadsheet guard (lib/csv-download.ts). */
  const csvContent = `${headers.join(',')}\n${values.map(csvCellText).join(',')}`;

  // Create a Blob for the CSV file
  const blob = new Blob([csvContent], { type: 'text/csv' });

  // Create a download link
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'data.csv'; // File name

  // Trigger the download
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const downloadCSV = (result: any, type?: string) => {
  if (!result.length) return;
  const titleCase = (str: any) => {
    const splitStr = str.toLowerCase().split(' ');

    for (let i = 0; i < splitStr.length; i++) {
      if (splitStr[i] == 'did') {
        splitStr[i] = splitStr[i]?.toUpperCase();
      } else {
        splitStr[i] = splitStr[i]?.charAt(0).toUpperCase() + splitStr[i].substring(1);
      }
    }
    return splitStr.join(' ');
  };
  const downloadFile = ({ data, fileName, fileType }: any) => {
    const blob = new Blob([data], { type: fileType });
    const a = document.createElement('a');
    a.download = fileName;
    a.href = window.URL.createObjectURL(blob);
    const clickEvt = new MouseEvent('click', {
      view: window,
      bubbles: true,
      cancelable: true,
    });
    a.dispatchEvent(clickEvt);
    a.remove();
  };
  const headers = [
    Object.keys(result[0])
      .join(',')
      // .replaceAll('_', ' ')
      ?.split(',')
      ?.map((ele: any) => titleCase(ele))
      ?.map((ele: any) => ele?.replace('_', ' '))
      ?.map((ele: any) => ele.replace('did', 'DID'))
      .join(','),
  ];
  const dataCSV = result.reduce((acc: any, data: any) => {
    /* Each value through the spreadsheet guard (lib/csv-download.ts): these
       rows carry numbers that begin with + and names typed by people. */
    acc.push(Object.values(data).map(csvCellText).join(','));
    return acc;
  }, []);
  downloadFile({
    data: [...headers, ...dataCSV].join('\n'),
    fileName: type == 'call' ? 'call-logs.csv' : type == 'sms' ? 'sms-logs.csv' : 'custom-file.csv',
    fileType: 'text/csv',
  });
};
