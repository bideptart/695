import axios from "axios";

interface IEmail {
  email: string;
  subject: string;
  template: string;
  body?: string | null | undefined;
  template_data: Record<string, string> | null | undefined;
  serviceType?: string;
}
interface ISMS {
  from: string;
  to: string;
  text: string;
  to_user_uuid: string | null | undefined;
  from_user_uuid: string | null | undefined;
  service_type: string;
}

interface IList {
  did_number?: string | null;
  user_uuid: string;
}

export const sendEmail = ({
  email,
  subject,
  body,
  template_data,
  template,
  serviceType = "smtp",
}: IEmail): Promise<any> => {
  return new Promise((resolve, reject) => {
    let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/notification/send-email`;
    // let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/send-email`;
    axios
      .post(_url, {
        email,
        subject,
        body,
        template_data,
        template,
        serviceType,
      })
      .then((response) => {
        resolve(response.data);
      })
      .catch((error) => {
        reject(error);
      });
  });
};

export const sendSMS = (body: ISMS): Promise<any> => {
  return new Promise((resolve, reject) => {
    let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/send-sms`;
    axios
      .post(_url, body)
      .then((response) => {
        resolve(response.data);
      })
      .catch((error) => {
        reject(error);
      });
  });
};

export const smsList = (body: IList): Promise<any> => {
  let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/did-list`;
  return new Promise((resolve, reject) => {
    axios
      .post(_url, body)
      .then((response) => {
        resolve(response.data);
      })
      .catch((error) => {
        reject(error);
      });
  });
};

export const chatList = (body: { chat_id: string }): Promise<any> => {
  return new Promise((resolve, reject) => {
    let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/message-list`;
    axios
      .post(_url, body)
      .then((response) => {
        resolve(response.data);
      })
      .catch((error) => {
        reject(error);
      });
  });
};

export const inboundSms = (body: any): Promise<any> => {
  return new Promise((resolve, reject) => {
    let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/webhook/inbound-sms`;
    axios
      .post(_url, body)
      .then((response) => {
        resolve(response.data);
      })
      .catch((error) => {
        reject(error);
      });
  });
};
