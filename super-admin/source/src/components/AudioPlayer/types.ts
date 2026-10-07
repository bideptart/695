import { ReactNode } from 'react';

export interface StyleProps {
  width?: number;
  height?: number;
  lineGap?: number;
  barColor?: string;
  barWidth?: number;
}

type FileState = File | Blob | undefined;
export interface AudioPlayerProps {
  srcfile?: File | Blob | undefined;
  file?: File | Blob | undefined;
  srcUrl?: URL | string;
  downloadOption?: boolean;
  minimal?: boolean;
  loadingComponent?: () => ReactNode;
  style?: StyleProps;
  isTablePlayer?: boolean;
  setFile?: React.Dispatch<React.SetStateAction<FileState>>;
  onChangeTime?: any;
  setIsLoadAudioFile: (param: boolean) => any;
}
