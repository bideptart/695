export {};

declare global {
  interface Window {
    JitsiMeetJS?: any;
    JitsiMeetScreenObtainer?: any;
    stream?: MediaStream | null;
    constraints?: MediaStreamConstraints;
    APP?: {
      conference: any;
    };
  }
}

declare module '*.png' {
  const src: string;
  export default src;
}
