//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { CommonTable } from "@/components";
import { Icon } from "@/assets";
import SwitchButton from "@/Widgets/SwitchButton";
import { QUERY_KEYS } from "./constants";
import { VoiceList, VoicePreview, ToggleVoiceEnabled } from "./action";
import { showSuccessToast, showErrorToast } from "@/Widgets/Toaster";
import Spinner from "../Spinner";

interface AiVoicesProps {
    search: string;
    refreshTrigger: number;
    gender?: string;
    locale?: string;
    enabled?: string;
    isMultilingual?: boolean;
}

const AiVoices: FC<AiVoicesProps> = ({ search, refreshTrigger, gender, locale, enabled, isMultilingual }) => {
    const tableRef = useRef(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playingVoice, setPlayingVoice] = useState<string | null>(null);
    const [loadingVoice, setLoadingVoice] = useState<string | null>(null);

    const filters = [];
    if (gender) {
        filters.push({ key: "gender", value: gender });
    }
    if (locale) {
        filters.push({ key: "locale", value: locale });
    }
    if (enabled !== undefined && enabled !== null) {
        filters.push({ key: "enabled", value: enabled });
    }
    if (isMultilingual) {
        filters.push({ key: "voice_tag_model_series", value: "Multilingual" });
    }


    const handleRefetchTableData = () => {
        if (tableRef?.current) {
            tableRef?.current?.refetchTable();
        }
    };

    useEffect(() => {
        if (refreshTrigger > 0) {
            handleRefetchTableData();
        }
    }, [refreshTrigger]);

    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current = null;
            }
        };
    }, []);

    const handlePlayPause = async (rowData: any) => {
        const shortName = rowData?.short_name || rowData?.shortName;
        if (!shortName) {
            showErrorToast("Voice preview short name not found");
            return;
        }

        if (playingVoice === shortName) {
            if (audioRef.current) {
                audioRef.current.pause();
            }
            setPlayingVoice(null);
            return;
        }

        try {
            setLoadingVoice(shortName);
            const response = await VoicePreview({ short_name: shortName });
            const base64Data = response?.data?.data?.result || response?.data?.result || response?.data?.data;

            if (!base64Data) {
                showErrorToast("Preview data not found");
                setLoadingVoice(null);
                return;
            }

            const previewUrl = typeof base64Data === "string" && base64Data.startsWith("data:")
                ? base64Data
                : `data:audio/mp3;base64,${base64Data}`;

            if (audioRef.current) {
                audioRef.current.pause();
            }

            const audio = new Audio(previewUrl);
            audioRef.current = audio;
            setPlayingVoice(shortName);
            setLoadingVoice(null);

            audio.addEventListener("ended", () => {
                setPlayingVoice(null);
            });

            audio.addEventListener("error", () => {
                showErrorToast("Failed to play audio");
                setPlayingVoice(null);
            });

            await audio.play();
        } catch (error: any) {
            setLoadingVoice(null);
            setPlayingVoice(null);
            showErrorToast(error?.response?.data?.message || "Failed to fetch audio preview");
        }
    };

    const handleToggleEnabled = async (rowData: any, checked: boolean) => {
        try {
            const uuid = rowData?.uuid;
            if (!uuid) {
                showErrorToast("Voice UUID not found");
                return;
            }

            const response = await ToggleVoiceEnabled({ uuid, enabled: checked });
            console.log("updateVoiceEnabled response", response)
            if (response?.success) {
                showSuccessToast("Voice status updated successfully");
                handleRefetchTableData();
            } else {
                showErrorToast("Failed to update voice status");
            }
        } catch (error: any) {
            showErrorToast(error?.response?.data?.message || "Failed to update voice status");
        }
    };

    const callColumns = [
        {
            header: "Name",
            accessor: "display_name",
            cell: (display_name, rowData) => (
                <div className="flex flex-col max-w-[200px]">
                    <span className="font-semibold text-gray-850 truncate">{display_name || "--"}</span>
                    <span className="text-xs text-gray-400 truncate" title={rowData?.short_name || rowData?.shortName}>
                        {rowData?.short_name.trim() || rowData?.shortName.trim() || "--"}
                    </span>
                </div>
            ),
        },
        {
            header: "Gender",
            accessor: "gender",
            cell: (gender) => {
                const isMale = gender?.toLowerCase() === "male";
                return (
                    <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${isMale
                            ? "bg-slate-50 text-slate-600 border-slate-200"
                            : "bg-rose-50/50 text-rose-600 border-rose-100"
                            }`}
                    >
                        {gender || "--"}
                    </span>
                );
            },
        },
        {
            header: "Voice Type",
            accessor: "voice_type",

        },
        {
            header: "Model Series",
            accessor: "voice_tag_model_series",
            cell: (voice_tag_model_series) => {
                const series = Array.isArray(voice_tag_model_series) ? voice_tag_model_series : [];
                if (!series.length) return <span className="text-gray-400">--</span>;
                return (
                    <div className="flex flex-wrap gap-1">
                        {series?.map((tag: string, idx: number) => (
                            <span
                                key={idx}
                                className="px-2 py-0.5 rounded-full text-xs font-medium bg-cyan-50 text-cyan-700 border border-cyan-100"
                            >
                                {tag}
                            </span>
                        ))}
                    </div>
                );
            },
        },
        {
            header: "Locale",
            accessor: "locale",
            cell: (locale, rowData) => (
                <div className="flex flex-col">
                    <span className="text-gray-850 font-medium">{locale || "--"}</span>
                    {rowData?.language && (
                        <span className="text-xs text-gray-400">{rowData.language}</span>
                    )}
                </div>
            ),
        },
        {
            header: "Preview",
            accessor: "short_name",
            cell: (short_name, rowData) => {
                const nameKey = rowData?.short_name || rowData?.shortName;
                const isPlaying = playingVoice === nameKey;
                const isLoading = loadingVoice === nameKey;

                return (
                    <button
                        onClick={() => handlePlayPause(rowData)}
                        className="flex items-center justify-center w-8 h-8 rounded-full hover:bg-gray-100 text-[#009FC9] transition-all"
                        title={isPlaying ? "Pause" : "Play Preview"}
                    >
                        {isLoading ? (
                            <Spinner className="w-5 h-5 text-[#009FC9]" />
                        ) : isPlaying ? (
                            <Icon name="PauseCircle" className="w-6 h-6 text-red-500" />
                        ) : (
                            <Icon name="PlayCircle" className="w-6 h-6" />
                        )}
                    </button>
                );
            },
        },
        {
            header: "Status",
            accessor: "enabled",
            cell: (enabled, rowData) => (
                <SwitchButton
                    checked={!!enabled}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        handleToggleEnabled(rowData, e.target.checked)
                    }
                />
            ),
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <div>
                <CommonTable
                    {...{
                        queryKey: QUERY_KEYS.AI_VOICE_LIST,
                        queryFn: VoiceList,
                        columns: callColumns,
                        search: search,
                        filters: filters,
                        sort: null,
                    }}
                    ref={tableRef}
                />
            </div>
        </div>
    );
};

export default AiVoices;
