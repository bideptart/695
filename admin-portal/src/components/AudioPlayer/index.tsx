//@ts-nocheck
import { useEffect, useMemo, useRef, useState } from 'react';
import { SecondsTohhmmss } from '@/utils';
import { AudioPlayerProps, StyleProps } from './types';
import { PauseCircle, PlayCircle, PlayLine } from '@/assets/Icons';

const fetchFn = async (url: URL | string) => {
  const data = await fetch(url);
  const blob = await data?.blob();
  return blob;
};
const AudioPlayer = ({
  srcfile = undefined,
  srcUrl = '',
  minimal = false,
  loadingComponent: LoadingItem = () => <p className="w-60">Loading audio...</p>,
  isTablePlayer = false,
  style = {},
  setIsLoadAudioFile = () => {},
  onChangeTime = () => null,
}: AudioPlayerProps) => {
  const { width = 85, height = 30, lineGap = 4, barColor = '#D0D5DD', barWidth = 5 } = style as StyleProps;
  const animationFrameId = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<File | Blob | null>(null);
  const [audioLevels, setAudioLevels] = useState<number[]>([]);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const [isBrokenFile, setIsBrokenFile] = useState(false);
  const [isLoadingMetaData, setIsLoadingMetaData] = useState(true);
  const [sound, setSound] = useState<HTMLAudioElement | null>(null);
  const audioContext = new window.AudioContext();
  const fileVal = useMemo(() => srcfile, [srcfile]);
  const [fileData, setFileData] = useState<Blob | null>(null);
  const [windowLarge, setWindowLarge] = useState(window.innerWidth > 1676);
  useEffect(() => {
    if (srcUrl) {
      setCurrentTime(0);
      onChangeTime(0);
      setIsLoadingMetaData(true);
      fetchFn(srcUrl).then((data) => {
        setFileData(data);
      });
    }
  }, [srcUrl]);

  const LoadingAudio = isLoadingMetaData;

  useEffect(() => {
    const newSound = new Audio();
    setSound(newSound);
    document.body.appendChild(newSound);
  }, []);

  useEffect(() => {
    return () => {
      try {
        if (sound) {
          sound?.pause();
        }
      } catch (err) {
        console.error(err);
      }
    };
  }, [sound]);

  useEffect(() => {
    if (canvasRef.current && audioBuffer) {
      canvasRef.current.addEventListener('mousedown', enableSetDragging);
      canvasRef.current.addEventListener('mouseup', disableSetDragging);
      canvasRef.current.addEventListener('mousemove', getClickPosition);
      canvasRef.current.addEventListener('click', getClickPosition);
    }
    return () => {
      canvasRef?.current?.removeEventListener('mousedown', enableSetDragging);
      canvasRef?.current?.removeEventListener('mouseup', disableSetDragging);
      canvasRef?.current?.removeEventListener('mousemove', getClickPosition);
      canvasRef?.current?.removeEventListener('click', getClickPosition);
    };
  }, [canvasRef?.current, audioBuffer, isDragging]);

  useEffect(() => {
    if (fileData?.size) {
      (async () => {
        try {
          const file = new File([fileData], `greetingRecording.mp3`, {
            type: fileData.type,
            lastModified: Date.now(),
          });
          setFile(file);
          setIsBrokenFile(false);
        } catch (err) {
          console.error(err);
          setIsBrokenFile(true);
          setIsLoadingMetaData(false);
        }
      })();
    }
  }, [fileData]);

  useEffect(() => {
    if (srcfile) {
      setFile(srcfile);
      return;
    }
  }, [fileVal]);

  useEffect(() => {
    if (file) {
      const reader = new FileReader();
      reader.onload = function (event) {
        const arrayBuffer = event.target?.result as ArrayBuffer;
        const context = canvasRef?.current?.getContext('2d');
        if (context) {
          context.fillStyle = '#D0D5DD';
        }

        audioContext
          .decodeAudioData(arrayBuffer)
          .then((decodeAudioData) => {
            setTotalDuration(Math.floor(decodeAudioData.duration));
            setAudioBuffer(decodeAudioData);
            if (sound) {
              sound.src = URL.createObjectURL(file);
            }
            setIsLoadingMetaData(false);
            setIsBrokenFile(false);
          })
          .catch(() => {
            setIsBrokenFile(true);
            setIsLoadingMetaData(false);
          });
      };
      reader.readAsArrayBuffer(file);
    }
  }, [file]);

  useEffect(() => {
    if (!LoadingAudio && audioBuffer) {
      tick(audioBuffer);
    }
  }, [LoadingAudio, audioBuffer, windowLarge, canvasRef.current]);

  useEffect(() => {
    setIsLoadAudioFile(isLoadingMetaData);
  }, [isLoadingMetaData]);

  useEffect(() => {
    const handleResize = () => {
      if (!isTablePlayer) {
        setWindowLarge(true);
        return;
      }
      setWindowLarge(window.innerWidth > 1676);
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  function getClickPosition(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    if (minimal) return;
    if (!isDragging && event.type !== 'click') return;
    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const currentTime = totalDuration * (x / canvasRef?.current?.width);
      if (sound) {
        sound.currentTime = currentTime;
      }
      fillAudioLevel({ fillX: x });
    }
  }

  function enableSetDragging(e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (minimal) return;
    setIsDragging(true);
  }
  function disableSetDragging(e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (minimal) return;
    setIsDragging(false);
  }
  function tick(decodeAudioData: AudioBuffer) {
    if (minimal) return;
    if (canvasRef?.current) {
      const number_of_bars = Math.floor(canvasRef?.current?.width / (barWidth + lineGap));
      const { duration, sampleRate } = decodeAudioData;
      const perBarDataDuration = duration / number_of_bars;

      const audioLevels: any = [];
      const channelData: any = decodeAudioData?.getChannelData(0);
      if (channelData) {
        for (let i = 0; i < duration; i = i + perBarDataDuration) {
          const startSample = Math.floor(i * sampleRate);
          const endSample = Math.min(Math.floor((i + perBarDataDuration) * sampleRate), channelData.length);
          let sumSquared = 0;
          for (let j = startSample; j < endSample; j++) {
            sumSquared += channelData[j] ** 2;
          }
          const rms = Math.sqrt(sumSquared / (endSample - startSample));
          audioLevels.push(rms);
        }
        setAudioLevels(audioLevels);
        drawAudioLevel(audioLevels);
      }
    }
  }

  function fillAudioLevel({ fillX = 0 }) {
    if (minimal) return;
    const dataParam = audioLevels;
    const context = canvasRef?.current?.getContext('2d');
    if (!context) return;
    if (canvasRef?.current) {
      context.lineWidth = 1;
      context.clearRect(0, 0, canvasRef?.current?.width, canvasRef?.current?.height);
      let x = 0;
      const drawableHeight = canvasRef?.current?.height;
      const max = Math.max(...dataParam);
      const radius = barWidth / 2;
      dataParam.forEach((value) => {
        const valueHeight = Math.max((value * drawableHeight) / max, 2);
        const ystart = (drawableHeight - valueHeight) / 2;

        context.beginPath();
        context.fillStyle = fillX < x ? barColor : '#475467';
        context.moveTo(x + radius, ystart);
        context.arcTo(x + barWidth, ystart, x + barWidth, ystart + valueHeight, radius);
        context.arcTo(x + barWidth, ystart + valueHeight, x, ystart + valueHeight, radius);
        context.arcTo(x, ystart + valueHeight, x, ystart, radius);
        context.arcTo(x, ystart, x + barWidth, ystart, radius);
        context.closePath();
        context.fill();

        x = x + barWidth + lineGap;
      });
    }
  }

  function drawAudioLevel(dataParam: number[]) {
    if (minimal) return;
    const context = canvasRef?.current?.getContext('2d');
    if (!context) return;
    if (canvasRef?.current) {
      context.lineWidth = 1;
      context.clearRect(0, 0, canvasRef?.current?.width, canvasRef?.current?.height);
      let x = 0;
      const drawableHeight = canvasRef?.current?.height;
      const max = Math.max(...dataParam);
      const radius = barWidth / 2;
      dataParam.forEach((value) => {
        const valueHeight = Math.max((value * drawableHeight) / max, 2);
        const ystart = (drawableHeight - valueHeight) / 2;

        context.beginPath();
        context.fillStyle = '#D0D5DD';
        context.moveTo(x + radius, ystart);
        context.arcTo(x + barWidth, ystart, x + barWidth, ystart + valueHeight, radius);
        context.arcTo(x + barWidth, ystart + valueHeight, x, ystart + valueHeight, radius);
        context.arcTo(x, ystart + valueHeight, x, ystart, radius);
        context.arcTo(x, ystart, x + barWidth, ystart, radius);
        context.closePath();
        context.fill();

        x = x + barWidth + lineGap;
      });
    }
  }
  let TimerInterval : any;
  function playFn() {
    try {
      if (!isPlaying) {
        const audioElements = document.querySelectorAll('audio') || [];
        const context = canvasRef?.current?.getContext('2d');
        audioElements?.forEach((audio) => audio?.pause());
        setIsPlaying(true);
        if (sound) {
          sound.onended = () => {
            if (animationFrameId.current) {
              cancelAnimationFrame(animationFrameId.current);
              if (context) {
                context.fillStyle = '#D0D5DD';
              }
            }
            setIsPlaying(false);
            setCurrentTime(0);
            onChangeTime(0)
            fillAudioLevel({ fillX: 0 });
          };
          sound.onpause = () => {
            setIsPlaying(false);
            clearInterval(TimerInterval);
          };

          sound.play();
          TimerInterval = setInterval(() => {
            setCurrentTime(Math.ceil(sound.currentTime));
            onChangeTime(Math.ceil(sound.currentTime));
          }, 1000);
          Timer(sound);
          animationFrameId.current = window.requestAnimationFrame(() => Timer(sound));
        }
      } else {
        if (sound) {
          sound.pause();
          clearInterval(TimerInterval);
          setIsPlaying(false);
          if (animationFrameId.current) {
            cancelAnimationFrame(animationFrameId.current);
          }
        }
      }
    } catch (error) {
      console.error(error);
    }
  }

  function Timer(playAudioContext: HTMLAudioElement) {
    const currentTime = playAudioContext.currentTime || 0;
    if (canvasRef?.current) {
      animationFrameId.current = window.requestAnimationFrame(() => Timer(playAudioContext));
      setCurrentTime(Math.floor(currentTime));
      onChangeTime(Math.floor(currentTime));
      const totalDuration = audioBuffer?.duration || 0;
      const x = (currentTime * canvasRef?.current?.width) / totalDuration;
      if (minimal && minimalCanvasRef?.current) {
        drawMinimalTimer(currentTime, totalDuration);
      } else {
        fillAudioLevel({ fillX: x });
      }
    }
  }

  function drawMinimalTimer(currentTime: number, totalDuration: number) {
    if (minimalCanvasRef?.current) {
      const context = minimalCanvasRef?.current?.getContext('2d');
      if (!context) return;
      context.clearRect(0, 0, minimalCanvasRef?.current?.width || 0, minimalCanvasRef?.current?.height || 0);
      context.lineWidth = 1;
      context.beginPath();
      context.strokeStyle = 'grey';
      context.arc(
        minimalCanvasRef?.current?.width / 2,
        minimalCanvasRef?.current?.width / 2,
        minimalCanvasRef?.current?.width / 2 - 2,
        0,
        2 * Math.PI,
      );
      context.stroke();
      context.lineWidth = 2;
      context.beginPath();
      context.arc(
        minimalCanvasRef?.current?.width / 2,
        minimalCanvasRef?.current?.width / 2,
        minimalCanvasRef?.current?.width / 2 - 2,
        4.71239,
        2 * Math.PI * (currentTime / totalDuration) + 4.71239,
      );
      context.strokeStyle = 'green';
      context.stroke();
    }
  }

  if (LoadingAudio && !isBrokenFile) return <LoadingItem />;
  if (isBrokenFile) return <div className="text-red-900">Unable to load audio file</div>;
  return (
    <>
      {minimal ? (
        <span
          className="cursor-pointer relative flex items-center justify-center"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            playFn();
          }}>
          <canvas width={50} height={50} ref={minimalCanvasRef}></canvas>
          <div className="absolute ">
            {isPlaying ? (
              <PauseCircle className="xxl:w-6 xxl:h-6 xl:w-6 xl:h-6 lg:w-5 lg:h-5 md:w-5 md:h-5 sm:w-4 sm:h-4 xs:w-4 xs:h-4" />
            ) : (
              <PlayCircle className="xxl:w-6 xxl:h-6 xl:w-6 xl:h-6 lg:w-5 lg:h-5 md:w-5 md:h-5 sm:w-4 sm:h-4 xs:w-4 xs:h-4" />
            )}
          </div>
        </span>
      ) : (
        <div
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
          className="ns-audio-player-container">
          <button
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              playFn();
            }}
            className="mr-3">
            {isPlaying ? (
              <PauseCircle className="bg-primary text-white rounded-full xxl:w-6 xxl:h-6 xl:w-6 xl:h-6 lg:w-5 lg:h-5 md:w-5 md:h-5 sm:w-4 sm:h-4 xs:w-4 xs:h-4" />
            ) : (
              <PlayLine className="xxl:w-6 xxl:h-6 xl:w-6 xl:h-6 lg:w-5 lg:h-5 md:w-5 md:h-5 sm:w-4 sm:h-4 xs:w-4 xs:h-4 text-primary" />
            )}
          </button>
          {windowLarge && (
            <canvas
              style={{ cursor: 'pointer' }}
              className="ns-canvas"
              width={width}
              height={height}
              ref={canvasRef}></canvas>
          )}
          <div className="flex items-center lineGap-4 justify-end ">
            {/* {downloadOption && (
              <span
                style={{
                  cursor: 'pointer',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  if (file) {
                    downloadFile(file);
                  }
                }}
              >
                <Download />
              </span>
            )} */}
            <span
              style={{
                fontSize: '12px',
                fontWeight: '500',
                minWidth: '60px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              className="ml-2">
              <p className="text-grey-800 font-regular">
                {SecondsTohhmmss(currentTime)}&nbsp;/&nbsp;
                <span className="text-black-900/30">{SecondsTohhmmss(totalDuration)}</span>
              </p>
            </span>
          </div>
        </div>
      )}
    </>
  );
};
export default AudioPlayer;
