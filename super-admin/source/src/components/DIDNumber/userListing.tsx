// @ts-nocheck
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { companyMemberList } from "../UserInfo/action";
import CustomSelect from "../CustomSelect";
import CommonButton from "../CommonButton";
import { showSuccessToast, showErrorToast } from "@/Widgets/Toaster";
import { apiClient } from "@/services/axios/apiInstance";
import { assignDIDToUser } from "./action";


interface UserListingProps {
    /** company_uuid used to fetch members */
    id: string;
    /** uuid of the DID number being assigned */
    did_uuid?: string;
    onSuccess?: () => void;
}

const UserListing = ({ id, did_uuid, onSuccess }: UserListingProps) => {
    const queryClient = useQueryClient();
    const [selectedUser, setSelectedUser] = useState<{ label: string; value: string } | null>(null);

    const { data, isLoading } = useQuery({
        queryKey: ["getCompanyMemberList", { company_uuid: id }],
        queryFn: () => companyMemberList({ company_uuid: id, page: 1, limit: 500 }),
        enabled: !!id,
    });

    const userOptions =
        data?.data?.result?.rows?.map((item: any) => ({
            label: `${item?.first_name ?? ""} ${item?.last_name ?? ""}`.trim() || item?.email || item?.username,
            value: item?.uuid,
        })) ?? [];

    const { mutate: assignDID, isPending } = useMutation({
        mutationFn: assignDIDToUser,
        onSuccess: () => {
            showSuccessToast("DID assigned successfully");
            queryClient.invalidateQueries({ queryKey: ["getDIDList"] });
            onSuccess?.();
        },
        onError: () => {
            showErrorToast("Failed to assign DID. Please try again.");
        },
    });

    const handleAssign = () => {
        if (!selectedUser) return;
        assignDID({ did_number: did_uuid ?? "", user_uuid: selectedUser?.value });
    };

    return (
        <div className="flex flex-col gap-6">
            {/* Header */}
            <div className="flex gap-10 mb-1 items-center">
                <div className="text-lg font-bold">Assign DID to User</div>
            </div>

            {/* Dropdown */}
            <div className="w-full">
                <CustomSelect
                    label="Select User"
                    placeholder="Select a user..."
                    options={userOptions}
                    value={selectedUser}
                    onChange={(val: any) => setSelectedUser(val)}
                    isSearch
                    threshold={0}
                    isLoading={isLoading}
                />
            </div>

            {/* Action buttons */}
            <div className="flex justify-end gap-2 pt-2">
                <CommonButton
                    submitText="Assign"
                    btnType="button"
                    bgColor="bg-[#009FC9]"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/80"
                    textColor="text-white"
                    extraClasses="cursor-pointer"
                    disabled={!selectedUser || isPending}
                    isLoading={isPending}
                    onClick={handleAssign}
                />
            </div>
        </div>
    );
};

export default UserListing;
