//@ts-nocheck
import { FC, useState } from "react";
import { Tab, CommonButton, CustomSelect } from "@/components";
import { Search } from "@/Widgets";
import { Icon } from "@/assets";
import SwitchButton from "@/Widgets/SwitchButton";
import SystemAiAgent from "./SystemAiAgent";
import AiUsage from "./AiUsage";
import AiVoices from "./AiVoices";

const AiStatistics: FC = () => {
    const [selectedTab, setSelectedTab] = useState<string>("System AI agent");
    const [search, setSearch] = useState<string>("");
    const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
    const [openAddPrompt, setOpenAddPrompt] = useState<boolean>(false);
    const [selectedGender, setSelectedGender] = useState<{ label: string; value: string } | null>(null);
    const [selectedStatus, setSelectedStatus] = useState<{ label: string; value: string } | null>(null);
    const [selectedLocale, setSelectedLocale] = useState<{ label: string; value: string } | null>(null);
    const [isMultilingual, setIsMultilingual] = useState<boolean>(false);

    const tabArray = [
        {
            id: 1,
            name: "System AI agent",
            cb: (tab: string) => {
                setSelectedTab(tab);
                setSearch("");
                setSelectedGender(null);
                setSelectedStatus(null);
                setSelectedLocale(null);
                setIsMultilingual(false);
            },
            error: "",
        },
        {
            id: 2,
            name: "AI Usage",
            cb: (tab: string) => {
                setSelectedTab(tab);
                setSearch("");
                setSelectedGender(null);
                setSelectedStatus(null);
                setSelectedLocale(null);
                setIsMultilingual(false);
            },
            error: "",
        },
        {
            id: 3,
            name: "AI Voices",
            cb: (tab: string) => {
                setSelectedTab(tab);
                setSearch("");
                setSelectedGender(null);
                setSelectedStatus(null);
                setSelectedLocale(null);
                setIsMultilingual(false);
            },
            error: "",
        },
    ];

    const handleRefresh = () => {
        setRefreshTrigger(prev => prev + 1);
    };

    return (
        <section className="w-full bg-white flex overflow-y-auto">
            <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
                <div className="px-3 flex flex-col">
                    <div className="pb-3 gap-6 flex flex-col">
                        <div className="flex justify-between border-b border-grey-400 pb-2 items-center">
                            <div className="flex gap-3 w-1/2">
                                <Tab
                                    tabArray={tabArray}
                                    tabName={selectedTab}
                                    bgColor="bg-white"
                                    border="border-b border-grey-400"
                                />
                            </div>
                            <div className="flex w-full justify-end items-center">
                                <div className="flex gap-2 items-center">
                                    {
                                        (selectedTab === "System AI agent" || selectedTab === "AI Voices") ? <Search
                                            placeholder="Search"
                                            inputClasses="h-full"
                                            onChange={(e) => setSearch(e.target.value)}
                                            extraClasses="h-full"
                                            value={search}
                                        /> : null
                                    }

                                    {
                                        selectedTab === "AI Voices" ? (
                                            <>
                                                <SwitchButton
                                                    label="Multilingual"
                                                    checked={isMultilingual}
                                                    onChange={(e) => setIsMultilingual(e.target.checked)}
                                                    extraClasses="h-full px-2"
                                                    labelClass="text-sm whitespace-nowrap"
                                                />
                                                <CustomSelect
                                                    placeholder="All Gender"
                                                    value={selectedGender}
                                                    onChange={(val) => setSelectedGender(val)}
                                                    options={[
                                                        { label: "Male", value: "male" },
                                                        { label: "Female", value: "female" }
                                                    ]}
                                                    mainWidth="w-36"
                                                    btnMinWidth="min-w-28"
                                                />
                                                <CustomSelect
                                                    placeholder="All Locale"
                                                    value={selectedLocale}
                                                    onChange={(val) => setSelectedLocale(val)}
                                                    options={[
                                                        { label: "English (United States)", value: "en-US" },
                                                        { label: "Hindi (India)", value: "hi-IN" },
                                                        { label: "Spanish (Spain)", value: "es-ES" }
                                                    ]}
                                                    mainWidth="w-52"
                                                    btnMinWidth="min-w-44"
                                                />
                                                <CustomSelect
                                                    placeholder="All Status"
                                                    value={selectedStatus}
                                                    onChange={(val) => setSelectedStatus(val)}
                                                    options={[
                                                        { label: "Active", value: "1" },
                                                        { label: "Inactive", value: "0" }
                                                    ]}
                                                    mainWidth="w-36"
                                                    btnMinWidth="min-w-28"
                                                />
                                            </>
                                        ) : null
                                    }


                                    <CommonButton
                                        btnType="button"
                                        bgColor="bg-white"
                                        border="border-[#009FC9]"
                                        hoverBgColor="hover:bg-[#009FC9]/90"
                                        textColor="text-[#009FC9]"
                                        extraClasses="hover:text-white"
                                        contentClasses="flex-row-reverse"
                                        isIcon={true}
                                        Icon={<Icon name="Refresh" className="w-5 h-5" />}
                                        onClick={handleRefresh}
                                    />


                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="mt-4">
                        {selectedTab === "System AI agent" ? (
                            <SystemAiAgent
                                search={search}
                                refreshTrigger={refreshTrigger}
                                openAddPrompt={openAddPrompt}
                                setOpenAddPrompt={setOpenAddPrompt}
                            />
                        ) : selectedTab === "AI Voices" ? (
                            <AiVoices
                                search={search}
                                refreshTrigger={refreshTrigger}
                                gender={selectedGender?.value}
                                locale={selectedLocale?.value}
                                enabled={selectedStatus?.value}
                                isMultilingual={isMultilingual}
                            />
                        ) : (
                            <AiUsage search={search} refreshTrigger={refreshTrigger} />
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default AiStatistics;
