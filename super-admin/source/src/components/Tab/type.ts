export interface TabProps {
    tabArray: {
      id: number;
      name: string;
      disabled?: any;
      cb: (tabName: string) => void;
    }[];
    tabName: string;
    styleType?: string;
    tabWidth?: string;
    bgColor?: string;
    border?: string;
    padding?: string;
  }