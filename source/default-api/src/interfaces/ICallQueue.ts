export interface CallQueueAttribute {
  uuid: string;
  site_uuid: string;
  queue_name: string;
  queue_extension: number;
  script_data: string;
  members: any;
  manager: any;
  settings: any;
  greetings: any;
  domain: string | null | undefined
}